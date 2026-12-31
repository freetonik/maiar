import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronRight, File, FileCode2, FileImage, FileJson, FileTerminal, FileText, Folder, FolderOpen, Link2, Search } from 'lucide-react'
import { projectFiles } from './store.ts'

type FolderNode = { dirs: Map<string, FolderNode>; files: string[] }
type FlatRow =
  | { kind: 'dir'; key: string; name: string; path: string; depth: number; open: boolean; parentKey: string | null }
  | { kind: 'file'; key: string; name: string; path: string; depth: number; parentKey: string | null }

const SKEL_ROWS = [56, 72, 44, 68, 52, 63, 48, 75, 40, 58]

function folder(): FolderNode { return { dirs: new Map(), files: [] } }

function buildTree(paths: string[], query: string) {
  const root = folder()
  for (const path of paths) {
    if (query && !path.toLowerCase().includes(query)) continue
    let node = root
    for (const name of path.split('/').slice(0, -1)) {
      if (!node.dirs.has(name)) node.dirs.set(name, folder())
      node = node.dirs.get(name)!
    }
    node.files.push(path)
  }
  return root
}

function flattenTree(
  node: FolderNode,
  expanded: Set<string>,
  searchCollapsed: Set<string>,
  filtering: boolean,
  depth = 0,
  prefix = '',
  parentKey: string | null = null,
  out: FlatRow[] = [],
) {
  const dirs = [...node.dirs.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  for (const [name, dir] of dirs) {
    const dirPath = prefix ? prefix + '/' + name : name
    const key = 'd:' + dirPath
    const open = filtering ? !searchCollapsed.has(key) : expanded.has(key)
    out.push({ kind: 'dir', key, name, path: dirPath, depth, open, parentKey })
    if (open) flattenTree(dir, expanded, searchCollapsed, filtering, depth + 1, dirPath, key, out)
  }
  const files = [...node.files].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  for (const path of files) {
    const name = path.split('/').at(-1)!
    out.push({ kind: 'file', key: 'f:' + path, name, path, depth, parentKey })
  }
  return out
}

function fileIcon(name: string) {
  const lower = name.toLowerCase()
  if (lower === 'dockerfile' || lower.startsWith('dockerfile.') || lower === 'makefile' || lower === 'gnumakefile' || /\.(sh|zsh|bash|mk)$/.test(lower)) {
    return <FileTerminal className="treeIcon shell" aria-hidden="true"/>
  }
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : ''
  if (/^(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rs|go|java|kt|rb|php|c|h|cpp|hpp|cc|cs|swift|lua|vue|svelte|html|htm|xml|sql|graphql)$/.test(ext)) {
    return <FileCode2 className="treeIcon code" aria-hidden="true"/>
  }
  if (/^(css|scss|less)$/.test(ext)) return <FileCode2 className="treeIcon style" aria-hidden="true"/>
  if (/^(json|jsonc|yml|yaml|toml|ini|env|lock)$/.test(ext)) return <FileJson className="treeIcon data" aria-hidden="true"/>
  if (/^(md|mdx|txt|rst)$/.test(ext)) return <FileText className="treeIcon doc" aria-hidden="true"/>
  if (/^(png|jpe?g|gif|svg|webp|ico|avif)$/.test(ext)) return <FileImage className="treeIcon media" aria-hidden="true"/>
  return <File className="treeIcon plain" aria-hidden="true"/>
}

function highlightName(name: string, fullPath: string, query: string): ReactNode {
  if (!query) return name
  const lowerPath = fullPath.toLowerCase()
  const segStart = fullPath.length - name.length
  const segEnd = fullPath.length
  const ranges: [number, number][] = []
  let pos = 0
  while (pos <= lowerPath.length - query.length) {
    const idx = lowerPath.indexOf(query, pos)
    if (idx < 0) break
    const s = Math.max(segStart, idx) - segStart
    const e = Math.min(segEnd, idx + query.length) - segStart
    if (s < e) ranges.push([s, e])
    pos = idx + query.length
  }
  if (!ranges.length && query.includes('/')) {
    const lowerName = name.toLowerCase()
    for (const part of query.split('/').filter(Boolean)) {
      const idx = lowerName.indexOf(part)
      if (idx >= 0) ranges.push([idx, idx + part.length])
    }
  }
  if (!ranges.length) return name
  ranges.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const r of ranges) {
    const prev = merged.at(-1)
    if (prev && r[0] <= prev[1]) prev[1] = Math.max(prev[1], r[1])
    else merged.push([...r])
  }
  const parts: ReactNode[] = []
  let cursor = 0
  for (let i = 0; i < merged.length; i++) {
    const [s, e] = merged[i]
    if (s > cursor) parts.push(name.slice(cursor, s))
    parts.push(<mark key={i} className="treeMatch">{name.slice(s, e)}</mark>)
    cursor = e
  }
  if (cursor < name.length) parts.push(name.slice(cursor))
  return parts
}

