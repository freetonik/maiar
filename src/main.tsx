import { lazy, Suspense, useCallback, useMemo, useState, useRef, useEffect, useLayoutEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, Check, ChevronDown, CircleHelp, Columns2, CornerDownRight, Expand, FileCode2, Focus, FolderTree, GitBranch, Layers, Maximize, Minus, Paperclip, Pencil, Plus, RotateCcw, Search, SquareDashedMousePointer, Trash2, X } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './styles.css'
import { addContext, alternatives, busy, contextIds, detailLevel, discardDraft, fit, moveCards, now, overview, place, quotedText, related, sessionEntry, simulate, size, turn, uid, visible, zoomAt,
  type Card, type Group, type Session, type Point, type Project, type Camera } from './graph.ts'
import { groupLayout, remainingGroups } from './groups.ts'
import { GroupForm, NodeGroup } from './group-ui.tsx'
import { proposals, type Tab } from './code.tsx'
import { FilePicker, FileBar, FilePins } from './history-ui.tsx'
import { ProjectFiles } from './project-files.tsx'
import type { History } from './file-history.ts'
import type { Excerpt } from './diff-context.ts'
import { DiffContext, ExcerptChip } from './diff-lines.tsx'
import { Editor, ContextPicker } from './drafts.tsx'
import { Header, Tile, Content, FileChip } from './cards.tsx'
import { LinkPreview, Links, MapView, usePan } from './canvas.tsx'
import { load, save, read, original, workspace } from './store.ts'
import { continuation, livePrompt, projectPaths } from './live.ts'
import { QuoteAction } from './quote.tsx'

type Menu = 'sessions' | 'agents' | 'drafts' | 'tree' | { card: Card; at: Point } | null
type Modal = 'help' | 'search' | 'context' | 'discard' | 'delete' | { view: Card[]; tab?: Tab; highlight?: Excerpt } | { session: string } | null
  | { group: Group | null } | { files: History[] } | { file: History; pair: [number, number] | [string, string]; highlight?: Excerpt }
type View = { cam: Camera; selected: string; focus: boolean }
const CompareView = lazy(() => import('./compare-view.tsx'))

function frame(cards: Card[]) {
  return fit(cards, innerWidth, innerHeight, innerWidth < 700 ? 1 : 1.12)
}

