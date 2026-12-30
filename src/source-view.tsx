import { useEffect, useMemo, useRef, useState } from 'react'
import hljs from 'highlight.js/lib/common'
import 'highlight.js/styles/github.css'
import { liveRequest } from './store.ts'
import type { Card } from './graph.ts'

type Range = NonNullable<Card['snippet']>

// Keep multi-line token colors across independently selectable rows.
function highlight(text: string, path: string) {
  const language = path.split('.').at(-1)?.toLowerCase() ?? ''
  if (!hljs.getLanguage(language)) return
  const stack: string[] = []
  return hljs.highlight(text,{language}).value.split('\n').map(line => {
    const prefix = stack.join('')
    for (const [tag] of line.matchAll(/<span [^>]+>|<\/span>/g)) {
      if (tag === '</span>') stack.pop()
      else stack.push(tag)
    }
    return prefix + line + '</span>'.repeat(stack.length)
  })
}

export default function SourceView({path,line,choose}: {
  path?: string; line?: number; choose: (range: Range, text: string, ask: boolean) => void
}) {
  const [text,setText] = useState<string>()
  const [error,fail] = useState('')
  const [anchor,select] = useState(line)
  const [end,extend] = useState(line)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    liveRequest<string>(path ? '/source' : '/diff',{path},controller.signal).then(setText)
      .catch(e => { if (!controller.signal.aborted) fail(String(e)) })
    return () => controller.abort()
  },[path])
  const lines = useMemo(() => text?.split('\n') ?? [],[text])
  const html = useMemo(() => text && path ? highlight(text,path) : undefined,[text,path])
  useEffect(() => {
    if (line && text) body.current?.querySelector('[data-line="'+line+'"]')?.scrollIntoView({block:'center'})
  },[text,line])
  const start = Math.min(anchor ?? 0,end ?? 0), last = Math.max(anchor ?? 0,end ?? 0)
  function apply(ask: boolean) {
    if (path && start) choose({path,start,end:last},lines.slice(start-1,last).join('\n'),ask)
  }
  function selectedLines() {
    const s = window.getSelection()
    if (!s || s.isCollapsed) return
    const row = (node: Node | null) => Number((node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-line]')?.dataset.line)
    const a = row(s.anchorNode), b = row(s.focusNode)
    if (a && b) { select(a); extend(b) }
  }
  return <div className="sourceViewer">
    <h2>{path ?? 'Working tree changes'}</h2>
    {error ? <p>{error}</p> : text === undefined ? <p>Loading…</p> : !path ?
      <div className="sourceScroll">{!text ? 'No changes from HEAD.' : lines.map((row,i) =>
        <div key={i} className={row.startsWith('+') ? 'addition' : row.startsWith('-') ? 'deletion' : row.startsWith('diff --git') ? 'patchFile' : ''}>{row}</div>)}</div> :
      <>
        <div className="sourceScroll" ref={body} onMouseUp={selectedLines} onKeyUp={selectedLines}>
          {lines.map((row,i) => <div data-line={i+1} key={i} className={i+1 >= start && i+1 <= last ? 'picked' : ''}>
            <button onClick={e => { if (!e.shiftKey || !anchor) select(i+1); extend(i+1) }}>{i+1}</button>
            {html ? <span dangerouslySetInnerHTML={{__html:html[i]}}/> : row}
          </div>)}
        </div>
        <div className="row sourceActions"><small>{start && start <= lines.length ? 'Lines '+start+'–'+last : 'Select text or Shift-click line numbers'}</small>
          <button className="secondary end" disabled={!start || start > lines.length} onClick={() => apply(false)}>Pin snippet</button>
          <button className="primary" disabled={!start || start > lines.length} onClick={() => apply(true)}>Ask about lines</button>
        </div>
      </>}
  </div>
}
