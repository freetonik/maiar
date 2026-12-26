import { execFile, spawn } from 'node:child_process'
import { error as logError } from 'node:console'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import process from 'node:process'
import { clearTimeout, setTimeout } from 'node:timers'
import { promisify } from 'node:util'
import { localArgs, localProvider } from './local-provider.mjs'

const exec = promisify(execFile)
const active = new Set()
let shuttingDown = false

export async function stopAgents() {
  shuttingDown = true
  await Promise.all([...active].map(run => run.stop()))
}

export function wireAgentShutdown() {
  let stopping = false
  for (const [signal,code] of [['SIGINT',130],['SIGTERM',143],['SIGHUP',129]]) {
    process.on(signal,() => {
      if (stopping) {
        for (const run of active) run.kill()
        process.exit(code)
      }
      stopping = true
      if (active.size) logError('Stopping the running agent…')
      stopAgents().then(() => process.exit(code))
    })
  }
}

process.once('exit',() => { for (const run of active) run.kill() })

const commands = {
  Codex: ['codex', 'exec', '--ephemeral', '--ignore-user-config', '--sandbox', 'workspace-write', '--color', 'never'],
  Claude: ['claude', '--print', '--no-session-persistence', '--restricted', '--strict-mcp-config',
    '--permission-mode', 'acceptEdits', '--permission-prompts', 'none', '--tools', 'Read,Glob,Grep,Edit,Write', '--verbose', '--output-format', 'stream-json'],
}

export async function modelCatalog() {
  const home = process.env.CODEX_HOME || join(homedir(),'.codex')
  const Claude = ['sonnet','opus','haiku','fable'].map(id => ({
    id, name:id[0].toUpperCase()+id.slice(1), efforts:['low','medium','high','xhigh','max'],
  }))
  const local = localProvider()
  const cache = await readFile(join(home,'models_cache.json'),'utf8').catch(() => '')
  const raw = cache || (await exec('codex',['debug','models','--bundled'],{maxBuffer:8*1024*1024}).catch(() => null))?.stdout
  const Codex = raw ? JSON.parse(raw).models.filter(m => m.visibility === 'list').map(m => ({
    id:m.slug, name:m.display_name, efforts:m.supported_reasoning_levels.map(level => level.effort),
  })) : []
  return local ? {Codex,Claude,Local:[{id:local.model,name:local.model,efforts:[]}]} : {Codex,Claude}
}

export function allowed({method,headers},port) {
  const host = '127.0.0.1:' + port
  return method === 'POST' && headers.host === host && headers.origin === 'http://' + host &&
    headers['content-type'] === 'application/json'
}

export async function subscription(agent,env = process.env,signal) {
  signal?.throwIfAborted()
  if (agent === 'Local') {
    if (!localProvider(env)) throw new Error('Configure MAIAR_LOCAL_BASE_URL and MAIAR_LOCAL_MODEL to use the Local agent.')
    return
  }
  if (!Object.hasOwn(commands,agent)) throw new Error('Unknown agent')
  const codex = agent === 'Codex'
  const login = codex ? 'codex login' : 'claude auth login --claudeai'
  const keys = codex ? ['CODEX_API_KEY','OPENAI_API_KEY'] : ['ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN']
  const key = keys.find(k => env[k])
  if (key) throw new Error('Unset ' + key + ' before starting Maiar to use the subscription.')
  const timeout = globalThis.AbortSignal.timeout(15000)
  const checkSignal = signal ? globalThis.AbortSignal.any([signal,timeout]) : timeout
  try {
    if (codex) {
      const {stdout,stderr} = await exec('codex',['login','status'],{env,signal:checkSignal,timeout:15000,killSignal:'SIGKILL'})
      if ((stdout + stderr).includes('Logged in using ChatGPT')) return
    } else {
      const {stdout} = await exec('claude',['auth','status','--json'],{env,signal:checkSignal,timeout:15000,killSignal:'SIGKILL'})
      const status = JSON.parse(stdout)
      if (status.loggedIn && status.authMethod === 'claude.ai') return
    }
  } catch (e) {
    if (signal?.aborted) throw signal.reason
    if (timeout.aborted || e.killed) throw new Error(agent + ' did not answer the login check. Try again.')
    if (e.code === 'ENOENT') throw new Error('Install ' + agent + ' and restart Maiar.')
    if (e.code !== 1) throw e
  }
  throw new Error('Use a subscription login. Run ' + login + ' in your terminal.')
}

