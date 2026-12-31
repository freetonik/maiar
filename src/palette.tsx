import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Code2, File, Image, Layers, MessageSquare, Search, SquareTerminal, StickyNote, X } from 'lucide-react'
import { Mark } from './cards.tsx'
import { agentLabel, type Card, type Group } from './graph.ts'
import { excerpt, fuzzyMatch, type Range } from './fuzzy.ts'
import './palette.css'

export type Command = {
  id: string
  label: string
  icon: ReactNode
  keys?: string
  keywords?: string
  run: () => void
}

type Tab = 'All' | 'Actions' | 'Nodes' | 'Files'
const TABS: readonly Tab[] = ['All', 'Actions', 'Nodes', 'Files']
const MAX_PER_SECTION = 60
const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|svg|avif|ico|bmp)$/i

type ActionItem = { kind: 'action'; key: string; command: Command; titleRanges?: Range[] }
type CardItem = {
  kind: 'card'
  key: string
  card: Card
  title: string
  titleRanges?: Range[]
  detail?: string
  detailRanges?: Range[]
  monoDetail?: boolean
}
type GroupItem = { kind: 'group'; key: string; group: Group; titleRanges?: Range[] }
type FileItem = {
  kind: 'file'
  key: string
  path: string
  name: string
  dir: string
  nameRanges?: Range[]
  dirRanges?: Range[]
}
type RowItem = ActionItem | CardItem | GroupItem | FileItem
type Section = { id: string; label: string; total: number; items: RowItem[] }

type IndexedCard = {
  card: Card
  title: string
  text: string
  agentName: string
  attachments: string[]
}

function Highlight({ text, ranges }: { text: string; ranges?: Range[] }) {
  if (!ranges?.length) return text
  const parts: ReactNode[] = []
  let pos = 0
  for (const [start, end] of ranges) {
    if (start > pos) parts.push(text.slice(pos, start))
    parts.push(<mark key={start} className="pal-mark">{text.slice(start, end)}</mark>)
    pos = end
  }
  if (pos < text.length) parts.push(text.slice(pos))
  return parts
}

function Keys({ keys }: { keys: string }) {
  const parts = keys.trim().split(/\s+/).filter(Boolean)
  return <>{parts.map((part, i) => <kbd key={i} className="pal-kbd">{part}</kbd>)}</>
}

function CardIcon({ card }: { card: Card }) {
  if (card.agent) return <span className="pal-icon"><Mark agent={card.agent}/></span>
  if (card.kind === 'prompt') return <span className="pal-icon pal-icon-prompt"><MessageSquare size={15}/></span>
  if (card.kind === 'group') return <span className="pal-icon pal-icon-group"><Layers size={15}/></span>
  if (card.snippet) return <span className="pal-icon"><Code2 size={15}/></span>
  if (card.terminal) return <span className="pal-icon"><SquareTerminal size={15}/></span>
  if (card.kind === 'resource') {
    const hasImage = card.files?.some(f => f.type.startsWith('image/'))
    return <span className="pal-icon">{hasImage ? <Image size={15}/> : <File size={15}/>}</span>
  }
  return <span className="pal-icon"><StickyNote size={15}/></span>
}

function defaultCardDetail(entry: IndexedCard): { text?: string; mono?: boolean } {
  const { card, agentName, text } = entry
  if (card.draft) return { text: 'Draft' }
  if (card.snippet?.path) return { text: card.snippet.path, mono: true }
  if (card.paths?.length) return { text: card.paths.length === 1 ? card.paths[0] : card.paths.length + ' files', mono: card.paths.length === 1 }
  if (card.files?.length) return { text: card.files.length === 1 ? card.files[0].name : card.files.length + ' files' }
  if (agentName) return { text: agentName }
  if (text && text !== entry.title) return { text: text.slice(0, 80) }
  return {}
}

function splitPathRanges(ranges: Range[], baseStart: number): { nameRanges?: Range[]; dirRanges?: Range[] } {
  const dirEnd = Math.max(0, baseStart - 1)
  const dirRanges: Range[] = []
  const nameRanges: Range[] = []
  for (const [s, e] of ranges) {
    if (s < dirEnd) dirRanges.push([s, Math.min(e, dirEnd)])
    if (e > baseStart) nameRanges.push([Math.max(s, baseStart) - baseStart, e - baseStart])
  }
  return {
    nameRanges: nameRanges.length ? nameRanges : undefined,
    dirRanges: dirRanges.length ? dirRanges : undefined,
  }
}

