import { readFileSync, realpathSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename } from 'node:path'
import process from 'node:process'
import { log } from 'node:console'
import { build } from 'vite'
import { modelCatalog } from './agents.mjs'
import * as checkpoints from './checkpoints.mjs'
import { createLiveHandler } from './live-server.mjs'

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
const server = createServer(createLiveHandler({cwd,port,assets,catalog,checkpoints}))
server.listen(port,'127.0.0.1',() => log('Maiar · direct edits · ' + cwd + '\nhttp://127.0.0.1:' + port))