export async function runAgent({agent,prompt,cwd,signal,env = process.env,catalog,requested = {}}) {
  if (signal?.aborted) throw new Error('Stopped')
  if (shuttingDown) throw new Error('Stopped')
  if (typeof agent !== 'string' || (agent !== 'Local' && !Object.hasOwn(commands,agent))) throw new Error('Unknown agent')
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Empty prompt')
  const local = agent === 'Local' ? localProvider(env) : undefined
  if (agent === 'Local' && !local) throw new Error('Configure the Local agent before sending.')
  const codex = agent !== 'Claude'
  const [bin,...args] = commands[codex ? 'Codex' : 'Claude']
  if (local) args.push(...localArgs(local))
  const {model = local?.model,effort} = requested
  const options = catalog?.[agent] ?? []
  const choice = options.find(m => m.id === model)
  if (model) {
    if (!choice) throw new Error('Unavailable model for ' + agent + '. Choose another model.')
    args.push('--model',model)
  }
  if (effort) {
    const levels = choice?.efforts ?? options[0]?.efforts ?? []
    if (!levels.includes(effort)) throw new Error('Unsupported reasoning effort for ' + agent)
    if (agent === 'Claude') args.push('--effort',effort)
    else args.push('-c','model_reasoning_effort=' + JSON.stringify(effort))
  }
  if (codex) args.push('-')
  const childEnv = {...env}
  if (!local) delete childEnv.MAIAR_LOCAL_API_KEY
  else {
    delete childEnv.OPENAI_API_KEY
    delete childEnv.CODEX_API_KEY
    delete childEnv.ANTHROPIC_API_KEY
    delete childEnv.ANTHROPIC_AUTH_TOKEN
  }
  return new Promise((resolve,reject) => {
    const child = spawn(bin,args,{cwd,env:childEnv,detached:true})
    let output = '', diagnostic = '', actualModel, failure
    if (codex) {
      child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    } else {
      // Only keep the final top-level assistant model. Tool calls can use other models.
      createInterface({input:child.stdout}).on('line',line => {
        let event
        try { event = JSON.parse(line) } catch { failure = 'Invalid Claude Code output.'; return }
        if (event.type === 'assistant' && !event.parent_tool_use_id && event.message?.model) actualModel = event.message.model
        if (event.type === 'result') {
          output = event.result ?? ''
          if (event.is_error) failure = output || event.errors?.join('\n') || 'Claude Code failed.'
        }
      })
    }
    createInterface({input:child.stderr}).on('line',line => {
      if (codex) actualModel ??= line.match(/^model:\s+(\S+)/)?.[1]
      diagnostic = (diagnostic + line + '\n').slice(-2000)
    })
    let timer, stopping = false, gone = false, closeCode, settled = false
    let finishStop
    const stopped = new Promise(resolve => { finishStop = resolve })
    function send(sig) {
      if (!child.pid || gone) return false
      try { process.kill(-child.pid,sig); return true } catch (e) {
        // macOS reports EPERM while a finished group is being cleaned up. The timer still settles the run.
        gone = e.code === 'ESRCH'
        return !gone
      }
    }
    function finish(error) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      active.delete(run)
      signal?.removeEventListener('abort',stop)
      finishStop()
      if (error) reject(error)
      else if (stopping || signal?.aborted) reject(new Error('Stopped'))
      else if (failure) reject(new Error(failure))
      else if (closeCode !== 0 || !output.trim()) reject(new Error(diagnostic.trim() || output.trim() || agent + ' returned no response.'))
      else resolve({answer:output.trim(),actualModel:actualModel ?? local?.model})
    }
    function stop() {
      if (stopping || settled) return stopped
      stopping = true
      if (!send('SIGTERM')) finish()
      else timer = setTimeout(() => {
        send('SIGKILL')
        child.stdout.destroy()
        child.stderr.destroy()
        finish()
      },3000)
      return stopped
    }
    const run = {stop,kill:() => send('SIGKILL')}
    active.add(run)
    signal?.addEventListener('abort',stop,{once:true})
    child.once('error', e => finish(e.code === 'ENOENT' ? new Error('Cannot find ' + bin + ' on PATH.') : e))
    child.once('close',code => {
      closeCode = code
      if (!stopping || !send(0)) finish()
    })
    child.stdin.on('error',e => { if (e.code !== 'EPIPE') finish(e) })
    child.stdin.end(prompt)
  })
}