// Folders stay open between visits.
let unfolded = new Set<string>()

const parents = (path = '') => path.split('/').slice(0, -1).map((_, i, dirs) => 'd:' + dirs.slice(0, i + 1).join('/'))

export function ProjectFiles({ current, attached, editing, attach, open }: {
  current?: string; open: (path: string) => void; attached: string[]; editing: boolean; attach: (paths: string[]) => void
}) {
  const [paths, setPaths] = useState<string[]>()
  const [error, fail] = useState('')
  const [showSkel, setShowSkel] = useState(false)
  const [query, search] = useState('')
  const [picked, pick] = useState<string[]>([])
  const [expanded, setExpanded] = useState(() => new Set([...unfolded, ...parents(current)]))
  const [searchCollapsed, setSearchCollapsed] = useState<Set<string>>(() => new Set())
  const [activeKey, setActiveKey] = useState(current && 'f:' + current)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSkel(true), 150)
    projectFiles()
      .then(list => { clearTimeout(timer); setPaths(list) })
      .catch(e => { clearTimeout(timer); fail(String(e)) })
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => { unfolded = expanded }, [expanded])
  // The filter has the cursor, except on touch screens, where it would open the keyboard.
  useEffect(() => { if (matchMedia('(pointer: coarse)').matches) listRef.current?.focus({ preventScroll: true }) }, [])

  const normQuery = query.trim().toLowerCase()
  const filtering = normQuery.length > 0

  useEffect(() => {
    setSearchCollapsed(new Set())
  }, [normQuery])

  const root = useMemo(() => buildTree(paths ?? [], normQuery), [paths, normQuery])
  const rows = useMemo(
    () => flattenTree(root, expanded, searchCollapsed, filtering),
    [root, expanded, searchCollapsed, filtering],
  )

  const activeIdx = useMemo(() => {
    if (!rows.length) return -1
    const idx = rows.findIndex(r => r.key === activeKey)
    // Enter opens the first match, not the folder it is in.
    return idx >= 0 ? idx : filtering ? rows.findIndex(r => r.kind === 'file') : 0
  }, [rows, activeKey, filtering])

  useEffect(() => {
    if (activeIdx < 0) return
    const key = rows[activeIdx]?.key
    if (!key) return
    listRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx, rows])

  function setDirOpen(key: string, nextOpen: boolean) {
    if (filtering) {
      setSearchCollapsed(prev => {
        const next = new Set(prev)
        if (nextOpen) next.delete(key)
        else next.add(key)
        return next
      })
    } else {
      setExpanded(prev => {
        const next = new Set(prev)
        if (nextOpen) next.add(key)
        else next.delete(key)
        return next
      })
    }
  }

  function go(row?: FlatRow) {
    if (!row) return
    setActiveKey(row.key)
    if (row.kind === 'file' && row.path !== current) open(row.path)
  }

  function togglePick(path: string) {
    if (attached.includes(path)) return
    pick(prev => prev.includes(path) ? prev.filter(p => p !== path) : [...prev, path])
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const inInput = e.target instanceof HTMLInputElement && e.target.type === 'search'
    if (e.key === 'Escape') {
      if (!query) return
      e.preventDefault()
      e.stopPropagation()
      search('')
      return
    }
    // These keys work the list, not the canvas behind it.
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation()
    if (!rows.length) return
    const cur = rows[activeIdx]
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      go(rows[activeIdx + 1])
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      go(rows[activeIdx - 1])
    } else if (e.key === 'ArrowRight' && (!inInput || !query)) {
      e.preventDefault()
      if (!cur || cur.kind !== 'dir') return
      if (!cur.open) setDirOpen(cur.key, true)
      else if (rows[activeIdx + 1]?.parentKey === cur.key) go(rows[activeIdx + 1])
    } else if (e.key === 'ArrowLeft' && (!inInput || !query)) {
      e.preventDefault()
      if (!cur) return
      if (cur.kind === 'dir' && cur.open) setDirOpen(cur.key, false)
      else if (cur.parentKey) setActiveKey(cur.parentKey)
    } else if (e.key === 'Enter' && cur) {
      e.preventDefault()
      if (cur.kind === 'dir') setDirOpen(cur.key, !cur.open)
      else go(cur)
    } else if (e.key === ' ' && !inInput && cur) {
      e.preventDefault()
      if (cur.kind === 'dir') setDirOpen(cur.key, !cur.open)
      else togglePick(cur.path)
    }
  }

  return <aside className="projectTree" onKeyDown={onKeyDown}>
    <label className="treeFilter"><Search size={14}/><input type="search" autoFocus aria-label="Find project files" placeholder="Filter files" value={query} onChange={e => search(e.target.value)}/></label>
    <div ref={listRef} className="treeRows" role="tree" tabIndex={0} aria-label="Project file tree">
      {error ? <div className="treeEmpty">{error}</div> :
        !paths ? (showSkel ? <div className="treeSkel" aria-busy="true" aria-label="Loading files">
          {SKEL_ROWS.map((w, i) => <div key={i} className="treeSkelRow">
            <span className="treeSkelDot"/>
            <span className="treeSkelBar" style={{ width: w + '%' }}/>
          </div>)}
        </div> : null) :
        !rows.length ? <div className="treeEmpty">No matching files.</div> :
        rows.map((row, idx) => {
          const active = idx === activeIdx
          if (row.kind === 'dir') {
            return <div key={row.key} data-key={row.key} role="treeitem" aria-level={row.depth + 1}
              aria-expanded={row.open} aria-selected={active} data-active={active}
              className="treeRow treeDir" style={{ '--depth': row.depth } as CSSProperties}
              onClick={() => { setActiveKey(row.key); setDirOpen(row.key, !row.open) }}>
              <ChevronRight className="treeChevron" aria-hidden="true"/>
              {row.open ? <FolderOpen className="treeIcon folder" aria-hidden="true"/> : <Folder className="treeIcon folder" aria-hidden="true"/>}
              <span className="treeName">{highlightName(row.name, row.path, normQuery)}</span>
            </div>
          }
          const isAttached = attached.includes(row.path)
          const checked = isAttached || picked.includes(row.path)
          return <div key={row.key} data-key={row.key} role="treeitem" aria-level={row.depth + 1}
            aria-selected={active} data-active={active} data-checked={checked}
            aria-current={row.path === current || undefined} className="treeRow treeFile" title={row.path}
            style={{ '--depth': row.depth } as CSSProperties} onClick={() => go(row)}>
            <input type="checkbox" checked={checked} disabled={isAttached}
              aria-label={'Select ' + row.path} title="Select for a prompt" tabIndex={-1}
              onClick={e => e.stopPropagation()}
              onChange={() => togglePick(row.path)}/>
            {fileIcon(row.name)}
            <span className="treeName">{highlightName(row.name, row.path, normQuery)}</span>
          </div>
        })}
    </div>
    <div className="treeFoot">{picked.length ? <button type="button" className="primary" title="Only paths go to the agent" onClick={() => attach(picked)}>
      <Link2 size={15}/>{editing ? 'Attach to draft' : 'Start a prompt'} · {picked.length}
    </button> : <small>Tick files to use them in a prompt.</small>}</div>
  </aside>
}
