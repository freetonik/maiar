import { Buffer } from 'node:buffer'
import { basename } from 'node:path'
import process from 'node:process'
import { clearTimeout, setTimeout } from 'node:timers'
import { URL } from 'node:url'
import { WebSocketServer } from 'ws'
import headless from '@xterm/headless'
import serialize from '@xterm/addon-serialize'

const scrollback = 5000
const backlog = 1024 * 1024 // characters
const previewLines = 200, previewLength = 16000

async function openShell(cwd,cols,rows) {
  const { spawn } = await import('@lydell/node-pty')
  const mac = process.platform === 'darwin'
  const shell = process.env.SHELL || (process.platform === 'win32' ? 'powershell.exe' : '/bin/sh')
  // Settings meant for Maiar or for the npm that started it do not belong in your shell.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(npm_|INIT_CWD$|MAIAR_)/.test(name)))
  const pty = spawn(shell,mac ? ['-l'] : [],{ name:'xterm-256color', cwd, cols, rows, env:{ ...env, COLORTERM:'truecolor', TERM_PROGRAM:'Maiar' } })
  return Object.assign(pty,{ shell:basename(shell) })
}

const whole = (n,min,max) => Number.isInteger(n) ? Math.min(max,Math.max(min,n)) : min

// Shells live here, not in the page. The page gets a short text preview of each one,
// and full output only for the one that is open. So a busy process never slows the canvas.
export function createTerminals({ cwd, port, keys, open = openShell }) {
  const shells = new Map()
  const pages = new Set()
  const server = new WebSocketServer({ noServer:true, maxPayload:1024 * 1024 })
  const send = (page,message) => { if (page.readyState === 1) page.send(JSON.stringify(message)) }

  function screen({ screen }) {
    const { active } = screen.buffer
    const lines = []
    for (let i = Math.max(0,active.baseY + screen.rows - previewLines); i < active.baseY + screen.rows; i++) {
      const line = active.getLine(i)
      const text = line?.translateToString(true) ?? ''
      if (line?.isWrapped && lines.length) lines[lines.length-1] += text
      else lines.push(text)
    }
    return lines.join('\n').trimEnd().slice(-previewLength)
  }
  function status(id,shell) {
    const name = shell.pty?.process?.replace(/^-/,'').split('/').at(-1)
    return { id, text:screen(shell), alive:!!shell.pty, job:name && name !== shell.pty.shell ? name : undefined }
  }
  function preview(id,shell,wait = 250) {
    shell.timer ??= setTimeout(() => {
      shell.timer = undefined
      const next = JSON.stringify({ preview:status(id,shell) })
      if (next === shell.sent) return
      shell.sent = next
      for (const page of pages) if (page.readyState === 1) page.send(next)
    },wait)
  }

  // A page that cannot keep up skips ahead to the current screen. The process itself never waits for a page.
  function show(id,shell,page) {
    const data = '\x1bc' + shell.serializer.serialize()
    shell.viewers.set(page,{ owed:data.length, behind:false })
    send(page,{ id, data })
  }
  function output(id,shell,data) {
    for (const [page,viewer] of shell.viewers) {
      if (viewer.behind) continue
      if (viewer.owed > backlog) { viewer.behind = true; continue }
      viewer.owed += data.length
      send(page,{ id, data })
    }
    preview(id,shell)
  }
  async function start(id,shell,cols,rows) {
    const pty = shell.pty = await open(cwd,cols,rows)
    if (shells.get(id) !== shell) return pty.kill()
    let parsing = 0
    pty.onData(data => {
      parsing += data.length
      if (parsing > backlog) pty.pause()
      // Forward text once it is on our own screen, so a snapshot and what follows it always fit together.
      shell.screen.write(data,() => {
        parsing -= data.length
        if (parsing < backlog/4) pty.resume()
        output(id,shell,data)
      })
    })
    pty.onExit(({ exitCode }) => {
      shell.pty = undefined
      if (shells.get(id) !== shell) return
      shell.screen.write('',() => {
        for (const page of shell.viewers.keys()) send(page,{ id, exit:exitCode })
        preview(id,shell,0)
      })
    })
    // What you typed while it was starting.
    if (shell.typed) pty.write(shell.typed)
    shell.typed = undefined
  }
  function kill(id) {
    const shell = shells.get(id)
    if (!shell) return
    shells.delete(id)
    clearTimeout(shell.timer)
    shell.timer = 0 // No previews after this.
    shell.pty?.kill()
    shell.screen.dispose()
  }
  async function receive(page,message) {
    const { id } = message
    if (typeof id !== 'string' || !id || id.length > 128) return
    if (message.type === 'kill') return kill(id)
    let shell = shells.get(id)
    if (message.type === 'open') {
      const cols = whole(message.cols,2,1000), rows = whole(message.rows,1,500)
      if (!shell) {
        const screen = new headless.Terminal({ cols, rows, scrollback, allowProposedApi:true })
        const serializer = new serialize.SerializeAddon()
        screen.loadAddon(serializer)
        shell = { screen, serializer, viewers:new Map() }
        shells.set(id,shell)
      }
      resize(shell,cols,rows)
      show(id,shell,page)
      if (shell.pty || shell.starting) return
      shell.starting = true
      try { await start(id,shell,cols,rows) }
      catch (e) { kill(id); send(page,{ id, error:'Cannot start a shell. ' + e.message }) }
      finally { shell.starting = false }
      return preview(id,shell)
    }
    if (!shell) return
    if (message.type === 'input' && typeof message.data === 'string') {
      if (shell.pty) shell.pty.write(message.data)
      else if (shell.starting) shell.typed = (shell.typed ?? '') + message.data
    }
    else if (message.type === 'size') resize(shell,whole(message.cols,2,1000),whole(message.rows,1,500))
    else if (message.type === 'leave') shell.viewers.delete(page)
    else if (message.type === 'ack') {
      const viewer = shell.viewers.get(page)
      if (!viewer) return
      viewer.owed = Math.max(0,viewer.owed - whole(message.size,0,backlog*8))
      if (viewer.behind && !viewer.owed) show(id,shell,page)
    }
  }
  function resize(shell,cols,rows) {
    if (shell.screen.cols === cols && shell.screen.rows === rows) return
    shell.screen.resize(cols,rows)
    shell.pty?.resize(cols,rows)
  }

  function upgrade(req,socket,head) {
    const host = '127.0.0.1:' + port
    const url = new URL(req.url,'http://' + host)
    // Another site or program must never reach a shell, nor a stale page the wrong folder.
    if (url.pathname !== '/terminals' || req.headers.host !== host || req.headers.origin !== 'http://' + host || url.searchParams.get('project') !== cwd || !keys.has(url.searchParams.get('key')))
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    server.handleUpgrade(req,socket,head,page => {
      pages.add(page)
      for (const [id,shell] of shells) send(page,{ preview:status(id,shell) })
      page.on('message',data => {
        let message
        try { message = JSON.parse(Buffer.from(data).toString()) } catch { return }
        if (message && typeof message === 'object') receive(page,message).catch(() => {})
      })
      page.on('error',() => {})
      page.on('close',() => {
        pages.delete(page)
        for (const shell of shells.values()) shell.viewers.delete(page)
      })
    })
  }
  return { upgrade, stop() { for (const id of [...shells.keys()]) kill(id) } }
}
