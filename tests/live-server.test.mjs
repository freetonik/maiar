import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { createLiveHandler } from '../server/live-server.mjs'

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
  const handler = createLiveHandler({cwd,port:4173,agents,assets:new Map()})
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
  return { cwd,state,start,post }
}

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

test('a run stopped mid-way holds the queue until its agent settles, then the next run starts', async t => {
  const started = Promise.withResolvers()
  const settle = Promise.withResolvers()
  const events = []
  const { start } = await fixture(t,{agents:{runAgent:async ({cwd,signal,prompt}) => {
    if (prompt === 'next') {
      events.push('next')
      return {answer:'Next'}
    }
    await writeFile(join(cwd,'working.txt'),'partly edited\n')
    started.resolve()
    await new Promise(resolve => signal.addEventListener('abort',resolve,{once:true}))
    await settle.promise
    events.push('settled')
    throw new Error('Stopped')
  }}})
  const stopped = start('/agent',{agent:'Claude',prompt:'Update the file'})
  await started.promise
  stopped.res.destroyed = true
  stopped.res.emit('close')
  const next = start('/agent',{agent:'Codex',prompt:'next'})
  await sleep(100)
  assert.deepEqual(events,[])
  assert.equal(next.res.status,undefined)
  settle.resolve()
  await stopped.done
  const res = await next.done
  assert.equal(res.status,200)
  assert.equal(JSON.parse(res.body).answer,'Next')
  assert.deepEqual(events,['settled','next'])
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

test('stop returns partial changes, cancels queued work, and leaves the queue waiting', async t => {
  const started = Promise.withResolvers(), aborted = Promise.withResolvers(), settle = Promise.withResolvers()
  const calls = []
  const { start,post } = await fixture(t,{agents:{runAgent:async ({cwd,signal,prompt}) => {
    calls.push(prompt)
    if (prompt === 'first') {
      await writeFile(join(cwd,'working.txt'),'partial\n')
      started.resolve()
      await new Promise(resolve => signal.addEventListener('abort',resolve,{once:true}))
      aborted.resolve()
      await settle.promise
      throw new Error('aborted')
    }
    return {answer:'done'}
  }}})
  const first = start('/agent',{prompt:'first',node:'first'})
  await started.promise
  const queued = start('/agent',{prompt:'queued',node:'queued'})
  await sleep(10)
  await post('/stop',{node:'queued'})
  assert.deepEqual(JSON.parse((await queued.done).body),{stopped:true})
  await post('/stop',{node:'first'})
  await aborted.promise
  const next = start('/agent',{prompt:'next',node:'next'})
  await sleep(10)
  assert.deepEqual(calls,['first'])
  settle.resolve()
  const result = JSON.parse((await first.done).body)
  assert.equal(result.stopped,true)
  assert.equal(result.error,undefined)
  assert.equal(result.files[0].after,'partial\n')
  await next.done
  assert.deepEqual(calls,['first','next'])
  assert.deepEqual(await post('/stop',{node:'first'}),{})
})
