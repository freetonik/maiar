import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, realpath, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createLiveHandler } from '../server/live-server.mjs'
import { pageKeys } from '../server/page-keys.mjs'

async function fixture(t, options = {}) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(),'maiar-live-')))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  if (options.git !== false) execFileSync('git',['init','-q'],{cwd})
  const state = join(cwd,'working.txt')
  await writeFile(state,'before\n')
  const agents = {
    subscription: async () => {},
    runAgent: async ({ cwd: path }) => {
      assert.equal(path,cwd)
      await writeFile(state,'after\n')
      return { answer:'Edited' }
    },
    ...options.agents,
  }
  const host = '127.0.0.1:4173'
  const shown = [], keys = pageKeys({port:4173,show:link => shown.push(link),file:join(cwd,'.git','browsers')})
  keys.link()
  const code = shown[0].split('#open=')[1], key = keys.trade(code)
  const handler = createLiveHandler({cwd,port:4173,agents,assets:new Map(),keys})
  function start(path, body = {}, headers = {}) {
    const req = Readable.from([JSON.stringify({project:cwd,...body})])
    Object.assign(req,{ method:'POST',url:path,headers:{host,origin:'http://' + host,'content-type':'application/json','x-maiar-key':key,...headers} })
    const res = Object.assign(new EventEmitter(),{
      destroyed:false,
      setHeader() {},
      flushHeaders() { this.headersSent = true },
      writeHead(status) { this.status = status; return this },
      end(message) { this.body = message },
    })
    const done = handler(req,res).then(() => res)
    return { res,done }
  }
  const post = async (...args) => {
    const res = await start(...args).done
    assert.equal(res.status,200,res.body ?? res.status + ' from ' + args[0])
    return JSON.parse(res.body)
  }
  return { cwd,state,start,post,shown,code }
}

test('nothing works without a key, and each link gives out one', async t => {
  const { start,shown,code } = await fixture(t)
  const none = {'x-maiar-key':undefined}
  for (const path of ['/agent','/files','/stop','/source','/status','/diff','/output'])
    for (const key of [undefined,'','undefined',code]) assert.equal((await start(path,{prompt:'Edit'},{'x-maiar-key':key}).done).status,401,path)
  // A spent link opens nothing. Maiar then prints one new link, however often it is asked.
  for (const given of [code,undefined,'',7]) assert.equal((await start('/unlock',{code:given},none).done).status,401)
  assert.equal(shown.length,2)
  const next = shown[1].split('#open=')[1]
  assert.equal((await start('/unlock',{code:next},{...none,origin:'https://example.com'}).done).status,403)
  const { key } = JSON.parse((await start('/unlock',{code:next},none).done).body)
  assert.equal((await start('/files',{},{'x-maiar-key':key}).done).status,200)
  assert.equal((await start('/unlock',{},{'x-maiar-key':key}).done).status,200)
  assert.equal((await start('/unlock',{code:next},none).done).status,401)
  // A connected browser spends a link too.
  const last = shown[2].split('#open=')[1]
  assert.equal((await start('/unlock',{code:last},{'x-maiar-key':key}).done).status,200)
  assert.equal((await start('/unlock',{code:last},none).done).status,401)
})

test('a browser stays connected after a restart, and the saved file lets nobody in', async t => {
  const folder = await mkdtemp(join(tmpdir(),'maiar-keys-'))
  t.after(() => rm(folder,{recursive:true,force:true}))
  const file = join(folder,'new','browsers'), shown = []
  const first = pageKeys({port:1,file,show:link => shown.push(link)})
  first.link()
  const key = first.trade(shown[0].split('#open=')[1])
  const again = pageKeys({port:1,file,show() {}})
  assert.ok(again.has(key))
  const saved = (await readFile(file,'utf8')).trim()
  assert.ok(!saved.includes(key))
  assert.ok(!again.has(saved) && !again.has('') && !again.has(undefined))
})

test('live endpoints require the local origin, host, JSON post, project and prompt', async t => {
  const { start,post } = await fixture(t)
  for (const path of ['/agent','/files']) {
    assert.equal((await start(path,{prompt:'Edit'},{origin:'https://example.com'}).done).status,403)
    assert.equal((await start(path,{prompt:'Edit'},{host:'example.com'}).done).status,403)
    assert.equal((await start(path,{prompt:'Edit',project:'/different-project'}).done).status,409)
  }
  assert.equal((await start('/agent',{prompt:' '}).done).status,400)
  assert.equal((await start('/agent',{prompt:'Edit',node:''}).done).status,400)
  assert.deepEqual(await post('/files'),['working.txt'])
})

test('removed checkpoint, terminal, worktree and isolated endpoints are not served', async t => {
  const { start,state } = await fixture(t)
  for (const path of ['/checkpoint','/checkpoints','/compare','/terminal','/worktree-terminal','/worktree-preview','/worktree-apply','/isolated']) {
    assert.equal((await start(path,{agent:'Codex',prompt:'Edit'}).done).status,403,path)
  }
  assert.equal(await readFile(state,'utf8'),'before\n')
})

