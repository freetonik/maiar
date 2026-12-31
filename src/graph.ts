import type { Usage } from './usage.ts'
import type { Excerpt } from './diff-context.ts'
import type { LiveDiff } from './file-history.ts'

export type AgentName = 'Codex' | 'Claude' | 'Antigravity' | 'Local'
// Retain the stored Local ID for existing canvas nodes.
export const agentLabel = (agent: string) => agent === 'Local' ? 'Pi' : agent
export type Point = { x: number; y: number }
export type Camera = Point & { zoom: number }
export type Asset = { name: string; url: string; type: string; width?: number; height?: number; marks?: string; path?: string }
export const tints = ['yellow','green','blue','violet','rose'] as const
export type Tint = typeof tints[number]
export type ModelSettings = { model?: string; effort?: string }
export type Card = Point & {
  id: string
  parents: string[]
  kind: 'prompt' | 'note' | 'resource' | 'group'
  title: string
  text: string
  time: string
  agent?: AgentName
  run?: 'Queued' | 'Running' | 'Complete' | 'Failed' | 'Stopped'
  changes?: LiveDiff[]
  sharedChanges?: boolean
  outputs?: { path: string; size: number }[]
  commands?: { text: string; failed?: boolean }[]
  draft?: AgentName[]
  width?: number
  height?: number
  tint?: Tint
  settings?: Partial<Record<AgentName, ModelSettings>>
  requested?: ModelSettings
  actualModel?: string
  cliSession?: string
  explore?: boolean
  startedAt?: number
  took?: number
  usage?: Usage
  sessionUsage?: Usage
  customTitle?: boolean
  snippet?: {path:string; start:number; end:number; diffLabel?:string}
  terminal?: boolean
  drawn?: 'entry' | 'part'
  arrows?: { to: string; label?: string }[]
  omitParent?: boolean
  files?: Asset[]
  paths?: string[]
  refs?: string[]
  excerpt?: Excerpt
  session?: string
}
export type Session = { id: string; name: string; root?: string }
export type Group = { id: string; name: string; members: string[]; collapsed: boolean }
export type Project = { cards: Card[]; sessions: Session[]; groups?: Group[] }
export const busy = (card: Card) => card.run === 'Queued' || card.run === 'Running'
export const overview = { id: 'all', name: 'All sessions' }
export function draftWidth(width = 688) {
  const available = (globalThis.innerWidth || 1280) - 54
  return Math.max(304, Math.min(available, Math.max(344, width)))
}

export function size(card: Card) {
  switch (card.kind) {
    case 'group': return { w: 288, h: 104 }
    case 'prompt': return card.draft ? { w: draftWidth(card.width), h: 238 } : { w: 304, h: card.refs?.length || card.excerpt ? 209 : 158 }
    case 'resource': {
      const image = picture(card)
      if (image) return { w: card.width ?? 320, h: Math.round((card.width ?? 320) * image.height! / image.width!) }
      return { w: 290, h: card.paths ? 83 + 25*Math.min(4,card.paths.length) : 222 }
    }
    case 'note': return { w: card.width ?? 334, h: card.height ?? 216 }
  }
}

// A single image with known dimensions is drawn as itself, not as a file.
export function picture(card: Card) {
  const file = card.files?.length === 1 ? card.files[0] : undefined
  return file?.width && file.height && file.type.startsWith('image/') ? file : undefined
}

export const written = (card: Card) => card.kind === 'note' && !card.agent && !card.snippet && !card.terminal
export const resizable = (card: Card) => card.kind === 'note' || !!picture(card)

// Resize from the bottom right corner. Images keep their proportions.
export function resized(card: Card, w: number, h: number): Pick<Card,'width'|'height'> {
  const image = picture(card)
  if (image) return { width: Math.round(Math.max(96,Math.min(1400,Math.max(w,h*image.width!/image.height!)))) }
  return { width: Math.round(Math.max(220,Math.min(1100,w))), height: Math.round(Math.max(110,Math.min(1200,h))) }
}

