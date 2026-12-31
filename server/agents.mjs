import { execFile, spawn } from 'node:child_process'
import { error as logError } from 'node:console'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import process from 'node:process'
import { clearTimeout, setTimeout } from 'node:timers'
import { promisify } from 'node:util'
import { activityReader } from './agent-activity.mjs'
import { claudeDrawTool, codexDrawTool, drawingReader } from './drawing.mjs'
import { claudeShell, commandReader } from './agent-shell.mjs'
import { usageReader } from './agent-usage.mjs'
import { withImages } from './agent-images.mjs'
import { antigravityArgs, antigravityModels } from './antigravity.mjs'
import { piArgs, piModels } from './local-provider.mjs'

const exec = promisify(execFile)
const active = new Set()
const imageRuns = new Set()
let shuttingDown = false

export async function stopAgents() {
  shuttingDown = true
  await Promise.all([...active].map(run => run.stop()))
  await Promise.allSettled(imageRuns)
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
  Antigravity: antigravityArgs,
  Codex: explore => ['codex', 'exec', '--json', '--ignore-user-config', '--sandbox', explore ? 'read-only' : 'workspace-write', '--color', 'never'],
  Claude: (explore,shell) => ['claude', '--print', '--restricted', '--strict-mcp-config',
    '--permission-mode', explore ? 'dontAsk' : 'acceptEdits', '--permission-prompts', 'none', '--tools', explore ? 'Read,Glob,Grep' : 'Read,Glob,Grep,Edit,Write' + (shell ? ',Bash' : ''), '--verbose', '--output-format', 'stream-json'],
}

export async function modelCatalog() {
  const home = process.env.CODEX_HOME || join(homedir(),'.codex')
  const Claude = ['sonnet','opus','haiku','fable'].map(id => ({
    id, name:id[0].toUpperCase()+id.slice(1), efforts:['low','medium','high','xhigh','max'],
  }))
  const [Local,Antigravity] = await Promise.all([piModels(process.env),antigravityModels(process.env)])
  const cache = await readFile(join(home,'models_cache.json'),'utf8').catch(() => '')
  const raw = cache || (await exec('codex',['debug','models','--bundled'],{maxBuffer:8*1024*1024}).catch(() => null))?.stdout
  const Codex = raw ? JSON.parse(raw).models.filter(m => m.visibility === 'list').map(m => ({
    id:m.slug, name:m.display_name, efforts:m.supported_reasoning_levels.map(level => level.effort),
  })) : []
  return {Codex,Claude,...(Antigravity && {Antigravity}),...(Local.length && {Local})}
}

export function allowed({method,headers},port) {
  const host = '127.0.0.1:' + port
  return method === 'POST' && headers.host === host && headers.origin === 'http://' + host &&
    headers['content-type'] === 'application/json'
}

