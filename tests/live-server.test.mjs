import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { setImmediate } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { createLiveHandler } from '../server/live-server.mjs'
import { capture, materialize } from '../server/checkpoints.mjs'

async function fixture(t, options = {}) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(),'maiar-live-')))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  execFileSync('git',['init','-q'],{cwd})
  const state = join(cwd,'working.txt')
  await writeFile(state,'before\n')
  const entries = []
  const capture = async (project, meta) => {
    assert.equal(project,cwd)
    if (meta.kind === 'agent') await options.beforeEnd?.()
    const text = await readFile(state,'utf8')
    if (meta.kind === 'manual' && entries[0]?.text === text) return entries[0]
    const entry = { ...meta,id:'checkpoint-' + entries.length,text }
    entries.unshift(entry)
    return entry
  }
  const checkpoints = {
    capture,
    history: async () => entries,
    checkoutStatus: async () => ({current:entries[0]?.id ?? null,dirty:entries[0]?.text !== await readFile(state,'utf8')}),
    compare: async (_,from,to) => [from,to],
    materialize: async () => join(cwd,'detached copy'),
    ...options.checkpoints,
  }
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
  const handler = createLiveHandler({cwd,port:4173,checkpoints,agents,open:options.open ?? (() => {}),assets:new Map()})
  function start(path, body = {}, headers = {}) {
    const req = Readable.from([JSON.stringify({project:cwd,...body})])
    Object.assign(req,{ method:'POST',url:path,headers:{host,origin:'http://' + host,'content-type':'application/json',...headers} })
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
  return { cwd,state,entries,start,post }
}

test('checkpoint endpoints use the existing origin and checkout checks', async t => {
  const { start,entries } = await fixture(t)
  for (const path of ['/checkpoint','/checkpoints','/compare','/terminal','/worktree-terminal','/worktree-preview','/worktree-apply','/agent']) {
    assert.equal((await start(path, {}, {origin:'https://example.com'}).done).status,403)
    assert.equal((await start(path, {project:'/different-project'}).done).status,409)
  }
  assert.deepEqual(entries,[])
})

test('live agent checkpoints preserve the starting dirty files, direct edit and diff', async t => {
  const { post,entries,state } = await fixture(t)
  assert.deepEqual(await post('/checkpoints'),{checkpoints:[],current:null,dirty:true})
  const initial = await post('/checkpoint')
  assert.equal(initial.current,entries[0].id)
  assert.equal(initial.dirty,false)
  await writeFile(state,'manual edit\n')
  const result = await post('/agent',{agent:'Codex',prompt:'Update working.txt',node:'canvas-node'})
  assert.equal(result.answer,'Edited')
  assert.equal(await readFile(state,'utf8'),'after\n')
  assert.equal(entries.length,3)
  assert.equal(entries[0].node,'canvas-node')
  assert.equal(entries[0].agent,'Codex')
  assert.equal(entries[0].before,entries[1].id)
  assert.equal(entries[1].text,'manual edit\n')
  assert.equal(result.before, entries[1].id)
  assert.equal(result.after, entries[0].id)
  assert.equal(result.files[0].before,'manual edit\n')
  assert.equal(result.files[0].after,'after\n')
  assert.deepEqual(await post('/compare',{from:result.before,to:result.after}),[result.before,result.after])
})

test('stopped runs save their edit before a queued checkpoint starts', async t => {
  const started = Promise.withResolvers()
  const ending = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const { start,post,entries } = await fixture(t,{
    beforeEnd:async () => { ending.resolve(); await finish.promise },
    agents:{runAgent:async ({cwd,signal}) => {
      await writeFile(join(cwd,'working.txt'),'partly edited\n')
      const aborted = new Promise((_,reject) => signal.addEventListener('abort',() => reject(new Error('Stopped')),{once:true}))
      started.resolve()
      return aborted
    }},
  })
  const run = start('/agent',{agent:'Claude',prompt:'Update the file',node:'stopped-node'})
  await started.promise
  assert.equal((await post('/checkpoints')).dirty,true)
  const checkpoint = post('/checkpoint')
  run.res.destroyed = true
  run.res.emit('close')
  await ending.promise
  const afterStop = start('/checkpoints',{settle:'stopped-node'})
  await setImmediate()
  const statusWhileEnding = afterStop.res.status
  finish.resolve()
  await run.done
  await checkpoint
  assert.equal(statusWhileEnding,undefined)
  assert.equal(entries.length,2)
  assert.equal(entries[0].node,'stopped-node')
  assert.equal(entries[0].text,'partly edited\n')
  const settled = JSON.parse((await afterStop.done).body)
  assert.equal(settled.current,entries[0].id)
  assert.equal(settled.checkpoints[0].before,entries[1].id)
  assert.equal(settled.dirty,false)
})

test('checkpoint failure is visible while direct editing and file diffs still work', async t => {
  const unavailable = () => { throw new Error('Git unavailable') }
  const { post,start } = await fixture(t,{
    checkpoints:{capture:unavailable,checkoutStatus:unavailable},
  })
  assert.equal((await start('/checkpoints').done).status,400)
  assert.equal((await start('/checkpoint').done).status,400)
  const result = await post('/agent',{agent:'Codex',prompt:'Edit the file'})
  assert.equal(result.files[0].after,'after\n')
  assert.match(result.warning,/starting checkpoint.*Git unavailable/)
  assert.match(result.warning,/ending checkpoint.*Git unavailable/)
})

