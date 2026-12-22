import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runAgent, allowed, subscription } from '../server/agents.mjs'
import { localProvider } from '../server/local-provider.mjs'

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
  if (prompt === 'fail') { console.error('Please sign in'); process.exitCode = 1 }
  else if (prompt === 'wait') setTimeout(()=>{},10000)
  else {
    const result = JSON.stringify({args:process.argv.slice(2),prompt,cwd:process.cwd(),
      localKeyPresent:!!process.env.MAIAR_LOCAL_API_KEY,openaiKeyPresent:!!process.env.OPENAI_API_KEY})
    if (process.argv[2] === 'exec') {
      console.error('model:       test-codex')
      console.error('x'.repeat(2500))
      console.log(result)
    } else {
      console.log(JSON.stringify({type:'assistant',message:{model:'claude-resolved'}}))
      console.log(JSON.stringify({type:'result',result}))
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
    const {answer,actualModel} = await run(name)
    const data = JSON.parse(answer)
    assert.equal(actualModel,name === 'Claude' ? 'claude-resolved' : 'test-codex')
    assert.ok(!data.args.includes('--model'))
    assert.equal(data.prompt,prompt)
    assert.ok(data.cwd.endsWith(cwd.split('/').at(-1)))
    assert.ok(!data.args.includes(prompt))
    if (name === 'Claude') {
      assert.ok(data.args.includes('--restricted'))
      assert.ok(data.args.includes('acceptEdits'))
      assert.match(data.args[data.args.indexOf('--tools')+1],/Edit,Write/)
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
  const localEnv = {...env,MAIAR_LOCAL_BASE_URL:'http://127.0.0.1:8000/v1/',
    MAIAR_LOCAL_MODEL:'local-test',MAIAR_LOCAL_API_KEY:'synthetic',OPENAI_API_KEY:'synthetic-cloud'}
  await subscription('Local',localEnv)
  const local = JSON.parse((await runAgent({agent:'Local',prompt,cwd,env:localEnv,catalog:{Local:[{id:'local-test',efforts:[]}]}})).answer)
  assert.ok(local.args.includes('model_providers.maiar_local.base_url="http://127.0.0.1:8000/v1"'))
  assert.ok(local.args.includes('model_providers.maiar_local.wire_api="responses"'))
  assert.ok(local.args.includes('model_providers.maiar_local.env_key="MAIAR_LOCAL_API_KEY"'))
  assert.equal(local.args[local.args.indexOf('--model')+1],'local-test')
  assert.equal(local.localKeyPresent,true)
  assert.equal(local.openaiKeyPresent,false)
  const cloud = JSON.parse((await runAgent({agent:'Claude',prompt,cwd,env:localEnv})).answer)
  assert.equal(cloud.localKeyPresent,false)
  await assert.rejects(run('Claude','fail'),/Please sign in/)
  const controller = new AbortController()
  const pending = run('Codex','wait',controller.signal)
  controller.abort()
  await assert.rejects(pending,/stopped/i)
})

test('local endpoint configuration requires a model and a credential-free loopback URL', () => {
  assert.equal(localProvider({}),undefined)
  assert.throws(() => localProvider({MAIAR_LOCAL_BASE_URL:'http://127.0.0.1:8000/v1'}),/MAIAR_LOCAL_MODEL/)
  for (const base of ['https://example.com/v1','http://key@127.0.0.1/v1','http://localhost/v1?key=x']) {
    assert.throws(() => localProvider({MAIAR_LOCAL_BASE_URL:base,MAIAR_LOCAL_MODEL:'model'}),/loopback/)
  }
})
