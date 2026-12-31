import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runAgent, allowed, subscription } from '../server/agents.mjs'
import { piModels } from '../server/local-provider.mjs'

async function running(pid) {
  try { process.kill(pid,0) } catch (e) { if (e.code === 'ESRCH') return false; throw e }
  try {
    const { readFile } = await import('node:fs/promises')
    return (await readFile('/proc/' + pid + '/stat','utf8')).split(' ')[2] !== 'Z'
  } catch { return true }
}

test('only same-origin JSON posts to the loopback server can start a run', () => {
  const headers = { host:'127.0.0.1:4173', origin:'http://127.0.0.1:4173', 'content-type':'application/json' }
  const check = (changes,method='POST') => allowed({ method, headers:{ ...headers,...changes } },4173)
  assert.ok(check({}))
  assert.ok(!check({ origin:'https://example.com' }))
  assert.ok(!check({ host:'example.com', origin:'http://example.com' }))
  assert.ok(!check({ 'content-type':'text/plain' }))
  assert.ok(!check({},'GET'))
})

test('only known CLIs run with fixed arguments, the selected folder and a prompt on stdin', async () => {
  const cwd = await mkdtemp(join(tmpdir(),'maiar-cli-'))
  for (const cli of ['codex','claude']) {
    await writeFile(join(cwd,cli),`#!/usr/bin/env node
if (process.argv[2] === 'login') { console.error('Logged in using ChatGPT'); process.exit() }
if (process.argv[2] === 'auth') { console.log('{"loggedIn":true,"authMethod":"claude.ai"}'); process.exit() }
let prompt = ''
process.stdin.on('data', chunk => prompt += chunk)
process.stdin.on('end', () => {
  const resume = process.argv.includes('--resume') || process.argv.includes('resume')
  if (resume && prompt === 'missing') {
    console.error(process.argv[2] === 'exec' ? 'no rollout found for thread' : 'No conversation found with session ID')
    process.exitCode = 1
  } else if (resume && prompt === 'started') {
    console.log(JSON.stringify({type:process.argv[2] === 'exec' ? 'turn.started' : 'assistant'}))
    console.error('no rollout found for thread')
    process.exitCode = 1
  } else if (prompt === 'fail') { console.error('Please sign in'); process.exitCode = 1 }
  else if (prompt === 'wait') setTimeout(()=>{},10000)
  else {
    const result = JSON.stringify({args:process.argv.slice(2),prompt,cwd:process.cwd(),
      openaiKeyPresent:!!process.env.OPENAI_API_KEY})
    if (process.argv[2] === 'exec') {
      console.error('model:       test-codex')
      console.error('x'.repeat(2500))
      console.log(JSON.stringify({type:'thread.started',thread_id:'11111111-1111-4111-8111-111111111111'}))
      console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:result}}))
    } else {
      console.log(JSON.stringify({type:'assistant',message:{model:'claude-resolved'}}))
      console.log(JSON.stringify({type:'result',session_id:'11111111-1111-4111-8111-111111111111',result}))
    }
  }
})`,{mode:0o700})
  }
  const env = { PATH:cwd + ':' + process.env.PATH }
  const prompt = 'Review "a"\n--help $(echo untrusted)'
  await subscription('Codex',env)
  await subscription('Claude',env)
  await assert.rejects(subscription('Claude',{...env,ANTHROPIC_API_KEY:'fake'}),/subscription/)
  await assert.rejects(subscription('Codex',{...env,CODEX_API_KEY:'fake'}),/subscription/)
  const run = (agent,text=prompt,signal) => runAgent({agent,prompt:text,cwd,signal,env})
  await assert.rejects(run('other'),/Unknown agent/)
  for (const name of ['Claude','Codex']) {
    const {answer,actualModel,cliSession} = await run(name)
    assert.equal(cliSession,'11111111-1111-4111-8111-111111111111')
    const resume = cliSession
    const follow = (text,id = resume) => runAgent({agent:name,prompt:text,cwd,env,resume:id,history:'Prior answer'})
    const continued = await follow('next')
    assert.equal(continued.cliSession,cliSession)
    const next = JSON.parse(continued.answer)
    assert.ok(!next.args.includes('--fork-session') && !next.args.includes('fork'))
    assert.equal(next.prompt,'next')
    assert.ok(next.args.includes(resume))
    assert.ok(next.args.includes(name === 'Claude' ? '--resume' : 'resume'))
    const replay = JSON.parse((await follow('missing')).answer)
    assert.match(replay.prompt,/Prior answer[\s\S]*missing$/)
    assert.ok(!replay.args.includes(resume))
    await assert.rejects(follow('started'),/no rollout/)
    await assert.rejects(follow('next','--help'),/Invalid session/)
    const explore = await runAgent({agent:name,prompt,cwd,env,explore:true})
    const flags = JSON.parse(explore.answer).args
    if (name === 'Claude') {
      assert.equal(flags[flags.indexOf('--tools')+1],'Read,Glob,Grep')
      assert.ok(flags.includes('dontAsk'))
    } else {
      assert.equal(flags[flags.indexOf('--sandbox')+1],'read-only')
      assert.ok(flags.includes('approval_policy="never"'))
    }
    const shell = JSON.parse((await runAgent({agent:name,prompt,cwd,env,shell:true})).answer).args
    const locked = JSON.parse((await runAgent({agent:name,prompt,cwd,env,shell:true,explore:true})).answer).args
    assert.deepEqual(locked,flags)
    if (name === 'Claude') {
      assert.equal(shell[shell.indexOf('--tools')+1],'Read,Glob,Grep,Edit,Write,Bash')
      const {sandbox} = JSON.parse(shell[shell.indexOf('--settings')+1])
      assert.ok(sandbox.enabled && sandbox.failIfUnavailable)
      assert.equal(sandbox.allowUnsandboxedCommands,false)
      assert.ok(sandbox.filesystem.denyWrite.includes(join(cwd,'.git')))
    } else assert.deepEqual(shell,JSON.parse(answer).args)
    const data = JSON.parse(answer)
    assert.equal(actualModel,name === 'Claude' ? 'claude-resolved' : 'test-codex')
    assert.ok(!data.args.includes('--model'))
    assert.equal(data.prompt,prompt)
    assert.ok(data.cwd.endsWith(cwd.split('/').at(-1)))
    assert.ok(!data.args.includes(prompt))
    if (name === 'Claude') {
      assert.ok(data.args.includes('--restricted'))
      assert.ok(data.args.includes('acceptEdits'))
      assert.equal(data.args[data.args.indexOf('--tools')+1],'Read,Glob,Grep,Edit,Write')
      assert.ok(!data.args.includes('--allowedTools'))
    } else assert.ok(data.args.includes('workspace-write'))
  }
  const catalog = {Codex:[{id:'test-codex',efforts:['high']}],Claude:[{id:'sonnet',efforts:['medium','high']}]}
  const withSettings = (agent,model,effort) => runAgent({agent,prompt,cwd,env,catalog,requested:{model,effort}})
  for (const [agent,model] of [['Codex','test-codex'],['Claude','sonnet']]) {
    const {args} = JSON.parse((await withSettings(agent,model,'high')).answer)
    assert.equal(args[args.indexOf('--model')+1],model)
    assert.ok(args.includes(agent === 'Claude' ? 'high' : 'model_reasoning_effort="high"'))
    await assert.rejects(withSettings(agent,'--help','high'),/model/i)
    await assert.rejects(withSettings(agent,model,'invalid'),/effort/i)
  }
  await assert.rejects(run('Claude','fail'),/Please sign in/)
  const controller = new AbortController()
  const pending = run('Codex','wait',controller.signal)
  controller.abort()
  await assert.rejects(pending,/stopped/i)
})

