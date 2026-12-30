import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { runAgent } from '../server/agents.mjs'

const session = '11111111-1111-4111-8111-111111111111'
const images = [
  {name:'../../outside.png',type:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXZsAAAAASUVORK5CYII='},
  {name:'--help.gif',type:'image/gif',data:'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'},
]

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(),'maiar-input-')))
  t.after(() => rm(root,{recursive:true,force:true}))
  const cwd = join(root,'checkout')
  const log = join(root,'requests')
  await mkdir(cwd)
  const script = String.raw`#!/usr/bin/env node
const {appendFileSync,readFileSync,statSync} = require('node:fs')
const {basename,dirname} = require('node:path')
const cli = basename(process.argv[1])
const args = process.argv.slice(2)
const input = readFileSync(0,'utf8')
const emit = event => console.log(JSON.stringify(event))
const item = (event,type,fields) => emit({type:'item.'+event,item:{id:'item',type,...fields}})
const path = process.cwd()+'/src/foo.ts'
const has = flag => args.includes(flag)
let prompt = input, encoded = [], paths = [], resumed = false
if (cli === 'codex') {
  paths = args.flatMap((arg,i) => arg === '--image' ? [args[i+1]] : [])
  resumed = has('resume')
} else if (cli === 'claude') {
  resumed = has('--resume')
  if (has('--input-format')) {
    const request = JSON.parse(input)
    if (request.type !== 'user' || request.message.role !== 'user' || request.parent_tool_use_id !== null) process.exit(2)
    const [text,...blocks] = request.message.content
    prompt = text.text
    encoded = blocks.map(({type,source}) => [type,source.type,source.media_type,source.data])
  }
} else if (cli === 'pi') {
  resumed = has('--session')
  paths = args.filter(arg => arg.startsWith('@')).map(arg => arg.slice(1))
} else {
  prompt = JSON.parse(input).message.content
}
const files = paths.map(path => ({
  path, data:readFileSync(path,'base64'), mode:statSync(path).mode & 0o777, dirMode:statSync(dirname(path)).mode & 0o777,
}))
appendFileSync(process.env.MAIAR_FIXTURE_LOG,JSON.stringify({cli,prompt,resumed,args,files,encoded})+'\n')
if (resumed && prompt === 'missing') {
  console.error({codex:'no rollout found for thread',claude:'No conversation found with session ID',pi:'No session found matching'}[cli])
  process.exit(1)
}
if (prompt === 'fail') { console.error('fixture failed'); process.exit(1) }
console.log('')
if (prompt === 'wait') {
  item('started','command_execution',{command:'cat '+paths[0]})
  setInterval(()=>{},1000)
} else if (cli === 'codex') {
  emit({type:'thread.started',thread_id:'${session}'})
  item('started','command_execution',{command:"/bin/bash -lc 'sed -n 1,20p "+path+"'"})
  item('completed','command_execution',{command:"/bin/bash -lc 'npm test'"})
  item('completed','file_change',{changes:[{path,kind:'update'}]})
  item('started','mcp_tool_call',{server:'local',tool:'check'})
  item('completed','web_search',{query:'usePan'})
  item('started','todo_list',{items:[{text:'Review',completed:false}]})
  item('completed','reasoning',{text:'internal notes'})
  item('completed','unknown',{text:'ignore me'})
  item('completed','agent_message',{text:'Done\n  with checks'})
} else if (cli === 'claude') {
  emit({type:'assistant',message:{model:'claude-test',content:[
    {type:'thinking',thinking:'internal notes'},
    {type:'tool_use',name:'Read',input:{file_path:path}},
    {type:'tool_use',name:'Grep',input:{pattern:'usePan'}},
    {type:'tool_use',name:'Edit',input:{file_path:path}},
    {type:'tool_use',name:'Bash',input:{command:"/bin/bash -lc 'npm test'"}},
    {type:'text',text:'Done\n  with checks '+'.'.repeat(140)},
  ]}})
  emit({type:'result',session_id:'${session}',result:'Done\n  with checks'})
} else if (cli === 'pi') {
  const text = text => ({role:'assistant',model:'test',content:[{type:'text',text}]})
  const partial = text('Working\n on it')
  emit({type:'session',id:'${session}'})
  emit({type:'message_update',message:partial,assistantMessageEvent:{type:'thinking_start'}})
  emit({type:'message_update',message:partial,assistantMessageEvent:{type:'text_delta',delta:' on it',contentIndex:0,partial}})
  emit({type:'tool_execution_start',toolName:'read',args:{path}})
  emit({type:'tool_execution_update',toolName:'read',args:{path}})
  emit({type:'message_end',message:text('Done\n  with checks')})
} else {
  const step = step_update => emit({event:'step_update',step_update})
  step({step_type:'user_input'})
  step({step_type:'tool',tool_name:'run_command',tool_info:{name:'run_command',parameters:{CommandLine:'npm test'}}})
  step({step_type:'agent_response',step_index:3,state:'ACTIVE',text_delta:'Done\n '})
  step({step_type:'agent_response',step_index:3,state:'DONE',text_delta:' with checks'})
  step({step_type:'checkpoint'})
  emit({event:'result',result:{conversation_id:'${session}',status:'SUCCESS',response:'Done\n  with checks'}})
}
`
  for (const cli of ['codex','claude','pi','agy']) await writeFile(join(root,cli),script,{mode:0o700})
  const env = {PATH:root+':'+process.env.PATH,MAIAR_FIXTURE_LOG:log}
  const catalog = {Local:[{id:'test/test',efforts:[]}]}
  const run = (agent,options) => runAgent({agent,cwd,env,catalog,prompt:'fixture input',...options})
  const requests = async () => (await readFile(log,'utf8')).trim().split('\n').map(line => JSON.parse(line))
  return {run,requests,cwd}
}