test('failed agent edits get an ending checkpoint with the exact starting checkpoint', async t => {
  const { post,entries } = await fixture(t,{agents:{
    runAgent:async ({cwd}) => {
      await writeFile(join(cwd,'working.txt'),'edited before error\n')
      throw new Error('Agent failed')
    },
  }})
  const result = await post('/agent',{agent:'Codex',prompt:'Edit the file',node:'failed-node'})
  assert.equal(result.error,'Agent failed')
  assert.equal(result.files[0].after,'edited before error\n')
  assert.equal(result.after,entries[0].id)
  assert.equal(result.before,entries[0].before)
  assert.equal(entries[0].node,'failed-node')
})

test('checkpoint status reads the same history revision used for the dirty check', async t => {
  const initial = {id:'initial'}
  const after = {id:'after'}
  const { post } = await fixture(t,{checkpoints:{
    checkoutStatus:async () => ({current:initial.id,dirty:true}),
    history:async (_,tip) => tip === initial.id ? [initial] : [after,initial],
  }})
  const state = await post('/checkpoints')
  assert.equal(state.current,initial.id)
  assert.deepEqual(state.checkpoints,[initial])
})

test('Terminal uses the historical path returned by storage and reports a launch failure', async t => {
  const calls = []
  const { cwd,post,start } = await fixture(t,{
    checkpoints:{materialize:async (project,id) => {
      if (id !== 'saved-id') throw new Error('Unknown Maiar checkpoint.')
      return join(project,'detached copy')
    }},
    open:async path => { calls.push(path); if (calls.length > 1) throw new Error('Launch failed') },
  })
  const path = join(cwd,'detached copy')
  assert.equal((await start('/terminal',{id:'/etc',path:'/etc'}).done).status,400)
  assert.deepEqual(calls,[])
  assert.deepEqual(await post('/terminal',{id:'saved-id',path:'/etc'}),{path})
  const fallback = await post('/terminal',{id:'saved-id'})
  assert.equal(fallback.path,path)
  assert.match(fallback.warning,/Could not open Terminal/)
  assert.deepEqual(calls,[path,path])
})

test('opening a run uses its original registered worktree', async t => {
  const calls = []
  const {cwd,post,start} = await fixture(t,{open:async path => { calls.push(path) }})
  const path = await materialize(cwd,(await capture(cwd,{kind:'manual'})).id)
  t.after(() => rm(path,{recursive:true,force:true}))
  const foreign = await fixture(t)
  const other = await materialize(foreign.cwd,(await capture(foreign.cwd,{kind:'manual'})).id)
  t.after(() => rm(other,{recursive:true,force:true}))
  assert.equal((await start('/worktree-terminal',{path:cwd}).done).status,400)
  assert.equal((await start('/worktree-terminal',{path:other}).done).status,400)
  assert.deepEqual(await post('/worktree-terminal',{path}),{path})
  assert.deepEqual(calls,[path])
})

test('worktree apply previews the full patch and rechecks before writing unstaged edits', async t => {
  const image = Buffer.from([0,255,1])
  const {cwd,state,start,post} = await fixture(t,{agents:{
    runAgent:async ({cwd:path}) => {
      await writeFile(join(path,'working.txt'),'from worktree\n')
      await writeFile(join(path,'asset.bin'),image)
      return {answer:'Implemented result'}
    },
  }})
  const file = join(cwd,'staged.txt')
  await writeFile(file,'before\n')
  execFileSync('git',['add','staged.txt','working.txt'],{cwd})
  execFileSync('git',['-c','user.name=Test','-c','user.email=test@local','commit','--no-gpg-sign','-qm','Initial'],{cwd})
  const head = await readFile(join(cwd,'.git','HEAD'),'utf8')
  const {id:base} = await capture(cwd,{kind:'manual'})
  const node = randomUUID()
  const run = await post('/isolated',{node,base,inputs:[],agent:'Codex',prompt:'Update worktree'})
  assert.ok(run.revision,run.error)
  t.after(() => rm(run.path,{recursive:true,force:true}))
  await writeFile(file,'staged change\n')
  execFileSync('git',['add','staged.txt'],{cwd})
  const index = await readFile(join(cwd,'.git','index'))

  const preview = await post('/worktree-preview',{node})
  assert.equal(preview.base,base)
  assert.equal(preview.revision,run.revision)
  assert.match(preview.patch,/GIT binary patch/)
  assert.match(preview.patch,/-before\n\+from worktree/)
  assert.equal(preview.conflict,undefined)
  assert.equal(await readFile(state,'utf8'),'before\n')
  assert.equal((await start('/worktree-apply',{node}).done).status,400)
  await writeFile(state,'local edit after preview\n')
  const conflict = await post('/worktree-apply',{node,confirmation:preview.confirmation})
  assert.match(conflict.conflict,/working\.txt/)
  assert.match((await post('/worktree-preview',{node})).conflict,/working\.txt/)
  assert.equal(await readFile(state,'utf8'),'local edit after preview\n')
  await assert.rejects(readFile(join(cwd,'asset.bin')),{code:'ENOENT'})

  await writeFile(state,'before\n')
  assert.equal((await start('/worktree-apply',{node,confirmation:'0'.repeat(64)}).done).status,400)
  assert.deepEqual(await post('/worktree-apply',{node,confirmation:preview.confirmation}),{applied:true})
  assert.equal(await readFile(state,'utf8'),'from worktree\n')
  assert.deepEqual(await readFile(join(cwd,'asset.bin')),image)
  assert.deepEqual(await readFile(join(cwd,'.git','index')),index)
  assert.equal(await readFile(join(cwd,'.git','HEAD'),'utf8'),head)
})
