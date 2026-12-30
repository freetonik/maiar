import { lazy, Suspense, useCallback, useMemo, useState, useRef, useEffect, useLayoutEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, Check, ChevronDown, CircleHelp, Columns2, CornerDownRight, Expand, FileCode2, Focus, FolderTree, GitBranch, Layers, Maximize, Minus, Paperclip, Pencil, Plus, RotateCcw, Search, SquareDashedMousePointer, Trash2, X } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './styles.css'
import { agentLabel, addContext, alternatives, busy, contextIds, detailLevel, discardDraft, fit, moveCards, now, overview, place, quotedText, related, removeCards, sessionEntry, size, turn, uid, visible, zoomAt,
  type Card, type Group, type Session, type Point, type Project, type Camera } from './graph.ts'
import { arrange, dropNodes, groupLayout, remainingGroups, toggleMembers } from './groups.ts'
import { GroupForm, NodeGroup } from './group-ui.tsx'
import { FilePicker, FileBar, FilePins } from './history-ui.tsx'
import { ProjectFiles } from './project-files.tsx'
import type { History } from './file-history.ts'
import type { Excerpt } from './diff-context.ts'
import { DiffContext, ExcerptChip } from './diff-lines.tsx'
import { Editor, ContextPicker } from './drafts.tsx'
import { Header, Tile, Content, FileChip } from './cards.tsx'
import { LinkPreview, Links, MapView, usePan } from './canvas.tsx'
import { claimSession, load, save, read, workspace, writeTexts } from './store.ts'
import { convertChanges } from './change-texts.ts'
import type { LegacyDiff } from './file-history.ts'
import { agentInput, continuation, conversation, projectPaths } from './live.ts'
import { OpenFile } from './markdown.tsx'
import { Alerts, GitStatus, notify } from './workspace-tools.tsx'
import { QuoteAction } from './quote.tsx'

type Menu = 'sessions' | 'agents' | 'drafts' | 'tree' | { card: Card; at: Point } | null
type Modal = {note: Card | null} | {rename: Card} | 'help' | 'search' | 'context' | 'discard' | { delete: string[] } | { view: Card[]; fileIndex?: number; highlight?: Excerpt } | { session: string } | null
  | { group: Group | null } | { files: History[] } | { file: History; pair: [string, string]; highlight?: Excerpt }
type View = { cam: Camera; selected: string; focus: boolean }
const SourceView = lazy(() => import('./source-view.tsx'))
const CompareView = lazy(() => import('./compare-view.tsx'))

function frame(cards: Card[]) {
  return fit(cards, innerWidth, innerHeight, innerWidth < 700 ? 1 : 1.12)
}

function ModalWindow({ children, close, anchor, cam, labelledBy }: {
  children: ReactNode; close: () => void; anchor?: Card; cam: Camera; labelledBy?: string
}) {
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
  return <dialog ref={dialog} aria-labelledby={labelledBy} className={anchor ? 'nodeDetail ' + anchor.kind : ''} onCancel={e => { e.preventDefault(); dismiss() }}
    onClick={e => { if (e.target === e.currentTarget) dismiss() }}>
    <div className="window"><button className="close" title="Close" onClick={dismiss}><X size={19}/></button>{children}</div>
  </dialog>
}

