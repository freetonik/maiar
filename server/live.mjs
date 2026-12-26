import { readFileSync, realpathSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename } from 'node:path'
import process from 'node:process'
import { log } from 'node:console'
import { fileURLToPath, URL } from 'node:url'
import { build } from 'vite'
import { modelCatalog, wireAgentShutdown } from './agents.mjs'
import { createLiveHandler } from './live-server.mjs'

const fail = message => { process.stderr.write(message + '\n'); process.exit(1) }

wireAgentShutdown()
const raw = process.env.MAIAR_PORT || '4173'
const port = Number(raw)
if (!/^\d+$/.test(raw) || port < 1 || port > 65535) fail('MAIAR_PORT must be a port number from 1 to 65535.')
const project = process.argv[2] ?? '.'
let cwd
try { cwd = realpathSync(project) } catch { fail('Project folder not found: ' + project) }
if (!statSync(cwd).isDirectory()) fail('Project path is not a folder: ' + project)
const catalog = await modelCatalog()

// Resolve Maiar's own files from this module, not from the folder you start it in.
const root = fileURLToPath(new URL('..', import.meta.url))

// Keep the UI stable if an agent edits Maiar itself during a run.
const bundle = await build({
  configFile:false, root, logLevel:'error', build:{ write:false },
  define:{ 'import.meta.env.MAIAR_WORKSPACE': JSON.stringify({cwd,name:basename(cwd),catalog}) },
})
const assets = new Map(bundle.output.map(file => ['/' + file.fileName, file.type === 'chunk' ? file.code : file.source]))
assets.set('/maiar.svg', readFileSync(new URL('../public/maiar.svg', import.meta.url)))
const server = createServer(createLiveHandler({cwd,port,assets,catalog}))
server.on('error', e => {
  if (e.code === 'EADDRINUSE') fail(`Port ${port} is already in use. Stop the other Maiar or set MAIAR_PORT to another port.`)
  fail(e.message)
})
server.listen(port,'127.0.0.1',() => log('Maiar · direct edits · ' + cwd + '\nhttp://127.0.0.1:' + port))
