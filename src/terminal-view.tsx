import { useEffect, useRef, useState } from 'react'
import { SquareTerminal } from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import { attach, useShell } from './terminals.ts'
import type { Card } from './graph.ts'

export default function TerminalView({ card, ask, locate }: { card: Card; ask: (selection?: string) => void; locate: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal>(null)
  const [picked,pick] = useState(false)
  const live = useShell(card.id)

  useEffect(() => {
    const css = getComputedStyle(host.current!), color = (name: string) => css.getPropertyValue(name).trim()
    const t = term.current = new Terminal({
      fontFamily:color('--mono'), fontSize:13, lineHeight:1.25, scrollback:5000, cursorBlink:true, minimumContrastRatio:4.5,
      theme:{ background:color('--surface-2'), foreground:color('--text'), cursor:color('--blue'), cursorAccent:color('--surface-2'), selectionBackground:color('--blue') + '55' },
    })
    const fit = new FitAddon()
    t.loadAddon(fit)
    t.open(host.current!)
    // Draw on the GPU where possible. xterm falls back to plain HTML.
    try {
      const gpu = new WebglAddon()
      gpu.onContextLoss(() => gpu.dispose())
      t.loadAddon(gpu)
    } catch { /* No WebGL here. */ }
    fit.fit()
    let ended = false
    const shell = attach(card.id,{
      size:() => ({ cols:t.cols, rows:t.rows }),
      write(data,done) { ended = false; t.write(data,done) },
      ended(reason) { ended = true; t.write(`\r\n\x1b[2m${reason} Press Enter to start a new one.\x1b[0m\r\n`) },
    })
    t.onData(data => { if (!ended) shell.input(data) })
    t.onResize(shell.resize)
    t.onSelectionChange(() => pick(t.hasSelection()))
    // Esc belongs to the shell. Shift+Esc closes the window, and plain Esc does once the shell has ended.
    t.attachCustomKeyEventHandler(e => {
      const close = e.key === 'Escape' && (e.shiftKey || ended)
      if (!close && !(ended && e.key === 'Enter')) return true
      if (e.type === 'keydown') {
        e.preventDefault()
        if (close) host.current!.closest('dialog')!.dispatchEvent(new Event('cancel',{ cancelable:true }))
        else shell.restart()
      }
      return false
    })
    const observer = new ResizeObserver(() => fit.fit())
    observer.observe(host.current!)
    t.focus()
    return () => { observer.disconnect(); shell.leave(); t.dispose() }
  },[card.id])

  return <div className="terminalWindow">
    <div className="svHeader"><SquareTerminal size={18}/>
      <h2 className="svTitle"><span className="svName">{card.title}</span>{live?.job && <span className="svDir">{live.job}</span>}</h2></div>
    <div className="terminalHost" ref={host}/>
    <div className="row sourceActions"><small>Shift+Esc closes this window. The shell keeps running until you delete the node or stop Maiar.</small>
      <button className="secondary" onClick={locate}>Show on canvas</button>
      <button className="primary" onClick={() => ask(term.current!.getSelection().trim() || undefined)}>{picked ? 'Ask about selection' : 'Ask about output'}</button></div>
  </div>
}