export function Palette({
  cards,
  groups,
  commands,
  files,
  openCard,
  openGroup,
  openFile,
  preview,
  close,
}: {
  cards: Card[]
  groups: Group[]
  commands: Command[]
  files: () => Promise<string[]>
  openCard: (card: Card) => void
  openGroup: (group: Group) => void
  openFile: (path: string) => void
  preview?: (id: string | undefined) => void
  close: () => void
}) {
  const baseId = useId()
  const listId = baseId + '-list'
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const filesLoader = useRef(files)
  const previewRef = useRef(preview)
  previewRef.current = preview

  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<Tab>('All')
  const [activeKey, setActiveKey] = useState<string>()
  const [filePaths, setFilePaths] = useState<string[]>([])
  const [filesLoading, setFilesLoading] = useState(true)

  const navSource = useRef<'key' | 'mouse' | 'init'>('init')
  const lastPointer = useRef<{ x: number; y: number } | null>(null)
  const backdropDown = useRef(false)
  const closedRef = useRef(false)

  useLayoutEffect(() => {
    const el = dialogRef.current
    if (el && !el.open) el.showModal()
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    let alive = true
    filesLoader.current()
      .then(list => {
        if (!alive) return
        setFilePaths(Array.from(new Set(list)))
        setFilesLoading(false)
      })
      .catch(() => {
        if (!alive) return
        setFilePaths([])
        setFilesLoading(false)
      })
    return () => { alive = false }
  }, [])

  const indexedCards = useMemo<IndexedCard[]>(() => {
    const list: IndexedCard[] = []
    for (let i = cards.length - 1; i >= 0; i--) {
      const card = cards[i]
      const title = card.title || (card.draft ? 'Untitled prompt' : 'Untitled')
      const text = card.text.replace(/\s+/g, ' ').trim()
      const agentName = card.agent ? agentLabel(card.agent) : ''
      const attachments = [
        ...(card.paths ?? []),
        ...(card.files?.map(f => f.name) ?? []),
        ...(card.snippet?.path ? [card.snippet.path] : []),
      ]
      list.push({ card, title, text, agentName, attachments })
    }
    return list
  }, [cards])

  const sections = useMemo<Section[]>(() => {
    const q = query.trim()
    const out: Section[] = []
    const wantActions = tab === 'All' || tab === 'Actions'
    const wantNodes = tab === 'All' || tab === 'Nodes'
    const wantGroups = (tab === 'All' && !!q) || tab === 'Nodes'
    const wantFiles = (tab === 'All' && !!q) || tab === 'Files'

    if (wantActions) {
      if (!q) {
        const items: ActionItem[] = commands.slice(0, MAX_PER_SECTION).map(command => ({
          kind: 'action', key: 'cmd:' + command.id, command,
        }))
        if (items.length) out.push({ id: 'actions', label: 'Actions', total: commands.length, items })
      } else {
        const scored: { item: ActionItem; score: number; order: number }[] = []
        for (let i = 0; i < commands.length; i++) {
          const command = commands[i]
          // Keywords must match as words. Scattered letters would bring up unrelated actions.
          const words = (command.label + ' ' + (command.keywords ?? '')).toLowerCase()
          const loose = fuzzyMatch(q, command.label)
          const labelMatch = loose && loose.ranges.length <= Math.max(1, q.length / 2) ? loose : null
          if (!labelMatch && !q.toLowerCase().split(/\s+/).every(word => words.includes(word))) continue
          const score = labelMatch ? labelMatch.score + 40 : 10
          scored.push({
            item: { kind: 'action', key: 'cmd:' + command.id, command, titleRanges: labelMatch?.ranges },
            score,
            order: i,
          })
        }
        scored.sort((a, b) => b.score - a.score || a.order - b.order)
        if (scored.length) {
          out.push({ id: 'actions', label: 'Actions', total: scored.length, items: scored.slice(0, MAX_PER_SECTION).map(s => s.item) })
        }
      }
    }

    if (wantNodes) {
      if (!q) {
        const items: CardItem[] = indexedCards.slice(0, MAX_PER_SECTION).map(entry => {
          const d = defaultCardDetail(entry)
          return {
            kind: 'card', key: 'card:' + entry.card.id, card: entry.card, title: entry.title,
            detail: d.text, monoDetail: d.mono,
          }
        })
        if (items.length) out.push({ id: 'nodes', label: 'Nodes', total: indexedCards.length, items })
      } else {
        const scored: { item: CardItem; score: number; order: number }[] = []
        const words = q.toLowerCase().split(/\s+/)
        for (let i = 0; i < indexedCards.length; i++) {
          const entry = indexedCards[i]
          const titleMatch = fuzzyMatch(q, entry.title)
          // Any long text contains most letters in order, so its words must match.
          const found = entry.text && words.every(word => entry.text.toLowerCase().includes(word)) ? fuzzyMatch(q, entry.text) : null
          const textMatch = found && found.ranges.length <= words.length ? found : null
          const agentMatch = entry.agentName ? fuzzyMatch(q, entry.agentName) : null
          let attText = ''
          let attMatch: ReturnType<typeof fuzzyMatch> = null
          for (const att of entry.attachments) {
            const m = fuzzyMatch(q, att, { path: true })
            if (m && (!attMatch || m.score > attMatch.score)) { attMatch = m; attText = att }
          }
          if (!titleMatch && !textMatch && !agentMatch && !attMatch) continue

          let score = -1e9
          if (titleMatch) score = Math.max(score, titleMatch.score + 50)
          if (agentMatch) score = Math.max(score, agentMatch.score + 20)
          if (attMatch) score = Math.max(score, attMatch.score + 15)
          if (textMatch) score = Math.max(score, textMatch.score)

          let detail: string | undefined
          let detailRanges: Range[] | undefined
          let monoDetail = false
          if (textMatch && (!titleMatch || textMatch.score > titleMatch.score - 20)) {
            const ex = excerpt(entry.text, textMatch.ranges, 88)
            detail = ex.text
            detailRanges = ex.ranges
          } else if (attMatch) {
            detail = attText
            detailRanges = attMatch.ranges
            monoDetail = true
          } else if (agentMatch) {
            detail = entry.agentName
            detailRanges = agentMatch.ranges
          } else {
            const d = defaultCardDetail(entry)
            detail = d.text
            monoDetail = !!d.mono
          }

          scored.push({
            item: {
              kind: 'card', key: 'card:' + entry.card.id, card: entry.card, title: entry.title,
              titleRanges: titleMatch?.ranges, detail, detailRanges, monoDetail,
            },
            score,
            order: i,
          })
        }
        scored.sort((a, b) => b.score - a.score || a.order - b.order)
        if (scored.length) {
          out.push({ id: 'nodes', label: 'Nodes', total: scored.length, items: scored.slice(0, MAX_PER_SECTION).map(s => s.item) })
        }
      }
    }

    if (wantGroups && groups.length) {
      if (!q) {
        const items: GroupItem[] = groups.slice(0, MAX_PER_SECTION).map(group => ({
          kind: 'group', key: 'group:' + group.id, group,
        }))
        out.push({ id: 'groups', label: 'Groups', total: groups.length, items })
      } else {
        const scored: { item: GroupItem; score: number; order: number }[] = []
        for (let i = 0; i < groups.length; i++) {
          const group = groups[i]
          const m = fuzzyMatch(q, group.name)
          if (!m) continue
          scored.push({ item: { kind: 'group', key: 'group:' + group.id, group, titleRanges: m.ranges }, score: m.score, order: i })
        }
        scored.sort((a, b) => b.score - a.score || a.order - b.order)
        if (scored.length) {
          out.push({ id: 'groups', label: 'Groups', total: scored.length, items: scored.slice(0, MAX_PER_SECTION).map(s => s.item) })
        }
      }
    }

    if (wantFiles && filePaths.length) {
      if (!q) {
        const items: FileItem[] = filePaths.slice(0, MAX_PER_SECTION).map(path => {
          const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
          return {
            kind: 'file', key: 'file:' + path, path,
            name: slash === -1 ? path : path.slice(slash + 1),
            dir: slash > 0 ? path.slice(0, slash) : '',
          }
        })
        out.push({ id: 'files', label: 'Files', total: filePaths.length, items })
      } else {
        const scored: { path: string; score: number; ranges: Range[]; order: number }[] = []
        for (let i = 0; i < filePaths.length; i++) {
          const path = filePaths[i]
          const m = fuzzyMatch(q, path, { path: true })
          if (m) scored.push({ path, score: m.score, ranges: m.ranges, order: i })
        }
        scored.sort((a, b) => b.score - a.score || a.order - b.order)
        if (scored.length) {
          const items: FileItem[] = scored.slice(0, MAX_PER_SECTION).map(({ path, ranges }) => {
            const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
            const baseStart = slash + 1
            const { nameRanges, dirRanges } = splitPathRanges(ranges, baseStart)
            return {
              kind: 'file', key: 'file:' + path, path,
              name: slash === -1 ? path : path.slice(baseStart),
              dir: slash > 0 ? path.slice(0, slash) : '',
              nameRanges, dirRanges,
            }
          })
          out.push({ id: 'files', label: 'Files', total: scored.length, items })
        }
      }
    }

    return out
  }, [query, tab, commands, indexedCards, groups, filePaths])

  const flat = useMemo(() => sections.flatMap(s => s.items), [sections])
  const activeIndex = useMemo(() => {
    if (!flat.length) return -1
    if (activeKey) {
      const idx = flat.findIndex(item => item.key === activeKey)
      if (idx !== -1) return idx
    }
    return 0
  }, [flat, activeKey])
  const active = activeIndex >= 0 ? flat[activeIndex] : undefined
  const activeDomId = active ? baseId + '-opt-' + activeIndex : undefined

  const previewId = active?.kind === 'card' ? active.card.id : undefined
  useEffect(() => {
    if (!closedRef.current) previewRef.current?.(previewId)
  }, [previewId])
  useEffect(() => () => {
    if (!closedRef.current) {
      closedRef.current = true
      previewRef.current?.(undefined)
    }
  }, [])

  useLayoutEffect(() => {
    if (navSource.current !== 'key' || !activeDomId) return
    if (activeIndex === 0 && listRef.current) listRef.current.scrollTop = 0
    else document.getElementById(activeDomId)?.scrollIntoView({ block: 'nearest' })
  }, [activeDomId, activeIndex])

  function dismiss() {
    if (closedRef.current) return
    closedRef.current = true
    previewRef.current?.(undefined)
    close()
  }

  function runItem(item: RowItem) {
    dismiss()
    if (item.kind === 'action') item.command.run()
    else if (item.kind === 'card') openCard(item.card)
    else if (item.kind === 'group') openGroup(item.group)
    else openFile(item.path)
  }

  function changeTab(next: Tab) {
    setTab(next)
    setActiveKey(undefined)
    navSource.current = 'init'
    if (listRef.current) listRef.current.scrollTop = 0
    inputRef.current?.focus()
  }

  function onKeyDown(e: React.KeyboardEvent) {
    e.stopPropagation()
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      dismiss()
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      const i = TABS.indexOf(tab)
      changeTab(TABS[(i + (e.shiftKey ? -1 : 1) + TABS.length) % TABS.length])
      return
    }
    if (!flat.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      navSource.current = 'key'
      const next = (activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length
      setActiveKey(flat[next].key)
    } else if (e.key === 'Home') {
      e.preventDefault()
      navSource.current = 'key'
      setActiveKey(flat[0].key)
    } else if (e.key === 'End') {
      e.preventDefault()
      navSource.current = 'key'
      setActiveKey(flat[flat.length - 1].key)
    } else if (e.key === 'Enter' && active) {
      e.preventDefault()
      runItem(active)
    }
  }

  function onListPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'touch') return
    const prev = lastPointer.current
    if (prev && prev.x === e.clientX && prev.y === e.clientY) return
    if (!prev && e.movementX === 0 && e.movementY === 0) {
      lastPointer.current = { x: e.clientX, y: e.clientY }
      return
    }
    lastPointer.current = { x: e.clientX, y: e.clientY }
    const row = (e.target as Element).closest<HTMLElement>('[data-pal-key]')
    const key = row?.dataset.palKey
    if (key && key !== active?.key) {
      navSource.current = 'mouse'
      setActiveKey(key)
    }
  }

  let optionCursor = 0
  const emptyText = filesLoading && tab === 'Files'
    ? 'Loading project files…'
    : query.trim()
      ? 'No matching results.'
      : tab === 'Files'
        ? 'No project files found.'
        : 'Nothing to show.'

  return <dialog
    ref={dialogRef}
    className="pal-dialog"
    aria-label="Command palette"
    onCancel={e => { e.preventDefault(); dismiss() }}
    onPointerDown={e => { backdropDown.current = e.target === e.currentTarget }}
    onClick={e => {
      if (backdropDown.current && e.target === e.currentTarget) dismiss()
      backdropDown.current = false
    }}
    onKeyDown={onKeyDown}
  >
    <div className="pal-head">
      <Search size={16} className="pal-search-icon" aria-hidden="true"/>
      <input
        ref={inputRef}
        className="pal-input"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={true}
        aria-controls={listId}
        aria-activedescendant={activeDomId}
        aria-label="Search commands, nodes, groups, and files"
        placeholder="Type a command or search…"
        value={query}
        onChange={e => {
          setQuery(e.target.value)
          setActiveKey(undefined)
          navSource.current = 'init'
          if (listRef.current) listRef.current.scrollTop = 0
        }}
      />
      {query && <button type="button" className="pal-clear" aria-label="Clear search" onClick={() => {
        setQuery('')
        setActiveKey(undefined)
        navSource.current = 'init'
        if (listRef.current) listRef.current.scrollTop = 0
        inputRef.current?.focus()
      }}><X size={14}/></button>}
      <kbd className="pal-kbd">Esc</kbd>
    </div>

    <div className="pal-tabs" role="tablist" aria-label="Filter sections">
      {TABS.map(name => <button
        key={name}
        type="button"
        role="tab"
        tabIndex={-1}
        aria-selected={tab === name}
        className="pal-tab"
        onMouseDown={e => e.preventDefault()}
        onClick={() => changeTab(name)}
      >{name}</button>)}
      <span className="pal-tab-hint" aria-hidden="true"><kbd className="pal-kbd">Tab</kbd></span>
    </div>

    <div
      ref={listRef}
      id={listId}
      className="pal-list"
      role="listbox"
      aria-label="Results"
      onPointerMove={onListPointerMove}
    >
      {sections.length ? sections.map(section => {
        const headingId = baseId + '-sec-' + section.id
        return <div key={section.id} className="pal-group" role="group" aria-labelledby={headingId}>
          <div id={headingId} className="pal-section" role="presentation">
            <span>{section.label}</span>
            {section.total > section.items.length && <span className="pal-section-count">{section.items.length} of {section.total}</span>}
          </div>
          {section.items.map(item => {
            const idx = optionCursor++
            const rowId = baseId + '-opt-' + idx
            const isActive = idx === activeIndex
            return <div
              key={item.key}
              id={rowId}
              role="option"
              aria-selected={isActive}
              data-pal-key={item.key}
              className={'pal-row' + (isActive ? ' pal-active' : '')}
              onMouseDown={e => e.preventDefault()}
              onClick={() => runItem(item)}
            >
              {item.kind === 'action' ? <>
                <span className="pal-icon pal-icon-action">{item.command.icon}</span>
                <span className="pal-main">
                  <span className="pal-title"><Highlight text={item.command.label} ranges={item.titleRanges}/></span>
                </span>
                {item.command.keys && <span className="pal-meta"><Keys keys={item.command.keys}/></span>}
              </> : item.kind === 'card' ? <>
                <CardIcon card={item.card}/>
                <span className={'pal-main' + (item.detail ? ' pal-has-detail' : '')}>
                  <span className="pal-title"><Highlight text={item.title} ranges={item.titleRanges}/></span>
                  {item.detail && <span className={'pal-detail' + (item.monoDetail ? ' pal-mono' : '')}>
                    <Highlight text={item.detail} ranges={item.detailRanges}/>
                  </span>}
                </span>
                <time className="pal-meta">{item.card.time}</time>
              </> : item.kind === 'group' ? <>
                <span className="pal-icon pal-icon-group"><Layers size={15}/></span>
                <span className="pal-main">
                  <span className="pal-title"><Highlight text={item.group.name} ranges={item.titleRanges}/></span>
                </span>
                <span className="pal-meta">{item.group.members.length} {item.group.members.length === 1 ? 'node' : 'nodes'}</span>
              </> : <>
                <span className="pal-icon">{IMAGE_EXT.test(item.name) ? <Image size={15}/> : <File size={15}/>}</span>
                <span className={'pal-main' + (item.dir ? ' pal-has-detail' : '')}>
                  <span className="pal-title"><Highlight text={item.name} ranges={item.nameRanges}/></span>
                  {item.dir && <span className="pal-detail pal-mono"><Highlight text={item.dir} ranges={item.dirRanges}/></span>}
                </span>
              </>}
            </div>
          })}
        </div>
      }) : <div className="pal-empty" role="status">{emptyText}</div>}
    </div>

    <div className="pal-foot" aria-hidden="true">
      <span className="pal-hint"><kbd className="pal-kbd">↑</kbd><kbd className="pal-kbd">↓</kbd> Navigate</span>
      <span className="pal-hint"><kbd className="pal-kbd">↵</kbd> Open</span>
      <span className="pal-hint"><kbd className="pal-kbd">Tab</kbd> Filter</span>
      {filesLoading && <span className="pal-status">Loading files…</span>}
    </div>
  </dialog>
}
