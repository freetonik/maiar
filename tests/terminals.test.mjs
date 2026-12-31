import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'
import WebSocket from 'ws'
import { createTerminals } from '../server/terminals.mjs'

const cwd = realpathSync(tmpdir())

async function serve(t, open) {
  const server = createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const { port } = server.address()
  const terminals = createTerminals({ cwd, port, open, keys:{ has:key => key === 'good' } })
  server.on('upgrade',terminals.upgrade)
  const pages = []
  t.after(() => { terminals.stop(); for (const p of pages) p.terminate(); server.close() })
  const url = (project = cwd,key = 'good') => `ws://127.0.0.1:${port}/terminals?project=${encodeURIComponent(project)}&key=${key}`
  async function page() {
    const socket = new WebSocket(url(),{ origin:`http://127.0.0.1:${port}` })
    pages.push(socket)
    const got = []
    socket.on('message',data => got.push(JSON.parse(data)))
    await once(socket,'open')
    return { got, socket, send:message => socket.send(JSON.stringify(message)), text:() => got.map(m => m.data ?? '').join('') }
  }
  return { url, port, page }
}
async function until(check, what) {
  const end = Date.now()+5000
  while (!check()) {
    if (Date.now() > end) assert.fail('Timed out: ' + what)
    await new Promise(done => setTimeout(done,10))
  }
}
function fake() {
  const pty = { shell:'zsh', process:'zsh', written:[], sizes:[], paused:0, killed:false,
    onData(f) { pty.data = f }, onExit(f) { pty.exit = f }, write:d => pty.written.push(d), resize:(c,r) => pty.sizes.push([c,r]),
    pause() { pty.paused++ }, resume() {}, kill() { pty.killed = true } }
  return pty
}

test('only this Maiar page can reach a shell', async t => {
  let opened = 0
  const { url, port } = await serve(t,async () => { opened++; return fake() })
  const good = `http://127.0.0.1:${port}`
  for (const [address,options] of [[url(),{ origin:'https://example.com' }],[url(),{}],[url(),{ origin:good, headers:{ host:'example.com' } }],
    [url('/other'),{ origin:good }],[url(cwd,''),{ origin:good }],[url(cwd,'bad'),{ origin:good }],[url().split('&')[0],{ origin:good }],[url().replace('/terminals','/else'),{ origin:good }]]) {
    const socket = new WebSocket(address,options)
    const [error] = await once(socket,'error')
    assert.match(error.message,/403/)
  }
  assert.equal(opened,0)
})

test('a shell outlives its window, and only an open window gets its output', async t => {
  const pty = fake()
  const { page } = await serve(t,async () => pty)
  const one = await page(), other = await page()
  one.send({ type:'open', id:'a', cols:80, rows:10 })
  await until(() => pty.data,'start')
  one.send({ type:'input', id:'a', data:'ls\r' })
  await until(() => pty.written.length,'input')
  assert.deepEqual(pty.written,['ls\r'])
  pty.process = 'node'
  pty.data('\x1b[32mhello\x1b[0m\r\n')
  await until(() => one.text().includes('hello'),'output')
  await until(() => other.got.some(m => m.preview?.text === 'hello'),'preview')
  assert.equal(other.got.at(-1).preview.job,'node')
  assert.equal(other.text(),'')

  one.socket.close()
  await once(one.socket,'close')
  pty.data('later\r\n')
  assert.equal(pty.killed,false)
  const again = await page()
  again.send({ type:'open', id:'a', cols:80, rows:10 })
  await until(() => again.text().includes('later'),'the screen after reopening')
  assert.ok(again.text().includes('hello'))
  pty.exit({ exitCode:0 })
  await until(() => again.got.some(m => m.exit === 0),'exit')
  await until(() => other.got.at(-1).preview?.alive === false,'ended preview')
  again.send({ type:'kill', id:'a' })
})

test('a page that falls behind skips to the current screen and never holds up the process', async t => {
  const pty = fake()
  const { page } = await serve(t,async () => pty)
  const slow = await page()
  slow.send({ type:'open', id:'a', cols:80, rows:10 })
  await until(() => pty.data,'start')
  const chunk = ('x'.repeat(78)+'\r\n').repeat(800)
  for (let i = 0; i < 100; i++) { pty.data(chunk); await new Promise(setImmediate) }
  pty.data('THE END\r\n')
  await until(() => slow.got.some(m => m.preview?.text.endsWith('THE END')),'our own screen keeps up')
  assert.ok(slow.text().length < 2.5*1024*1024,'sent ' + slow.text().length)
  assert.ok(!slow.text().includes('THE END'))
  slow.send({ type:'ack', id:'a', size:slow.text().length })
  await until(() => slow.text().includes('THE END'),'catching up')
})

test('a real shell runs in the project and ends with its node', async t => {
  const before = process.env.SHELL
  process.env.SHELL = '/bin/sh'
  t.after(() => { if (before === undefined) delete process.env.SHELL; else process.env.SHELL = before })
  const { page } = await serve(t)
  const one = await page()
  one.send({ type:'open', id:'a', cols:200, rows:10 })
  one.send({ type:'input', id:'a', data:'echo "pid=$$ in $(pwd -P)"\r' })
  await until(() => /pid=\d+ in /.test(one.text()) || one.got.some(m => m.error),'shell output')
  const [,pid,where] = one.text().match(/pid=(\d+) in (\S+)/) ?? assert.fail(JSON.stringify(one.got))
  assert.equal(where,cwd)
  one.send({ type:'kill', id:'a' })
  await until(() => { try { process.kill(Number(pid),0); return false } catch { return true } },'the shell to end')
})
