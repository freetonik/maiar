import { extname } from 'node:path'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { allowed, runAgent, subscription } from './agents.mjs'
import { encodedImageLimit, imageDataLength, imageTotalError, oversizedImageBody, validateImages } from './agent-images.mjs'
import { snapshot, changes, projectFiles, readProjectFile, gitStatus, workingDiff } from './checkout.mjs'
import { outputs, readOutput } from './outputs.mjs'

const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.woff2':'font/woff2', '.svg':'image/svg+xml' }
const endpoints = new Set(['/unlock','/agent','/files','/stop','/source','/status','/diff','/output'])
export const lockedError = 'This browser is not connected to Maiar. Open the link shown in the terminal where Maiar runs.'
const contextLimit = 256000
const contextError = 'Prompt and context exceed 256,000 characters.'
const ndjson = 'application/x-ndjson'

function activityStream(res) {
  let latest, sent, scheduled, finished
  let lastWrite = -Infinity
  function write() {
    const activity = latest
    latest = undefined
    if (!activity || res.destroyed || res.writableEnded) return
    try {
      res.write(JSON.stringify({activity})+'\n')
      sent = activity
      lastWrite = performance.now()
    } catch { /* The response can close while the run is active. */ }
  }
  function report(activity) {
    if (finished || res.destroyed) return
    latest = sent?.kind === activity.kind && sent.label === activity.label ? undefined : activity
    if (scheduled || !latest) return
    const remaining = 200 - (performance.now() - lastWrite)
    if (remaining <= 0) write()
    else scheduled = delay(remaining).then(() => { scheduled = undefined; write() })
  }
  async function end(result) {
    finished = true
    if (res.destroyed) return
    await scheduled
    if (res.destroyed) return
    if (!res.headersSent) res.writeHead(200,{'Content-Type':ndjson})
    res.end(JSON.stringify({result})+'\n')
  }
  return {report,end}
}

