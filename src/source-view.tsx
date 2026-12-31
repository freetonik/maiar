import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { escapeHtml, highlightLines, markMatchesInHtml, splitPath, type LineMatch } from './code.tsx'
import { ProjectFiles } from './project-files.tsx'
import { liveRequest } from './store.ts'
import type { Card } from './graph.ts'

const Worktree = lazy(() => import('./worktree-view.tsx'))

type Range = NonNullable<Card['snippet']>
type Hit = { line: number; col: number; len: number }

const ROW_H = 21
const PAD_Y = 10
const OVERSCAN = 30
const WINDOW_THRESHOLD = 400
const MAX_MATCHES = 50_000
const SKEL_WIDTHS = [42, 68, 54, 24, 76, 61, 48, 82, 35, 64, 71, 29, 58, 79, 44, 62, 51, 37]

function Skeleton({ show }: { show: boolean }) {
  return <div className="sourceScroll" aria-busy="true">
    {show && <div className="svSkeleton" aria-label="Loading">
      {SKEL_WIDTHS.map((w, i) => <div key={i} className="svSkelRow">
        <span className="svSkelNum"/>
        <span className="svSkelBar" style={{ width: w + '%' }}/>
      </div>)}
    </div>}
  </div>
}

type Choose = (range: Range, text: string, ask: boolean) => void
type Loaded = { path?: string; line?: number; text?: string; error?: string }

// Files opens where you left it.
let last: string | undefined

export default function Viewer({ git, path, line, choose, ...tree }: {
  git?: boolean; path?: string; line?: number; choose: Choose; attached: string[]; editing: boolean; attach: (paths: string[]) => void
}) {
  const [file, show] = useState<Loaded>({ path: path ?? last, line })
  useEffect(() => { if (!git) last = file.path }, [git, file])
  if (git) return <SourceView choose={choose}/>
  return <div className="fileBrowser">
    <ProjectFiles {...tree} current={file.path} open={path => show({ path })}/>
    {file.path ? <SourceView {...file} choose={choose}/> : <div className="sourceViewer"><p className="noFile">Choose a file to read it here.</p></div>}
  </div>
}

// The previous file stays until the next one is here, so switching does not flash.
function SourceView({ path, line, choose }: { path?: string; line?: number; choose: Choose }) {
  const [loaded, load] = useState<Loaded>()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => setSlow(true), 150)
    const done = (result: Loaded) => {
      if (controller.signal.aborted) return
      clearTimeout(timer)
      setSlow(false)
      load({ path, line, ...result })
    }
    liveRequest<string>(path ? '/source' : '/diff', { path }, controller.signal)
      .then(text => done({ text }), e => done({ error: String(e) }))
    return () => { clearTimeout(timer); controller.abort() }
  }, [path, line])
  const view = loaded && !slow ? loaded : { path, line }
  return <Source key={view.path + ':' + view.line} {...view} showSkel={slow} choose={choose}/>
}