test('agent diffs start from the dirty checkout and leave the index alone', async t => {
  const { state,post,cwd } = await fixture(t)
  execFileSync('git',['add','working.txt'],{cwd})
  execFileSync('git',['-c','user.name=Test','-c','user.email=test@local','commit','--no-gpg-sign','-qm','Initial'],{cwd})
  await writeFile(state,'local work\n')
  const result = await post('/agent',{agent:'Codex',prompt:'Update working.txt'})
  assert.equal(await readFile(state,'utf8'),'after\n')
  assert.deepEqual(result.files.map(f => [f.path,f.status,f.before,f.after]),[['working.txt','Modified','local work\n','after\n']])
  assert.equal(execFileSync('git',['diff','--cached','--name-only'],{cwd,encoding:'utf8'}),'')
})

test('agents run at the same time and say when their changes may be mixed', async t => {
  const both = Promise.withResolvers(), calls = []
  const { start,post,cwd } = await fixture(t,{agents:{runAgent:async ({prompt}) => {
    calls.push(prompt)
    if (calls.length === 3) both.resolve()
    if (prompt !== 'look') await writeFile(join(cwd,prompt+'.txt'),prompt)
    if (calls.length <= 3) await both.promise
    return {answer:prompt}
  }}})
  const runs = ['one','two','look'].map(prompt => start('/agent',{agent:'Codex',prompt,node:prompt,explore:prompt === 'look'}).done)
  const [one,two,look] = (await Promise.all(runs)).map(res => JSON.parse(res.body))
  assert.deepEqual([one.answer,two.answer,look.answer],['one','two','look'])
  assert.ok(one.shared && two.shared)
  assert.deepEqual([look.shared,look.files],[undefined,[]])
  const alone = await post('/agent',{agent:'Codex',prompt:'later'})
  assert.equal(alone.shared,undefined)
  assert.deepEqual(alone.files.map(f => f.path),['later.txt'])
})

test('an Explore run alongside an edit does not blur whose changes they are', async t => {
  const looking = Promise.withResolvers(), edited = Promise.withResolvers()
  const { start,post } = await fixture(t,{agents:{runAgent:async ({cwd,explore}) => {
    if (explore) { looking.resolve(); await edited.promise; return {answer:'Looked'} }
    await writeFile(join(cwd,'working.txt'),'edited\n')
    return {answer:'Edited'}
  }}})
  const look = start('/agent',{agent:'Codex',prompt:'look',explore:true}).done
  await looking.promise
  const edit = await post('/agent',{agent:'Codex',prompt:'edit'})
  edited.resolve()
  assert.equal(edit.shared,undefined)
  assert.equal(edit.files.length,1)
  assert.deepEqual(JSON.parse((await look).body).files,[])
})

test('reading the checkout never touches the Git index', async t => {
  const { cwd,state,post } = await fixture(t)
  const git = (...args) => execFileSync('git',['-c','user.name=Test','-c','user.email=test@local',...args],{cwd})
  git('add','.')
  git('commit','--no-gpg-sign','-qm','Initial')
  const later = new Date(Date.now()+5000)
  await utimes(state,later,later)
  const before = await readFile(join(cwd,'.git/index'))
  await post('/diff')
  await post('/status')
  await post('/agent',{agent:'Codex',prompt:'look',explore:true})
  assert.ok(before.equals(await readFile(join(cwd,'.git/index'))))
})

test('failed agent still returns file diffs along with its error', async t => {
  const { post } = await fixture(t,{agents:{
    runAgent:async ({cwd}) => {
      await writeFile(join(cwd,'working.txt'),'edited before error\n')
      throw new Error('Agent failed')
    },
  }})
  const result = await post('/agent',{agent:'Codex',prompt:'Edit the file',node:'failed-node'})
  assert.equal(result.error,'Agent failed')
  assert.equal(result.files[0].before,'before\n')
  assert.equal(result.files[0].after,'edited before error\n')
})

test('a run still answers with a warning when its starting checkout cannot be read', async t => {
  const { post } = await fixture(t,{git:false})
  const result = await post('/agent',{agent:'Codex',prompt:'Edit the file'})
  assert.equal(result.answer,'Edited')
  assert.match(result.warning,/starting checkout/)
  assert.equal(result.files,undefined)
})

test('stop returns partial changes and leaves other agents running', async t => {
  const started = Promise.withResolvers(), other = Promise.withResolvers()
  const { start,post } = await fixture(t,{agents:{runAgent:async ({cwd,signal,prompt}) => {
    if (prompt === 'other') { await other.promise; assert.equal(signal.aborted,false); return {answer:'done'} }
    await writeFile(join(cwd,'working.txt'),'partial\n')
    started.resolve()
    await new Promise(resolve => signal.addEventListener('abort',resolve,{once:true}))
    throw new Error('aborted')
  }}})
  const first = start('/agent',{prompt:'first',node:'first'})
  const second = start('/agent',{prompt:'other',node:'other'})
  await started.promise
  await post('/stop',{node:'first'})
  const result = JSON.parse((await first.done).body)
  assert.equal(result.stopped,true)
  assert.equal(result.error,undefined)
  assert.equal(result.files[0].after,'partial\n')
  other.resolve()
  assert.equal(JSON.parse((await second.done).body).answer,'done')
  assert.deepEqual(await post('/stop',{node:'first'}),{})
})