export function createLiveHandler({ cwd,port,assets,catalog,keys,agents = {subscription,runAgent} }) {
  const runs = new Map()
  // Agents share one checkout, so a run also sees what others edit while it is active.
  const active = new Set()
  async function run(request,entry,onActivity) {
    entry.edits = !request.explore
    for (const other of active) {
      if (entry.edits) other.shared = true
      if (other.edits) entry.shared = true
    }
    active.add(entry)
    try { return await runInCheckout(request,entry,onActivity) }
    finally { active.delete(entry) }
  }
  async function runInCheckout({agent,prompt,explore,requested,history,resume,images},entry,onActivity) {
    const { signal } = entry.abort
    try { await agents.subscription(agent,undefined,signal) }
    catch (e) { return entry.stopped ? {stopped:true} : {error:e.message} }
    signal.throwIfAborted()
    let start, reply, error, files, usage, commands, made
    const warnings = []
    try { start = await snapshot(cwd) }
    catch (e) { warnings.push('Cannot record the starting checkout. ' + e.message) }
    signal.throwIfAborted()
    const since = Date.now()
    try { reply = await agents.runAgent({agent,prompt,explore,history,resume,cwd,signal,catalog,requested,images,onActivity}) }
    catch (e) { error = e.message; usage = e.usage; commands = e.commands }
    if (reply?.warning) warnings.push(reply.warning)
    const stopped = entry.stopped && !reply
    if (start && (!signal.aborted || entry.stopped) && !entry.disconnected) {
      try { files = await changes(cwd,start) }
      catch (e) { warnings.push('Cannot show changes. ' + e.message) }
      if (files && !explore) {
        try { made = await outputs(cwd,files,reply?.answer,since) }
        catch (e) { warnings.push('Cannot show the files this run made. ' + e.message) }
      }
    }
    // An Explore run cannot edit. Anything that changed meanwhile came from another agent.
    if (entry.shared && explore) files = []
    const shared = entry.shared && files?.length ? true : undefined
    if (stopped) return {stopped:true,usage,commands,shared,outputs:made,warning:warnings.join('\n') || undefined,files}
    return { usage,commands,...reply,error,shared,outputs:made,warning:warnings.join('\n') || undefined,files }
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
    const unlocked = keys.has(req.headers['x-maiar-key'])
    if (!unlocked && path !== '/unlock') return res.writeHead(401).end(lockedError)
    const abort = new globalThis.AbortController()
    let entry, stream
    res.on('close',() => { if (!res.writableEnded) { if (entry) entry.disconnected = true; abort.abort() } })
    const json = result => {
      if (res.destroyed) return
      if (!res.headersSent) res.writeHead(200,{'Content-Type':'application/json'})
      res.end(JSON.stringify(result))
    }

    try {
      let body = ''
      const isAgent = path === '/agent'
      const rawLimit = contextLimit + (isAgent ? encodedImageLimit : 0)
      req.setEncoding('utf8')
      for await (const chunk of req.iterator({destroyOnReturn:false})) {
        if (body.length + chunk.length > rawLimit) {
          body += chunk.slice(0,rawLimit-body.length+1)
          break
        }
        body += chunk
      }
      if (body.length > rawLimit) {
        req.resume()
        if (isAgent && oversizedImageBody(body,contextLimit)) {
          return res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8'}).end(imageTotalError)
        }
        return res.writeHead(413).end(contextError)
      }
      let request
      try { request = JSON.parse(body) }
      catch (e) {
        if (body.length > contextLimit) return res.writeHead(413).end(contextError)
        throw e
      }
      if (isAgent && body.length - imageDataLength(request?.images) > contextLimit) {
        return res.writeHead(413).end(contextError)
      }
      const { project,node,prompt } = request
      if (project !== cwd) return res.writeHead(409).end('The project changed. Reload before sending.')
      if (path === '/unlock') {
        // A connected browser spends the link too, so none that still works stays in its history.
        const key = keys.trade(request.code)
        if (unlocked || key) return json({key})
        keys.link()
        return res.writeHead(401).end(lockedError)
      }
      if (path === '/source') return json(await readProjectFile(cwd,request.path))
      if (path === '/output') {
        const bytes = await readOutput(cwd,request.path)
        return res.writeHead(200,{'Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff'}).end(bytes)
      }
      if (path === '/status') return json(await gitStatus(cwd))
      if (path === '/diff') return json(await workingDiff(cwd))
      if (path === '/files') return json(await projectFiles(cwd))
      if (node !== undefined && (typeof node !== 'string' || !node || node.length > 128)) {
        return res.writeHead(400).end('Invalid canvas node ID.')
      }
      if (path === '/stop') {
        if (typeof node !== 'string' || !node) return res.writeHead(400).end('Invalid canvas node ID.')
        const entry = runs.get(node)
        if (entry) {
          entry.stopped = true
          entry.abort.abort()
        }
        return json({})
      }
      if (typeof prompt !== 'string' || !prompt.trim()) return res.writeHead(400).end('Empty prompt')
      validateImages(request.images)
      if (request.stream === true) stream = activityStream(res)
      entry = {abort,stopped:false,disconnected:false}
      if (node !== undefined) runs.set(node,entry)
      res.writeHead(200,{'Content-Type':stream ? ndjson : 'application/json'})
      res.flushHeaders()
      try {
        const result = await run(request,entry,stream?.report).catch(e => {
          if (entry.stopped) return {stopped:true}
          throw e
        })
        if (stream) await stream.end(result)
        else json(result)
      }
      finally { if (node !== undefined && runs.get(node) === entry) runs.delete(node) }
    } catch (e) {
      if (res.destroyed) return
      if (res.headersSent) {
        if (stream) await stream.end({error:e.message})
        else json({error:e.message})
      }
      else res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8'}).end(e.message)
    }
  }
}