function Source({ path, line, text, error, showSkel, choose }: Loaded & { showSkel: boolean; choose: Choose }) {
  const [anchor, select] = useState(line)
  const [end, extend] = useState(line)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewH, setViewH] = useState(600)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [matchIdx, setMatchIdx] = useState(0)

  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const findInput = useRef<HTMLInputElement>(null)
  const dragAnchor = useRef<number | null>(null)
  const selAnchor = useRef<number | null>(null)

  const lines = useMemo(() => path && text !== undefined ? text.split('\n') : [], [path, text])
  const html = useMemo(() => path && text !== undefined ? highlightLines(text, path) : undefined, [path, text])
  const maxChars = useMemo(() => lines.reduce((m, l) => Math.max(m, l.length), 0), [lines])
  const gutterCh = Math.max(4, String(lines.length || 1).length) + 2

  const { hits, byLine, capped } = useMemo(() => {
    const out: Hit[] = []
    const map = new Map<number, { col: number; len: number; idx: number }[]>()
    const q = findQuery.toLowerCase()
    let hitCap = false
    if (findOpen && q && lines.length) {
      for (let i = 0; i < lines.length && !hitCap; i++) {
        const lower = lines[i].toLowerCase()
        let pos = 0
        while (pos <= lower.length - q.length) {
          const found = lower.indexOf(q, pos)
          if (found < 0) break
          const idx = out.length
          out.push({ line: i, col: found, len: q.length })
          const bucket = map.get(i)
          if (bucket) bucket.push({ col: found, len: q.length, idx })
          else map.set(i, [{ col: found, len: q.length, idx }])
          if (out.length >= MAX_MATCHES) { hitCap = true; break }
          pos = found + q.length
        }
      }
    }
    return { hits: out, byLine: map, capped: hitCap }
  }, [lines, findQuery, findOpen])

  const scrollToLine = useCallback((targetLine: number) => {
    const el = body.current
    if (!el) return
    const h = el.clientHeight || viewH
    const top = Math.max(0, (targetLine - 1) * ROW_H + PAD_Y - h / 2 + ROW_H / 2)
    el.scrollTop = top
    setScrollTop(top)
  }, [viewH])

  useLayoutEffect(() => {
    const el = body.current
    if (!el) return
    setViewH(el.clientHeight || 600)
    const ro = new ResizeObserver(() => setViewH(el.clientHeight || 600))
    ro.observe(el)
    return () => ro.disconnect()
  }, [text, path])

  useLayoutEffect(() => {
    if (line && path && text !== undefined) scrollToLine(line)
  }, [line, path, text, scrollToLine])

  useEffect(() => {
    if (!findOpen || !hits.length) { setMatchIdx(0); return }
    const topLine = Math.max(0, Math.floor((scrollTop - PAD_Y) / ROW_H))
    const firstVisible = hits.findIndex(h => h.line >= topLine)
    const next = firstVisible >= 0 ? firstVisible : 0
    setMatchIdx(next)
    scrollToLine(hits[next].line + 1)
  }, [hits, findOpen])

  const openFind = useCallback(() => {
    setFindOpen(true)
    requestAnimationFrame(() => {
      findInput.current?.focus()
      findInput.current?.select()
    })
  }, [])

  const closeFind = useCallback(() => {
    setFindOpen(false)
    body.current?.focus()
  }, [])

  useEffect(() => {
    if (!path) return
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        e.stopPropagation()
        openFind()
      } else if (e.key === 'Escape' && findOpen) {
        e.preventDefault()
        e.stopPropagation()
        closeFind()
      }
    }
    const dialog = root.current?.closest('dialog')
    function onCancel(e: Event) {
      if (!findOpen) return
      e.preventDefault()
      closeFind()
    }
    window.addEventListener('keydown', onKey, true)
    dialog?.addEventListener('cancel', onCancel, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      dialog?.removeEventListener('cancel', onCancel, true)
    }
  }, [path, findOpen, openFind, closeFind])

  function stepMatch(delta: number) {
    if (!hits.length) return
    const next = (matchIdx + delta + hits.length) % hits.length
    setMatchIdx(next)
    scrollToLine(hits[next].line + 1)
  }

  const start = Math.min(anchor ?? 0, end ?? 0)
  const last = Math.max(anchor ?? 0, end ?? 0)
  const hasPick = !!start && start <= lines.length

  function apply(ask: boolean) {
    if (path && hasPick) choose({ path, start, end: last }, lines.slice(start - 1, last).join('\n'), ask)
  }

  function selectedLines() {
    const s = window.getSelection()
    if (!s || s.isCollapsed) return
    const row = (node: Node | null) => Number((node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-line]')?.dataset.line)
    const a = row(s.anchorNode), b = row(s.focusNode)
    if (a && b) { select(a); extend(b) }
  }

  function lineFromY(clientY: number) {
    const el = body.current!
    const rect = el.getBoundingClientRect()
    const y = clientY - rect.top + el.scrollTop - PAD_Y
    return Math.max(1, Math.min(lines.length, Math.floor(y / ROW_H) + 1))
  }

  const windowing = lines.length > WINDOW_THRESHOLD
  const snappedRow = Math.floor(Math.max(0, Math.floor((scrollTop - PAD_Y) / ROW_H)) / 6) * 6
  let startRow = windowing ? Math.max(0, snappedRow - OVERSCAN) : 0
  let endRow = windowing ? Math.min(lines.length, snappedRow + Math.ceil(viewH / ROW_H) + OVERSCAN + 6) : lines.length
  if (windowing && selAnchor.current != null) {
    const a = selAnchor.current - 1
    if (a < startRow && startRow - a <= 500) startRow = a
    else if (a >= endRow && a - endRow <= 500) endRow = a + 1
  }

  const parts = path ? splitPath(path) : null
  const pickedCount = hasPick ? last - start + 1 : 0
  const pickSummary = !hasPick ? 'Drag or Shift-click line numbers, or select text' :
    start === last ? `Line ${start}` : `Lines ${start}–${last} · ${pickedCount} lines`

  return <div ref={root} className="sourceViewer">
    <div className="svHeader">
      <h2 className="svTitle" title={path ?? 'Working tree changes'}>
        <span className="svName">{parts ? parts.name : 'Working tree'}</span>
        {parts?.dir && <span className="svDir">{parts.dir}</span>}
      </h2>
      {path && <>
        <span className="svMeta">{text !== undefined ? lines.length.toLocaleString() + (lines.length === 1 ? ' line' : ' lines') : '\u00A0'}</span>
        <button type="button" className="svFindBtn" aria-pressed={findOpen} title="Find in file (⌘F)"
          disabled={text === undefined} onClick={() => findOpen ? closeFind() : openFind()}>
          <Search size={13}/><span>Find</span>
        </button>
      </>}
    </div>

    <div className="svBody">
      {error ? <div className="svError">{error}</div> :
        text === undefined ? <Skeleton show={showSkel}/> :
        !path ? <Suspense fallback={<Skeleton show/>}><Worktree text={text} choose={choose}/></Suspense> : <>
          {findOpen && <div className="svFindBar" role="search" aria-label="Find in file">
            <Search size={14}/>
            <input ref={findInput} type="text" placeholder="Find in file…" value={findQuery}
              onChange={e => setFindQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') { e.preventDefault(); stepMatch(e.shiftKey ? -1 : 1) }
                else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind() }
              }}/>
            <span className={'svFindCount' + (findQuery && !hits.length ? ' empty' : '')}>
              {!findQuery ? '' : hits.length ? `${matchIdx + 1} / ${hits.length}${capped ? '+' : ''}` : '0 / 0'}
            </span>
            <button type="button" title="Previous match (Shift+Enter)" disabled={!hits.length} onClick={() => stepMatch(-1)}><ChevronUp size={15}/></button>
            <button type="button" title="Next match (Enter)" disabled={!hits.length} onClick={() => stepMatch(1)}><ChevronDown size={15}/></button>
            <button type="button" title="Close find (Esc)" onClick={closeFind}><X size={14}/></button>
          </div>}
          <div className="sourceScroll" ref={body} tabIndex={0}
            style={{ '--gutter-ch': gutterCh + 'ch' } as CSSProperties}
            onScroll={e => {
              const next = e.currentTarget.scrollTop
              if (Math.abs(next - scrollTop) >= ROW_H) setScrollTop(next)
            }}
            onPointerDown={e => {
              if ((e.target as Element).closest('.svGutter')) return
              const hit = (e.target as Element).closest<HTMLElement>('[data-line]')
              selAnchor.current = hit ? Number(hit.dataset.line) : null
            }}
            onPointerMove={e => {
              if (dragAnchor.current == null || !(e.buttons & 1)) return
              const el = body.current!
              const rect = el.getBoundingClientRect()
              if (e.clientY < rect.top + 24) el.scrollTop = Math.max(0, el.scrollTop - ROW_H)
              else if (e.clientY > rect.bottom - 24) el.scrollTop += ROW_H
              const target = lineFromY(e.clientY)
              select(dragAnchor.current)
              extend(target)
            }}
            onPointerUp={e => {
              if (dragAnchor.current != null) {
                dragAnchor.current = null
                if (body.current?.hasPointerCapture(e.pointerId)) body.current.releasePointerCapture(e.pointerId)
              } else {
                selectedLines()
                selAnchor.current = null
              }
            }}
            onPointerCancel={() => { dragAnchor.current = null; selAnchor.current = null }}
            onKeyUp={selectedLines}>
            <div className="svCanvas" style={{ minWidth: `max(100%, calc(${gutterCh}ch + 32px + ${maxChars}ch))` }}>
              {startRow > 0 && <div className="svSpacer" style={{ height: startRow * ROW_H }}/>}
              {Array.from({ length: endRow - startRow }, (_, offset) => {
                const i = startRow + offset
                const lineNum = i + 1
                const picked = hasPick && lineNum >= start && lineNum <= last
                const lineHits = byLine.get(i)
                let contentHtml = html ? html[i] : undefined
                if (lineHits?.length) {
                  const marked: LineMatch[] = lineHits.map(h => ({ col: h.col, len: h.len, active: h.idx === matchIdx }))
                  contentHtml = markMatchesInHtml(contentHtml ?? escapeHtml(lines[i]), marked)
                }
                return <div key={i} data-line={lineNum} className={'svRow' + (picked ? ' picked' : '')}>
                  <button type="button" className="svGutter" aria-pressed={picked}
                    title="Drag or Shift-click to select lines"
                    onPointerDown={e => {
                      if (e.button !== 0) return
                      e.preventDefault()
                      window.getSelection()?.removeAllRanges()
                      const nextAnchor = e.shiftKey && anchor ? anchor : lineNum
                      dragAnchor.current = nextAnchor
                      body.current?.setPointerCapture(e.pointerId)
                      select(nextAnchor)
                      extend(lineNum)
                    }}
                    onClick={e => {
                      if (e.detail) return
                      const nextAnchor = e.shiftKey && anchor ? anchor : lineNum
                      select(nextAnchor)
                      extend(lineNum)
                    }}>{lineNum}</button>
                  {contentHtml !== undefined
                    ? <span className="svCode hljs" dangerouslySetInnerHTML={{ __html: contentHtml }}/>
                    : <span className="svCode">{lines[i]}</span>}
                </div>
              })}
              {endRow < lines.length && <div className="svSpacer" style={{ height: (lines.length - endRow) * ROW_H }}/>}
            </div>
          </div>
        </>}
    </div>

    {path && <div className="row sourceActions">
      <small className={hasPick ? 'svPickedLabel' : ''}>{pickSummary}</small>
      <button type="button" className="secondary" disabled={!hasPick} onClick={() => apply(false)}>Pin snippet</button>
      <button type="button" className="primary" disabled={!hasPick} onClick={() => apply(true)}>Ask about lines</button>
    </div>}
  </div>
}
