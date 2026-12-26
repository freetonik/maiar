import { extname } from 'node:path'
import { allowed, runAgent, subscription } from './agents.mjs'
import { snapshot, changes, projectFiles } from './checkout.mjs'

const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.woff2':'font/woff2', '.svg':'image/svg+xml' }
const endpoints = new Set(['/agent','/files'])

export function createLiveHandler({ cwd,port,assets,catalog,agents = {subscription,runAgent} }) {
  let previous = Promise.resolve()
  function queue(task) {
    const result = previous.then(task)
    previous = result.catch(() => {})
    return result
  }
  async function run({agent,prompt,requested},signal) {
    try { await agents.subscription(agent) }
    catch (e) { return {error:e.message} }
    signal.throwIfAborted()
    let start, reply, error, files
    const warnings = []
    try { start = await snapshot(cwd) }
    catch (e) { warnings.push('Cannot record the starting checkout. ' + e.message) }
    signal.throwIfAborted()
    try { reply = await agents.runAgent({agent,prompt,cwd,signal,catalog,requested}) }
    catch (e) { error = e.message }
    if (start && !signal.aborted) {
      try { files = await changes(cwd,start) }
      catch (e) { warnings.push('Cannot show changes. ' + e.message) }
    }
    return { ...reply,error,warning:warnings.join('\n') || undefined,files }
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
      if (typeof prompt !== 'string' || !prompt.trim()) return res.writeHead(400).end('Empty prompt')
      if (node !== undefined && (typeof node !== 'string' || !node || node.length > 128)) {
        return res.writeHead(400).end('Invalid canvas node ID.')
      }
      json(await queue(async () => {
        abort.signal.throwIfAborted()
        res.writeHead(200,{'Content-Type':'application/json'})
        res.flushHeaders()
        return run(request,abort.signal)
      }))
    } catch (e) {
      if (res.destroyed) return
      if (res.headersSent) json({error:e.message})
      else res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8'}).end(e.message)
    }
  }
}