test('CLI activity uses the provider event shapes and yields safe single-line labels',async t => {
  const {run} = await fixture(t)
  const tool = label => ({kind:'tool',label})
  const text = label => ({kind:'text',label})
  const think = {kind:'thinking',label:'Thinking…'}
  const read = tool('Read src/foo.ts'), edit = tool('Edit src/foo.ts'), command = tool('Run npm test')
  const search = tool('Search “usePan”'), done = text('Done with checks')
  const expected = {
    Codex:[read,command,edit,tool('Use local/check'),search,tool('Update plan'),think,done],
    Claude:[think,read,search,edit,command,text('Done with checks '+'.'.repeat(123))],
    Local:[think,text('Working on it'),read,done],
    Antigravity:[command,text('Done'),done],
  }
  for (const [agent,events] of Object.entries(expected)) {
    const seen = []
    const result = await run(agent,{onActivity:activity => { seen.push(activity); throw new Error('Bad activity consumer') }})
    assert.deepEqual(seen,events,agent)
    assert.equal(result.answer,'Done\n  with checks')
    assert.equal(result.cliSession,session)
  }
})

test('image arguments and image blocks survive continuation and fallback replay',async t => {
  const {run,requests,cwd} = await fixture(t)
  const history = 'earlier response'
  for (const agent of ['Codex','Claude','Local']) {
    await run(agent,{images,explore:true,resume:session,history,prompt:'next'})
    await run(agent,{images,explore:true,resume:session,history,prompt:'missing'})
  }
  const all = await requests()
  for (const cli of ['codex','claude','pi']) {
    const [next,missing,replay] = all.filter(request => request.cli === cli)
    assert.equal(next.prompt,'next')
    assert.equal(next.resumed,true)
    assert.equal(missing.prompt,'missing')
    assert.equal(replay.resumed,false)
    assert.match(replay.prompt,/earlier response[\s\S]*missing$/)
    for (const {args,files,encoded,resumed} of [next,missing,replay]) {
      if (cli === 'claude') {
        assert.ok(args.includes('dontAsk'))
        assert.equal(args[args.indexOf('--tools')+1],'Read,Glob,Grep')
        assert.deepEqual(encoded,images.map(({type,data}) => ['image','base64',type,data]))
        continue
      }
      assert.deepEqual(files.map(f => f.data),images.map(i => i.data))
      for (const [i,file] of files.entries()) {
        assert.match(relative(cwd,file.path),/^\.\.\//)
        assert.equal(file.path.split('/').at(-1),['image-1.png','image-2.gif'][i])
        assert.equal(file.dirMode,0o700)
        assert.equal(file.mode,0o600)
        await assert.rejects(stat(dirname(file.path)),{code:'ENOENT'})
      }
      const delimiter = args.indexOf('--')
      if (cli === 'codex') {
        assert.equal(args[args.indexOf('--sandbox')+1],'read-only')
        assert.deepEqual(args.slice(delimiter+1),resumed ? [session,'-'] : ['-'])
        if (resumed) assert.ok(args.indexOf('resume') < args.indexOf('--image'))
      } else {
        assert.deepEqual(args.slice(delimiter+1),files.map(f => '@'+f.path))
        assert.equal(args[args.indexOf('--tools')+1],'read,grep,find,ls')
        if (resumed) assert.equal(args[args.indexOf('--session')+1],session)
      }
    }
    assert.deepEqual(missing.files,replay.files)
  }
  await assert.rejects(run('Antigravity',{images}),{
    message:'Antigravity cannot read images here. Remove the image or pick another agent.',
  })
  assert.equal((await requests()).length,9)
})

test('image files are removed when a fixture fails or is stopped', {timeout:8000},async t => {
  const {run,requests} = await fixture(t)
  await assert.rejects(run('Codex',{images,prompt:'fail'}),/fixture failed/)
  const ready = Promise.withResolvers()
  const abort = new AbortController()
  t.after(() => abort.abort())
  const stopped = assert.rejects(run('Codex',{images,prompt:'wait',signal:abort.signal,onActivity:ready.resolve}),/Stopped/)
  assert.match((await ready.promise).label,/Read .*image-1\.png/)
  const [failed,waiting] = await requests()
  await assert.rejects(stat(dirname(failed.files[0].path)),{code:'ENOENT'})
  assert.equal((await stat(dirname(waiting.files[0].path))).mode & 0o777,0o700)
  abort.abort()
  await stopped
  await assert.rejects(stat(dirname(waiting.files[0].path)),{code:'ENOENT'})
})
