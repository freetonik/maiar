import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CodeXml, CornerDownRight, X } from 'lucide-react'
import { highlightLines } from './code.tsx'
import { excerpt, type DiffRow, type DiffSource, type Excerpt } from './diff-context.ts'

export const DiffContext = createContext<{
  ask: (part: Excerpt) => void; revisit: (part: Excerpt) => void; highlight?: Excerpt
} | null>(null)

export function ExcerptChip({ part, remove }: { part: Excerpt; remove?: () => void }) {
  const { revisit } = useContext(DiffContext)!
  return <span className="chip excerptChip" title={part.path + ' · ' + part.revision + '\n' + part.text}>
    <button onClick={() => revisit(part)}><CodeXml/><span>{part.path.split('/').at(-1)}</span><strong>{part.label}</strong></button>
    {remove && <button title="Remove diff context" onClick={remove}><X/></button>}
  </span>
}

type Props = { source: DiffSource; rows: DiffRow[] }

export function DiffLines({ source, rows }: Props) {
  const { ask, highlight } = useContext(DiffContext)!
  const pre = useRef<HTMLPreElement>(null)
  const drag = useRef<number | null>(null)
  const [range, setRange] = useState<[number, number] | null>(() =>
    highlight && highlight.node === source.node && highlight.index === source.index &&
    highlight.revision === source.revision ? [highlight.start, highlight.end] : null)
  const part = range && excerpt(source, rows, ...range)

  const highlighted = useMemo(() => {
    if (!rows.length || rows.length > 4000) return
    const oldLines: string[] = [], newLines: string[] = []
    const oldIdx: number[] = [], newIdx: number[] = []
    rows.forEach((r, i) => {
      if (r.before == null && r.after == null) return
      const code = r.raw.slice(1)
      if (r.before != null) { oldLines.push(code); oldIdx.push(i) }
      if (r.after != null) { newLines.push(code); newIdx.push(i) }
    })
    const oldHtml = oldLines.length ? highlightLines(oldLines.join('\n'), source.path) : undefined
    const newHtml = newLines.length ? highlightLines(newLines.join('\n'), source.path) : undefined
    if (!oldHtml && !newHtml) return
    const byRow = new Map<number, string>()
    oldHtml?.forEach((h, i) => byRow.set(oldIdx[i], h))
    newHtml?.forEach((h, i) => byRow.set(newIdx[i], h))
    return byRow
  }, [rows, source.path])

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const row = pre.current?.querySelector<HTMLElement>('.pickedLine')
      if (row && pre.current) pre.current.scrollTop = row.offsetTop - pre.current.clientHeight / 3
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  function readSelection() {
    const selection = window.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed) return
    const selected = selection.getRangeAt(0)
    if (!pre.current!.contains(selected.commonAncestorContainer)) return
    const hits = [...pre.current!.querySelectorAll<HTMLElement>('[data-row]')].filter(row => selected.intersectsNode(row))
    if (hits.length) setRange([Number(hits[0].dataset.row), Number(hits.at(-1)!.dataset.row)])
  }

  return <>
    <div className="lineTools row">
      {part ? <>
        <button title="Clear selected lines" onClick={() => { setRange(null); window.getSelection()?.removeAllRanges() }}><X size={14}/></button>
        <strong>{part.label}</strong>
        <button className="askLines end" onClick={() => { setRange(null); ask(part) }}><CornerDownRight size={14}/>Prompt from selection</button>
      </> : <span>Drag or Shift-click line numbers, or select text to start a prompt.</span>}
    </div>
    <pre ref={pre} className="source selectableDiff unified" tabIndex={0} aria-label={source.path}
      onDoubleClick={e => e.stopPropagation()}
      onPointerMove={e => {
        if (drag.current == null || !(e.buttons & 1)) return
        const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-row]')
        if (hit && Number(hit.dataset.row) !== range?.[1] && pre.current!.contains(hit)) setRange([drag.current, Number(hit.dataset.row)])
      }}
      onPointerCancel={() => { drag.current = null }}
      onPointerUp={() => { if (drag.current == null) readSelection(); drag.current = null }}
      onKeyUp={readSelection}>
      {rows.map(({ raw, before, after }, i) => {
        if (before == null && after == null) return <span key={i} className="range">{raw}{'\n'}</span>
        const sign = raw[0], line = raw.slice(1)
        const picked = !!part && i >= part.start && i <= part.end
        const html = highlighted?.get(i)
        return <span key={i} data-row={i} className={(sign === '+' ? 'add' : sign === '-' ? 'remove' : '') + (picked ? ' pickedLine' : '')}>
          <button className="lineNumber" aria-pressed={picked} title="Drag or Shift-click to select lines"
            onPointerDown={e => {
              if (e.button !== 0) return
              e.preventDefault()
              window.getSelection()?.removeAllRanges()
              drag.current = e.shiftKey && range ? range[0] : i
              e.currentTarget.setPointerCapture(e.pointerId)
              setRange([drag.current, i])
            }}
            onClick={e => { if (!e.detail) setRange([e.shiftKey && range ? range[0] : i, i]) }}>
            <em>{before}</em><em>{after}</em>
          </button><b>{sign === '-' ? '−' : sign}</b>{html !== undefined
            ? <span className="hljs" dangerouslySetInnerHTML={{ __html: html }}/>
            : line}{'\n'}
        </span>
      })}
    </pre>
  </>
}