export function noteTitle(text: string) {
  return text.split('\n').map(line => line.replace(/^[\s#>*+-]+(\[[ x]\]\s*)?/,'').replace(/[*_`~]/g,'').trim()).find(Boolean)?.slice(0,60) ?? 'Empty note'
}

// The closest node in a direction, for arrow keys. Prefer nodes straight ahead.
export function neighbor(cards: Card[], from: Card, dx: number, dy: number) {
  const center = (c: Card) => ({ x:c.x + size(c).w/2, y:c.y + size(c).h/2 })
  const a = center(from)
  let best: Card | undefined, closest = Infinity
  for (const c of cards) {
    if (c.id === from.id) continue
    const b = center(c)
    const ahead = (b.x-a.x)*dx + (b.y-a.y)*dy, aside = Math.abs((b.x-a.x)*dy) + Math.abs((b.y-a.y)*dx)
    if (ahead <= 8 || aside > ahead*2.2) continue
    const linked = c.parents.includes(from.id) || from.parents.includes(c.id)
    const distance = (ahead + aside*2) * (linked ? .6 : 1)
    if (distance < closest) { closest = distance; best = c }
  }
  return best
}

export function related(cards: Card[], roots: string | string[], upstream = false) {
  const links = new Map<string,string[]>()
  for (const card of cards) {
    if (upstream) links.set(card.id,card.parents)
    else for (const parent of card.parents) {
      if (!links.has(parent)) links.set(parent,[])
      links.get(parent)!.push(card.id)
    }
  }
  // Set iteration visits newly added nodes once, including at a fork or join.
  const found = new Set(typeof roots === 'string' ? [roots] : roots)
  for (const id of found) for (const next of links.get(id) ?? []) found.add(next)
  return found
}

export function bounds(cards: Card[]) {
  const x = Math.min(...cards.map(c => c.x))
  const y = Math.min(...cards.map(c => c.y))
  return { x, y, w: Math.max(...cards.map(c => c.x + size(c).w)) - x,
    h: Math.max(...cards.map(c => c.y + size(c).h)) - y }
}

export function detailLevel(zoom: number) {
  return zoom < .24 ? 'miniature' : zoom < .62 ? 'compact' : 'full'
}

export function inRectangle(cards: Card[], cam: Camera, a: Point, b: Point) {
  const left = (Math.min(a.x,b.x)-cam.x)/cam.zoom, right = (Math.max(a.x,b.x)-cam.x)/cam.zoom
  const top = (Math.min(a.y,b.y)-cam.y)/cam.zoom, bottom = (Math.max(a.y,b.y)-cam.y)/cam.zoom
  return cards.filter(c => !c.draft && c.x <= right && c.y <= bottom &&
    c.x + size(c).w >= left && c.y + size(c).h >= top).map(c => c.id)
}

export function moveCards(cards: Card[], origins: Map<string, Point>, delta: Point) {
  return cards.map(card => {
    const start = origins.get(card.id)
    return start ? { ...card, x: start.x + delta.x, y: start.y + delta.y } : card
  })
}

export function quotedText(text: string) {
  return text.replace(/^/gm, '> ') + '\n\n'
}

// Pan just enough to bring something into view. Leave the zoom alone.
export function nudge(cam: Camera, box: Point & { w: number; h: number }, width: number, height: number): Camera {
  const shift = (start: number, length: number, near: number, far: number) =>
    length > far-near ? (near+far-length)/2 - start : start < near ? near-start : start+length > far ? far-start-length : 0
  return { ...cam, x: cam.x + shift(cam.x + box.x*cam.zoom, box.w*cam.zoom, 40, width-40),
    y: cam.y + shift(cam.y + box.y*cam.zoom, box.h*cam.zoom, 92, height-104) }
}

export function fit(cards: Card[], width: number, height: number, max = 1.12): Camera {
  const narrow = width < 700
  const space = height - (narrow ? 264 : 245)
  const { x, y, w, h } = cards.length ? bounds(cards) : { x: 0, y: 0, w: 0, h: 0 }
  const zoom = Math.max(.02, Math.min(max, (width - (narrow ? 54 : 124)) / w, space / h))
  return { zoom, x: (width - w * zoom) / 2 - x * zoom, y: (narrow ? 71 : 93) + (space - h * zoom) / 2 - y * zoom }
}

export function zoomAt(cam: Camera, amount: number, p: Point) {
  const zoom = Math.min(2.4, Math.max(Math.min(.05,cam.zoom), cam.zoom * amount))
  return { zoom, x: p.x - (p.x - cam.x) * zoom / cam.zoom, y: p.y - (p.y - cam.y) * zoom / cam.zoom }
}

export const uid = () => crypto.randomUUID()
export const now = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

// Only new work moves. Include hidden sessions when checking free space.
export function place(cards: Card[], card: Card, { w, h } = size(card), gap = 45) {
  const conflicts = cards.filter(c => c.x < card.x + w + 35 && c.x + size(c).w + 35 > card.x)
  const start = card.y
  for (const c of conflicts.sort((a, b) => a.y - b.y)) {
    if (card.y + h + gap > c.y && card.y < c.y + size(c).h + gap) card.y = c.y + size(c).h + gap + 9
  }
  if (card.draft && card.y !== start) {
    let above = start
    const bottom = (c: Card) => c.y + size(c).h
    for (const c of conflicts.sort((a,b) => bottom(b) - bottom(a))) {
      if (above + h + gap > c.y && above < bottom(c) + gap) above = c.y - h - gap - 9
    }
    // Prefer the usual downward order unless going up saves at least one gap.
    if (start - above + gap <= card.y - start) card.y = above
  }
  return card
}

// Notes, images and code land in the closest free spot, so nothing gets covered.
export function settle(cards: Card[], card: Card, gap = 24) {
  const { w, h } = size(card), reach = 1400
  const near = cards.map(c => ({ x:c.x, y:c.y, ...size(c) }))
    .filter(c => c.x < card.x + w + reach && c.x + c.w > card.x - reach && c.y < card.y + h + reach && c.y + c.h > card.y - reach)
  const free = (x: number, y: number) => near.every(c => x + w + gap <= c.x || c.x + c.w + gap <= x || y + h + gap <= c.y || c.y + c.h + gap <= y)
  const xs = [card.x,...near.flatMap(c => [c.x - w - gap,c.x + c.w + gap])], ys = [card.y,...near.flatMap(c => [c.y - h - gap,c.y + c.h + gap])]
  const spots = xs.flatMap(x => ys.map(y => ({ x, y, d:Math.hypot(x-card.x,y-card.y) }))).sort((a,b) => a.d - b.d)
  const spot = spots.find(s => free(s.x,s.y))
  return Object.assign(card,spot && { x:Math.round(spot.x), y:Math.round(spot.y) })
}

export function alternatives(cards: Card[], card: Card) {
  return cards.filter(c => c.agent && c.parents.join() === card.parents.join() && c.kind === card.kind)
}

export function contextIds(card: Card) {
  return [...new Set([...(card.omitParent ? [] : card.parents), ...card.refs ?? []])]
}

export function addContext(draft: Card, id: string): Card {
  if (draft.id === id || contextIds(draft).includes(id)) return draft
  if (draft.parents.includes(id)) return { ...draft, omitParent: false }
  return { ...draft, refs: [...draft.refs ?? [], id] }
}

export function discardDraft(cards: Card[], id: string) {
  return removeCards(cards, new Set([id]))
}

export function removeCards(cards: Card[], removed: Set<string>) {
  return cards.filter(c => !removed.has(c.id)).map(c => {
    const refs = c.refs?.some(id => removed.has(id)) ? c.refs.filter(id => !removed.has(id)) : undefined
    const arrows = c.arrows?.some(a => removed.has(a.to)) ? c.arrows.filter(a => !removed.has(a.to)) : undefined
    const excerptRemoved = c.excerpt && removed.has(c.excerpt.node)
    if (!refs && !arrows && !excerptRemoved) return c
    return { ...c, ...(refs && { refs }), ...(arrows && { arrows }), ...(excerptRemoved && { excerpt:undefined }) }
  })
}

// Drop links to nodes that are gone, however they went.
export function connected(project: Project): Project {
  const ids = new Set(project.cards.map(c => c.id))
  const known = (id: string) => ids.has(id)
  const cards = project.cards.map(c => {
    const parents = !c.parents.every(known), refs = !(c.refs ?? []).every(known), excerpt = !!c.excerpt && !known(c.excerpt.node)
    const arrows = !(c.arrows ?? []).every(a => known(a.to))
    return parents || refs || excerpt || arrows ? { ...c, ...(arrows && { arrows:c.arrows!.filter(a => known(a.to)) }), ...(parents && { parents:c.parents.filter(known) }), ...(refs && { refs:c.refs!.filter(known) }), ...(excerpt && { excerpt:undefined }) } : c
  })
  const groups = project.groups?.flatMap(g => {
    const members = g.members.filter(known)
    return members.length === g.members.length ? [g] : members.length ? [{ ...g, members }] : []
  })
  return { ...project, cards, groups, sessions:project.sessions.map(s => s.root && !known(s.root) ? { ...s, root:undefined } : s) }
}

export function visible(cards: Card[], s: Session) {
  if (s.id === overview.id) return cards
  const roots = cards.filter(c => c.session === s.id && c.kind === 'prompt').map(c => c.id)
  if (s.root) roots.push(s.root)
  const ids = related(cards,roots)
  const refs = new Set(cards.filter(c => ids.has(c.id) || c.session === s.id)
    .flatMap(c => [...c.refs ?? [], ...c.excerpt ? [c.excerpt.node] : []]))
  return cards.filter(c => ids.has(c.id) || c.session === s.id || refs.has(c.id))
}

// Start close enough to read the first exchange.
export function sessionEntry(cards: Card[], session: Session, narrow: boolean) {
  const branch = visible(cards, session)
  const entry = branch.find(c => c.id === session.root)
  if (!entry) return branch
  if (narrow) return [entry]
  return [entry, ...branch.filter(c => c.parents.includes(entry.id))]
}

export function turn(cards: Card[], position: Point | Card, text: string, refs: string[], models: readonly AgentName[], parent?: Card) {
  const draft = 'id' in position ? position : undefined
  const prompt: Card = {
    id: draft?.id ?? uid(), kind: 'prompt', title: text.trim().split('\n')[0].slice(0, 60), text, refs,
    time: now(), parents: draft?.parents ?? (parent ? [parent.id] : []),
    x: position.x, y: position.y, session: draft?.session, omitParent: draft?.omitParent,
    excerpt: draft?.omitParent ? undefined : draft?.excerpt,
    settings: draft?.settings, explore:draft?.explore,
  }
  const results: Card[] = models.map(agent => ({
    id: uid(), kind: 'note', parents: [prompt.id], agent, run: 'Queued', session: prompt.session,
    requested: prompt.settings?.[agent] ?? {}, explore:prompt.explore,
    x: prompt.x + size(prompt).w + 100, y: prompt.y, time: now(), title: text.split('\n')[0], text: 'Waiting for the checkout…',
  }))
  const height = results.reduce((sum,c) => sum + size(c).h + 54, -54)
  const width = Math.max(...results.map(c => size(c).w))
  let y: number
  if (draft) {
    // Keep the planned position. Only the new replies need free space.
    results[0].y += (size(prompt).h - height)/2
    y = place(cards.filter(c => c.id !== prompt.id), results[0], { w: width, h: height }, 24).y
  } else {
    const h = Math.max(height, size(prompt).h)
    if (parent) prompt.y += (size(parent).h - h)/2
    place(cards, prompt, { w: size(prompt).w + 100 + width, h })
    y = prompt.y + (h - height)/2
    prompt.y += (h - size(prompt).h)/2
  }
  for (const result of results) {
    result.y = y
    y += size(result).h + 54
  }
  return [prompt, ...results]
}
