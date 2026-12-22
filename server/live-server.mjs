import { execFile } from 'node:child_process'
import { extname } from 'node:path'
import { promisify } from 'node:util'
import { allowed, runAgent, subscription } from './agents.mjs'
import { snapshot, changes, projectFiles } from './checkout.mjs'
import { applyWorktree, previewWorktreeApply, registeredWorktree, isolated } from './worktrees.mjs'

const exec = promisify(execFile)
const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.woff2':'font/woff2', '.svg':'image/svg+xml' }
const endpoints = new Set(['/agent','/files','/checkpoints','/checkpoint','/compare','/terminal',
  '/worktree-terminal','/worktree-preview','/worktree-apply','/isolated'])

function openTerminal(path) {
  return exec('/usr/bin/open',['-a','Terminal',path],{timeout:5000})
}

export function createLiveHandler({ cwd,port,assets,catalog,checkpoints,agents = {subscription,runAgent},open = openTerminal }) {
  // Keep the checkpoint sequence in the same order as edits to the live checkout.
  let previous = Promise.resolve()
  const pendingRuns = new Map()
  function queue(task) {
    const result = previous.then(task)
    previous = result.catch(() => {})
    return result
  }
  async function status() {
    const checkout = await checkpoints.checkoutStatus(cwd)
    return {...checkout,checkpoints:await checkpoints.history(cwd,checkout.current)}
  }
  async function run({agent,prompt,requested,node},signal) {
    try { await agents.subscription(agent) }
    catch (e) { return {error:e.message} }
    signal.throwIfAborted()
    let before, after, start, reply, error, files
    const warnings = []
    try { before = (await checkpoints.capture(cwd,{kind:'manual'})).id }
    catch (e) { warnings.push('Cannot save the starting checkpoint. ' + e.message) }
    try { start = await snapshot(cwd) }
    catch (e) { warnings.push('Cannot record the starting checkout. ' + e.message) }
    signal.throwIfAborted()
    try { reply = await agents.runAgent({agent,prompt,cwd,signal,catalog,requested}) }
    catch (e) { error = e.message }
    // A stopped process can still leave edits behind. Capture them before draining the queue.
    try { after = (await checkpoints.capture(cwd,{kind:'agent',node,agent,before})).id }
    catch (e) { warnings.push('Cannot save the ending checkpoint. ' + e.message) }
    if (start && !signal.aborted) {
      try { files = await changes(cwd,start) }
      catch (e) { warnings.push('Cannot show changes. ' + e.message) }
    }
    return { ...reply,error,warning:warnings.join('\n') || undefined,files,before,after }
  }

  return async (req,res) => {
    res.setHeader('X-Frame-Options','DENY')
    if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
    const path = req.url.split('?')[0] || '/'
    if (req.method === 'GET') {
      const file = path === '/' ? '/index.html' : path
      if (!assets.has(file)) return res.writeHead(404).end()
      return res.writeHead(200,{'Content-Type':types[extname(file)] ?? 'application/octet-stream'}).end(assets.get(file))
    }
    if (!endpoints.has(path) || !allowed(req,port)) return res.writeHead(403).end()
    const abort = new globalThis.AbortController()
    res.on('close',() => abort.abort())
    const json = result => {
      if (res.destroyed) return
      if (!res.headersSent) res.writeHead(200,{'Content-Type':'application/json'})
      res.end(JSON.stringify(result))
    }

    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 256000) return res.writeHead(413).end('Prompt and context exceed 256,000 characters.')
      }
      const request = JSON.parse(body)
      const { project,node,prompt } = request
      if (project !== cwd) return res.writeHead(409).end('The project changed. Reload before sending.')
      if (path === '/files') return json(await projectFiles(cwd))
      if (path === '/checkpoints') {
        // A stopped client can request the final checkpoint even though it lost the agent response.
        await pendingRuns.get(request.settle)?.catch(() => {})
        return json(await status())
      }
      if (path === '/checkpoint') return json(await queue(async () => {
        abort.signal.throwIfAborted()
        await checkpoints.capture(cwd,{kind:'manual'})
        return status()
      }))
      if (path === '/compare') return json(await checkpoints.compare(cwd,request.from,request.to))
      if (path === '/worktree-preview') return json(await previewWorktreeApply(cwd,node))
      if (path === '/worktree-apply') return json(await queue(async () => {
        abort.signal.throwIfAborted()
        return applyWorktree(cwd,node,request.confirmation,abort.signal)
      }))
      if (path === '/terminal' || path === '/worktree-terminal') {
        abort.signal.throwIfAborted()
        const directory = path === '/terminal' ? await checkpoints.materialize(cwd,request.id) : await registeredWorktree(cwd,request.path)
        if (abort.signal.aborted) return
        try { await open(directory) }
        catch { return json({path:directory,warning:'Could not open Terminal. Open this directory in your terminal.'}) }
        return json({path:directory})
      }
      if (typeof prompt !== 'string' || !prompt.trim()) return res.writeHead(400).end('Empty prompt')
      if (node !== undefined && (typeof node !== 'string' || !node || node.length > 128)) {
        return res.writeHead(400).end('Invalid canvas node ID.')
      }
      if (path === '/isolated') return json(await isolated({cwd,agents,catalog,signal:abort.signal,request}))
      const result = queue(async () => {
        abort.signal.throwIfAborted()
        res.writeHead(200,{'Content-Type':'application/json'})
        res.flushHeaders()
        return run(request,abort.signal)
      })
      if (node) pendingRuns.set(node,result)
      try { json(await result) }
      finally {
        if (pendingRuns.get(node) === result) pendingRuns.delete(node)
      }
    } catch (e) {
      if (res.destroyed) return
      if (res.headersSent) json({error:e.message})
      else res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8'}).end(e.message)
    }
  }
}
