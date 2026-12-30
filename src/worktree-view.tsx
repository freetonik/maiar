import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { Decoration, Diff, Hunk, getChangeKey, tokenize, type FileData, type HunkTokens } from 'react-diff-view'
import 'react-diff-view/style/index.css'
import { highlightCode, htmlToTokenNodes, languageForPath, splitPath } from './code.tsx'
import { parseWorkingTree, worktreeSelection } from './worktree.ts'
import type { Card } from './graph.ts'

type Choose = (range: NonNullable<Card['snippet']>, text: string, ask: boolean) => void
type WorktreeFile = ReturnType<typeof parseWorkingTree>[number]

const refractor = {
  highlight(code: string, language: string) {
    const html = highlightCode(code, language)
    return html ? htmlToTokenNodes(html) : [{ type: 'text' as const, value: code }]
  },
}

function tokenizeDiff(file: FileData, path: string): HunkTokens | undefined {
  const language = languageForPath(path)
  if (!language || !file.hunks.length) return
  let totalChanges = 0, maxLine = 0
  for (const h of file.hunks) {
    totalChanges += h.changes.length
    maxLine = Math.max(maxLine, h.oldStart + h.oldLines, h.newStart + h.newLines)
  }
  if (totalChanges > 2000 || maxLine > 8000) return
  try {
    return tokenize(file.hunks, { highlight: true, refractor: refractor as never, language })
  } catch {
    return
  }
}

export default function Worktree({ text, choose }: { text: string; choose: Choose }) {
  const files = useMemo(() => parseWorkingTree(text), [text])
  const [index, show] = useState(0)
  const nav = useRef<HTMLElement>(null)
  const safeIndex = Math.min(index, Math.max(0, files.length - 1))

  useEffect(() => {
    if (files.length <= 1) return
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as Element | null
      if (target?.closest('input, textarea, select, [contenteditable=true]')) return
      const k = e.key.toLowerCase()
      if (k === 'j' || e.key === 'ArrowDown') {
        e.preventDefault()
        show(i => Math.min(files.length - 1, i + 1))
      } else if (k === 'k' || e.key === 'ArrowUp') {
        e.preventDefault()
        show(i => Math.max(0, i - 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [files.length])

  useEffect(() => {
    nav.current?.querySelector<HTMLElement>('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [safeIndex])

  if (!files.length) return <div className="wtRoot">
    <div className="wtEmpty">
      <div className="wtEmptyIcon"><CheckCircle2 size={20}/></div>
      <h3>Working tree clean</h3>
      <p>No uncommitted changes from HEAD.</p>
    </div>
  </div>

  const total = files.reduce((n, f) => ({ added: n.added + f.added, removed: n.removed + f.removed }), { added: 0, removed: 0 })

  return <div className="wtRoot">
    <div className="patchStats row">
      <span>{files.length} changed {files.length === 1 ? 'file' : 'files'}</span>
      <span className="plus">+{total.added}</span>
      <span className="minus">−{total.removed}</span>
      {files.length > 1 && <span className="wtKeyHint">J / K or ↑ / ↓ to switch files</span>}
    </div>
    <div className="patchLayout">
      <nav ref={nav} aria-label="Changed files">
        {files.map(({ path, file, added, removed }, i) => {
          const { name, dir } = splitPath(path)
          const sum = added + removed
          const addPct = sum ? Math.round((added / sum) * 100) : 0
          const delPct = sum ? 100 - addPct : 0
          return <button key={path} type="button" className="wtFile" aria-current={safeIndex === i} title={path} onClick={() => show(i)}>
            <span className="wtFileTop">
              <b className={'wtStatus ' + file.type}>{file.type[0].toUpperCase()}</b>
              <span className="wtFileName">{name}</span>
              <span className="wtCounts">
                {added > 0 && <small className="plus">+{added}</small>}
                {removed > 0 && <small className="minus">−{removed}</small>}
              </span>
              {sum > 0 && <span className="wtBar" aria-hidden="true">
                {addPct > 0 && <span className="wtBarAdd" style={{ width: addPct + '%' }}/>}
                {delPct > 0 && <span className="wtBarDel" style={{ width: delPct + '%' }}/>}
              </span>}
            </span>
            {dir && <span className="wtFileDir">{dir}</span>}
          </button>
        })}
      </nav>
      <Patch key={files[safeIndex].path} diff={files[safeIndex]} choose={choose}/>
    </div>
  </div>
}

function Patch({ diff, choose }: { diff: WorktreeFile; choose: Choose }) {
  const { file, path } = diff
  const [range, pick] = useState<[string, string]>()
  const scroll = useRef<HTMLDivElement>(null)
  const dragStart = useRef<string | null>(null)
  const selection = range && worktreeSelection(diff, ...range)
  const tokens = useMemo(() => tokenizeDiff(file, path), [file, path])
  const { name, dir } = splitPath(path)

  function readSelection() {
    const s = window.getSelection()
    if (!s || s.isCollapsed) return
    const cell = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-change-key]')?.dataset.changeKey
    const a = cell(s.anchorNode), b = cell(s.focusNode)
    if (a && b) pick([a, b])
  }

  return <section>
    <div className="patchPath" title={file.type === 'rename' ? file.oldPath + ' → ' + path : path}>
      {file.type === 'rename' && <span className="wtPathDir">{file.oldPath} →</span>}
      <span className="wtPathName">{name}</span>
      {dir && <span className="wtPathDir">{dir}</span>}
    </div>
    <div ref={scroll} className="patchScroll"
      onPointerMove={e => {
        if (!dragStart.current || !(e.buttons & 1)) return
        const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-change-key]')
        if (hit?.dataset.changeKey && scroll.current?.contains(hit)) pick([dragStart.current, hit.dataset.changeKey])
      }}
      onPointerUp={() => { if (!dragStart.current) readSelection(); dragStart.current = null }}
      onPointerCancel={() => { dragStart.current = null }}
      onKeyUp={readSelection}>
      {file.hunks.length ? <Diff viewType="unified" diffType={file.type} hunks={file.hunks}
        tokens={tokens} selectedChanges={selection?.keys}
        renderGutter={({ renderDefault, change }) => {
          const number = renderDefault()
          if (!number) return null
          const key = getChangeKey(change)
          return <button type="button" title="Drag or Shift-click to select lines"
            onPointerDown={e => {
              if (e.button !== 0) return
              e.preventDefault()
              window.getSelection()?.removeAllRanges()
              const startKey = e.shiftKey && range ? range[0] : key
              dragStart.current = startKey
              pick([startKey, key])
            }}
            onClick={e => {
              if (e.detail) return
              pick([e.shiftKey && range ? range[0] : key, key])
            }}>{number}</button>
        }}>
        {hunks => hunks.flatMap((h, i) => [<Decoration key={'header' + i}>{h.content}</Decoration>, <Hunk key={i} hunk={h}/>])}
      </Diff> : <div className="wtBinary">{file.isBinary ? 'Binary file' : 'No text changes'}</div>}
    </div>
    <div className="row sourceActions">
      <small className={selection ? 'svPickedLabel' : ''}>{selection?.range.diffLabel ?? 'Drag or Shift-click line numbers, or select text'}</small>
      <button type="button" className="secondary" disabled={!selection} onClick={() => selection && choose(selection.range, selection.text, false)}>Pin snippet</button>
      <button type="button" className="primary" disabled={!selection} onClick={() => selection && choose(selection.range, selection.text, true)}>Ask about lines</button>
    </div>
  </section>
}