test('Pi discovers configured providers and runs them using the system CLI only', async t => {
  const {rm} = await import('node:fs/promises')
  const cwd = await mkdtemp(join(tmpdir(),'maiar-pi-'))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  const env = {PATH:cwd + ':' + process.env.PATH,PI_CODING_AGENT_DIR:cwd}
  await writeFile(join(cwd,'pi'),`#!/usr/bin/env node
const args = process.argv.slice(2)
if (args.includes('--list-models')) {
  console.log('provider  model  context  max-out  thinking images')
  console.log('omlx    test/model    32K    4K   no   yes')
  console.log('other    test/model    32K    4K   no   yes')
  process.exit()
}
const content = JSON.stringify({args,dir:process.env.PI_CODING_AGENT_DIR})
console.log(JSON.stringify({type:'session',id:'11111111-1111-4111-8111-111111111111'}))
console.log(JSON.stringify({type:'message_end',message:{role:'assistant',content:[{type:'thinking',thinking:'ignored'},{type:'text',text:content}],model:args[args.indexOf('--model')+1],stopReason:'stop'}}))
`,{mode:0o700})
  const Local = await piModels(env)
  assert.deepEqual(Local.map(m => m.id),['omlx/test/model','other/test/model'])
  const run = (options = {}) => runAgent({agent:'Local',prompt:'hello',cwd,env,catalog:{Local},
    requested:{model:Local[0].id},...options})
  await assert.rejects(run({env:{PATH:cwd+'/missing'}}),/Cannot find pi/)
  await assert.rejects(run({requested:{model:'missing'}}),/Pi model/)
  const reply = await run()
  const {args,dir} = JSON.parse(reply.answer)
  assert.equal(dir,cwd)
  assert.equal(args[args.indexOf('--provider')+1],'omlx')
  assert.equal(reply.actualModel,'test/model')
  assert.ok(args.includes('read,grep,find,ls,edit,write'))
  for (const flag of ['--agent-dir','--api-key','--session-dir']) assert.ok(!args.includes(flag))
  const next = await run({explore:true,resume:reply.cliSession,history:'prior'})
  const read = JSON.parse(next.answer).args
  assert.equal(read[read.indexOf('--session')+1],reply.cliSession)
  assert.equal(read[read.indexOf('--tools')+1],'read,grep,find,ls')
  for (const flag of ['--offline','--no-mcp','--no-extensions','--no-approve']) assert.ok(read.includes(flag))
})

