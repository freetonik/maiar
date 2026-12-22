import type { Excerpt } from './diff-context.ts'
import type { LiveDiff } from './file-history.ts'
import type { RunCheckpoints } from './checkpoints.ts'
import type { WorktreeRun } from './deferred.ts'

export type AgentName = 'Codex' | 'Claude' | 'Local'
export type Point = { x: number; y: number }
export type Camera = Point & { zoom: number }
export type Asset = { name: string; url: string; type: string }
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
  checkpoints?: RunCheckpoints
  draft?: AgentName[]
  width?: number
  settings?: Partial<Record<AgentName, ModelSettings>>
  requested?: ModelSettings
  actualModel?: string
  omitParent?: boolean
  files?: Asset[]
  paths?: string[]
  refs?: string[]
  excerpt?: Excerpt
  session?: string
  worktree?: WorktreeRun
  runNow?: boolean
  dependencies?: string[]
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
    case 'prompt': return card.draft ? { w: draftWidth(card.width), h: card.runNow === false ? 276 : 238 } : { w: 304, h: card.refs?.length || card.excerpt ? 209 : 158 }
    case 'resource': return { w: 290, h: card.paths ? 83 + 25*Math.min(4,card.paths.length) : 222 }
    case 'note': return { w: 334, h: 216 }
  }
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
  return cards.filter(c => (!c.draft || c.runNow === false) && c.x <= right && c.y <= bottom &&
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

export function fit(cards: Card[], width: number, height: number, max = 1.12): Camera {
  const narrow = width < 700
  const space = height - (narrow ? 264 : 245)
  const { x, y, w, h } = cards.length ? bounds(cards) : { x: 0, y: 0, w: 0, h: 0 }
  const zoom = Math.max(.02, Math.min(max, (width - (narrow ? 54 : 124)) / w, space / h))
  return { zoom, x: (width - w * zoom) / 2 - x * zoom, y: (narrow ? 71 : 93) + (space - h * zoom) / 2 - y * zoom }
}

export function zoomAt(cam: Camera, amount: number, p: Point) {
  const zoom = Math.min(2.4, Math.max(.02, cam.zoom * amount))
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
    const dependencies = c.dependencies?.some(id => removed.has(id)) ? c.dependencies.filter(id => !removed.has(id)) : undefined
    const excerptRemoved = c.excerpt && removed.has(c.excerpt.node)
    if (!refs && !dependencies && !excerptRemoved) return c
    return { ...c, ...(refs && { refs }), ...(dependencies && { dependencies }), ...(excerptRemoved && { excerpt:undefined }) }
  })
}

export function visible(cards: Card[], s: Session) {
  if (s.id === overview.id) return cards
  const roots = cards.filter(c => c.session === s.id && c.kind === 'prompt').map(c => c.id)
  if (s.root) roots.push(s.root)
  const ids = related(cards,roots)
  const refs = new Set(cards.filter(c => ids.has(c.id) || c.session === s.id)
    .flatMap(c => [...c.refs ?? [], ...c.dependencies ?? [], ...c.excerpt ? [c.excerpt.node] : []]))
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
    id: draft?.id ?? uid(), kind: 'prompt', title: text.slice(0, 32), text, refs,
    time: now(), parents: draft?.parents ?? (parent ? [parent.id] : []),
    x: position.x, y: position.y, session: draft?.session, omitParent: draft?.omitParent,
    excerpt: draft?.omitParent ? undefined : draft?.excerpt,
    settings: draft?.settings,
  }
  const results: Card[] = models.map(agent => ({
    id: uid(), kind: 'note', parents: [prompt.id], agent, run: 'Queued', session: prompt.session,
    requested: prompt.settings?.[agent] ?? {},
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