function ModalWindow({ children, close, anchor, cam }: { children: ReactNode; close: () => void; anchor?: Card; cam: Camera }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const origin = useRef('')
  const closing = useRef(false)
  useLayoutEffect(() => {
    const el = dialog.current!
    if (!el.open) el.showModal()
    if (!anchor) return
    const x = cam.x + anchor.x * cam.zoom, y = cam.y + anchor.y * cam.zoom
    const w = size(anchor).w * cam.zoom, h = size(anchor).h * cam.zoom
    let first = true
    function position() {
      if (closing.current) return
      const width = el.offsetWidth, height = el.offsetHeight
      const left = el.offsetLeft, top = el.offsetTop
      const visible = x + w > 0 && y + h > 0 && x < innerWidth && y < innerHeight
      if (!visible || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      origin.current = `translate(${x-left}px,${y-top}px) scale(${w/width},${h/height})`
      if (first && !el.querySelector('[aria-busy]')) {
        el.animate([{ transform: origin.current, opacity: .6 }, { transform: 'none', opacity: 1 }], { duration: 190, easing: 'ease-out' })
        first = false
      }
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(el)
    return () => {
      observer.disconnect()
      el.getAnimations().forEach(a => a.cancel())
    }
  }, [anchor, cam])
  function dismiss() {
    if (closing.current) return
    if (!anchor || !origin.current) return close()
    closing.current = true
    const el = dialog.current!
    const { transform, opacity } = getComputedStyle(el)
    el.getAnimations().forEach(a => a.cancel())
    // Hold the final frame until React removes the dialog.
    const animation = el.animate([{ transform, opacity }, { transform: origin.current, opacity: 0 }], { duration: 135, easing: 'ease-in', fill: 'forwards' })
    animation.onfinish = close
  }
  return <dialog ref={dialog} className={anchor ? 'nodeDetail ' + anchor.kind : ''} onCancel={e => { e.preventDefault(); dismiss() }}
    onClick={e => { if (e.target === e.currentTarget) dismiss() }}>
    <div className="window"><button className="close" title="Close" onClick={dismiss}><X size={19}/></button>{children}</div>
  </dialog>
}

function App({ initial }: { initial: Project }) {
  const [project, setProject] = useState(initial)
  const { cards, sessions, groups } = project
  const [session, switchSession] = useState<Session>(() => {
    const id = new URLSearchParams(location.search).get('session')
    return sessions.find(s => s.id === id && s.root) ?? overview
  })
  const views = useRef(new Map<string, View>())
  const entry = cards.find(c => c.id === (session.root ?? 'pending')) ?? cards[cards.length - 1]
  function initialView(target: Session, start?: Card) {
    const nodes = innerWidth < 700 && start ? [start] : sessionEntry(cards, target, innerWidth < 700)
    if (!groups?.length) return frame(nodes)
    const { hidden } = groupLayout(visible(cards,target),groups)
    return frame(nodes.map(c => hidden.get(c.id) ?? c))
  }
  const [selection, setSelection] = useState(() => entry && !groups?.some(g => g.collapsed && g.members.includes(entry.id)) ? [entry.id] : [])
  const [selecting, setSelecting] = useState(false)
  const selected = selection[0] ?? ''
  const multi = selection.length > 1
  const select = useCallback((id: string) => {
    setSelection(ids => ids.length === 1 && ids[0] === id ? ids : id ? [id] : [])
    setSelecting(false)
  }, [])
  const [cam, setCam] = useState(() => initialView(session,entry))
  const runs = useRef(new Map<string,AbortController>())
  const [focus, setFocus] = useState(false)
  const [trail, setTrail] = useState<{ file: History; cam: Camera; selection: string[] }>()
  const [menu, setMenu] = useState<Menu>(null)
  const [modal, setModal] = useState<Modal>(null)
  const [query, search] = useState('')
  const [error, fail] = useState('')
  const [dropping, dragOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const byId = useMemo(() => new Map(cards.map(c => [c.id, c])), [cards])
  const sessionCards = useMemo(() => visible(cards, session), [cards, session])
  const matches = useMemo(() => trail?.file.steps.map(s => byId.get(s.id)!), [trail, byId])
  // Draft widths depend on the viewport, so refresh cached tiles and links on resize.
  const { shown, layout, frames, hidden } = useMemo(() => matches
    ? groupLayout([...new Set([...sessionCards, ...matches])])
    : groupLayout(sessionCards,groups), [sessionCards, matches, groups, innerWidth])
  const current = hidden.has(selected) ? undefined : byId.get(selected)
  const root = session.root ? byId.get(session.root) : undefined
  const promptRoot = root && !hidden.has(root.id) ? root : undefined
  const grouped = useMemo(() => new Set(groups?.flatMap(g => g.members)),[groups])
  const canGroup = multi && selection.every(id => !grouped.has(id))
  const editing = current?.draft ? current : undefined
  const diffContext = current?.excerpt && !current.omitParent
  const inputs = editing ? contextIds(editing) : []
  const drafts = shown.filter(c => c.draft)
  const level = detailLevel(cam.zoom)
  const miniature = level === 'miniature'
  const labels = sessions.filter(s => s.root && s !== session && shown.includes(byId.get(s.root)!))
  const path = useMemo(() => {
    if (matches) return new Set(matches.map(c => c.id))
    if (!focus || !current) return null
    const ids = related(cards,selection,true)
    for (const id of related(cards,selection)) ids.add(id)
    for (const id of ids) byId.get(id)?.refs?.forEach(ref => ids.add(ref))
    for (const [id,group] of hidden) if (ids.has(id)) ids.add(group.id)
    return ids
  }, [byId, cards, current, focus, selection, matches, hidden])

  useEffect(() => {
    if (project === initial) return
    const timer = setTimeout(() => save(project).catch(() => fail('Browser storage failed. Changes may be lost on reload.')), 120)
    return () => clearTimeout(timer)
  }, [initial, project])

  const show = useCallback((card: Card) => {
    select(card.id)
    setCam(frame([card]))
    setModal(null)
    setMenu(null)
  }, [])
  function saveGroup(group: Group) {
    setProject(p => {
      const list = p.groups ?? []
      return { ...p, groups:list.some(g => g.id === group.id)
        ? list.map(g => g.id === group.id ? group : g) : [...list,group] }
    })
    if (group.collapsed && selection.some(id => group.members.includes(id))) select('')
    setModal(null)
  }
  function reveal(card: Card) {
    const group = groups?.find(g => g.collapsed && g.members.includes(card.id))
    if (group) saveGroup({ ...group, collapsed:false })
    show(card)
  }
  function locateGroup(group: Group) {
    const members = group.members.map(id => byId.get(id)!)
    if (!members.every(c => sessionCards.includes(c))) changeSession(overview)
    setTrail(undefined)
    select('')
    setFocus(false)
    setCam(frame(groupLayout(members,[group]).layout))
    setModal(null)
  }
  useEffect(() => {
    if (level === 'full' && editing) document.getElementById('draft-' + editing.id)?.focus({ preventScroll: true })
  }, [editing?.id, level])
  function changeSession(target: Session, goTo?: Card) {
    views.current.set(session.id, { cam: trail?.cam ?? cam, selected: trail?.selection[0] ?? selected, focus })
    setTrail(undefined)
    const last = views.current.get(target.id)
    switchSession(target)
    setMenu(null)
    setModal(null)
    setFocus(last?.focus ?? false)
    const id = last?.selected ?? target.root ?? ''
    select(groups?.some(g => g.collapsed && g.members.includes(id)) ? '' : id)
    setCam(last?.cam ?? initialView(target))
    if (goTo) {
      reveal(goTo)
      if (target === overview && innerWidth >= 700) {
        setCam(frame(cards.filter(c => c === goTo || goTo.parents.includes(c.id))))
      }
    }
  }
  function locate(card: Card) {
    if (!sessionCards.includes(card)) return changeSession(overview,card)
    setTrail(undefined)
    reveal(card)
  }
  function newSession(name: string, entry?: string) {
    const next = { id: uid(), name, root: entry }
    setProject({ ...project, sessions: [...sessions, next] })
    changeSession(next, entry ? byId.get(entry) : undefined)
  }
  function update(id: string, changes: Partial<Card>) {
    setProject(p => ({ ...p, cards: p.cards.map(c => c.id === id ? { ...c, ...changes } : c) }))
  }
  function branch(parent?: Card, refs: string[] = parent === current ? selection.slice(1) : [], excerpt?: Excerpt, quote?: string) {
    setTrail(undefined)
    const draft: Card = {
      id: uid(), kind: 'prompt', title: quote?.trim().slice(0,40) || 'Untitled prompt', time: now(),
      text: quote ? quotedText(quote) : '', omitParent: !!quote,
      ...(workspace ? continuation(cards, parent) : { draft: ['Claude'] as const }),
      parents: parent && !parent.draft ? [parent.id] : [], refs: refs.filter(id => id !== parent?.id), session: session.id, x: 0, y: 0, excerpt,
    }
    const { w, h } = size(draft)
    draft.x = parent ? parent.x + size(parent).w + 72 : editing?.x ?? (innerWidth/2 - cam.x)/cam.zoom - w/2
    draft.y = parent ? parent.y + (size(parent).h - h)/2 : editing?.y ?? (innerHeight/2 - cam.y)/cam.zoom - h/2
    const group = [draft, ...contextIds(draft).map(id => byId.get(id)!)]
    if (quote && parent) group.push(parent)
    if (parent && refs.length) {
      const anchors = group.slice(1)
      draft.x = Math.max(...anchors.map(c => c.x + size(c).w)) + 80
      draft.y = anchors.reduce((y,c) => y + c.y + size(c).h/2, 0) / anchors.length - h/2
    }
    place(cards, draft)
    setProject(p => ({ ...p, cards: [...p.cards, draft] }))
    show(draft)
    if (editing && editing.parents[0] === parent?.id && frame([...group, editing]).zoom >= .82) group.push(editing)
    const view = frame(group)
    if (view.zoom >= (excerpt || quote ? .65 : .82)) setCam(view)
    if (quote) requestAnimationFrame(() => {
      const field = document.getElementById('draft-' + draft.id) as HTMLTextAreaElement | null
      field?.setSelectionRange(draft.text.length,draft.text.length)
      if (field) field.scrollTop = field.scrollHeight
    })
    return draft
  }
  function newPrompt() {
    branch(editing ? byId.get(editing.parents[0]) : current ?? promptRoot, selection.slice(1))
  }
  function connect(draft: Card, id?: string) {
    if (!id) { setModal('context'); return }
    setProject(p => ({ ...p, cards: p.cards.map(c => c.id === draft.id && c.draft ? addContext(c, id) : c) }))
  }
  function toggleContext(draft: Card, id: string) {
    if (!contextIds(draft).includes(id)) connect(draft, id)
    else if (draft.parents.includes(id)) update(draft.id, { omitParent: true })
    else update(draft.id, { refs: draft.refs?.filter(ref => ref !== id) })
    setMenu(null)
  }
  // Removes the node, everything downstream of it, and any context links pointing at them.
  function removeNode(id: string) {
    const doomed = related(cards, id)
    for (const gone of doomed) runs.current.get(gone)?.abort()
    const parent = byId.get(id)?.parents.find(p => !doomed.has(p))
    const kept = cards.filter(c => !doomed.has(c.id)).map(c => c.refs?.some(ref => doomed.has(ref))
      ? { ...c, refs: c.refs.filter(ref => !doomed.has(ref)) } : c)
    const updated = sessions.map(s => s.root && doomed.has(s.root) ? { ...s, root: undefined } : s)
    setTrail(undefined)
    setProject({ cards: kept, sessions: updated, groups:remainingGroups(groups,doomed) })
    switchSession(updated.find(s => s.id === session.id) ?? overview)
    select(parent && !hidden.has(parent) ? parent : '')
    setModal(null)
    setMenu(null)
  }
  async function run(card: Card, prompt: string) {
    const controller = new AbortController()
    runs.current.set(card.id, controller)
    try {
      const response = await fetch('/agent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent: card.agent, prompt, project: workspace?.cwd, requested: card.requested }), signal: controller.signal,
      })
      if (!response.ok) throw new Error(await response.text() || 'Agent request failed.')
      update(card.id, { run: 'Running', text: 'Working in the checkout…' })
      const { answer, error, warning, files, actualModel } = await response.json()
      update(card.id, { run: error ? 'Failed' : 'Complete', text: [error || answer,warning].filter(Boolean).join('\n\n'),
        changes: files, actualModel, time: now() })
    } catch (e) {
      update(card.id, controller.signal.aborted ? { run: 'Stopped', text: 'Stopped by you.' } :
        { run: 'Failed', text: String(e) })
    } finally {
      runs.current.delete(card.id)
    }
  }
  function send(draft: Card) {
    const text = draft.text.trim()
    if (!text || !draft.draft) return
    let request = ''
    try { if (workspace) request = livePrompt(draft, byId) }
    catch (e) { fail(String(e)); return }
    const [prompt, ...results] = turn(cards, draft, text, draft.refs ?? [], draft.draft, undefined, !!workspace)
    const next = [...cards.map(c => c === draft ? prompt : c), ...results]
    const updated = sessions.map(s => s.id === draft.session && !s.root && s.id !== overview.id ? { ...s, root: prompt.id } : s)
    if (session.id === draft.session) switchSession(updated.find(s => s.id === session.id)!)
    setProject({ ...project, cards: next, sessions: updated })
    if (workspace) for (const result of results) void run(result, request)
    select(results[0].id)
    const view = frame([prompt, ...results])
    setCam(innerWidth < 700 ? frame([results[0]]) : detailLevel(view.zoom) === 'full' ? view : frame(results))
    setMenu(null)
  }
  function retry(card: Card) {
    if (!card.agent) return
    const parent = byId.get(card.parents[0])!
    let result: Card
    if (workspace && card.run) {
      const [,reply] = turn(cards, parent, parent.text, parent.refs ?? [], [card.agent], undefined, true)
      result = reply
      void run(result, livePrompt(parent,byId))
    } else {
      if (card.agent === 'Codex') return
      result = simulate(cards, parent, card.agent, card)
    }
    setProject({ ...project, cards: [...cards, result] })
    setMenu(null)
    if (card.id === session.root) changeSession(overview)
    setCam(frame([card, result]))
    select(result.id)
  }
  function attachProject(paths: string[], target?: Card) {
    const draft = target?.draft ? target : branch(target)
    const existing = projectPaths(draft,byId)
    const fresh = paths.filter(path => !existing.includes(path)).sort()
    setMenu(null)
    if (!fresh.length) return
    const same = shown.find(c => c.paths?.length === fresh.length && c.paths.every((p,i) => fresh[i] === p))
    const group = same ?? place([...cards,draft], {
      id:uid(), kind:'resource', paths:fresh, parents:[], session:session.id, time:now(),
      title:fresh.length === 1 ? fresh[0].split('/').at(-1)! : fresh.length + ' project files',
      text:'Only these paths go into the prompt. The agent can read the files in the checkout.', x:draft.x-370, y:draft.y+64,
    })
    setProject(p => ({ ...p, cards: [...p.cards.map(c => c.id === draft.id ? addContext(c,group.id) : c), ...(same ? [] : [group])] }))
    show(draft)
    const view = frame([group,draft])
    if (view.zoom >= .65) setCam(view)
  }
  async function importFiles(list: File[], at?: Point, target?: Card) {
    if (!list.length) return
    const draft = target && (target.draft ? target : branch(target))
    try {
      const files = await Promise.all(list.map(read))
      const group: Card = { id: uid(), kind: 'resource', session: session.id, files, title: files.length === 1 ? files[0].name : 'Local collection',
        text: 'Stored in this browser', parents: [], time: now(),
        x: draft ? draft.x - 370 : (at!.x-cam.x)/cam.zoom - 145, y: draft ? draft.y : (at!.y-cam.y)/cam.zoom - 111 }
      place(draft ? [...cards, draft] : cards, group)
      setProject(p => ({ ...p, cards: [...p.cards.map(c => c.id === draft?.id && c.draft ? { ...c, refs: [...c.refs ?? [], group.id] } : c), group] }))
      if (draft) select(draft.id)
      else if ((group.y + size(group).h) * cam.zoom + cam.y > innerHeight - 80) setCam(frame([group]))
    } catch { fail('The browser could not read these files.') }
  }

  const index = Math.max(0, matches?.findIndex(c => c.id === selected) ?? 0)
  function follow(file: History, at = 0) {
    const nodes = file.steps.map(s => byId.get(s.id)!)
    setTrail({ file, cam: trail?.cam ?? cam, selection: trail?.selection ?? selection })
    setModal(null)
    setMenu(null)
    select(nodes[at].id)
    setCam(frame(nodes))
  }
  async function files(card?: Card, position?: number) {
    const { fileHistories } = await import('./file-history.ts')
    const list = fileHistories(cards, proposals)
    if (card) {
      const file = list.find(f => f.steps.some(s => s.id === card.id && s.index === position))!
      follow(file, file.steps.findIndex(s => s.id === card.id))
    } else {
      const ids = new Set(sessionCards.map(c => c.id))
      setModal({ files: list.filter(f => f.steps.some(s => ids.has(s.id))) })
    }
  }
  const diffActions = useMemo(() => ({
    highlight: modal && typeof modal === 'object' && 'highlight' in modal ? modal.highlight : undefined,
    ask(part: Excerpt) { branch(byId.get(part.node), [], part) },
    async revisit(part: Excerpt) {
      setMenu(null)
      if (part.pair) {
        const { fileHistories } = await import('./file-history.ts')
        const file = fileHistories(cards, proposals).find(f => f.steps.some(s => s.id === part.node && s.index === part.index))!
        setModal({ file, pair: part.pair, highlight: part })
      } else {
        setModal({ view: [byId.get(part.node)!], tab: { mode: 'Diff', index: part.index }, highlight: part })
      }
    },
  }), [cards,session,modal,selection])
  function exitHistory() {
    if (!trail) return
    setCam(trail.cam)
    setSelection(trail.selection)
    setTrail(undefined)
  }
  const navigation = trail && matches && {
    file: trail.file, index,
    jump: (i: number) => show(matches[i]),
    compare: (a: number, b: number) => setModal({ file: trail.file, pair: [a,b] }),
  }
  const { connection, rectangle, cancelLink, ...pan } = usePan({ cam, setCam, cards: shown, frames, connect, selection,
    move: (origins, delta) => setProject(p => ({ ...p, cards: moveCards(p.cards, origins, delta) })),
    selectArea: trail ? undefined : ids => {
      if (!ids.length) return
      setSelection(prev => [...new Set([...(editing ? [] : prev), ...ids])])
      setSelecting(true)
    }, select(id, additive) {
    if (matches && navigation) {
      const i = matches.findIndex(c => c.id === id)
      if (i !== -1 && additive && i !== index) navigation.compare(index,i)
      else if (i !== -1) select(id)
      return
    }
    if (id && (additive || selecting) && !byId.get(id)?.draft) {
      setSelection(ids => editing ? [id] : ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id])
    } else if (id || !focus) select(id)
    setMenu(null)
  } })
  const open = useCallback((card: Card, tab?: Tab) => {
    const step = trail?.file.steps.find(s => s.id === card.id)
    if (step) select(card.id)
    setMenu(null)
    setModal({ view: [card], tab: step ? { mode: 'Diff', index: step.index } : tab })
  }, [trail, select])
  function preview(card: Card) {
    if (!card.draft) open(card)
    else if (shown.includes(card)) show(card)
    else changeSession(overview, card)
  }
  const inspect = useCallback((card: Card) => {
    if (trail?.file.steps.some(s => s.id === card.id)) open(card)
    else if (card.draft || detailLevel(frame([card]).zoom) === 'full') show(card)
    else open(card)
  }, [show, open, trail])
  const actions = useCallback((card: Card, at: Point) => setMenu({ card, at }), [])
  function toggle(key: Menu) { setMenu(key === menu ? null : key) }
  function toggleFocus() {
    if (!current) select(shown.at(-1)?.id ?? '')
    setFocus(!focus)
  }
  function zoom(amount: number) { setCam(zoomAt(cam, amount, { x: innerWidth/2, y: innerHeight/2 - 40 })) }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (modal) return
      if (connection) {
        if (e.key === 'Escape') cancelLink()
        return
      }
      if (e.key === 'Escape') {
        if (menu) setMenu(null)
        else if (trail) exitHistory()
        else if (multi || selecting) select('')
        else if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur()
        else if (focus) setFocus(false)
        else select('')
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        search('')
        setModal('search')
      }
      if (canGroup && !trail && (e.ctrlKey || e.metaKey) && e.key === 'g') {
        e.preventDefault()
        setModal({group:null})
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'f' && !trail) toggleFocus()
      if (e.key === '0') setCam(frame(matches ?? layout))
      if (e.key === '?') setModal('help')
      if (e.key === '/') { e.preventDefault(); newPrompt() }
    }
    const resize = () => setCam(frame(current && (innerWidth < 700 || session.root) ? [current] : layout))
    window.addEventListener('keydown', key)
    window.addEventListener('resize', resize)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('resize', resize) }
  })
  const targetId = connection?.target
  const anchor = modal && typeof modal === 'object' && 'view' in modal && modal.view.length === 1 ? modal.view[0] : undefined
  const tiles = useMemo(() => shown.map(c => <Tile key={c.id} card={c} selected={anchor ? anchor.id === c.id : selection.includes(c.id)} level={level}
    order={multi || selecting ? selection.indexOf(c.id) + 1 : 0}
    target={targetId === c.id && selected !== c.id}
    included={inputs.includes(c.id)} dim={!!path && !path.has(c.id) && targetId !== c.id} inspect={inspect} expand={open} menu={actions}
    context={c.draft ? () => { select(c.id); setModal('context') } : undefined}
    stop={busy(c) ? () => runs.current.get(c.id)?.abort() : undefined}
    branch={!anchor && current === c && !c.draft && !busy(c) ? () => branch(c) : undefined}>
    {c.draft && level === 'full' ? <Editor card={c} byId={byId} picking={editing === c && menu === 'agents'}
      activate={() => select(c.id)} update={changes => update(c.id, changes)} preview={preview}
      toggle={id => toggleContext(c, id)} context={() => setModal('context')} upload={() => picker.current?.click()} tree={() => toggle('tree')}
      pick={() => { select(c.id); toggle('agents') }} send={() => send(c)} discard={() => setModal('discard')}/> : null}
  </Tile>), [shown, selection, selecting, level, path, menu, session, targetId, open, anchor])

  const action = typeof menu === 'object' && menu?.card
  const downstream = modal === 'delete' ? related(cards,selected).size - 1 : 0
  const peers = action && (action.run || action.agent !== 'Codex') && alternatives(cards, action)
  const proposal = current?.kind === 'patch' ? current : cards.find(c => c.kind === 'patch' && c.parents.includes(selected))
  const patches = proposal ? alternatives(cards, proposal) : []
  return <DiffContext.Provider value={diffActions}><main className={trail ? 'tracing' : ''} onPointerDown={e => { if (!(e.target as Element).closest('.popup,.trigger')) setMenu(null) }}
    onDragOver={e => { e.preventDefault(); dragOver(e.dataTransfer.types.includes('Files')) }} onDragLeave={e => { if (!e.relatedTarget) dragOver(false) }}
    onDrop={e => {
      e.preventDefault()
      dragOver(false)
      const target = byId.get((e.target as HTMLElement).closest('article')?.dataset.card ?? '')
      const path = e.dataTransfer.getData('application/x-maiar-file')
      if (workspace && path) attachProject([path],target ?? editing)
      else importFiles(Array.from(e.dataTransfer.files), { x: e.clientX, y: e.clientY }, target)
    }}>
    <div {...pan} style={{ backgroundPosition: cam.x + 'px ' + cam.y + 'px', backgroundSize: (24 * cam.zoom < 12 ? 24 : 24 * cam.zoom) + 'px ' + (24 * cam.zoom < 12 ? 24 : 24 * cam.zoom) + 'px' }}>
      <div className={'world ' + level} style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})` }}>
        {frames.map(f => <NodeGroup key={f.group.id} frame={f}
          dim={!!path && !f.members.some(c => path.has(c.id))}
          toggle={() => saveGroup({...f.group,collapsed:!f.group.collapsed})}
          edit={() => setModal({group:f.group})}/>)}
        <Links selected={anchor ?? current} cards={layout} path={path} zoom={cam.zoom}/>
        {tiles}
      </div>
      {navigation && <FilePins {...navigation} cam={cam} byId={byId}/>}
      {!trail && level !== 'full' && cam.zoom >= .075 && labels.map(s => {
        const c = byId.get(s.root!)!
        const header = frames.some(f => !f.group.collapsed && f.rect.y === c.y && f.group.members.includes(c.id))
        return <button key={s.id} className={'landmark' + (path && !path.has(c.id) ? ' dim' : '')}
          style={{ left: cam.x + c.x * cam.zoom, top: cam.y + c.y * cam.zoom +
              (miniature && c.id === 'baseline-prompt' ? size(c).h * cam.zoom + 5 : -31 - (header ? 50*cam.zoom : 0)),
            transform: miniature && c.id === 'mf-issues' ? 'translateX(-55%)' :
              miniature && c.id === 'implement-prompt' ? 'translateX(calc(-100% + ' + size(c).w * cam.zoom + 'px))' : undefined }}
          onClick={() => changeSession(s)}><GitBranch size={13}/>{s.name}</button>
      })}
      {connection && <LinkPreview connection={connection} cam={cam} target={targetId ? byId.get(targetId) : undefined}/>}
      {rectangle && <div className="selectionBox" style={rectangle}/>}
    </div>
    <div className="project panel row">
      <svg className="brand" width="29" height="26" viewBox="0 0 30 26" aria-label="Maiar">
        <path fill="currentColor" d="M0 22 8 4h6L6 22zm9 0 8-18h6l-8 18zm9 0 6.5-14L30 22h-6l-1-3-1.4 3z"/>
      </svg>
      <strong title={workspace?.cwd}>{workspace?.name ?? (session.id === 'minifeed' ? 'Maiar' : 'Atlas SDK')}</strong><span className="slash">/</span>
      <button className="trigger" onClick={() => toggle('sessions')}><Layers size={16}/><span>{session.name}</span><ChevronDown size={14}/></button>
      {menu === 'sessions' && <div className="popup below">
        <label>{sessions.length-1} sessions · {cards.length} nodes</label>
        {sessions.map(s => <button key={s.id} onClick={() => changeSession(s)}><Layers/>{s.name}{s.id === session.id && <Check className="end"/>}</button>)}
        <hr/>
        {current && !editing && <button onClick={() => setModal({ session: selected })}><GitBranch/>Start from selection</button>}
        <button onClick={() => setModal({ session: '' })}><Plus/>New blank session</button>
        {!workspace && <><hr/><a href={original ? '/' : '/?project=original'}>{original ? 'Open release sample' : 'Open original canvas'}</a></>}
      </div>}
    </div>
    {miniature && !root && <div className="overviewCount">
      {path ? path.size + ' of ' + cards.length + ' nodes in focus' : cards.length + ' nodes · ' + (sessions.length - 1) + ' sessions'}
    </div>}
    {workspace && <div className="workspace panel row" title={workspace.cwd}><span/>Live · Direct edits <code>{workspace.cwd}</code></div>}
    {root && <button className="context panel" onClick={() => changeSession(overview, root)}><ArrowLeft size={15}/>See in project</button>}
    {!trail && session.id === 'minifeed' && <div className="replay panel row">
      <span>Codex summaries · UTC</span>
      {shown.filter(c => !c.parents.length && c.id.startsWith('mf-')).map(c =>
        <button key={c.id} onClick={() => { select(c.id); setCam(frame(sessionEntry(cards, { ...session, root: c.id }, innerWidth < 700))) }}>
          {c.time.slice(0, 6)} · {c.title}
        </button>)}
    </div>}
    {!layout.some(c => c.kind !== 'resource') && <div className="empty">{workspace ? <>
      <h2>Explore {workspace.name}</h2><p>Codex and Claude Code edit files in this checkout.</p>
      <button className="primary" onClick={newPrompt}><Plus size={16}/>New prompt</button>
    </> : <><h2>{session.name}</h2>Create a prompt to start planning.</>}</div>}
    <div className="options panel row">
      {workspace && <button className={'trigger' + (menu === 'tree' ? ' active' : '')} title="Project files" onClick={() => toggle('tree')}><FolderTree/><span>Files</span></button>}
      <button title="File history" className={trail ? 'active' : ''} onClick={() => files()}><FileCode2/><span>{workspace ? 'History' : 'Files'}</span></button><i/>
      {patches.length > 1 && <><button title="Compare implementations" onClick={() => setModal({ view: patches })}>
        <Columns2/><span>Compare {patches.length} patches</span></button><i/></>}
      <button title="Search canvas (⌘ K)" onClick={() => { search(''); setModal('search') }}><Search/></button><i/>
      <button title="Focus on path (F)" disabled={!shown.length || !!trail} className={focus ? 'active' : ''} onClick={toggleFocus}><Focus/><span>{focus ? 'Exit focus' : 'Focus'}</span></button>
      <i/><button title="Canvas guide (?)" onClick={() => setModal('help')}><CircleHelp/></button>
    </div>
    {menu === 'tree' && <ProjectFiles attached={editing ? projectPaths(editing,byId) : []} editing={!!editing}
      attach={paths => attachProject(paths,current ?? promptRoot)} close={() => setMenu(null)}/>}
    <div className="zoom panel row">
      <button title="Zoom out" onClick={() => zoom(.84)}><Minus/></button>
      <button title="Actual size" onClick={() => zoom(1/cam.zoom)}>{Math.round(cam.zoom*100)}%</button>
      <button title="Zoom in" onClick={() => zoom(1.19)}><Plus/></button><i/>
      <button title="Fit canvas (0)" onClick={() => setCam(frame(matches ?? layout))}><Maximize/></button>
    </div>
    {!!layout.length && <MapView cards={layout} selected={selected} cam={cam} setCam={setCam}/>}
    <input hidden type="file" multiple ref={picker} onChange={e => { importFiles(Array.from(e.target.files ?? []), undefined, editing); e.target.value = '' }}/>
    {navigation && matches ? <FileBar {...navigation} fit={() => setCam(frame(matches))} choose={() => files()}
      open={() => open(matches[index])} close={exitHistory}/> : <div className="planning panel row">
      <button className="selectMany" title="Select multiple nodes (Shift + click or drag)" aria-pressed={selecting || multi}
        onClick={() => { select(''); setSelecting(!selecting && !multi) }}>
        {multi || selecting ? <><X size={15}/>{selection.length} selected</> : <SquareDashedMousePointer size={18}/>}
      </button>
      {multi && <button className="groupSelection" disabled={!canGroup}
        title={canGroup ? 'Group selected nodes (⌘ G)' : 'Ungroup existing members before creating another group'}
        onClick={() => setModal({group:null})}>
        <Layers size={16}/>Group</button>}
      <button className="create" title="New prompt (/)" onClick={newPrompt}><Plus size={18}/>New prompt<kbd>/</kbd></button>
      {(multi || selecting || editing || current?.refs?.length || diffContext) ? <div className="edgeKey row">
        <span/> {multi || selecting ? '1 · Continue' : 'Continuation'} <span/> Context
        {diffContext && <><span className="diffKey"/> Diff lines</>}
      </div> : null}
      {!!drafts.length && <><i/><button className="trigger" onClick={() => toggle('drafts')}><Pencil size={15}/>Drafts · {drafts.length}<ChevronDown size={14}/></button></>}
      {menu === 'drafts' && <div className="popup draftList">
        <label>Unsent prompts</label>
        {drafts.map(c => <button key={c.id} onClick={() => show(c)}><Pencil/><span>{c.title}</span>{editing === c && <Check className="end"/>}</button>)}
      </div>}
    </div>}
    {menu && typeof menu === 'object' && action && <div className="popup actions" style={{ left: Math.min(menu.at.x,innerWidth-250), top: Math.max(12, Math.min(menu.at.y,innerHeight-335)) }}>
      <button onClick={() => open(action)}><Expand/>Open node</button>
      <button onClick={() => branch(action)}><GitBranch/>Branch from here</button>
      <button onClick={() => { select(action.id); setFocus(true); setMenu(null) }}><Focus/>Focus path</button>
      {action.agent && (action.run ? !busy(action) : action.agent !== 'Codex') &&
        <button onClick={() => retry(action)}><RotateCcw/>{action.run ? 'Run again with ' + action.agent : 'Generate alternative'}</button>}
      {peers && peers.length > 1 && <button onClick={() => { setMenu(null); setModal({ view: peers }) }}><Columns2/>Compare alternatives</button>}
      <button onClick={() => editing ? toggleContext(editing, action.id) : branch(current === action ? action : current ?? promptRoot, current === action ? [] : [action.id])}>
        <Paperclip/>{editing ? inputs.includes(action.id) ? 'Remove from context' : 'Add to context' : 'Attach to prompt'}</button>
      <hr/><button onClick={() => setModal({ session: action.id })}><Layers/>Start session here</button>
      <button onClick={() => { select(action.id); setMenu(null); setModal('delete') }}><Trash2/>Delete node</button>
    </div>}
    {modal && <ModalWindow key={anchor?.id} anchor={anchor} cam={cam} close={() => { setModal(null); setMenu(null) }}>
      {modal === 'context' ? <ContextPicker draft={editing!} cards={cards} toggle={id => toggleContext(editing!, id)} close={() => setModal(null)}/>
      : modal === 'delete' ? current && <div className="guide"><h2>Delete this node?</h2>
        <p>{current.title}</p>
        {downstream > 0 && <p>This also deletes {downstream} downstream {downstream === 1 ? 'node' : 'nodes'}.</p>}
        {cards.some(c => c.refs?.includes(current.id)) && <p>This also removes its context links from other nodes.</p>}
        <div className="row">
          <button className="secondary" onClick={() => setModal(null)}>Keep node</button>
          <button className="primary end" onClick={() => removeNode(current.id)}>Delete node</button>
        </div></div>
      : modal === 'discard' ? <div className="guide"><h2>Discard this draft?</h2>
        <p>{editing!.title}</p>
        {cards.some(c => c.refs?.includes(selected)) && <p>This also removes its context links from other nodes.</p>}
        <div className="row">
          <button className="secondary" onClick={() => setModal(null)}>Keep draft</button>
          <button className="primary end" onClick={() => {
            setProject({ ...project, cards: discardDraft(cards, selected) })
            select(hidden.has(editing!.parents[0]) ? '' : editing!.parents[0] ?? '')
            setModal(null)
          }}>Discard draft</button>
        </div></div>
      : modal === 'help' ? <div className="guide">
        <h2>Working in Maiar</h2>
        {workspace ? <p>Live agents use your CLI accounts in {workspace.cwd}. Each request sends the prompt and selected context to each chosen provider. Agents edit this checkout directly. Each run starts fresh. Multiple agents run in sequence.</p> :
          <p>This prototype simulates Claude, Gemini and GPT-5. Ask for a plan, implementation, review or test run for the Atlas SDK feature. Tests run on the bundled code. Agents never execute or analyze dropped files. Files and changes stay in this browser.</p>}
        <p><b>At low zoom</b>, click a session name to enter it. Double-click a node to zoom in. Press 0 to see the whole canvas.</p>
        <p><b>Shift + drag</b> on the background to select an area. Click nodes to add or remove them. Shift-click also toggles a node. Drag any selected node to move the group. Press / to start a prompt. A solid line continues from the first node. Dashed lines add context.</p>
        <p>Choose <b>Group</b> to name and collapse selected nodes. Drag the group by its name. Use the arrow to expand or collapse it. Use the pencil to rename or ungroup it.</p>
        <p>Select text in a node and choose <b>Quote in prompt</b>. Edit the quote or type below it. Only the quote is copied.</p>
        {!workspace && <p>Multiple topics or numbered tasks produce separate simulated results. Click the result count in the draft to combine them. Use Drafts to return to an unsent prompt.</p>}
        <p><b>Diff</b> opens the changes for that node. Use the file picker or arrows to browse the patch.</p>
        {workspace && <p>Diff shows Git text files up to 1 MiB. It includes other edits made during the run. Stopping a run leaves its edits on disk.</p>}
        <p>Select text in a diff or Shift-click line numbers. Choose <b>Prompt from selection</b>. Click the file and line numbers on the prompt to reopen the selection.</p>
        {workspace && <p><b>Files</b> opens the checkout tree. Drag a file onto a node or select several to attach as one group. The agent receives only the paths and can read the files in the checkout.</p>}
        <p><b>{workspace ? 'History' : 'Files'}</b> highlights all nodes that changed a file. Click a numbered pin to visit a change. Shift-click another to compare. Press Esc to return.</p>
        <p><b>Drag the blue link</b> from a draft to any other node to add context. Hold at the edge to pan. Press Esc to cancel. Click Context to search or review inputs.</p>
        <p>Use × on a context chip to remove the input. Removing a parent keeps the branch link. Use + in the agent picker to run agents together.</p>
        <p><b>Enter</b> sends the draft. Shift + Enter adds a line. Unsent drafts stay in this browser.</p>
        <p>Drag the right edge to resize a draft. Double-click the edge to restore its default width.</p>
        {workspace && <p>Open the agent picker to set a model and reasoning effort for each agent. Continuations and retries reuse your choices. Leave either on Default to use the CLI setting.</p>}
        <p><b>Double-click</b> a card to read it. Use its ••• menu to generate and compare alternatives or start a session there.</p>
        <p><b>Drop files</b> on the canvas to keep them nearby. Drop them on a draft to attach them, or on another node to start a draft.</p>
        <p><b>Drag</b> the background to pan. Scroll or pinch to zoom at the pointer. Click the minimap to travel.</p>
        <p><b>F</b> Focus path ·  <b>0</b> Fit canvas ·  <b>/</b> Prompt ·  <b>Esc</b> Exit</p>
      </div> : modal === 'search' ? <div className="search">
        <h2>Search project</h2><input placeholder="Find a prompt, result, group or file" autoFocus value={query} onChange={e => search(e.target.value)}/>
        {groups?.filter(g => g.name.toLowerCase().includes(query.toLowerCase())).map(g =>
          <button key={g.id} onClick={() => locateGroup(g)}><Layers size={16}/>{g.name}<time>{g.members.length} nodes</time></button>)}
        {cards.filter(c => [c.title,c.agent,c.text,c.pr && '#' + c.pr,workspace || c.kind === 'resource' || c.session === 'minifeed' ? '' : 'users.ts types.ts users.test.ts',...c.paths ?? [],...c.files?.map(f=>f.name) ?? []].join(' ').toLowerCase().includes(query.toLowerCase()))
          .map(c => <button key={c.id} onClick={() => locate(c)}><Search size={16}/>{c.draft && 'Draft · '}{c.title}<time>{c.time}</time></button>)}
      </div> : 'group' in modal ? <GroupForm group={modal.group} count={selection.length}
        save={name => saveGroup(modal.group ? {...modal.group,name} : {id:uid(),name,members:selection,collapsed:true})}
        ungroup={() => {
          setProject(p => ({...p,groups:p.groups?.filter(g => g.id !== modal.group?.id)}))
          setModal(null)
        }}/>
      : 'files' in modal ? <FilePicker files={modal.files} pick={follow}/>
      : 'file' in modal ? <Suspense fallback={<p>Loading versions…</p>}><CompareView file={modal.file} pair={modal.pair}/></Suspense>
      : 'session' in modal ? <form onSubmit={e => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get('name')).trim()
        if (name) newSession(name, modal.session || undefined)
      }}>
        <h2>New session</h2>
        <p>{modal.session ? 'Start at ' + byId.get(modal.session)?.title : 'Start on a blank canvas.'}</p>
        <input name="name" autoFocus required placeholder="Session name" maxLength={45}/>
        <button className="primary">Create session</button>
      </form> : <div className={'read' + (modal.view.length > 1 ? ' compare' : '')}>
        {modal.view.map(c => c.run ? byId.get(c.id)! : c).map(c => <section key={c.id} data-card={c.id}>
          <div className="row meta"><Header card={c}/>{c.kind === 'patch' && <strong className="proposalName">{c.title}</strong>}</div>
          <Content card={c} initial={modal.tab} trace={i => files(c,i)}/>
          {c.result?.source && byId.has(c.result.source) && <FileChip card={byId.get(c.result.source)!}
            open={() => preview(byId.get(c.result!.source!)!)}/>}
          {c.kind === 'prompt' && <h2>Agent context · {contextIds(c).length}</h2>}
          {(c.kind === 'prompt' ? contextIds(c) : c.refs)?.map(id => c.excerpt?.node === id ?
            <div className="excerptPreview" key={id}><ExcerptChip part={c.excerpt}/><small>{c.excerpt.revision}</small>
              <pre className="source">{c.excerpt.text}</pre></div> :
            <FileChip key={id} card={byId.get(id)!} open={() => preview(byId.get(id)!)}/>)}
          <div className="row"><button className="secondary" onClick={() => locate(c)}><Focus size={16}/>Locate</button>
            {busy(c) ? <button className="secondary end" onClick={() => runs.current.get(c.id)?.abort()}>Stop run</button> :
              shown.includes(c) && <button className="primary end" onClick={() => branch(c)}><CornerDownRight size={16}/>Continue here</button>}</div>
        </section>)}
      </div>}
    </ModalWindow>}
    <QuoteAction quote={(id,text) => branch(byId.get(id), [], undefined, text)}/>
    {dropping && <div className="drop">Drop on the canvas to save locally, or on a card to attach.</div>}
    {error && <button className="error" onClick={() => fail('')}>{error}<X/></button>}
  </main></DiffContext.Provider>
}

const app = createRoot(document.getElementById('root')!)
if (workspace) document.title = workspace.name + ' · Maiar Live'
load().then(initial => app.render(<App initial={initial}/>)).catch(() => app.render('Enable browser storage to open Maiar.'))
