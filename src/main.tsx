import { lazy, Suspense, useCallback, useMemo, useState, useRef, useEffect, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleHelp, Columns2, Copy, CornerDownRight, Expand, FileCode2, Focus, FolderTree, GitBranch, Image, Layers, LayoutGrid, Maximize, Minus, Monitor, Moon, Mouse, Paperclip, Pencil, PenLine, Plus, Redo2, RotateCcw, Search, Settings2, SquareDashedMousePointer, SquareTerminal, StickyNote, Sun, Trash2, Undo2, X } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './styles.css'
import { agentLabel, addContext, alternatives, bounds, busy, contextIds, detailLevel, discardDraft, fit, moveCards, neighbor, noteTitle, now, nudge, overview, picture, place, settle, quotedText, related, removeCards, sessionEntry, size, tints, turn, uid, visible, written, zoomAt,
  type Card, type Group, type Session, type Point, type Project, type Camera } from './graph.ts'
import { arrange, dropNodes, groupLayout, remainingGroups, toggleMembers } from './groups.ts'
import { GroupForm, NodeGroup } from './group-ui.tsx'
import { FilePicker, FileBar, FilePins } from './history-ui.tsx'
import type { History } from './file-history.ts'
import type { Excerpt } from './diff-context.ts'
import { DiffContext, ExcerptChip } from './diff-lines.tsx'
import { Editor, ContextPicker } from './drafts.tsx'
import { Commands, Header, Outputs, RunStats, Tile, Content, FileChip, type TileApi } from './cards.tsx'
import { LinkPreview, Links, MapView, World, usePan } from './canvas.tsx'
import { claimSession, load, outputFile, post, projectFiles, save, read, unlock, workspace, writeTexts } from './store.ts'
import { convertChanges } from './change-texts.ts'
import type { LegacyDiff } from './file-history.ts'
import { agentInput, branchHistory, continuation, conversation, projectPaths } from './live.ts'
import { OpenFile } from './markdown.tsx'
import { Alerts, GitStatus, notify } from './workspace-tools.tsx'
import { QuoteAction } from './quote.tsx'
import { createCamera, easeOut, reducedMotion, useCamera, type CameraStore } from './camera.ts'
import { Dialog } from './dialog.tsx'
import { Help } from './help.tsx'
import { Palette, type Command } from './palette.tsx'
import { readRun, report, runSlots } from './activity.ts'
import { combine, record, revert, type Step } from './undo.ts'
import { agentImages, measured, sortOutputs } from './images.ts'
import { fileName, placeOutputs } from './outputs.ts'
import { placeDrawing, snippetSize, snippetText, type Drawing } from './drawing.ts'
import { connect as connectTerminals, killShell, onSettled, shell } from './terminals.ts'
import { replyUsage, type Usage } from './usage.ts'
import { changeSettings, useSettings } from './settings.ts'

type Menu = 'sessions' | 'agents' | 'drafts' | 'settings' | { card: Card; at: Point } | { canvas: Point } | null
type Modal = 'context' | 'help' | { view: Card[]; fileIndex?: number; highlight?: Excerpt } | { delete: string[] } | { session: string } | { rename: Card } | { terminal: Card }
  | { group: Group | null } | { files: History[] } | { file: History; pair: [string, string]; highlight?: Excerpt } | null
type View = { cam: Camera; selected: string; focus: boolean }
type Toast = { text: string; failed?: boolean; action?: { label: string; run: () => void } }
type RunResult = { answer?: string; error?: string; warning?: string; files?: LegacyDiff[]; actualModel?: string; cliSession?: string; stopped?: boolean; usage?: Usage; shared?: boolean; outputs?: Parameters<typeof sortOutputs>[0]; commands?: Card['commands']; drawings?: Drawing[] }
const sourceView = () => import('./source-view.tsx')
const SourceView = lazy(sourceView)
const compareView = () => import('./compare-view.tsx')
const CompareView = lazy(compareView)
const TerminalView = lazy(() => import('./terminal-view.tsx'))
const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'

function frame(cards: Card[]) {
  return fit(cards, innerWidth, innerHeight, innerWidth < 700 ? 1 : 1.12)
}

function ZoomControls({ camera, fitAll }: { camera: CameraStore; fitAll: () => void }) {
  const percent = useCamera(camera,cam => Math.round(cam.zoom*100))
  const middle = () => ({ x:innerWidth/2, y:innerHeight/2 })
  return <div className="zoom panel row">
    <button title="Zoom out" onClick={() => camera.glide(.8,middle())}><Minus/></button>
    <button title="Zoom to 100%" onClick={() => camera.fly(zoomAt(camera.goal(),1/camera.goal().zoom,middle()))}>{percent}%</button>
    <button title="Zoom in" onClick={() => camera.glide(1.25,middle())}><Plus/></button><i/>
    <button title="Fit canvas (0)" onClick={fitAll}><Maximize/></button>
  </div>
}

function Landmarks({ camera, items, go }: { camera: CameraStore; items: { session: Session; card: Card; raised: boolean; dim: boolean }[]; go: (s: Session) => void }) {
  const cam = useCamera(camera,c => c)
  if (cam.zoom < .075 || detailLevel(cam.zoom) === 'full') return null
  return items.map(({ session, card, raised, dim }) => <button key={session.id} className={'landmark' + (dim ? ' dim' : '')}
    style={{ translate:`${cam.x + card.x*cam.zoom}px ${cam.y + card.y*cam.zoom - 31 - (raised ? 50*cam.zoom : 0)}px` }}
    onClick={() => go(session)}><GitBranch size={13}/>{session.name}</button>)
}

function Pins({ camera, ...props }: Omit<Parameters<typeof FilePins>[0],'cam'> & { camera: CameraStore }) {
  return <FilePins {...props} cam={useCamera(camera,c => c)}/>
}

function SettingsMenu({ fail }: { fail: (message: string) => void }) {
  const { theme, scroll } = useSettings()
  return <div className="popup settings">
    <label>Appearance</label>
    <div className="segments">{([['system',Monitor,'Auto'],['light',Sun,'Light'],['dark',Moon,'Dark']] as const).map(([id,Icon,name]) =>
      <button key={id} aria-pressed={theme === id} onClick={() => changeSettings({ theme:id })}><Icon/>{name}</button>)}</div>
    <label>Scrolling</label>
    <div className="segments">{([['zoom','Zooms'],['pan','Pans']] as const).map(([id,name]) =>
      <button key={id} aria-pressed={scroll === id} onClick={() => changeSettings({ scroll:id })}><Mouse/>{name}</button>)}</div>
    <small>Pinch and {mod === '⌘' ? '⌘ scroll' : 'Ctrl+scroll'} always zoom.</small><hr/>
    <Alerts fail={fail}/>
  </div>
}

const starters = [
  ['Give me a tour','Give me a short tour of this codebase: what it does, the main parts, and how a request flows through them. Link the key files. If you can draw a map, draw one of the main flow.'],
  ['Find rough edges','Look for the three most valuable small improvements in this codebase. Explain each with the files involved.'],
  ['Review my changes','Review the uncommitted changes in this checkout. Point out bugs and risky parts first.'],
]

