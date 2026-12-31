import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { createLiveHandler } from '../server/live-server.mjs'
import { slots } from '../src/activity.ts'

async function fixture(t,agents) {
  const cwd = await mkdtemp(join(tmpdir(),'maiar-stream-'))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  execFileSync('git',['init','-q'],{cwd})
  const server = createServer().listen(0,'127.0.0.1')
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }))
  await once(server,'listening')
  const {port} = server.address()
  const origin = 'http://127.0.0.1:'+port
  server.on('request',createLiveHandler({cwd,port,assets:new Map(),keys:{has:() => true},agents:{subscription:async () => {},...agents}}))
  const post = (body,path = '/agent') => fetch(origin+path,{
    method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({project:cwd,prompt:'fixture input',agent:'Codex',...body}),
  })
  return Object.assign(post,{cwd})
}

async function* lines(response) {
  for await (const line of createInterface({input:Readable.fromWeb(response.body)})) yield JSON.parse(line)
}

test('streamed headers and activity arrive during the run, with one result at the end', {timeout:8000},async t => {
  const started = Promise.withResolvers(), settle = Promise.withResolvers()
  const reply = {answer:'Done',actualModel:'test',cliSession:'11111111-1111-4111-8111-111111111111'}
  const activity = label => ({kind:'tool',label})
  const first = activity('Read a.ts'), middle = activity('Search “foo”'), latest = activity('Edit b.ts')
  const last = {kind:'text',label:'Done'}
  let firstReportedAt
  const post = await fixture(t,{runAgent:async ({onActivity}) => {
    if (onActivity) {
      firstReportedAt = performance.now()
      onActivity(first)
      started.resolve(onActivity)
      await settle.promise
    }
    return reply
  }})
  t.after(() => settle.resolve())
  const response = await post({stream:true})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('content-type'),'application/x-ndjson')
  const records = lines(response)
  assert.deepEqual((await records.next()).value,{activity:first})
  const report = await started.promise
  for (const update of [first,middle,middle,first,latest,latest]) report(update)
  assert.deepEqual((await records.next()).value,{activity:latest})
  report(last)
  settle.resolve()
  assert.deepEqual((await records.next()).value,{activity:last})
  assert.ok(performance.now()-firstReportedAt >= 370)
  const legacy = await post({stream:false})
  assert.equal(legacy.headers.get('content-type'),'application/json')
  const result = await legacy.text()
  assert.equal(result,JSON.stringify({...reply,files:[]}))
  assert.deepEqual((await records.next()).value,{result:JSON.parse(result)})
  assert.equal((await records.next()).done,true)
})

test('parallel streams start at once and keep stop and error behavior', {timeout:8000},async t => {
  const settle = Promise.withResolvers()
  const post = await fixture(t,{runAgent:async ({prompt,signal}) => {
    if (prompt === 'first') { await settle.promise; return {answer:'first'} }
    if (prompt === 'stop') await new Promise((resolve,reject) => signal.addEventListener('abort',() => reject(new Error('Stopped')),{once:true}))
    throw new Error('fixture error')
  }})
  t.after(() => settle.resolve())
  const [first,stop,next] = await Promise.all(['first','stop','next'].map(prompt => post({node:prompt,prompt,stream:true})))
  assert.equal(stop.headers.get('content-type'),'application/x-ndjson')
  assert.deepEqual(await Array.fromAsync(lines(next)),[{result:{error:'fixture error',files:[]}}])
  await post({node:'stop'},'/stop')
  assert.equal((await Array.fromAsync(lines(stop))).at(-1).result.stopped,true)
  settle.resolve()
  assert.deepEqual(await Array.fromAsync(lines(first)),[{result:{answer:'first',files:[]}}])
  const invalid = await post({stream:true,prompt:' '})
  assert.equal(invalid.status,400)
  assert.equal(await invalid.text(),'Empty prompt')
})

test('a tab starts five runs and hands freed slots to the next in line', async () => {
  const { take,release } = slots(2), signal = new AbortController().signal, order = []
  await take(signal)
  await take(signal)
  const quit = new AbortController()
  const gone = take(quit.signal), third = take(signal).then(() => order.push('third')), fourth = take(signal).then(() => order.push('fourth'))
  quit.abort()
  await assert.rejects(gone)
  assert.deepEqual(order,[])
  release()
  await third
  assert.deepEqual(order,['third'])
  release()
  await fourth
  release()
  release()
  await take(signal)
})

test('stopping just as an agent finishes keeps its answer and its changes', {timeout:8000},async t => {
  const post = await fixture(t,{runAgent:async () => {
    await writeFile(join(post.cwd,'a.txt'),'edited\n')
    await post({node:'n'},'/stop')
    return {answer:'Done'}
  }})
  const result = await (await post({node:'n'})).json()
  assert.equal(result.answer,'Done')
  assert.deepEqual(result.files.map(f => f.path),['a.txt'])
})

test('image validation preserves the per-endpoint context limit', {timeout:12000},async t => {
  const handled = []
  const post = await fixture(t,{runAgent:async ({images}) => {
    handled.push(images)
    return {answer:'with images'}
  }})
  const image = (data,type = 'image/png') => ({name:'image',type,data})
  const small = image('AA==')
  for (const [images,error] of [
    [null,/array/],
    [Array(9).fill(small),/at most 8/],
    [[{...small,name:''}],/must have a name/],
    [[image('AA==','image/svg+xml')],/PNG, JPEG, WebP, or GIF/],
    [[image('AB==')],/valid base64/],
    [[image('data:image/png;base64,AA==')],/valid base64/],
    [[image('AA=A')],/valid base64/],
    [[image(Buffer.alloc(10*1024*1024+1).toString('base64'))],/10 MB/],
    [Array(3).fill(image(Buffer.alloc(7*1024*1024).toString('base64'))),/20 MB/],
  ]) {
    const response = await post({images,stream:true})
    assert.equal(response.status,400)
    assert.match(await response.text(),error)
  }
  const large = image('A'.repeat(300000))
  assert.deepEqual(await Array.fromAsync(lines(await post({images:[large],stream:true}))),[{result:{answer:'with images',files:[]}}])
  assert.deepEqual(handled,[[large]])
  const context = {history:'x'.repeat(256000),images:[small]}
  for (const [body,path] of [[context,'/agent'],[{...context,images:undefined},'/agent'],[{images:[large]},'/files']]) {
    const response = await post(body,path)
    assert.equal(response.status,413)
    assert.equal(await response.text(),'Prompt and context exceed 256,000 characters.')
  }
})