test('stopping kills stubborn process groups and settles even when an escaped child holds pipes', async () => {
  const { readFile, rm } = await import('node:fs/promises')
  const cwd = await mkdtemp(join(tmpdir(),'maiar-stop-'))
  const cli = join(cwd,'codex')
  await writeFile(cli,`#!/usr/bin/env node
const {spawn} = require('node:child_process')
const {writeFileSync} = require('node:fs')
process.on('SIGTERM', () => {})
const member = spawn(process.execPath,['-e',"process.on('SIGTERM',()=>{}); setInterval(()=>{},1000)"],{stdio:'ignore'})
const escaped = spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:true,stdio:['ignore',process.stdout,process.stderr]})
writeFileSync('pids', JSON.stringify([process.pid,member.pid,escaped.pid]))
setInterval(()=>{},1000)
`,{mode:0o700})
  const controller = new AbortController()
  const pending = runAgent({agent:'Codex',prompt:'wait',cwd,signal:controller.signal,env:{PATH:cwd + ':' + process.env.PATH}})
  let pids
  try {
    for (let i=0;i<100;i++) {
      try { pids = JSON.parse(await readFile(join(cwd,'pids'),'utf8')); break } catch { await new Promise(resolve => setTimeout(resolve,30)) }
    }
    assert.ok(pids)
    // Give the group member time to install its signal handler.
    await new Promise(resolve => setTimeout(resolve,200))
    const start = Date.now()
    controller.abort()
    await assert.rejects(pending,/Stopped/)
    assert.ok(Date.now() - start >= 2800 && Date.now() - start < 6000)
    for (const pid of pids.slice(0,2)) {
      let alive = true
      for (let i=0;i<100;i++) {
        if (!await running(pid)) { alive = false; break }
        await new Promise(resolve => setTimeout(resolve,30))
      }
      assert.equal(alive,false,'process ' + pid + ' survived')
    }
  } finally {
    controller.abort()
    for (const pid of pids ?? []) { try { process.kill(pid,'SIGKILL') } catch {} }
    await pending.catch(() => {})
    await rm(cwd,{recursive:true,force:true})
  }
})

