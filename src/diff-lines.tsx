import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CodeXml, CornerDownRight, X } from 'lucide-react'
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

type Props = { source: DiffSource; rows: DiffRow[]; render?: (line: string) => ReactNode; inline?: boolean }

export function DiffLines({ source, rows, render, inline }: Props) {
  const { ask, highlight } = useContext(DiffContext)!
  const pre = useRef<HTMLPreElement>(null)
  const drag = useRef<number | null>(null)
  const [range, setRange] = useState<[number,number] | null>(() =>
    !inline && highlight && highlight.node === source.node && highlight.index === source.index &&
    highlight.revision === source.revision ? [highlight.start, highlight.end] : null)
  const part = range && excerpt(source, rows, ...range)

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const row = pre.current?.querySelector<HTMLElement>('.pickedLine')
      if (row && pre.current) pre.current.scrollTop = row.offsetTop - pre.current.clientHeight/3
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
      </> : <span>Select text or Shift-click line numbers to start a prompt.</span>}
    </div>
    <pre ref={pre} className={'source selectableDiff' + (render ? '' : ' unified')} tabIndex={0} aria-label={source.path}
      onDoubleClick={e => e.stopPropagation()}
      onPointerMove={e => {
        if (drag.current == null || !(e.buttons & 1)) return
        const hit = document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-row]')
        if (hit && Number(hit.dataset.row) !== range?.[1] && pre.current!.contains(hit)) setRange([drag.current, Number(hit.dataset.row)])
      }}
      onPointerCancel={() => { drag.current = null }}
      onPointerUp={() => { if (drag.current == null) readSelection(); drag.current = null }}
      onKeyUp={readSelection}>
      {rows.map(({ raw, before, after }, i) => {
        if (before == null && after == null) return <span key={i} className="range">{raw}{'\n'}</span>
        const sign = raw[0], line = raw.slice(1)
        const picked = !!part && i >= part.start && i <= part.end
        return <span key={i} data-row={i} className={(sign === '+' ? 'add' : sign === '-' ? 'remove' : '') + (picked ? ' pickedLine' : '')}>
          <button className="lineNumber" aria-pressed={picked} title="Select line · Shift-click to extend"
            onPointerDown={e => {
              if (e.button !== 0) return
              e.preventDefault()
              window.getSelection()?.removeAllRanges()
              drag.current = e.shiftKey && range ? range[0] : i
              e.currentTarget.setPointerCapture(e.pointerId)
              setRange([drag.current,i])
            }}
            onClick={e => { if (!e.detail) setRange([e.shiftKey && range ? range[0] : i,i]) }}>
            {render ? <em>{after ?? before}</em> : <><em>{before}</em><em>{after}</em></>}
          </button><b>{sign}</b>{render ? render(line) : line}{'\n'}
        </span>
      })}
    </pre>
  </>
}