function App({ initial, storageFailed }: { initial: Project; storageFailed: boolean }) {
  const [project, setProject] = useState(initial)
  const { cards, sessions, groups } = project
  const sessionCount = sessions.length - 1
  const [session, switchSession] = useState<Session>(() => {
    const id = new URLSearchParams(location.search).get('session')
    return sessions.find(s => s.id === id && s.root) ?? sessions[0]
  })
  const views = useRef(new Map<string, View>())
  const entry = cards.find(c => c.id === session.root) ?? cards[cards.length - 1]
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
  const stopping = useRef(new Set<string>())
  const [focus, setFocus] = useState(false)
  const [trail, setTrail] = useState<{ file: History; cam: Camera; selection: string[] }>()
  const [menu, setMenu] = useState<Menu>(null)
  const [source, setSource] = useState<{path?:string;line?:number}>()
  const openSource = useCallback((path:string,line?:number) => {
    setMenu(null)
    setSource({path,line})
  },[])
  const [modal, setModal] = useState<Modal>(null)
  const [notificationTarget, setNotificationTarget] = useState<string>()
  const [query, search] = useState('')
  const [error, fail] = useState(storageFailed ? 'Browser storage failed. Changes may be lost on reload.' : '')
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
  const canGroup = multi && selection.every(id => !grouped.has(id) && !byId.get(id)?.draft)
  const editing = !multi && current?.draft ? current : undefined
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
    if (target === overview) target = sessions[0]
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
      if (target.id === overview.id && innerWidth >= 700) {
        setCam(frame(cards.filter(c => c === goTo || goTo.parents.includes(c.id))))
      }
    }
  }
  function locate(card: Card) {
    if (!sessionCards.includes(card)) return changeSession(overview,card)
    setTrail(undefined)
    reveal(card)
  }
  useEffect(() => {
    if (!notificationTarget) return
    const card = byId.get(notificationTarget)
    if (card) { setSource(undefined); locate(card) }
    setNotificationTarget(undefined)
  },[notificationTarget])
  function newSession(name: string, entry?: string) {
    const next = { id: uid(), name, root: entry }
    setProject(p => ({ ...p, sessions: [...p.sessions, next] }))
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
      ...continuation(cards, parent), explore:parent?.explore,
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
  function revise(prompt: Card) {
    const draft = place(cards,{...prompt,...continuation(cards,prompt),id:uid(),time:now(),
      session:session.id,y:prompt.y+size(prompt).h+60})
    setProject(p => ({...p,cards:[...p.cards,draft]}))
    show(draft)
  }
  function addNote(title:string,text:string,snippet?:Card['snippet']) {
    const note = place(cards,{id:uid(),kind:'note',parents:[],title,text,snippet,time:now(),session:session.id,
      x:(innerWidth/2-cam.x)/cam.zoom-167,y:(innerHeight/2-cam.y)/cam.zoom-108})
    setProject(p => ({...p,cards:[...p.cards,note]}))
    setTrail(undefined)
    show(note)
  }
  function chooseLines(range: NonNullable<Card['snippet']>,code:string,ask:boolean) {
    setSource(undefined)
    const title = range.diffLabel ? range.path+' · Working tree '+range.diffLabel : range.path + ':' + range.start + (range.end === range.start ? '' : '–'+range.end)
    const fence = '`'.repeat(Math.max(3,...Array.from(code.matchAll(/`+/g),m => m[0].length+1)))
    const text = title+'\n'+fence+(range.diffLabel ? 'diff' : '')+'\n'+code+'\n'+fence
    if (!ask) return addNote(title,text,range)
    const draft = branch(undefined,[])
    update(draft.id,{text:text+'\n\n',title,explore:true})
    requestAnimationFrame(() => {
      const field = document.getElementById('draft-'+draft.id) as HTMLTextAreaElement | null
      field?.setSelectionRange(field.value.length,field.value.length)
      if (field) field.scrollTop = field.scrollHeight
    })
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
  function confirmDeletion(ids: string[]) {
    setMenu(null)
    setModal({delete:ids})
  }
  function removeNodes(ids: string[], doomed: Set<string>) {
    for (const gone of doomed) runs.current.get(gone)?.abort()
    const parent = ids.length === 1 ? byId.get(ids[0])?.parents.find(p => !doomed.has(p)) : undefined
    const detach = (list: Session[]) => list.map(s => s.root && doomed.has(s.root) ? { ...s, root: undefined } : s)
    const updated = detach(sessions)
    setTrail(undefined)
    setProject(p => ({ cards:removeCards(p.cards,doomed), sessions:detach(p.sessions), groups:remainingGroups(p.groups,doomed) }))
    switchSession(updated.find(s => s.id === session.id) ?? overview)
    select(parent && !hidden.has(parent) ? parent : '')
    setModal(null)
    setMenu(null)
  }
  async function stop(id: string) {
    const controller = runs.current.get(id)
    if (!controller || stopping.current.has(id)) return
    // A queued run has no changes to wait for.
    if (byId.get(id)?.run === 'Queued') return controller.abort()
    stopping.current.add(id)
    update(id, { text:'Stopping…' })
    try {
      const response = await fetch('/stop', { method:'POST', headers:{ 'Content-Type':'application/json' },
        // Queued runs can hold every browser connection. Fall back to closing this one.
        body:JSON.stringify({ project:workspace.cwd, node:id }), signal:AbortSignal.timeout(3000) })
      if (!response.ok) throw new Error('Stop failed')
    } catch { controller.abort() }
  }
  async function run(card: Card, request: ReturnType<typeof conversation>) {
    const controller = new AbortController()
    runs.current.set(card.id, controller)
    const alert = (failed:boolean) => notify(agentLabel(card.agent!),failed,() => setNotificationTarget(card.id))
    try {
      const input = agentInput(request,card.agent)
      if (input.resume && request.parentId) {
        const claimed = await claimSession(input.resume,request.parentId,card.id).catch(() => false)
        if (!claimed) input.resume = undefined
      }
      const response = await fetch('/agent', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent: card.agent, explore:card.explore, ...input, project: workspace.cwd, requested: card.requested, node:card.id }), signal: controller.signal,
      })
      if (!response.ok) throw new Error(await response.text() || 'Agent request failed.')
      update(card.id, { run: 'Running', startedAt:Date.now(), text: stopping.current.has(card.id) ? 'Stopping…' : 'Working in the checkout…' })
      const { answer, error, warning, files, actualModel, cliSession, stopped } = await response.json()
      let changes
      try {
        const converted = await convertChanges((files ?? []) as LegacyDiff[])
        await writeTexts(converted.texts)
        changes = converted.changes
      } catch {
        changes = ((files ?? []) as LegacyDiff[]).map(file => {
          const change = { ...file }
          delete change.before
          delete change.after
          return change
        })
        fail('Browser storage failed. Changes may be lost on reload.')
      }
      if (controller.signal.aborted) { update(card.id, { run:'Stopped', text:'Stopped by you.' }); return }
      update(card.id, { run: stopped ? 'Stopped' : error ? 'Failed' : 'Complete', text: [stopped ? 'Stopped by you.' : error || answer,warning].filter(Boolean).join('\n\n'),
        changes, actualModel, cliSession, time: now() })
      if (!stopped) alert(!!error)
    } catch (e) {
      if (!controller.signal.aborted) alert(true)
      update(card.id, controller.signal.aborted ? { run: 'Stopped', text: 'Stopped by you.' } :
        { run: 'Failed', text: String(e) })
    } finally {
      runs.current.delete(card.id)
      stopping.current.delete(card.id)
    }
  }
  function send(draft: Card) {
    const text = draft.text.trim()
    if (!text || !draft.draft) return
    let request
    try { request = conversation(draft, byId) }
    catch (e) { fail(String(e)); return }
    const [prompt, ...results] = turn(cards, draft, text, draft.refs ?? [], draft.draft)
    const root = (s: Session) => s.id === draft.session && !s.root && s.id !== overview.id ? { ...s, root: prompt.id } : s
    const updated = sessions.map(root)
    if (session.id === draft.session) switchSession(updated.find(s => s.id === session.id)!)
    setProject(p => ({ ...p, cards: [...p.cards.map(c => c.id === draft.id ? prompt : c), ...results], sessions: p.sessions.map(root) }))
    for (const result of results) void run(result, request)
    select(results[0].id)
    const view = frame([prompt, ...results])
    setCam(innerWidth < 700 ? frame([results[0]]) : detailLevel(view.zoom) === 'full' ? view : frame(results))
    setMenu(null)
  }
  function retry(card: Card) {
    if (!card.agent || !card.run) return
    const parent = byId.get(card.parents[0])!
    const [,result] = turn(cards, parent, parent.text, parent.refs ?? [], [card.agent])
    try { void run(result, conversation(parent,byId)) }
    catch (e) { fail(String(e)); return }
    setProject(p => ({ ...p, cards: [...p.cards, result] }))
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
    const list = fileHistories(cards)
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
        const file = fileHistories(cards).find(f => f.steps.some(s => s.id === part.node && s.index === part.index))!
        setModal({ file, pair: part.pair, highlight: part })
      } else {
        setModal({ view: [byId.get(part.node)!], fileIndex: part.index, highlight: part })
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
    compare: (a: number, b: number) => setModal({ file: trail.file, pair: [trail.file.steps[a].id,trail.file.steps[b].id] }),
  }
  const { dropping: groupDrop, connection, rectangle, cancelLink, ...pan } = usePan({ cam, setCam, cards: shown, frames, connect, selection,
    move: (origins, delta) => setProject(p => ({ ...p, cards: moveCards(p.cards, origins, delta) })),
    drop(ids, frames, target) {
      setProject(p => dropNodes(p,ids,frames,target))
      if (target?.group.collapsed) select('')
    },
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
    const frame = frames.find(f => f.group.id === id)
    if (frame) {
      const members = frame.group.members
      setSelection(ids => (additive || selecting) && !editing ? toggleMembers(ids,members) : members)
    } else if (id && (additive || selecting) && !byId.get(id)?.draft) {
      setSelection(ids => editing ? [id] : ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id])
    } else if (id || !focus) select(id)
    setMenu(null)
  } })
  const open = useCallback((card: Card, fileIndex?: number) => {
    const step = trail?.file.steps.find(s => s.id === card.id)
    if (step) select(card.id)
    setMenu(null)
    setModal({ view: [card], fileIndex: step?.index ?? fileIndex })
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
      if (modal || source) return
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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !e.altKey && !e.shiftKey && !trail) {
        if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable=true]')) return
        e.preventDefault()
        window.getSelection()?.removeAllRanges()
        setMenu(null)
        setSelection(sessionCards.map(c => c.id))
        setSelecting(sessionCards.length > 0)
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
    stop={busy(c) ? () => void stop(c.id) : undefined}
    branch={!anchor && current === c && !c.draft && !busy(c) ? () => branch(c) : undefined}>
    {c.draft && level === 'full' ? <Editor card={c} byId={byId} picking={editing === c && menu === 'agents'}
      activate={() => select(c.id)} update={changes => update(c.id, changes)} preview={preview}
      toggle={id => toggleContext(c, id)} context={() => setModal('context')} upload={() => picker.current?.click()} tree={() => toggle('tree')}
      pick={() => { select(c.id); toggle('agents') }} send={() => send(c)} discard={() => setModal('discard')}/> : null}
  </Tile>), [shown, selection, selecting, level, path, menu, session, sessions, targetId, open, anchor])

  const action = typeof menu === 'object' && menu?.card
  const actionTargets = action && (selection.includes(action.id) ? selection : [action.id])
  const deleteTargets = modal && typeof modal === 'object' && 'delete' in modal ? modal.delete : []
  const doomed = deleteTargets.length ? related(cards,deleteTargets) : new Set<string>()
  const downstream = doomed.size - deleteTargets.length
  const peers = action && alternatives(cards, action)
  return <OpenFile.Provider value={openSource}><DiffContext.Provider value={diffActions}><main className={trail ? 'tracing' : ''} onPointerDown={e => { if (!(e.target as Element).closest('.popup,.trigger')) setMenu(null) }}
    onDragOver={e => { e.preventDefault(); dragOver(e.dataTransfer.types.includes('Files')) }} onDragLeave={e => { if (!e.relatedTarget) dragOver(false) }}
    onDrop={e => {
      e.preventDefault()
      dragOver(false)
      const target = byId.get((e.target as HTMLElement).closest('article')?.dataset.card ?? '')
      const path = e.dataTransfer.getData('application/x-maiar-file')
      if (path) attachProject([path],target ?? editing)
      else importFiles(Array.from(e.dataTransfer.files), { x: e.clientX, y: e.clientY }, target)
    }}>
    <div {...pan} style={{ backgroundPosition: cam.x + 'px ' + cam.y + 'px', backgroundSize: (24 * cam.zoom < 12 ? 24 : 24 * cam.zoom) + 'px ' + (24 * cam.zoom < 12 ? 24 : 24 * cam.zoom) + 'px' }}>
      <div className={'world ' + level} style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})` }}>
        {(groupDrop?.frames ?? frames).map(f => <NodeGroup key={f.group.id} frame={f}
          selected={f.group.members.every(id => selection.includes(id))}
          receiving={groupDrop?.target === f}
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
          style={{ left: cam.x + c.x * cam.zoom, top: cam.y + c.y * cam.zoom - 31 - (header ? 50*cam.zoom : 0) }}
          onClick={() => changeSession(s)}><GitBranch size={13}/>{s.name}</button>
      })}
      {connection && <LinkPreview connection={connection} cam={cam} target={targetId ? byId.get(targetId) : undefined}/>}
      {rectangle && <div className="selectionBox" style={rectangle}/>}
    </div>
    <div className="project panel row">
      <svg className="brand" width="29" height="26" viewBox="0 0 30 26" aria-label="Maiar">
        <path fill="currentColor" d="M0 22 8 4h6L6 22zm9 0 8-18h6l-8 18zm9 0 6.5-14L30 22h-6l-1-3-1.4 3z"/>
      </svg>
      <strong title={workspace.cwd}>{workspace.name}</strong><span className="slash">/</span>
      <button className="trigger" onClick={() => toggle('sessions')}><Layers size={16}/><span>{session.name}</span><ChevronDown size={14}/></button>
      {menu === 'sessions' && <div className="popup below">
        <label>{sessionCount} {sessionCount === 1 ? 'session' : 'sessions'} · {cards.length} nodes</label>
        {sessions.map(s => <button key={s.id} onClick={() => changeSession(s)}><Layers/>{s.name}{s.id === session.id && <Check className="end"/>}</button>)}
        <hr/>
        {current && !editing && <button onClick={() => setModal({ session: selected })}><GitBranch/>Start from selection</button>}
        <button onClick={() => setModal({ session: '' })}><Plus/>New blank session</button>
      </div>}
    </div>
    {miniature && !root && <div className="overviewCount">
      {path ? path.size + ' of ' + cards.length + ' nodes in focus' : cards.length + ' nodes · ' +
        sessionCount + (sessionCount === 1 ? ' session' : ' sessions')}
    </div>}
    {root && <button className="context panel" onClick={() => changeSession(overview, root)}><ArrowLeft size={15}/>See in project</button>}
    {!layout.some(c => c.kind !== 'resource') && <div className="empty">
      <h2>Explore {workspace.name}</h2><p>Send a prompt to get started.</p>
      <button className="primary" onClick={newPrompt}><Plus size={16}/>New prompt</button>
    </div>}
    <div className="options panel row">
      <button className={'trigger' + (menu === 'tree' ? ' active' : '')} title="Project files" onClick={() => toggle('tree')}><FolderTree/><span>Files</span></button>
      <GitStatus open={() => setSource({})}/>
      <button title="File history" className={trail ? 'active' : ''} onClick={() => files()}><FileCode2/><span>History</span></button><i/>
      <button title="Search canvas (⌘ K)" onClick={() => { search(''); setModal('search') }}><Search/></button><i/>
      <button title="Focus on path (F)" disabled={!shown.length || !!trail} className={focus ? 'active' : ''} onClick={toggleFocus}><Focus/><span>{focus ? 'Exit focus' : 'Focus'}</span></button>
      <Alerts fail={fail}/><i/><button title="Canvas guide (?)" onClick={() => setModal('help')}><CircleHelp/></button>
    </div>
    {menu === 'tree' && <ProjectFiles open={openSource} attached={editing ? projectPaths(editing,byId) : []} editing={!!editing}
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
      {multi && <button title="Arrange selected nodes in a grid" onClick={() => {
        const arranged = arrange(cards,selection,frames)
        setProject(p => ({...p,cards:arranged}))
        setCam(frame(arranged.filter(c => selection.includes(c.id))))
      }}>Arrange</button>}
      {multi && <button className="groupSelection" disabled={!canGroup}
        title={canGroup ? 'Group selected nodes (⌘ G)' : 'Ungroup existing members before creating another group'}
        onClick={() => setModal({group:null})}>
        <Layers size={16}/>Group</button>}
      {multi && <button title="Delete selected nodes" aria-label="Delete selected nodes" onClick={() => confirmDeletion(selection)}>
        <Trash2 size={16}/></button>}
      <button title="New Markdown note" onClick={() => setModal({note:null})}><Pencil size={16}/>Note</button>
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
      <button onClick={() => { setMenu(null); setModal({rename:action}) }}><Pencil/>Rename node</button>
      {action.kind === 'note' && !action.agent && !action.snippet && <button onClick={() => { setMenu(null); setModal({note:action}) }}><Pencil/>Edit note</button>}
      {action.kind === 'prompt' && <button onClick={() => revise(action)}><Pencil/>Edit as new branch</button>}
      <button onClick={() => branch(action)}><GitBranch/>Branch from here</button>
      <button onClick={() => { select(action.id); setFocus(true); setMenu(null) }}><Focus/>Focus path</button>
      {action.agent && action.run && !busy(action) &&
        <button onClick={() => retry(action)}><RotateCcw/>Run again with {agentLabel(action.agent)}</button>}
      {peers && peers.length > 1 && <button onClick={() => { setMenu(null); setModal({ view: peers }) }}><Columns2/>Compare alternatives</button>}
      <button onClick={() => editing ? toggleContext(editing, action.id) : branch(current === action ? action : current ?? promptRoot, current === action ? [] : [action.id])}>
        <Paperclip/>{editing ? inputs.includes(action.id) ? 'Remove from context' : 'Add to context' : 'Attach to prompt'}</button>
      <hr/><button onClick={() => setModal({ session: action.id })}><Layers/>Start session here</button>
      {actionTargets && <button onClick={() => confirmDeletion(actionTargets)}>
        <Trash2/>{actionTargets.length > 1 ? 'Delete ' + actionTargets.length + ' nodes' : 'Delete node'}</button>}
    </div>}
    {modal && <ModalWindow key={anchor?.id} anchor={anchor} cam={cam}
      labelledBy={typeof modal === 'object' && 'delete' in modal ? 'delete-heading' : undefined}
      close={() => { setModal(null); setMenu(null) }}>
      {modal === 'context' ? <ContextPicker draft={editing!} cards={cards} toggle={id => toggleContext(editing!, id)} close={() => setModal(null)}/>
      : typeof modal === 'object' && 'delete' in modal ? <div className="guide">
        <h2 id="delete-heading">{deleteTargets.length > 1 ? 'Delete ' + deleteTargets.length + ' selected nodes?' : 'Delete this node?'}</h2>
        {deleteTargets.length === 1 && <p>{byId.get(deleteTargets[0])?.title}</p>}
        {downstream > 0 && <p>This also deletes {downstream} downstream {downstream === 1 ? 'node' : 'nodes'}.</p>}
        {cards.some(c => !doomed.has(c.id) && c.refs?.some(id => doomed.has(id))) && <p>Links from other nodes to this context will be removed.</p>}
        {cards.some(c => doomed.has(c.id) && busy(c)) && <p>Deleting these nodes also stops their active runs.</p>}
        <div className="row">
          <button className="secondary" autoFocus onClick={() => setModal(null)}>Cancel</button>
          <button className="primary end" onClick={() => removeNodes(deleteTargets,doomed)}>{deleteTargets.length > 1 ? 'Delete nodes' : 'Delete node'}</button>
        </div></div>
      : modal === 'discard' ? <div className="guide"><h2>Discard this draft?</h2>
        <p>{editing!.title}</p>
        {cards.some(c => c.refs?.includes(selected)) && <p>This also removes its context links from other nodes.</p>}
        <div className="row">
          <button className="secondary" onClick={() => setModal(null)}>Keep draft</button>
          <button className="primary end" onClick={() => {
            setProject(p => ({ ...p, cards: discardDraft(p.cards, selected) }))
            select(hidden.has(editing!.parents[0]) ? '' : editing!.parents[0] ?? '')
            setModal(null)
          }}>Discard draft</button>
        </div></div>
      : modal === 'help' ? <div className="guide">
        <h2>Working in Maiar</h2>
        <p>Live agents use your CLI accounts in {workspace.cwd}. Follow-ups include branch history, even when switching providers. Remove the parent chip to start fresh. All branches share the checkout. Choose Explore for read-only access or Edit to allow changes. Multiple agents run in sequence.</p>
        <p><b>Model picker</b> lets you search models, star favorites and choose reasoning effort where supported. Continuations and retries reuse your choices.</p>
        <p><b>Pi missing?</b> Maiar looks for <code>pi</code> on PATH at startup. It shows Pi only when the offline model list succeeds with extensions disabled and contains at least one model. Check <code>pi --offline --no-extensions --list-models</code> in the same terminal, then restart Maiar. Pi handles credentials and can use local or hosted models.</p>
        <p><b>Antigravity</b> appears when <code>agy</code> is on PATH. Run <code>agy login</code> and check <code>agy models</code>, then restart Maiar to refresh the list.</p>
        <p><b>Double-click</b> a node to zoom in or read it. Press 0 to see the whole canvas.</p>
        <p><b>Shift + drag</b> on the background to select an area. Shift-click to add or remove a node. Press ⌘A or Ctrl+A to select every node in this session. A solid line shows continuation. Dashed lines show context.</p>
        <p>Drag any selected node to move the group. Press / to start a prompt.</p>
        <p>Choose <b>Group</b> to name and collapse selected nodes. Shift-click a group name to add or remove its members from the selection. Drag the name or any selected node to move them together. Use the arrow to expand or collapse it. Use the pencil to rename or ungroup it.</p>
        <p>Drag a node into a highlighted group to add it. To remove a node, expand the group and drag the node outside the border. Click the background first to clear a multi-selection.</p>
        <p>Select text in a node and choose <b>Quote in prompt</b>. Edit the quote or type below it. Only the quote is copied.</p>
        <p><b>Diff</b> opens the changes for that node. Use the file picker or arrows to browse the patch.</p>
        <p>Diff shows Git text files up to 1 MiB. It includes other edits made during the run. Stopping a run leaves its edits on disk.</p>
        <p>Select text in a diff or Shift-click line numbers. Choose <b>Prompt from selection</b>. Click the file and line numbers on the prompt to reopen the selection.</p>
        <p>Click a file path in a reply or the Files tree to open it. Select code or Shift-click line numbers, then ask a question or pin a snapshot. Click the branch indicator to inspect all changes.</p>
        <p>Use Note for Markdown. Use a node’s menu to rename it, edit a note or revise a prompt as a new branch. Select several nodes and choose Arrange to lay them out in a grid.</p>
        <p><b>Files</b> opens the checkout tree. Drag a file onto a node or select several to attach as one group. The agent receives only the paths and can read the files in the checkout.</p>
        <p><b>History</b> highlights all nodes that changed a file. Click a numbered pin to visit a change. Shift-click another to compare. Press Esc to return.</p>
        <p><b>Drag the blue link</b> from a draft to any other node to add context. Hold at the edge to pan. Press Esc to cancel. Click Context to search or review inputs.</p>
        <p>Use × on a context chip to remove the input. Removing a parent keeps the branch link. Use + in the agent picker to run agents together.</p>
        <p><b>Enter</b> sends the draft. Shift + Enter adds a line. Unsent drafts stay in this browser.</p>
        <p>Drag the right edge to resize a draft. Double-click the edge to restore its default width.</p>
        <p><b>Drop files</b> on the canvas to keep them nearby. Drop them on a draft to attach them, or on another node to start a draft.</p>
        <p><b>Drag</b> the background to pan. Scroll or pinch to zoom at the pointer. Click the minimap to travel.</p>
        <p><b>F</b> Focus path ·  <b>0</b> Fit canvas ·  <b>/</b> Prompt · <b>Esc</b> Exit</p>
      </div> : modal === 'search' ? <div className="search">
        <h2>Search project</h2><input placeholder="Find a prompt, result, group or file" autoFocus value={query} onChange={e => search(e.target.value)}/>
        {groups?.filter(g => g.name.toLowerCase().includes(query.toLowerCase())).map(g =>
          <button key={g.id} onClick={() => locateGroup(g)}><Layers size={16}/>{g.name}<time>{g.members.length} nodes</time></button>)}
        {cards.filter(c => [c.title,c.agent,c.text,...c.paths ?? [],...c.files?.map(f=>f.name) ?? []].join(' ').toLowerCase().includes(query.toLowerCase()))
          .map(c => <button key={c.id} onClick={() => locate(c)}><Search size={16}/>{c.draft && 'Draft · '}{c.title}<time>{c.time}</time></button>)}
      </div> : 'group' in modal ? <GroupForm group={modal.group} count={selection.length}
        save={name => saveGroup(modal.group ? {...modal.group,name} : {id:uid(),name,members:selection,collapsed:true})}
        ungroup={() => {
          setProject(p => ({...p,groups:p.groups?.filter(g => g.id !== modal.group?.id)}))
          setModal(null)
        }}/>
      : 'rename' in modal || 'note' in modal ? <form onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        const title = String(data.get('title')).trim()
        if (!title) return
        if ('rename' in modal) update(modal.rename.id,{title,customTitle:true})
        else {
          const text = String(data.get('text'))
          if (modal.note) update(modal.note.id,{text,title})
          else addNote(title,text)
        }
        setModal(null)
      }}>
        <h2>{'rename' in modal ? 'Rename node' : 'Markdown note'}</h2>
        <input autoFocus required aria-label="Title" name="title" placeholder="Title" defaultValue={'rename' in modal ? modal.rename.title : modal.note?.title}/>
        {'note' in modal && <textarea className="noteEditor" name="text" aria-label="Markdown" placeholder="Write Markdown…" defaultValue={modal.note?.text}/>}
        <button className="primary">Save</button>
      </form>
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
          <div className="row meta"><Header card={c}/></div>
          <Content card={c} fileIndex={modal.fileIndex} trace={i => files(c,i)}/>
          {c.kind === 'prompt' && <h2>Direct inputs · {contextIds(c).length}</h2>}
          {(c.kind === 'prompt' ? contextIds(c) : c.refs)?.map(id => c.excerpt?.node === id ?
            <div className="excerptPreview" key={id}><ExcerptChip part={c.excerpt}/><small>{c.excerpt.revision}</small>
              <pre className="source">{c.excerpt.text}</pre></div> :
            <FileChip key={id} card={byId.get(id)!} open={() => preview(byId.get(id)!)}/>)}
          <div className="row"><button className="secondary" onClick={() => locate(c)}><Focus size={16}/>Locate</button>
            {busy(c) ? <button className="secondary end" onClick={() => void stop(c.id)}>Stop run</button> :
              shown.includes(c) && <button className="primary end" onClick={() => branch(c)}><CornerDownRight size={16}/>Continue here</button>}</div>
        </section>)}
      </div>}
    </ModalWindow>}
    {source && <ModalWindow cam={cam} close={() => setSource(undefined)}>
      <Suspense fallback={<p>Loading…</p>}><SourceView {...source} choose={chooseLines}/></Suspense>
    </ModalWindow>}
    <QuoteAction quote={(id,text) => branch(byId.get(id), [], undefined, text)}/>
    {dropping && <div className="drop">Drop on the canvas to save locally, or on a card to attach.</div>}
    {error && <button className="error" onClick={() => fail('')}>{error}<X/></button>}
  </main></DiffContext.Provider></OpenFile.Provider>
}

const app = createRoot(document.getElementById('root')!)
if (workspace) {
  document.title = workspace.name + ' · Maiar Live'
  load().then(({project, storageFailed}) => app.render(<App initial={project} storageFailed={storageFailed}/>)).catch(e => app.render(e instanceof Error && e.message.includes('Close other Maiar tabs') ? e.message : 'Enable browser storage to open Maiar.'))
} else {
  app.render(<p>Start Maiar with <code>npm run live</code>.</p>)
}