test('login check aborts promptly', async () => {
  const { rm } = await import('node:fs/promises')
  const cwd = await mkdtemp(join(tmpdir(),'maiar-login-'))
  try {
    await writeFile(join(cwd,'codex'),'#!/usr/bin/env node\nsetInterval(()=>{},1000)\n',{mode:0o700})
    const controller = new AbortController()
    const pending = subscription('Codex',{PATH:cwd + ':' + process.env.PATH},controller.signal)
    controller.abort()
    await assert.rejects(pending,e => e.name === 'AbortError')
  } finally { await rm(cwd,{recursive:true,force:true}) }
})

test('SIGINT waits for agent shutdown and exits with code 130', async () => {
  const { spawn } = await import('node:child_process')
  const { readFile, rm } = await import('node:fs/promises')
  const { pathToFileURL } = await import('node:url')
  const cwd = await mkdtemp(join(tmpdir(),'maiar-signal-'))
  await writeFile(join(cwd,'codex'),`#!/usr/bin/env node
process.on('SIGTERM',()=>{})
require('node:fs').writeFileSync('pid',String(process.pid))
setInterval(()=>{},1000)
`,{mode:0o700})
  const moduleUrl = pathToFileURL(join(process.cwd(),'server/agents.mjs')).href
  const script = `import {runAgent,wireAgentShutdown} from ${JSON.stringify(moduleUrl)}
wireAgentShutdown()
runAgent({agent:'Codex',prompt:'wait',cwd:process.cwd()}).catch(()=>{})`
  const child = spawn(process.execPath,['--input-type=module','-e',script],{cwd,env:{...process.env,PATH:cwd + ':' + process.env.PATH},stdio:'ignore'})
  const exited = new Promise(resolve => child.once('exit',(code,signal) => resolve({code,signal})))
  let pid
  try {
    for (let i=0;i<100;i++) {
      try { pid = Number(await readFile(join(cwd,'pid'),'utf8')); break } catch { await new Promise(resolve => setTimeout(resolve,30)) }
    }
    assert.ok(pid)
    child.kill('SIGINT')
    assert.deepEqual(await exited,{code:130,signal:null})
    assert.throws(() => process.kill(pid,0),{code:'ESRCH'})
  } finally {
    child.kill('SIGKILL')
    if (pid) { try { process.kill(pid,'SIGKILL') } catch {} }
    await exited
    await rm(cwd,{recursive:true,force:true})
  }
})

test('stopping kills a group member after its leader exits', async () => {
  const { readFile, rm } = await import('node:fs/promises')
  const cwd = await mkdtemp(join(tmpdir(),'maiar-member-'))
  await writeFile(join(cwd,'codex'),`#!/usr/bin/env node
const {spawn} = require('node:child_process')
spawn(process.execPath,['-e',"process.on('SIGTERM',()=>{}); require('node:fs').writeFileSync('ready',String(process.pid)); setInterval(()=>{},1000)"],{stdio:'ignore'})
setInterval(()=>{},1000)
`,{mode:0o700})
  const controller = new AbortController()
  const pending = runAgent({agent:'Codex',prompt:'wait',cwd,signal:controller.signal,env:{PATH:cwd + ':' + process.env.PATH}})
  let pid
  try {
    for (let i=0;i<100;i++) {
      try { pid = Number(await readFile(join(cwd,'ready'),'utf8')); break } catch { await new Promise(resolve => setTimeout(resolve,30)) }
    }
    assert.ok(pid)
    controller.abort()
    await assert.rejects(pending,/Stopped/)
    let alive = true
    for (let i=0;i<100;i++) {
      if (!await running(pid)) { alive = false; break }
      await new Promise(resolve => setTimeout(resolve,30))
    }
    assert.equal(alive,false)
  } finally {
    controller.abort()
    if (pid) { try { process.kill(pid,'SIGKILL') } catch {} }
    await pending.catch(() => {})
    await rm(cwd,{recursive:true,force:true})
  }
})