function App({ initial, storageFailed }: { initial: Project; storageFailed: boolean }) {
  const [project, showProject] = useState(initial)
  const latest = useRef(initial)
  const history = useRef({ undo:[] as Step[], redo:[] as Step[] })
  const fresh = useRef(new Set<string>())
  const { cards, sessions, groups } = project
  const [toast, setToast] = useState<Toast | undefined>(() => storageFailed ? { text:'Browser storage failed. Changes may be lost on reload.', failed:true } : undefined)
  const fail = useCallback((text: string) => setToast({ text, failed:true }),[])
  const tween = useRef(0)
  // Every change goes through here. A label makes it undoable.
  const setProject = useCallback((next: (p: Project) => Project, label?: string, glide = false) => {
    const before = latest.current
    const after = next(before)
    if (after === before) return
    if (label) {
      const step = record(label,before,after)
      remember(step)
    } else if (after.cards.length !== before.cards.length || after.sessions !== before.sessions) {
      // New work can depend on what a redo would take away.
      history.current = { ...history.current, redo:[] }
    }
    commit(after,glide)
  },[])
  function remember(step?: Step) {
    if (!step) return
    history.current = { undo:[...history.current.undo.slice(-99),step], redo:[] }
    // An Undo button offered earlier would now take back this newer change instead.
    setToast(toast => toast?.action ? undefined : toast)
  }
  function commit(after: Project, glide = false) {
    const before = latest.current
    cancelAnimationFrame(tween.current)
    const known = new Map(before.cards.map(c => [c.id,c]))
    for (const c of after.cards) if (!known.has(c.id)) {
      fresh.current.add(c.id)
      setTimeout(() => fresh.current.delete(c.id),450)
    }
    // A shell lives as long as its node.
    const kept = new Set(after.cards.map(c => c.id))
    for (const c of before.cards) if (c.terminal && !kept.has(c.id)) killShell(c.id)
    latest.current = after
    const moving = glide && !reducedMotion() ? new Map(after.cards.flatMap(c => {
      const was = known.get(c.id)
      return was && (was.x !== c.x || was.y !== c.y) ? [[c.id,{ from:{ x:was.x, y:was.y }, to:{ x:c.x, y:c.y } }] as const] : []
    })) : undefined
    if (!moving?.size) return showProject(after)
    const start = performance.now()
    const step = (time: number) => {
      const t = Math.min(1,Math.max(0,(time-start)/280)), k = easeOut(t)
      showProject(t === 1 ? latest.current : { ...latest.current, cards:latest.current.cards.map(c => {
        const m = moving.get(c.id)
        return m ? { ...c, x:m.from.x + (m.to.x-m.from.x)*k, y:m.from.y + (m.to.y-m.from.y)*k } : c
      }) })
      if (t < 1) tween.current = requestAnimationFrame(step)
    }
    step(start)
  }
  function travel(direction: 'undo' | 'redo') {
    const step = history.current[direction].at(-1)
    if (!step) return
    const before = latest.current
    const after = revert(before,step)
    for (const c of before.cards) if (!after.cards.some(a => a.id === c.id)) runs.current.get(c.id)?.abort()
    const inverse = record(step.label,before,after)
    const other = direction === 'undo' ? 'redo' : 'undo'
    history.current = { ...history.current, [direction]:history.current[direction].slice(0,-1), [other]:inverse ? [...history.current[other],inverse] : history.current[other] }
    commit(after,true)
    const alive = new Set(after.cards.map(c => c.id))
    setSelection(ids => ids.filter(id => alive.has(id)))
    switchSession(s => after.sessions.find(x => x.id === s.id) ?? overview)
    setTrail(undefined)
    setMenu(null)
    setToast({ text:(direction === 'undo' ? 'Undid: ' : 'Redid: ') + step.label })
  }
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
  // Typing starts only in a prompt you chose. After a reload the keyboard belongs to the canvas.
  const chosen = useRef('')
  const select = useCallback((id: string) => {
    chosen.current = id
    setSelection(ids => ids.length === 1 && ids[0] === id ? ids : id ? [id] : [])
    setSelecting(false)
  }, [])
  const [camera] = useState(() => createCamera(initialView(session,entry)))
  const runs = useRef(new Map<string,AbortController>())
  const lastTint = useRef<Card['tint']>(undefined)
  const [spot, setSpot] = useState<string>()
  const [writing, setWriting] = useState<string>()
  const pointer = useRef<Point>({ x:innerWidth/2, y:innerHeight/2 })
  const stopping = useRef(new Set<string>())
  const [focus, setFocus] = useState(false)
  const [trail, setTrail] = useState<{ file: History; cam: Camera; selection: string[] }>()
  const [menu, setMenu] = useState<Menu>(null)
  const [source, setSource] = useState<{git?:boolean;path?:string;line?:number}>()
  const openSource = useCallback((path?:string,line?:number) => {
    setMenu(null)
    setSource({path,line})
  },[])
  const [modal, setModal] = useState<Modal>(null)
  const [notificationTarget, setNotificationTarget] = useState<string>()
  const [finding, setFinding] = useState(false)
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
  const drafts = shown.filter(c => c.draft)
  const level = useCamera(camera,cam => detailLevel(cam.zoom))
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

  // What the selected node grew out of, and for a draft what the agent will receive.
  const flow = useMemo(() => {
    if (!current || multi || matches) return
    const lit = new Set([current.id])
    for (const id of lit) {
      const card = byId.get(id)
      if (card && !card.omitParent) card.parents.forEach(parent => lit.add(parent))
    }
    for (const id of [...lit]) if (hidden.has(id)) lit.add(hidden.get(id)!.id)
    const inputs = current.draft ? contextIds(current) : []
    const thread = new Set(current.draft ? branchHistory(current,byId).map(c => c.id) : [])
    return { lit, thread, inputs:new Set(inputs.filter(id => !thread.has(id))) }
  },[byId, current, multi, matches, hidden])

  const saved = useRef(initial)
  useEffect(() => {
    const store = () => {
      if (saved.current === latest.current) return
      const base = saved.current, ours = saved.current = latest.current
      save(ours,base).then(both => {
        if (!both) return
        const next = latest.current === ours ? both : combine(both,ours,latest.current)
        saved.current = both
        commit(next)
        const alive = new Set(next.cards.map(c => c.id))
        setSelection(ids => ids.every(id => alive.has(id)) ? ids : ids.filter(id => alive.has(id)))
      }).catch(() => fail('Browser storage failed. Changes may be lost on reload.'))
    }
    const timer = setTimeout(store,250)
    const hide = () => { if (document.hidden) store() }
    window.addEventListener('pagehide',store)
    document.addEventListener('visibilitychange',hide)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide',store)
      document.removeEventListener('visibilitychange',hide)
    }
  }, [project, fail])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(undefined),toast.failed ? 9000 : toast.action ? 7000 : 2600)
    return () => clearTimeout(timer)
  },[toast])
  const working = cards.filter(c => c.run === 'Running').length
  useEffect(() => { document.title = (working ? '● ' : '') + workspace.name + ' · Maiar' },[working])
  // Images added before proportions were stored.
  useEffect(() => {
    for (const card of latest.current.cards) {
      const file = card.files?.length === 1 ? card.files[0] : undefined
      if (file?.type.startsWith('image/') && !file.width) void measured(file).then(files => { if (files.width) update(card.id,{ files:[files] }) })
    }
  },[])

  const terminals = cards.some(c => c.terminal)
  useEffect(() => {
    if (!terminals) return
    onSettled((id,text) => { if (latest.current.cards.some(c => c.id === id && c.text !== text)) update(id,{ text }) })
    connectTerminals()
  },[terminals])

  // Keep the current zoom when everything fits. Otherwise move to a view that does.
  const bring = useCallback((nodes: Card[], extra: Card[] = []) => {
    const cam = camera.goal()
    const fits = (list: Card[]) => {
      const box = bounds(list)
      return detailLevel(cam.zoom) === 'full' && cam.zoom <= 1.6 && box.w*cam.zoom <= innerWidth-80 && box.h*cam.zoom <= innerHeight-196 ? nudge(cam,box,innerWidth,innerHeight) : undefined
    }
    const all = [...nodes,...extra]
    const near = fits(all) ?? fits(nodes)
    if (near) return camera.fly(near)
    const wide = frame(all)
    camera.fly(wide.zoom >= .72 ? wide : frame(nodes))
  },[camera])

  const show = useCallback((card: Card) => {
    select(card.id)
    bring([card])
    setModal(null)
    setMenu(null)
  }, [bring])
  function saveGroup(group: Group) {
    const known = groups?.find(g => g.id === group.id)
    setProject(p => {
      const list = p.groups ?? []
      return { ...p, groups:list.some(g => g.id === group.id)
        ? list.map(g => g.id === group.id ? group : g) : [...list,group] }
    },!known ? 'Group nodes' : known.name !== group.name ? 'Rename group' : undefined)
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
    camera.fly(frame(groupLayout(members,[group]).layout))
    setModal(null)
  }
  useEffect(() => {
    if (!miniature && editing && chosen.current === editing.id) document.getElementById('draft-' + editing.id)?.focus({ preventScroll: true })
  }, [editing?.id, miniature])
  function changeSession(target: Session, goTo?: Card) {
    if (target === overview) target = sessions[0]
    views.current.set(session.id, { cam: trail?.cam ?? camera.goal(), selected: trail?.selection[0] ?? selected, focus })
    setTrail(undefined)
    const last = views.current.get(target.id)
    switchSession(target)
    setMenu(null)
    setModal(null)
    setFocus(last?.focus ?? false)
    const id = last?.selected ?? target.root ?? ''
    select(groups?.some(g => g.collapsed && g.members.includes(id)) ? '' : id)
    camera.fly(last?.cam ?? initialView(target))
    if (goTo) {
      reveal(goTo)
      if (target.id === overview.id && innerWidth >= 700) {
        camera.fly(frame(cards.filter(c => c === goTo || goTo.parents.includes(c.id))))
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
    const card = byId.get(notificationTarget), group = groups?.find(g => g.id === notificationTarget)
    if (card || group) setSource(undefined)
    if (card) locate(card)
    else if (group) locateGroup(group)
    setNotificationTarget(undefined)
  },[notificationTarget])
  function newSession(name: string, entry?: string) {
    const next = { id: uid(), name, root: entry }
    setProject(p => ({ ...p, sessions: [...p.sessions, next] }))
    changeSession(next, entry ? byId.get(entry) : undefined)
  }
  function update(id: string, changes: Partial<Card>, label?: string) {
    setProject(p => ({ ...p, cards: p.cards.map(c => c.id === id ? { ...c, ...changes } : c) }),label)
  }
  function caret(id: string) {
    requestAnimationFrame(() => {
      const field = document.getElementById('draft-' + id) as HTMLTextAreaElement | null
      field?.setSelectionRange(field.value.length,field.value.length)
      if (field) field.scrollTop = field.scrollHeight
    })
  }
  function toWorld(p: Point) {
    const cam = camera.goal()
    return { x:(p.x-cam.x)/cam.zoom, y:(p.y-cam.y)/cam.zoom }
  }
  function branch(parent?: Card, refs: string[] = parent && parent.id === current?.id ? selection.slice(1) : [], excerpt?: Excerpt, quote?: string, start: Partial<Card> = {}): Card {
    setTrail(undefined)
    // Notes, code and files are material to work with, not messages to continue.
    // A picture or a map a run made continues that conversation, with the piece attached.
    const maker = (parent?.files || parent?.drawn) && !quote ? byId.get(parent.parents[0]) : undefined
    if (parent && maker) return branch(maker,[parent.id,...refs.filter(id => id !== parent.id)],excerpt,quote,start)
    const material = parent && parent.kind !== 'prompt' && !parent.agent && !quote ? parent : undefined
    if (material) refs = [material.id,...refs.filter(id => id !== material.id)]
    const draft: Card = {
      id: uid(), kind: 'prompt', title: quote?.trim().slice(0,40) || 'Untitled prompt', time: now(),
      text: quote ? quotedText(quote) : '', omitParent: !!quote,
      ...continuation(cards, parent), explore:parent?.explore,
      parents: parent && !parent.draft && !material ? [parent.id] : [], refs: material ? refs : refs.filter(id => id !== parent?.id), session: session.id, x: 0, y: 0, excerpt,
    }
    const { w, h } = size(draft)
    const middle = toWorld({ x:innerWidth/2, y:innerHeight/2 })
    draft.x = parent ? parent.x + size(parent).w + 84 : editing?.x ?? middle.x - w/2
    draft.y = parent ? parent.y + (size(parent).h - h)/2 : editing?.y ?? middle.y - h/2
    const anchors = contextIds(draft).map(id => byId.get(id)!)
    if (quote && parent) anchors.push(parent)
    if (parent && refs.length > (material ? 1 : 0)) {
      draft.x = Math.max(...anchors.map(c => c.x + size(c).w)) + 84
      draft.y = anchors.reduce((y,c) => y + c.y + size(c).h/2, 0) / anchors.length - h/2
    }
    Object.assign(draft,start)
    place(cards, draft)
    setProject(p => ({ ...p, cards: [...p.cards, draft] }),'New prompt')
    select(draft.id)
    setModal(null)
    setMenu(null)
    bring([draft],anchors)
    caret(draft.id)
    return draft
  }
  function revise(prompt: Card) {
    const draft = place(cards,{...prompt,...continuation(cards,prompt),id:uid(),time:now(),
      session:session.id,y:prompt.y+size(prompt).h+60})
    setProject(p => ({...p,cards:[...p.cards,draft]}),'Edit as new branch')
    show(draft)
    caret(draft.id)
  }
  // Without a position, new material lands beside the selection or in the middle of the view.
  function drop(card: Card, at?: Point) {
    const { w, h } = size(card)
    const point = at ?? toWorld({ x:innerWidth/2, y:innerHeight/2 })
    Object.assign(card,{ x:Math.round(point.x-w/2), y:Math.round(point.y-h/2) })
    return settle(cards,card)
  }
  function addNote(text: string, at?: Point) {
    const note = drop({ id:uid(), kind:'note', parents:[], title:noteTitle(text), text, time:now(), session:session.id, x:0, y:0, tint:lastTint.current, width:280, height:180 },at)
    setProject(p => ({...p,cards:[...p.cards,note]}),'New note')
    setTrail(undefined)
    show(note)
    if (!text) setWriting(note.id)
  }
  function newTerminal(at?: Point) {
    const count = cards.filter(c => c.terminal).length
    const card = drop({ id:uid(), kind:'note', terminal:true, parents:[], title:'Terminal' + (count ? ' ' + (count+1) : ''), text:'', time:now(), session:session.id, x:0, y:0, width:460, height:250 },at)
    setProject(p => ({...p,cards:[...p.cards,card]}),'New terminal')
    setTrail(undefined)
    show(card)
    setModal({ terminal:card })
  }
  // An agent gets what a terminal shows when you send.
  const upToDate = () => new Map(cards.map(c => [c.id,c.terminal ? { ...c, text:shell(c.id)?.text ?? c.text } : c]))
  function chooseLines(range: NonNullable<Card['snippet']>,code:string,ask:boolean) {
    setSource(undefined)
    const title = range.diffLabel ? range.path+' · Working tree '+range.diffLabel : range.path + ':' + range.start + (range.end === range.start ? '' : '–'+range.end)
    const text = snippetText(title,code,range.diffLabel ? 'diff' : '')
    const snippet = drop({ id:uid(), kind:'note', parents:[], title, text, snippet:range, time:now(), session:session.id, x:0, y:0, ...snippetSize(code) })
    if (!ask) {
      setProject(p => ({...p,cards:[...p.cards,snippet]}),'Pin snippet')
      setTrail(undefined)
      return show(snippet)
    }
    // Asking keeps the code on the canvas and links it, so the question and its evidence stay together.
    const target = editing ? undefined : current ?? promptRoot
    const draft = branch(target,[],undefined,undefined,{ explore:true, title:'About ' + title })
    Object.assign(snippet,{ x:draft.x, y:draft.y + size(draft).h + 64 })
    settle([...cards,draft],snippet)
    setProject(p => ({...p,cards:[...p.cards.map(c => c.id === draft.id ? addContext(c,snippet.id) : c),snippet]}),'Pin snippet')
    bring([draft],[snippet])
  }
  function newPrompt() {
    branch(editing ? byId.get(editing.parents[0]) : current ?? promptRoot, selection.slice(1))
  }
  function connect(draft: Card, id?: string) {
    if (!id) { setModal('context'); return }
    setProject(p => ({ ...p, cards: p.cards.map(c => c.id === draft.id && c.draft ? addContext(c, id) : c) }),'Add context')
  }
  function toggleContext(draft: Card, id: string) {
    if (!contextIds(draft).includes(id)) connect(draft, id)
    else if (draft.parents.includes(id)) update(draft.id, { omitParent: true }, 'Remove context')
    else update(draft.id, { refs: draft.refs?.filter(ref => ref !== id) }, 'Remove context')
    setMenu(null)
    setSpot(undefined)
  }
  // Deleting is quiet because it can be undone. Ask first only when it would stop an agent.
  function remove(ids: string[]) {
    setMenu(null)
    if (!ids.length) return
    const doomed = related(cards,ids)
    if (cards.some(c => doomed.has(c.id) && (busy(c) || shell(c.id)?.job))) setModal({delete:ids})
    else removeNodes(ids,doomed)
  }
  function removeNodes(ids: string[], doomed: Set<string>) {
    for (const gone of doomed) runs.current.get(gone)?.abort()
    const parent = ids.length === 1 ? byId.get(ids[0])?.parents.find(p => !doomed.has(p)) : undefined
    const detach = (list: Session[]) => list.map(s => s.root && doomed.has(s.root) ? { ...s, root: undefined } : s)
    const updated = detach(sessions)
    setTrail(undefined)
    setProject(p => ({ ...p, cards:removeCards(p.cards,doomed), sessions:p.sessions.some(s => s.root && doomed.has(s.root)) ? detach(p.sessions) : p.sessions, groups:remainingGroups(p.groups,doomed) }),
      doomed.size > 1 ? 'Delete ' + doomed.size + ' nodes' : 'Delete node')
    switchSession(updated.find(s => s.id === session.id) ?? overview)
    select(parent && !hidden.has(parent) ? parent : '')
    setModal(null)
    setMenu(null)
    setToast({ text:doomed.size > 1 ? doomed.size + ' nodes deleted' : 'Node deleted', action:{ label:'Undo', run:() => travel('undo') } })
  }
  function discard(draft: Card) {
    const parent = draft.parents[0]
    const kept = draft.text.trim() || (draft.refs?.length ?? 0) > 0
    setProject(p => ({ ...p, cards: discardDraft(p.cards, draft.id) }),'Discard draft')
    select(parent && !hidden.has(parent) && byId.has(parent) ? parent : '')
    setMenu(null)
    if (kept) setToast({ text:'Draft discarded', action:{ label:'Undo', run:() => travel('undo') } })
  }
  async function stop(id: string) {
    const controller = runs.current.get(id)
    if (!controller || stopping.current.has(id)) return
    // A run that has not reached the server has no changes to wait for.
    if (byId.get(id)?.run === 'Queued') return controller.abort()
    stopping.current.add(id)
    report(id,{ kind:'tool', label:'Stopping…' })
    try {
      const response = await post('/stop',{ node:id },
        // Runs in other tabs can hold every browser connection. Fall back to closing this one.
        AbortSignal.timeout(3000))
      if (!response.ok) throw new Error('Stop failed')
    } catch { controller.abort() }
  }
  async function run(card: Card, request: ReturnType<typeof conversation>) {
    const controller = new AbortController()
    runs.current.set(card.id, controller)
    const alert = (failed:boolean) => {
      notify(agentLabel(card.agent!),failed,() => setNotificationTarget(card.id))
      const r = document.querySelector(`article[data-card="${card.id}"]`)?.getBoundingClientRect()
      const seen = r && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && detailLevel(camera.get().zoom) !== 'miniature'
      if (!seen) setToast({ text:agentLabel(card.agent!) + (failed ? ' failed' : ' finished') + ' · ' + card.title, action:{ label:'Show', run:() => setNotificationTarget(card.id) } })
    }
    let started = 0, slot = false
    const took = () => started ? { took:Date.now()-started } : {}
    try {
      await runSlots.take(controller.signal)
      slot = true
      const input = agentInput(request,card.agent)
      if (input.resume && request.parentId) {
        const claimed = await claimSession(input.resume,request.parentId,card.id).catch(() => false)
        if (!claimed) input.resume = undefined
      }
      const own = request.images ?? []
      const earlier = input.resume || card.agent === 'Antigravity' ? [] : [...new Set(request.earlier)].filter(f => !own.includes(f)).slice(-Math.max(1,8-own.length))
      const images = await agentImages(own.length < 8 ? [...own,...earlier] : own)
      const response = await post('/agent',{ stream:true, agent:card.agent, explore:card.explore, ...input, ...(images.length && { images }), requested:card.requested, node:card.id },controller.signal)
      if (!response.ok) throw new Error(await response.text() || 'Agent request failed.')
      started = Date.now()
      update(card.id, { run: 'Running', startedAt:started, text: 'Working in the checkout…' })
      const { answer, error, warning, files, actualModel, cliSession, stopped, usage, shared, outputs, commands, drawings } = response.headers.get('content-type')?.includes('ndjson')
        ? await readRun<RunResult>(response,a => { if (!stopping.current.has(card.id)) report(card.id,a) }) : await response.json() as RunResult
      const spent = { ...took(), ...replyUsage(card.agent,usage,!!input.resume && cliSession === input.resume,request.sessionUsage) }
      let changes
      try {
        const converted = await convertChanges(files ?? [])
        await writeTexts(converted.texts)
        changes = converted.changes
      } catch {
        changes = (files ?? []).map(file => {
          const change = { ...file }
          delete change.before
          delete change.after
          return change
        })
        fail('Browser storage failed. Changes may be lost on reload.')
      }
      const made = await sortOutputs(outputs)
      if (controller.signal.aborted) { update(card.id, { run:'Stopped', text:'Stopped by you.', ...spent }); return }
      update(card.id, { run: stopped ? 'Stopped' : error ? 'Failed' : 'Complete', text: [stopped ? 'Stopped by you.' : error || answer,warning].filter(Boolean).join('\n\n'),
        changes, sharedChanges:shared, outputs:made.others.length ? made.others : undefined, commands, actualModel, cliSession, ...spent, time: now() })
      setProject(p => placeOutputs(p,card.id,made.images,now()))
      if (!stopped) alert(!!error)
      if (drawings?.length) {
        setProject(p => drawings.reduce((p,drawing) => placeDrawing(p,card.id,drawing,now()),p),'Map')
        const last = latest.current.cards.at(-1)!, shown = latest.current.groups?.find(g => g.members.includes(last.id))?.id ?? last.id
        setToast({ text:agentLabel(card.agent!) + ' drew “' + drawings.at(-1)!.title + '”', action:{ label:'Show', run:() => setNotificationTarget(shown) } })
      }
    } catch (e) {
      if (!controller.signal.aborted) alert(true)
      update(card.id, { ...took(), ...(controller.signal.aborted ? { run: 'Stopped', text: 'Stopped by you.' } :
        { run: 'Failed', text: e instanceof Error ? e.message : String(e) }) })
    } finally {
      if (slot) runSlots.release()
      runs.current.delete(card.id)
      stopping.current.delete(card.id)
      report(card.id)
    }
  }
  function send(draft: Card) {
    const text = draft.text.trim()
    if (!text || !draft.draft) return
    let request
    try { request = conversation(draft, upToDate()) }
    catch (e) { fail(e instanceof Error ? e.message : String(e)); return }
    const [prompt, ...results] = turn(cards, draft, text, draft.refs ?? [], draft.draft)
    const root = (s: Session) => s.id === draft.session && !s.root && s.id !== overview.id ? { ...s, root: prompt.id } : s
    const updated = sessions.map(root)
    if (session.id === draft.session) switchSession(updated.find(s => s.id === session.id)!)
    setProject(p => ({ ...p, cards: [...p.cards.map(c => c.id === draft.id ? prompt : c), ...results], sessions: p.sessions.map(root) }))
    // A sent prompt and what it included are history. Undo must not take them back.
    const sent = new Set([draft.id,...contextIds(draft)])
    history.current = { undo:history.current.undo.flatMap(step => {
      const kept = new Map([...step.cards].filter(([id,was]) => id !== draft.id && (was.present || !sent.has(id))))
      return kept.size === step.cards.size ? [step] : kept.size || step.groups.size || step.sessions.size ? [{ ...step, cards:kept }] : []
    }), redo:[] }
    for (const result of results) void run(result, request)
    select(results[0].id)
    bring(innerWidth < 700 ? [results[0]] : results,innerWidth < 700 ? [] : [prompt])
    setMenu(null)
  }
  function retry(card: Card) {
    if (!card.agent || !card.run) return
    const parent = byId.get(card.parents[0])!
    const [,result] = turn(cards, parent, parent.text, parent.refs ?? [], [card.agent])
    try { void run(result, conversation(parent,upToDate())) }
    catch (e) { fail(e instanceof Error ? e.message : String(e)); return }
    setProject(p => ({ ...p, cards: [...p.cards, result] }))
    setMenu(null)
    if (card.id === session.root) changeSession(overview)
    bring([result],[card])
    select(result.id)
  }
  function attachProject(paths: string[], target?: Card) {
    const draft = target?.draft ? target : branch(target)
    const existing = projectPaths(draft,byId)
    const fresh = paths.filter(path => !existing.includes(path)).sort()
    setSource(undefined)
    if (!fresh.length) return
    const same = shown.find(c => c.paths?.length === fresh.length && c.paths.every((p,i) => fresh[i] === p))
    const group = same ?? place([...cards,draft], {
      id:uid(), kind:'resource', paths:fresh, parents:[], session:session.id, time:now(),
      title:fresh.length === 1 ? fresh[0].split('/').at(-1)! : fresh.length + ' project files',
      text:'Only these paths go into the prompt. The agent can read the files in the checkout.', x:draft.x + (draft.refs?.length ?? 0)*24, y:draft.y+size(draft).h+64,
    })
    setProject(p => ({ ...p, cards: [...p.cards.map(c => c.id === draft.id ? addContext(c,group.id) : c), ...(same ? [] : [group])] }),'Attach project files')
    select(draft.id)
    bring([draft],[group])
  }
  async function importFiles(list: File[], at?: Point, target?: Card) {
    if (!list.length) return
    const point = at && toWorld(at)
    const draft = target && (target.draft ? target : branch(target))
    try {
      const files = await Promise.all(list.map(read))
      const images = files.filter(f => f.type.startsWith('image/') && f.width), others = files.filter(f => !images.includes(f))
      const base = { kind:'resource' as const, session:session.id, text:'Stored in this browser', parents:[], time:now(), x:0, y:0 }
      // Every image is its own node. Other files stay together as one stack.
      const nodes: Card[] = images.map(f => ({ ...base, id:uid(), files:[f], title:f.name, width:Math.max(140,Math.min(360,f.width!)) }))
      if (others.length) nodes.push({ ...base, id:uid(), files:others, title:others.length === 1 ? others[0].name : others.length + ' files' })
      const taken = [...latest.current.cards]
      let x = draft ? draft.x : point ? point.x - size(nodes[0]).w/2 : toWorld({ x:innerWidth/2, y:0 }).x - size(nodes[0]).w/2
      for (const node of nodes) {
        const { w, h } = size(node)
        node.x = Math.round(x)
        node.y = Math.round(draft ? draft.y + size(draft).h + 64 : point ? point.y - h/2 : toWorld({ x:0, y:innerHeight/2 }).y - h/2)
        settle(taken,node)
        taken.push(node)
        x += w + 40
      }
      setProject(p => ({ ...p, cards: [...p.cards.map(c => c.id === draft?.id && c.draft ? nodes.reduce((d,n) => addContext(d,n.id),c) : c), ...nodes] }),'Add files')
      if (draft) { select(draft.id); bring([draft],nodes) }
      else { setSelection(nodes.length === 1 ? [nodes[0].id] : nodes.map(n => n.id)); bring(nodes) }
    } catch { fail('The browser could not read these files.') }
  }

  async function saveOutput(card: Card, path: string) {
    try {
      const file = new File([await outputFile(path)],fileName(path),{ type:/\.svg$/i.test(path) ? 'image/svg+xml' : /\.(png|jpe?g|gif|webp|avif)$/i.test(path) ? 'image/' + path.split('.').at(-1)!.toLowerCase().replace('jpg','jpeg') : '' })
      const asset = file.type ? await read(file) : undefined
      if (asset?.width) {
        setProject(p => placeOutputs(p,card.id,[{ ...asset, path }],now()),'Show image')
        const node = latest.current.cards.find(c => c.files?.[0]?.path === path && c.files[0].url === asset.url)
        return node && show(node)
      }
      const link = Object.assign(document.createElement('a'),{ href:URL.createObjectURL(file), download:file.name })
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href),10_000)
    } catch (e) { fail(e instanceof Error ? e.message : String(e)) }
  }

  const index = Math.max(0, matches?.findIndex(c => c.id === selected) ?? 0)
  function follow(file: History, at = 0) {
    const nodes = file.steps.map(s => byId.get(s.id)!)
    setTrail({ file, cam: trail?.cam ?? camera.goal(), selection: trail?.selection ?? selection })
    setModal(null)
    setMenu(null)
    select(nodes[at].id)
    camera.fly(frame(nodes))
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
    camera.fly(trail.cam)
    setSelection(trail.selection)
    setTrail(undefined)
  }
  const navigation = trail && matches && {
    file: trail.file, index,
    jump: (i: number) => show(matches[i]),
    compare: (a: number, b: number) => setModal({ file: trail.file, pair: [trail.file.steps[a].id,trail.file.steps[b].id] }),
  }
  const dragStart = useRef(latest.current)
  const { dropping: groupDrop, connection, rectangle, cancelLink, area, handlers } = usePan({ camera, cards: shown, frames, connect, selection,
    start(ids) {
      dragStart.current = latest.current
      // Undo should move the node back, not change text in a prompt elsewhere.
      const field = document.activeElement
      if (field instanceof HTMLElement && !ids.has(field.closest<HTMLElement>('article')?.dataset.card ?? '')) field.blur()
    },
    move: (origins, delta) => setProject(p => ({ ...p, cards: moveCards(p.cards, origins, delta) })),
    drop(ids, frames, target) {
      setProject(p => dropNodes(p,ids,frames,target))
      const step = record(ids.size > 1 ? 'Move ' + ids.size + ' nodes' : 'Move node',dragStart.current,latest.current)
      remember(step)
      if (target?.group.collapsed) select('')
    },
    selectArea: trail ? undefined : ids => {
      if (!ids.length) return
      setSelection(prev => [...new Set([...(editing ? [] : prev), ...ids])])
      setSelecting(true)
    }, select(id, additive, linking) {
    if (linking) setTrail(undefined)
    else if (matches && navigation) {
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
    } else if (id || !focus) {
      select(id)
      const card = byId.get(id)
      // Come close enough to write.
      if (card?.draft && !linking && detailLevel(camera.goal().zoom) !== 'full') bring([card])
    }
    setMenu(null)
    if (id && document.activeElement instanceof HTMLElement && !byId.get(id)?.draft) document.activeElement.blur()
  } })
  const open = useCallback((card: Card, fileIndex?: number) => {
    const step = trail?.file.steps.find(s => s.id === card.id)
    if (step) select(card.id)
    setMenu(null)
    if (card.terminal) return setModal({ terminal:card })
    setModal({ view: [card], fileIndex: step?.index ?? fileIndex })
  }, [trail, select])
  // One visit to an image is one undo step on the canvas.
  const marking = useRef<unknown>(undefined)
  function mark(card: Card, marks?: string) {
    update(card.id,{ files:[{ ...picture(card)!, marks }] },marking.current === modal ? undefined : 'Draw on image')
    marking.current = modal
  }
  function preview(card: Card) {
    if (!card.draft) open(card)
    else if (shown.includes(card)) show(card)
    else changeSession(overview, card)
  }
  function inspect(card: Card) {
    if (card.draft) return show(card)
    if (!written(card)) return open(card)
    show(card)
    setWriting(card.id)
  }
  const resizeStart = useRef(latest.current)
  const editor = useRef<Partial<Record<string, (card: Card) => void>>>({})
  const handlersRef = useRef<TileApi>(null)
  handlersRef.current = {
    stop: card => void stop(card.id), retry, branch: card => { branch(card,[]) }, context: card => { setTrail(undefined); select(card.id); setModal('context') },
    inspect, expand:open, menu: (card,at) => setMenu({ card, at }), edit:setWriting,
    write(card,text) {
      setWriting(undefined)
      if (text === undefined) return
      const last = history.current.undo.at(-1)
      const abandoned = !text.trim() && !card.text && last?.cards.get(card.id)?.present === false
      // A new note left empty was never there.
      if (abandoned) history.current = { ...history.current, undo:history.current.undo.slice(0,-1) }
      if (!text.trim() && !card.customTitle) return setProject(p => ({ ...p, cards:removeCards(p.cards,new Set([card.id])), groups:remainingGroups(p.groups,new Set([card.id])) }),abandoned ? undefined : 'Delete note')
      update(card.id,{ text, title:card.customTitle ? card.title : noteTitle(text) },'Edit note')
    },
    resize(card,to) {
      if (to === 'start') resizeStart.current = latest.current
      else if (to === 'end') {
        const step = record('Resize',resizeStart.current,latest.current)
        remember(step)
      } else update(card.id,to)
    },
    output:(card,path) => void saveOutput(card,path),
  }
  // Tiles get one object that never changes, so only the nodes that changed render again.
  const api = useMemo<TileApi>(() => ({
    stop: c => handlersRef.current!.stop(c), retry: c => handlersRef.current!.retry(c), branch: c => handlersRef.current!.branch(c), context: c => handlersRef.current!.context(c),
    inspect: c => handlersRef.current!.inspect(c), expand: (c,i) => handlersRef.current!.expand(c,i), menu: (c,at) => handlersRef.current!.menu(c,at),
    edit: id => handlersRef.current!.edit(id), write: (c,text) => handlersRef.current!.write(c,text), resize: (c,to) => handlersRef.current!.resize(c,to),
    output: (c,path) => handlersRef.current!.output(c,path),
  }),[])
  const detach = useCallback((draft: string, id: string) => editor.current.detach?.({ id:draft, title:id } as Card),[])
  editor.current.detach = ({ id, title }) => { const draft = byId.get(id); if (draft) toggleContext(draft,title) }
  function toggle(key: Menu) { setMenu(key === menu ? null : key) }
  function toggleFocus() {
    if (!current) select(shown.at(-1)?.id ?? '')
    setFocus(!focus)
  }
  function tidy(ids: string[]) {
    setMenu(null)
    setProject(p => ({...p,cards:arrange(p.cards,ids,frames)}),'Arrange nodes',true)
    camera.fly(frame(latest.current.cards.filter(c => ids.includes(c.id))))
  }
  const fitAll = () => camera.fly(frame(matches ?? layout))
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (modal || source || finding) return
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
        setMenu(null)
        setFinding(true)
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !trail) {
        if (e.target instanceof Element && e.target.closest('input, textarea, select')) return
        e.preventDefault()
        travel(e.shiftKey ? 'redo' : 'undo')
        return
      }
      if (canGroup && !trail && (e.ctrlKey || e.metaKey) && e.key === 'g') {
        e.preventDefault()
        setModal({group:null})
      }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.target instanceof Element && e.target.closest('.popup')) return
      if (e.target instanceof Element && e.target.closest('button,summary,[role=button]') && (e.key === 'Enter' || e.key === ' ')) return
      const arrow = ({ ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1] } as Record<string,number[]>)[e.key]
      if (arrow && !trail) {
        e.preventDefault()
        const from = current ?? layout.find(c => c.kind !== 'group')
        const next = from && (current ? neighbor(shown,from,arrow[0],arrow[1]) : from)
        if (next) {
          select(next.id)
          setMenu(null)
          camera.fly(nudge(camera.goal(),{ x:next.x, y:next.y, ...size(next) },innerWidth,innerHeight))
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection.length && !trail) { e.preventDefault(); remove(selection) }
      if (e.key === 'Enter' && current) { e.preventDefault(); inspect(current) }
      if (e.key === 'n' && !trail) { e.preventDefault(); addNote('') }
      if (e.key === 't' && !trail) { e.preventDefault(); newTerminal() }
      if (e.key === 'f' && !trail) toggleFocus()
      if (e.key === '0') fitAll()
      if (e.key === '?') setModal('help')
      if (e.key === '/') { e.preventDefault(); newPrompt() }
    }
    function paste(e: ClipboardEvent) {
      if (modal || source || finding) return
      const files = Array.from(e.clipboardData?.files ?? [])
      const target = e.target instanceof Element ? e.target : undefined
      const field = target?.closest('input, textarea')
      if (files.length) {
        const draft = byId.get(field?.closest<HTMLElement>('article')?.dataset.card ?? '')
        if (field && !draft?.draft) return
        e.preventDefault()
        return void importFiles(files,draft ? undefined : pointer.current,draft)
      }
      const text = e.clipboardData?.getData('text/plain').trim()
      if (field || !text) return
      e.preventDefault()
      addNote(text,toWorld(pointer.current))
    }
    window.addEventListener('keydown', key)
    window.addEventListener('paste', paste)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('paste', paste) }
  })
  // Keep the same spot in the middle of the window when it is resized.
  useEffect(() => {
    let width = innerWidth, height = innerHeight
    const resize = () => {
      const dx = (innerWidth-width)/2, dy = (innerHeight-height)/2
      width = innerWidth
      height = innerHeight
      camera.set(cam => ({ ...cam, x:cam.x+dx, y:cam.y+dy }))
    }
    // Open the viewers without waiting for their code later.
    const idle = setTimeout(() => { void sourceView(); void compareView(); void import('./worktree-view.tsx') },900)
    window.addEventListener('resize',resize)
    return () => { window.removeEventListener('resize',resize); clearTimeout(idle) }
  },[camera])
  const targetId = connection?.target
  const anchor = modal && typeof modal === 'object' && 'view' in modal && modal.view.length === 1 ? modal.view[0] : undefined
  const tileState = (c: Card) => [
    anchor?.id === c.id ? 'opened' : '', selection.includes(c.id) ? 'selected' : '',
    path && !path.has(c.id) && targetId !== c.id ? 'dim' : '', targetId === c.id && selected !== c.id ? 'linkTarget' : '',
    flow?.thread.has(c.id) ? 'inThread' : flow?.inputs.has(c.id) ? 'inContext' : '', spot === c.id ? 'spot' : '',
    fresh.current.has(c.id) ? 'fresh' : '',
  ].filter(Boolean).join(' ')
  const tiles = shown.map(c => <Tile key={c.id} card={c} api={api} editing={writing === c.id} state={tileState(c)}
    order={multi || selecting ? selection.indexOf(c.id) + 1 : 0}>
    {c.draft ? <Editor card={c} byId={byId} picking={editing === c && menu === 'agents'} spot={setSpot}
      activate={() => { if (selected !== c.id || multi) select(c.id) }} closer={() => { if (detailLevel(camera.goal().zoom) !== 'full') bring([c]) }} update={changes => update(c.id, changes)} preview={preview}
      toggle={id => toggleContext(c, id)} context={() => { select(c.id); setModal('context') }} upload={() => { select(c.id); picker.current?.click() }} tree={() => { select(c.id); openSource() }}
      pick={() => { select(c.id); toggle('agents') }} send={() => send(c)} discard={() => discard(c)}/> : null}
  </Tile>)

  const action = menu && typeof menu === 'object' && 'card' in menu ? menu.card : undefined
  const actionTargets = action && (selection.includes(action.id) ? selection : [action.id])
  const deleteTargets = modal && typeof modal === 'object' && 'delete' in modal ? modal.delete : []
  const doomed = deleteTargets.length ? related(cards,deleteTargets) : new Set<string>()
  const downstream = doomed.size - deleteTargets.length
  const peers = action && alternatives(cards, action)
  const commands: Command[] = [
    { id:'prompt', label:current && !current.draft ? 'New prompt from selection' : 'New prompt', icon:<Plus/>, keys:'/', keywords:'ask agent branch', run:newPrompt },
    { id:'note', label:'New note', icon:<StickyNote/>, keys:'N', keywords:'markdown text sticky', run:() => addNote('') },
    { id:'image', label:'Add images or files', icon:<Image/>, keywords:'upload attach picture', run:() => picker.current?.click() },
    { id:'terminal', label:'New terminal', icon:<SquareTerminal/>, keys:'T', keywords:'shell command line console', run:() => newTerminal() },
    { id:'fit', label:'Fit canvas', icon:<Maximize/>, keys:'0', keywords:'zoom overview', run:fitAll },
    ...sessionCards.length > 1 && !trail ? [{ id:'tidy', label:'Tidy up the canvas', icon:<LayoutGrid/>, keywords:'arrange layout align clean', run:() => tidy(sessionCards.map(c => c.id)) }] : [],
    { id:'focus', label:focus ? 'Exit focus' : 'Focus on path', icon:<Focus/>, keys:'F', run:toggleFocus },
    { id:'changes', label:'Review uncommitted changes', icon:<GitBranch/>, keywords:'git diff working tree', run:() => setSource({git:true}) },
    { id:'files', label:'Browse project files', icon:<FolderTree/>, run:() => openSource() },
    { id:'history', label:'File history', icon:<FileCode2/>, run:() => void files() },
    { id:'undo', label:'Undo' + (history.current.undo.length ? ': ' + history.current.undo.at(-1)!.label : ''), icon:<Undo2/>, keys:mod+'Z', run:() => travel('undo') },
    { id:'redo', label:'Redo', icon:<Redo2/>, keys:mod+'⇧Z', run:() => travel('redo') },
    { id:'theme', label:'Switch light and dark', icon:<Moon/>, keywords:'theme appearance', run:() => changeSettings({ theme:document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' }) },
    { id:'session', label:'New session', icon:<Layers/>, run:() => setModal({ session:'' }) },
    { id:'help', label:'Canvas guide', icon:<CircleHelp/>, keys:'?', keywords:'help shortcuts', run:() => setModal('help') },
  ]
  const reading = modal && typeof modal === 'object' && 'view' in modal && modal.view.length === 1 ? byId.get(modal.view[0].id) ?? modal.view[0] : undefined
  const before = reading && byId.get(reading.parents[0]), after = reading && cards.find(c => !c.draft && !c.files && !c.drawn && c.parents[0] === reading.id)
  const read1 = (card?: Card) => { if (card) { setModal({ view:[card] }); if (shown.includes(card)) select(card.id) } }
  return <OpenFile.Provider value={openSource}><DiffContext.Provider value={diffActions}><main className={trail ? 'tracing' : ''}
    onPointerDownCapture={e => { if (!(e.target as Element).closest('.popup,.modelPicker,.trigger,[data-menu]')) setMenu(null) }}
    onPointerMove={e => { pointer.current = { x:e.clientX, y:e.clientY } }}
    onDragOver={e => { e.preventDefault(); dragOver(e.dataTransfer.types.includes('Files')) }} onDragLeave={e => { if (!e.relatedTarget) dragOver(false) }}
    onDrop={e => {
      e.preventDefault()
      dragOver(false)
      const target = byId.get((e.target as HTMLElement).closest('article')?.dataset.card ?? '')
      importFiles(Array.from(e.dataTransfer.files), { x: e.clientX, y: e.clientY }, target)
    }}>
    <div {...handlers} ref={area}
      onContextMenu={e => { if (!(e.target as Element).closest('article,button,textarea,[data-group]')) { e.preventDefault(); setMenu({ canvas:{ x:e.clientX, y:e.clientY } }) } }}
      onDoubleClick={e => {
        if (trail || (e.target as Element).closest('article,button,[data-group],.edgeLabel')) return
        const at = toWorld({ x:e.clientX, y:e.clientY }), w = size({ kind:'prompt', draft:[] } as unknown as Card).w
        branch(undefined,[],undefined,undefined,{ x:at.x - Math.min(120,w/3), y:at.y-60 })
      }}>
      <World camera={camera} className={'world ' + level + (shown.length > 80 ? ' many' : '')}>
        {(groupDrop?.frames ?? frames).map(f => <NodeGroup key={f.group.id} frame={f}
          selected={f.group.members.every(id => selection.includes(id))}
          receiving={groupDrop?.target === f}
          dim={!!path && !f.members.some(c => path.has(c.id))}
          toggle={() => saveGroup({...f.group,collapsed:!f.group.collapsed})}
          edit={() => setModal({group:f.group})}/>)}
        <Links lit={flow?.lit} spot={spot} cards={layout} path={path} camera={camera} detach={detach}/>
        {tiles}
      </World>
      {navigation && <Pins {...navigation} camera={camera} byId={byId}/>}
      {!trail && <Landmarks camera={camera} go={changeSession} items={labels.map(s => {
        const card = byId.get(s.root!)!
        return { session:s, card, dim:!!path && !path.has(card.id), raised:frames.some(f => !f.group.collapsed && f.rect.y === card.y && f.group.members.includes(card.id)) }
      })}/>}
      {connection && <LinkPreview connection={connection} camera={camera} target={targetId ? byId.get(targetId) : undefined}/>}
      {rectangle && <div className="selectionBox" style={rectangle}/>}
    </div>
    <div className="project panel row">
      <svg className="brand" width="27" height="24" viewBox="0 0 30 26" aria-label="Maiar">
        <path fill="currentColor" d="M0 22 8 4h6L6 22zm9 0 8-18h6l-8 18zm9 0 6.5-14L30 22h-6l-1-3-1.4 3z"/>
      </svg>
      <strong title={workspace.cwd}>{workspace.name}</strong><span className="slash">/</span>
      <button className="trigger" title="Sessions" onClick={() => toggle('sessions')}><Layers size={16}/><span>{session.name}</span><ChevronDown size={14}/></button>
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
    {!layout.length && <div className="empty">
      <svg className="emptyArt" width="236" height="92" viewBox="0 0 236 92" aria-hidden="true">
        <path className="line" d="M74 46 C96 46 96 24 118 24 M74 46 C96 46 96 68 118 68 M188 24 H206"/>
        <rect className="p" x="8" y="26" width="66" height="40" rx="9"/><rect x="118" y="4" width="70" height="40" rx="9"/><rect x="118" y="52" width="70" height="36" rx="9"/><circle cx="214" cy="24" r="8"/>
        <path className="text" d="M20 41h40M20 51h26M130 18h44M130 28h30M130 65h44M130 75h22"/>
      </svg>
      <h2>The space for {workspace.name}</h2>
      <p>Start with a template or just fire a new prompt.</p>
      <div className="starters">{starters.map(([label,text]) => <button key={label} onClick={() => branch(undefined,[],undefined,undefined,{ text, title:label, explore:true })}>{label}<ArrowRight size={15}/></button>)}</div>
      <button className="primary" onClick={newPrompt}><Plus size={16}/>New prompt<kbd>/</kbd></button>
    </div>}
    <div className="options panel row">
      <button title="Project files" onClick={() => openSource()}><FolderTree/><span>Files</span></button>
      <GitStatus open={() => setSource({git:true})}/>
      <button title="File history" className={trail ? 'active' : ''} onClick={() => files()}><FileCode2/><span>History</span></button><i/>
      <button title={'Search and actions (' + mod + 'K)'} onClick={() => setFinding(true)}><Search/></button>
      <button title={focus ? 'Exit focus (F)' : 'Focus on path (F)'} aria-pressed={focus} disabled={!shown.length || !!trail} onClick={toggleFocus}><Focus/></button>
      <button className={'trigger' + (menu === 'settings' ? ' active' : '')} title="Settings" onClick={() => toggle('settings')}><Settings2/></button>
      <button title="Canvas guide (?)" onClick={() => setModal('help')}><CircleHelp/></button>
      {menu === 'settings' && <SettingsMenu fail={fail}/>}
    </div>
    <ZoomControls camera={camera} fitAll={fitAll}/>
    {!!layout.length && <MapView cards={layout} selected={selected} camera={camera}/>}
    <input hidden type="file" multiple ref={picker} onChange={e => { importFiles(Array.from(e.target.files ?? []), undefined, editing); e.target.value = '' }}/>
    {navigation && matches ? <FileBar {...navigation} fit={() => camera.fly(frame(matches))} choose={() => files()}
      open={() => open(matches[index])} close={exitHistory}/> : <div className="dock">
      {focus && !multi && !selecting && <div className="selectionBar panel row"><Focus size={15}/><span>Showing one path</span>
        <button onClick={() => setFocus(false)}>Show everything<kbd>Esc</kbd></button></div>}
      {(multi || selecting) && <div className="selectionBar panel row">
        <button title="Clear selection (Esc)" onClick={() => select('')}><X size={15}/></button>
        <span>{selection.length ? selection.length + ' selected' : 'Click nodes to select them'}</span>
        {multi && <><i/>
          <button title="Ask about these nodes together (/)" onClick={newPrompt}><Plus size={16}/>Ask</button>
          <button title="Line up conversations and their branches" onClick={() => tidy(selection)}><LayoutGrid size={16}/>Arrange</button>
          <button className="groupSelection" disabled={!canGroup}
            title={canGroup ? 'Group selected nodes (' + mod + 'G)' : 'Ungroup existing members before creating another group'}
            onClick={() => setModal({group:null})}><Layers size={16}/>Group</button>
          <button title="Delete selected nodes" aria-label="Delete selected nodes" onClick={() => remove(selection)}><Trash2 size={16}/></button></>}
      </div>}
      <div className="planning panel row">
        <button className="selectMany" title="Select multiple nodes (Shift + click or drag)" aria-label="Select multiple nodes" aria-pressed={selecting || multi}
          onClick={() => { select(''); setSelecting(!selecting && !multi) }}><SquareDashedMousePointer size={18}/></button>
        <button title="Add images or files, or paste them" aria-label="Add images or files" onClick={() => picker.current?.click()}><Image size={17}/></button>
        <button title="New note (N)" onClick={() => addNote('')}><StickyNote size={16}/>Note</button>
        <button title="New terminal (T)" aria-label="New terminal" onClick={() => newTerminal()}><SquareTerminal size={17}/></button>
        <button className="create" title="New prompt (/)" onClick={newPrompt}><Plus size={18}/>New prompt<kbd>/</kbd></button>
        {!!drafts.length && <button className="trigger" title="Unsent prompts" onClick={() => toggle('drafts')}><Pencil size={15}/>{drafts.length}<ChevronDown size={14}/></button>}
        {menu === 'drafts' && <div className="popup draftList">
          <label>Unsent prompts</label>
          {drafts.map(c => <button key={c.id} onClick={() => show(c)}><Pencil/><span>{c.title}</span>{editing === c && <Check className="end"/>}</button>)}
        </div>}
      </div>
    </div>}
    {menu && typeof menu === 'object' && 'canvas' in menu && <Popup at={menu.canvas}>
      <button onClick={() => { const at = toWorld(menu.canvas); branch(undefined,[],undefined,undefined,{ x:at.x, y:at.y }) }}><Plus/>New prompt here</button>
      <button onClick={() => { setMenu(null); addNote('',toWorld(menu.canvas)) }}><StickyNote/>New note here<kbd className="end">N</kbd></button>
      <button onClick={() => { setMenu(null); newTerminal(toWorld(menu.canvas)) }}><SquareTerminal/>New terminal here<kbd className="end">T</kbd></button>
      <button onClick={() => { setMenu(null); picker.current?.click() }}><Image/>Add images or files</button><hr/>
      <button disabled={!history.current.undo.length} onClick={() => travel('undo')}><Undo2/>Undo<kbd className="end">{mod}Z</kbd></button>
      <button onClick={() => { setMenu(null); fitAll() }}><Maximize/>Fit canvas<kbd className="end">0</kbd></button>
      <button disabled={sessionCards.length < 2} onClick={() => tidy(sessionCards.map(c => c.id))}><LayoutGrid/>Tidy up</button>
    </Popup>}
    {action && menu && typeof menu === 'object' && 'card' in menu && <Popup at={menu.at}>
      {written(action) ? <>
        <button onClick={() => { setMenu(null); inspect(action) }}><Pencil/>Edit note</button>
        <div className="swatches">{[undefined,...tints].map(tint => <button key={tint ?? 'none'} data-tint={tint} aria-pressed={action.tint === tint} title={tint ? tint[0].toUpperCase()+tint.slice(1) : 'Plain'}
          onClick={() => { lastTint.current = tint; update(action.id,{ tint },'Color note'); setMenu(null) }}/>)}</div>
      </> : picture(action) ? <button onClick={() => open(action)}><PenLine/>Open and draw</button> : <button onClick={() => open(action)}><Expand/>Open</button>}
      {action.snippet && !action.snippet.diffLabel && <button onClick={() => openSource(action.snippet!.path,action.snippet!.start)}><FileCode2/>Open in file</button>}
      <button onClick={() => branch(action,[])}><GitBranch/>Continue from here</button>
      {action.kind === 'prompt' && <button onClick={() => revise(action)}><Pencil/>Edit as new branch</button>}
      {action.agent && action.run && !busy(action) &&
        <button onClick={() => retry(action)}><RotateCcw/>Run again with {agentLabel(action.agent)}</button>}
      {peers && peers.length > 1 && <button onClick={() => { setMenu(null); setModal({ view: peers }) }}><Columns2/>Compare alternatives</button>}
      <button onClick={() => { setMenu(null); if (editing) toggleContext(editing, action.id); else branch(current?.id === action.id ? action : current ?? promptRoot, current?.id === action.id ? [] : [action.id]) }}>
        <Paperclip/>{editing ? flow?.inputs.has(action.id) || flow?.thread.has(action.id) && contextIds(editing).includes(action.id) ? 'Remove from context' : 'Add to context' : 'Attach to prompt'}</button>
      <hr/>
      {!!action.text && !action.files && <button onClick={() => { setMenu(null); void navigator.clipboard.writeText(upToDate().get(action.id)!.text).then(() => setToast({ text:'Copied' }),() => fail('Clipboard access was blocked.')) }}><Copy/>Copy text</button>}
      <button onClick={() => { setMenu(null); setModal({rename:action}) }}><Pencil/>Rename</button>
      <button onClick={() => { select(action.id); setFocus(true); setMenu(null) }}><Focus/>Focus path</button>
      <button onClick={() => setModal({ session: action.id })}><Layers/>Start session here</button>
      <hr/>{actionTargets && <button className="danger" onClick={() => remove(actionTargets)}>
        <Trash2/>{actionTargets.length > 1 ? 'Delete ' + actionTargets.length + ' nodes' : 'Delete'}<kbd className="end">⌫</kbd></button>}
    </Popup>}
    {modal && <Dialog key={reading ? 'reader' : typeof modal === 'string' ? modal : Object.keys(modal)[0]} node={typeof modal === 'object' && 'terminal' in modal ? modal.terminal.id : reading?.id}
      className={reading ? 'reader ' + reading.kind + (picture(reading) ? ' image' : '') : typeof modal === 'object' && ('view' in modal || 'file' in modal) ? 'wide' : ''}
      labelledBy={typeof modal === 'object' && 'delete' in modal ? 'delete-heading' : undefined}
      onKeyDown={e => {
        if (!reading || e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest('input,textarea,select,.selectableDiff')) return
        if (e.key === 'ArrowLeft' && before) read1(before)
        if (e.key === 'ArrowRight' && after) read1(after)
      }}
      close={() => { setModal(null); setMenu(null) }}>
      {modal === 'context' ? editing && <ContextPicker draft={editing} cards={cards} toggle={id => toggleContext(editing, id)} close={() => setModal(null)}/>
      : typeof modal === 'object' && 'delete' in modal ? <div className="guide">
        <h2 id="delete-heading">{deleteTargets.length > 1 ? 'Delete ' + deleteTargets.length + ' selected nodes?' : 'Delete this node?'}</h2>
        {deleteTargets.length === 1 && <p>{byId.get(deleteTargets[0])?.title}</p>}
        {downstream > 0 && <p>This also deletes {downstream} downstream {downstream === 1 ? 'node' : 'nodes'}.</p>}
        {cards.some(c => !doomed.has(c.id) && c.refs?.some(id => doomed.has(id))) && <p>Links from other nodes to this context will be removed.</p>}
        {cards.some(c => doomed.has(c.id) && busy(c)) && <p>Deleting these nodes also stops their active runs.</p>}
        {cards.some(c => doomed.has(c.id) && shell(c.id)?.job) && <p>This also ends what is running in the terminal.</p>}
        <div className="row">
          <button className="secondary" data-autofocus onClick={() => setModal(null)}>Cancel</button>
          <button className="primary end" onClick={() => removeNodes(deleteTargets,doomed)}>{deleteTargets.length > 1 ? 'Delete nodes' : 'Delete node'}</button>
        </div></div>
      : modal === 'help' ? <Help/> : 'group' in modal ? <GroupForm group={modal.group} count={selection.length}
        save={name => saveGroup(modal.group ? {...modal.group,name} : {id:uid(),name,members:selection,collapsed:true})}
        ungroup={() => {
          setProject(p => ({...p,groups:p.groups?.filter(g => g.id !== modal.group?.id)}),'Ungroup')
          setModal(null)
        }}/>
      : 'terminal' in modal ? <Suspense fallback={<div className="terminalWindow"/>}><TerminalView card={byId.get(modal.terminal.id) ?? modal.terminal} locate={() => locate(byId.get(modal.terminal.id)!)}
        ask={selection => branch(byId.get(modal.terminal.id),[],undefined,selection)}/></Suspense>
      : 'rename' in modal ? <form onSubmit={e => {
        e.preventDefault()
        const title = String(new FormData(e.currentTarget).get('title')).trim()
        if (title) update(modal.rename.id,{title,customTitle:true},'Rename')
        setModal(null)
      }}>
        <h2>Rename</h2>
        <input autoFocus required aria-label="Title" name="title" placeholder="Title" defaultValue={modal.rename.title} onFocus={e => e.target.select()}/>
        <div className="row"><button className="primary end">Save</button></div>
      </form>
      : 'files' in modal ? <FilePicker files={modal.files} pick={follow}/>
      : 'file' in modal ? <Suspense fallback={<div className="read"/>}><CompareView file={modal.file} pair={modal.pair}/></Suspense>
      : 'session' in modal ? <form onSubmit={e => {
        e.preventDefault()
        const name = String(new FormData(e.currentTarget).get('name')).trim()
        if (name) newSession(name, modal.session || undefined)
      }}>
        <h2>New session</h2>
        <p>{modal.session ? 'Start at ' + byId.get(modal.session)?.title : 'Start on a blank canvas.'}</p>
        <input name="name" autoFocus required placeholder="Session name" maxLength={45}/>
        <div className="row"><button className="primary end">Create session</button></div>
      </form> : <div className={'read' + (modal.view.length > 1 ? ' compare' : '')}>
        {modal.view.map(c => byId.get(c.id) ?? c).map(c => <section key={c.id} data-card={c.id}>
          <div className="row meta"><Header card={c}/><RunStats card={c} full/>
            {reading && (before || after) && <span className="readerNav row">
              <button title={before ? 'Previous: ' + before.title : 'Start of the conversation'} disabled={!before} onClick={() => read1(before)}><ArrowLeft size={16}/></button>
              <button title={after ? 'Next: ' + after.title : 'End of this branch'} disabled={!after} onClick={() => read1(after)}><ArrowRight size={16}/></button></span>}
          </div>
          <Content card={c} fileIndex={modal.fileIndex} trace={i => files(c,i)} mark={marks => mark(c,marks)}/>
          <Commands card={c}/>
          <Outputs card={c} save={path => void saveOutput(c,path)}/>
          {!!contextIds(c).length && c.kind === 'prompt' && <div className="sources"><small>Sent with this prompt</small>
            {contextIds(c).filter(id => byId.has(id)).map(id => c.excerpt?.node === id ?
              <div className="excerptPreview" key={id}><ExcerptChip part={c.excerpt}/><pre className="source">{c.excerpt.text}</pre></div> :
              <FileChip key={id} card={byId.get(id)!} open={() => preview(byId.get(id)!)}/>)}</div>}
          <div className="row readerActions"><button className="secondary" onClick={() => locate(c)}><Focus size={16}/>Show on canvas</button>
            {c.run === 'Failed' && c.agent && <button className="secondary" onClick={() => { setModal(null); retry(c) }}><RotateCcw size={16}/>Run again</button>}
            {busy(c) ? <button className="secondary end" onClick={() => void stop(c.id)}>Stop run</button> :
              shown.includes(c) && <button className="primary end" onClick={() => branch(c,[])}><CornerDownRight size={16}/>Continue here</button>}</div>
        </section>)}
      </div>}
    </Dialog>}
    {source && <Dialog className="viewer" close={() => setSource(undefined)}>
      <Suspense fallback={<div className={source.git ? 'sourceViewer' : 'fileBrowser'}/>}><SourceView {...source} choose={chooseLines} editing={!!editing}
        attached={editing ? projectPaths(editing,byId) : []} attach={paths => attachProject(paths,current ?? promptRoot)}/></Suspense>
    </Dialog>}
    {finding && <Palette cards={cards} groups={groups ?? []} commands={commands} files={projectFiles} preview={setSpot}
      openCard={c => locate(byId.get(c.id) ?? c)} openGroup={locateGroup} openFile={openSource} close={() => { setFinding(false); setSpot(undefined) }}/>}
    <QuoteAction quote={(id,text) => branch(byId.get(id), [], undefined, text)}/>
    {dropping && <div className="drop"><span>Drop on the canvas to keep it here, or on a node to ask about it</span></div>}
    {toast && <div key={toast.text} className={'toast' + (toast.failed ? ' failed' : '')} role="status"><span>{toast.text}</span>
      {toast.action && <button onClick={() => { const { run } = toast.action!; setToast(undefined); run() }}>{toast.action.label}</button>}
      <button title="Dismiss" onClick={() => setToast(undefined)}><X size={15}/></button></div>}
  </main></DiffContext.Provider></OpenFile.Provider>
}

// Menus open where you clicked and stay inside the window.
function Popup({ at, children }: { at: Point; children: React.ReactNode }) {
  const popup = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = popup.current!
    const left = Math.max(8,Math.min(at.x,innerWidth-el.offsetWidth-8)), top = Math.max(8,Math.min(at.y,innerHeight-el.offsetHeight-8))
    Object.assign(el.style,{ left:left+'px', top:top+'px', transformOrigin:`${at.x-left}px ${at.y-top}px` })
  },[at])
  return <div ref={popup} className="popup actions">{children}</div>
}

const app = createRoot(document.getElementById('root')!)
if (workspace) {
  document.title = workspace.name + ' · Maiar'
  // Wait briefly for the font so text never reflows after the first frame.
  const font = Promise.race([document.fonts.load('14px "Inter Variable"'),new Promise(done => setTimeout(done,400))]).catch(() => {})
  const start = async () => {
    const connected = await unlock()
    // Pasting the link into this tab does not load the page again.
    addEventListener('hashchange',() => { if (connected) void unlock(); else location.reload() })
    if (!connected) return app.render(<div className="locked"><h2>Connect this browser</h2><p>Open the link shown in the terminal where Maiar runs. You only need to do this once per browser and port.</p></div>)
    const [{ project, storageFailed }] = await Promise.all([load(),font])
    app.render(<App initial={project} storageFailed={storageFailed}/>)
  }
  start().catch(e => app.render(e instanceof TypeError ? 'Maiar did not answer. Check that it is running, then reload.'
    : e instanceof Error && e.message.includes('Close other Maiar tabs') ? e.message : 'Enable browser storage to open Maiar.'))
} else {
  app.render(<p>Start Maiar with <code>npm run live</code>.</p>)
}
