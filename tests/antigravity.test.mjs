import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runAgent, subscription } from '../server/agents.mjs'
import { antigravityModels } from '../server/antigravity.mjs'

const session = '11111111-1111-4111-8111-111111111111'

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(),'maiar-agy-'))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  await writeFile(join(cwd,'agy'),`#!/usr/bin/env node
const args = process.argv.slice(2)
if (args[0] === 'models') {
  if (process.env.SIGNED_OUT) process.exit(1)
  console.log('test-high    Test (High)')
  process.exit()
}
const {event,message} = JSON.parse(require('node:fs').readFileSync(0,'utf8'))
const prompt = message.content
const emit = obj => console.log(JSON.stringify(obj))
emit({event:'init',init:{model:'test-high'}})
if (prompt === 'started') emit({event:'step_update',step_update:{step_type:'user_input'}})
if (prompt === 'login' || args.includes('--resume') && ['missing','started'].includes(prompt)) {
  emit({event:'result',result:{status:'ERROR',num_turns:0,error:prompt === 'login' ? 'authentication failed or timed out' : 'Conversation not found'}})
  process.exitCode = 1
} else {
  emit({event:'result',result:{status:'SUCCESS',conversation_id:'${session}',response:JSON.stringify({event,args,prompt})}})
}
`,{mode:0o755})
  const env = {PATH:cwd+':'+process.env.PATH}
  const agent = 'Antigravity'
  const catalog = {Antigravity:await antigravityModels(env)}
  return {agent,cwd,env,catalog}
}

test('Antigravity uses the installed model catalog and sends one literal user turn',async t => {
  const options = await fixture(t)
  await subscription(options.agent,options.env)
  assert.deepEqual(options.catalog.Antigravity,[{id:'test-high',name:'Test (High)',efforts:[]}])
  assert.deepEqual(await antigravityModels({...options.env,SIGNED_OUT:'1'}),[])
  const prompt = '/model\n"quoted"\nsecond line'
  const reply = await runAgent({...options,prompt,explore:true,requested:{model:'test-high'}})
  assert.equal(reply.cliSession,session)
  assert.equal(reply.actualModel,'test-high')
  const turn = JSON.parse(reply.answer)
  assert.equal(turn.event,'user')
  assert.equal(turn.prompt,prompt)
  assert.deepEqual(turn.args.slice(0,8),['--no-server','--input-format','stream-json','--output-format','stream-json','--disable-slash-commands','--mode','plan'])
  assert.deepEqual(JSON.parse(turn.args[turn.args.indexOf('--settings')+1]).permissions.deny,
    ['write_file(*)','command(*)','mcp(*)','execute_url(*)','download_url(*)'])
  assert.deepEqual(turn.args.slice(-2),['--model','test-high'])
  await assert.rejects(runAgent({...options,prompt,requested:{model:'unknown'}}),/Unavailable model/)
  await assert.rejects(runAgent({...options,prompt:'login'}),/agy login/)
})

test('Antigravity resumes in Edit and only replays history for a missing unstarted session',async t => {
  const options = {...await fixture(t),resume:session,history:'prior turn'}
  const run = async prompt => JSON.parse((await runAgent({...options,prompt})).answer)
  const turn = await run('continue')
  assert.equal(turn.prompt,'continue')
  assert.deepEqual(turn.args.slice(-4),['--mode','accept-edits','--resume',session])
  assert.ok(!turn.args.includes('--dangerously-skip-permissions'))
  const fresh = await run('missing')
  assert.match(fresh.prompt,/prior turn[\s\S]+missing$/)
  assert.ok(!fresh.args.includes('--resume'))
  await assert.rejects(run('started'),/Conversation not found/)
})
