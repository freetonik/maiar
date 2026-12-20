import { readFileSync, realpathSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, extname } from 'node:path'
import process from 'node:process'
import { log } from 'node:console'
import { build } from 'vite'
import { allowed, modelCatalog, runAgent, subscription } from './agents.mjs'
import { snapshot, changes, projectFiles } from './checkout.mjs'

const cwd = realpathSync(process.argv[2] ?? '.')
if (!statSync(cwd).isDirectory()) throw new Error('Expected a project directory.')
const port = 4173
const catalog = await modelCatalog()

// Keep the UI stable if an agent edits Maiar itself during a run.
const bundle = await build({
  configFile:false, logLevel:'error', build:{ write:false },
  define:{ 'import.meta.env.MAIAR_WORKSPACE': JSON.stringify({cwd,name:basename(cwd),catalog}) },
})
const assets = new Map(bundle.output.map(file => ['/' + file.fileName, file.type === 'chunk' ? file.code : file.source]))
assets.set('/maiar.svg', readFileSync('public/maiar.svg'))
const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.woff2':'font/woff2', '.svg':'image/svg+xml' }

// There is one shared checkout. Wait for the previous process to exit before starting another.
let previous = Promise.resolve()
const server = createServer(async (req,res) => {
  res.setHeader('X-Frame-Options','DENY')
  if (req.headers.host !== '127.0.0.1:' + port) return res.writeHead(403).end()
  const path = req.url.split('?')[0] || '/'
  if (req.method === 'GET') {
    const file = path === '/' ? '/index.html' : path
    if (!assets.has(file)) return res.writeHead(404).end()
    return res.writeHead(200,{'Content-Type':types[extname(file)] ?? 'application/octet-stream'}).end(assets.get(file))
  }
  if (!['/agent','/files'].includes(path) || !allowed(req,port)) return res.writeHead(403).end()
  const abort = new globalThis.AbortController()
  res.on('close',() => abort.abort())
  try {
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 256000) return res.writeHead(413).end('Prompt and context exceed 256,000 characters.')
    }
    const {agent,prompt,project,requested} = JSON.parse(body)
    if (project !== cwd) return res.writeHead(409).end('The project changed. Reload before sending.')
    if (path === '/files') {
      const files = await projectFiles(cwd)
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(files))
    }
    const result = previous.then(async () => {
      abort.signal.throwIfAborted()
      res.writeHead(200,{'Content-Type':'application/json'})
      res.flushHeaders()
      let start, reply, error, warning, files
      try { await subscription(agent) }
      catch (e) { return {error:e.message} }
      try { start = await snapshot(cwd) }
      catch (e) { warning = 'Cannot record the starting checkout. ' + e.message }
      try { reply = await runAgent({agent,prompt,cwd,signal:abort.signal,catalog,requested}) }
      catch (e) { error = e.message }
      if (start && !abort.signal.aborted) {
        try { files = await changes(cwd,start) }
        catch (e) { warning = 'Cannot show changes. ' + e.message }
      }
      return { ...reply, error, warning, files }
    })
    previous = result.catch(() => {})
    res.end(JSON.stringify(await result))
  } catch (e) {
    if (!res.destroyed) res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8'}).end(e.message)
  }
})
server.listen(port,'127.0.0.1',() => log('Maiar · direct edits · ' + cwd + '\nhttp://127.0.0.1:' + port))