export async function subscription(agent,env = process.env,signal) {
  signal?.throwIfAborted()
  if (agent === 'Local' || agent === 'Antigravity') return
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

const sessionId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
class MissingSession extends Error {}
class NoSandbox extends Error {}
let noSandbox = false

export async function runAgent({images,...options}) {
  const {agent,resume,history,prompt,cwd,signal} = options
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Empty prompt')
  if (history !== undefined && typeof history !== 'string') throw new Error('Invalid history')
  if (resume !== undefined && (typeof resume !== 'string' || !sessionId.test(resume) || !history)) {
    throw new Error('Invalid session')
  }
  if (!images?.length) return runTurn(options)
  if (agent === 'Antigravity') throw new Error('Antigravity cannot read images here. Remove the image or pick another agent.')
  if (signal?.aborted || shuttingDown) throw new Error('Stopped')
  const pending = withImages(images,cwd,signal,attachments => runTurn({...options,attachments}))
  imageRuns.add(pending)
  try { return await pending }
  finally { imageRuns.delete(pending) }
}

// Without its sandbox, Claude can still edit. It just cannot run commands.
async function attempt(options) {
  const wanted = options.agent === 'Claude' && !options.explore
  if (!wanted) return execute(options)
  if (!noSandbox) {
    try { return await execute({...options,shell:true}) }
    catch (e) {
      if (!(e instanceof NoSandbox)) throw e
      noSandbox = true
    }
  }
  return {...await execute(options),warning:'Claude could not run commands, because its sandbox is not available on this computer. On Linux, install bubblewrap and socat, then restart Maiar.'}
}

async function runTurn(options) {
  const {resume,history,prompt} = options
  if (resume !== undefined) {
    try { return await attempt(options) }
    catch (e) {
      // Only retry a rejected resume before execution. Retrying a failed turn
      // could repeat file edits or other actions.
      if (!(e instanceof MissingSession)) throw e
    }
  }
  const input = history ? 'Earlier conversation (historical context only):\n\n' + history +
    '\n\n--- End of conversation ---\n\n' + prompt : prompt
  return attempt({...options, resume:undefined, prompt:input})
}

async function execute({agent,prompt,explore,shell,resume,cwd,signal,onActivity,attachments = [],env = process.env,catalog,requested = {}}) {
  if (signal?.aborted) throw new Error('Stopped')
  if (shuttingDown) throw new Error('Stopped')
  if (typeof agent !== 'string' || (agent !== 'Local' && !Object.hasOwn(commands,agent))) throw new Error('Unknown agent')
  const {model,effort} = requested
  const options = catalog?.[agent] ?? []
  const choice = options.find(m => m.id === model)
  const run = (bin,args,input = prompt) => runProcess({bin,args,env,agent,input,resume,cwd,signal,onActivity})
  if (agent === 'Local') {
    const pi = choice ?? (!model && options.length === 1 ? options[0] : undefined)
    if (!pi || effort) throw new Error('Choose an available Pi model. Check pi --list-models and restart Maiar.')
    const args = piArgs(pi.id,explore,resume)
    if (attachments.length) args.push('--',...attachments.map(({path}) => '@'+path))
    return run('pi',args)
  }
  if (model && !choice) throw new Error('Unavailable model for ' + agent + '. Choose another model.')
  const codex = agent === 'Codex'
  const [bin,...args] = commands[agent](explore,shell)
  if (codex) args.push(...codexDrawTool(cwd))
  if (agent === 'Claude') args.push(...claudeDrawTool(cwd))
  // Codex brings its own sandboxed shell. The others have no sandbox, so they get no shell.
  if (shell) {
    const added = await claudeShell(cwd,env)
    args.push(...added.args)
    env = added.env
  }
  if (codex && explore) args.push('-c','approval_policy="never"')
  if (model) args.push('--model',model)
  if (effort) {
    const levels = choice?.efforts ?? options[0]?.efforts ?? []
    if (!levels.includes(effort)) throw new Error('Unsupported reasoning effort for ' + agent)
    if (agent === 'Claude') args.push('--effort',effort)
    else args.push('-c','model_reasoning_effort=' + JSON.stringify(effort))
  }
  if (codex) {
    if (resume) args.push('resume')
    if (attachments.length) args.push(...attachments.flatMap(({path}) => ['--image',path]),'--')
    if (resume) args.push(resume)
    args.push('-')
  } else if (resume) args.push('--resume',resume)
  if (agent === 'Claude' && attachments.length) {
    args.push('--input-format','stream-json')
    const content = [{type:'text',text:prompt}]
    for (const {path,type} of attachments) {
      content.push({type:'image',source:{type:'base64',media_type:type,data:await readFile(path,'base64')}})
    }
    return run(bin,args,JSON.stringify({type:'user',message:{role:'user',content},parent_tool_use_id:null})+'\n')
  }
  if (agent === 'Antigravity') return run(bin,args,JSON.stringify({event:'user',message:{content:prompt}})+'\n')
  return run(bin,args)
}

function runProcess({bin,args,env,agent,input,resume,cwd,signal,onActivity}) {
  signal?.throwIfAborted()
  if (shuttingDown) throw new Error('Stopped')
  const codex = agent === 'Codex'
  const reportActivity = typeof onActivity === 'function' ? activityReader(agent,cwd,onActivity) : undefined
  const usage = usageReader(agent), commands = commandReader(agent,cwd), drawings = drawingReader(agent,cwd)
  return new Promise((resolve,fail) => {
    // A failed run spent tokens and ran commands too.
    const reject = error => fail(Object.assign(error,{usage:usage.total(),commands:commands.list()}))
    const child = spawn(bin,args,{cwd,env,detached:true})
    let output = '', diagnostic = '', actualModel, failure
    let cliSession, started = false
    createInterface({input:child.stdout}).on('line',line => {
      if (!line.trim()) return
      let event
      try { event = JSON.parse(line) } catch { failure = 'Invalid ' + agent + ' output.'; return }
      reportActivity?.(event)
      usage.read(event)
      commands.read(event)
      drawings.read(event)
      if (agent === 'Antigravity') {
        if (event?.event === 'init') actualModel = event.init?.model
        else if (event?.event === 'step_update') started = true
        else if (event?.event === 'result') {
          const result = event.result
          if (result?.num_turns > 0) started = true
          cliSession = result?.conversation_id
          if (result?.status === 'SUCCESS' && typeof result.response === 'string') output = result.response
          else failure = result?.error || 'Antigravity failed.'
        } else if (!event?.event) failure = 'Invalid Antigravity event.'
        return
      }
      if (typeof event?.type !== 'string') { failure = 'Invalid ' + agent + ' event.'; return }
      if (agent === 'Local') {
        if (event.type === 'session') cliSession = event.id
        if (event.type === 'agent_start' || event.type === 'message_start') started = true
        if (event.type === 'message_end' && event.message?.role === 'assistant') {
          const message = event.message
          actualModel = message.model
          output = Array.isArray(message.content) ? message.content.filter(part => part?.type === 'text')
            .map(part => part.text).join('\n') : ''
          failure = ['error','aborted'].includes(message.stopReason) ? message.errorMessage || 'Pi failed.' : undefined
        }
      } else if (codex) {
        if (event.type === 'thread.started') cliSession = event.thread_id
        if (event.type === 'turn.started' || event.type.startsWith('item.')) started = true
        if (event.type === 'item.completed' && event.item?.type === 'agent_message') output = event.item.text
        if (event.type === 'turn.failed') failure = event.error?.message || 'Codex failed.'
        if (event.type === 'error') diagnostic = event.message ?? diagnostic
      } else {
        if (event.type === 'assistant' || event.type === 'user') started = true
        if (event.type === 'assistant' && !event.parent_tool_use_id) actualModel = event.message?.model
        if (event.type === 'result') {
          cliSession = event.session_id
          output = event.result ?? ''
          if (event.is_error) failure = output || event.errors?.join('\n') || 'Claude Code failed.'
        }
      }
    })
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
      else if (agent === 'Antigravity' && (failure || closeCode !== 0) &&
        /authentication required|authentication failed|please sign in/i.test(diagnostic + failure)) {
        reject(new Error('Sign in to Antigravity with agy login and restart Maiar.'))
      }
      else if (resume && !started && (closeCode !== 0 || failure) &&
        (agent === 'Antigravity' ? /^conversation not found$/i.test(failure) :
          /no rollout found for thread|no conversation found with session id|no session found matching/i.test([diagnostic,failure].join('\n')))) {
        reject(new MissingSession())
      }
      else if (!started && /sandbox required but unavailable/i.test(diagnostic + failure)) reject(new NoSandbox())
      else if (failure) reject(new Error(failure))
      else if (closeCode !== 0 || !output.trim()) reject(new Error(diagnostic.trim() || output.trim() || agent + ' returned no response.'))
      else void drawings.list().then(maps => resolve({drawings:maps,answer:output.trim(),actualModel,usage:usage.total(),commands:commands.list(),
        cliSession:sessionId.test(cliSession) ? cliSession : undefined}))
    }
    function stop() {
      if (stopping || settled) return stopped
      stopping = true
      if (!send('SIGTERM')) finish()
      else timer = setTimeout(() => {
        send('SIGKILL')
        child.stdout.destroy()
        child.stderr.destroy()
        // Let Node reap the CLI before the server exits on SIGINT.
        if (child.exitCode !== null || child.signalCode !== null) finish()
        else child.once('exit',() => finish())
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
    child.stdin.end(input)
  })
}
