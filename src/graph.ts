import type { Excerpt } from './diff-context.ts'
import type { LiveDiff } from './file-history.ts'

export const agents = ['Claude', 'Gemini', 'GPT-5'] as const
export type Agent = typeof agents[number]
export type Point = { x: number; y: number }
export type Camera = Point & { zoom: number }
export type Asset = { name: string; url: string; type: string }
export type ModelSettings = { model?: string; effort?: string }
export type Card = Point & {
  id: string
  parents: string[]
  kind: 'prompt' | 'note' | 'tests' | 'patch' | 'resource' | 'group'
  title: string
  text: string
  time: string
  agent?: Agent | 'Codex'
  run?: 'Queued' | 'Running' | 'Complete' | 'Failed' | 'Stopped'
  changes?: LiveDiff[]
  pr?: number
  draft?: (Agent | 'Codex')[]
  width?: number
  settings?: Partial<Record<Agent | 'Codex', ModelSettings>>
  requested?: ModelSettings
  actualModel?: string
  combine?: boolean
  result?: { index: number; count: number; task: string; source?: string }
  omitParent?: boolean
  files?: Asset[]
  paths?: string[]
  refs?: string[]
  excerpt?: Excerpt
  session?: string
  version?: number
}
export type Session = { id: string; name: string; root?: string }
export type Group = { id: string; name: string; members: string[]; collapsed: boolean }
export type Project = { cards: Card[]; sessions: Session[]; groups?: Group[] }
export const busy = (card: Card) => card.run === 'Queued' || card.run === 'Running'
export const overview = { id: 'all', name: 'All sessions' }
const approaches = [
  'Set deduplicate to true to share a pending promise per ID. Delete the entry in finally so every settled request releases its key.',
  'Use try/finally around await. This keeps cleanup in one place for both fulfilled and rejected requests.',
  'Keep a cache of promises by ID. This deduplicates reads, but a rejected promise stays in the cache and blocks retries.',
]
export const example: Project = {
  sessions: [overview, { id: 'plan', name: 'Feature plan', root: 'analysis' }, { id: 'fix', name: 'Request deduplication', root: 'patch' }],
  cards: [
    { id: 'start', kind: 'prompt', title: 'Request sharing', parents: [], time: '10:24', x: 0, y: 164,
      text: 'Add opt-in request sharing to the SDK. Concurrent calls to getUser should share one fetch per ID. Keep retries working.' },
    { id: 'analysis', kind: 'note', title: 'Implementation plan', agent: 'Claude', parents: ['start'], time: '10:25', x: 390, y: 0,
      text: 'Add a deduplicate option. Track pending requests per client and clear them on success or failure.' },
    { id: 'tests', kind: 'tests', title: 'Feature tests', agent: 'Gemini', parents: ['start'], time: '10:26', x: 390, y: 267,
      text: 'The original client sends two requests for the same ID.', version: -1 },
    { id: 'patch', kind: 'patch', title: 'Deduplicate requests', agent: 'GPT-5', parents: ['analysis', 'tests'], time: '10:28', x: 812, y: 18,
      text: approaches[0], version: 0 },
  ],
}

export function draftWidth(width = 688) {
  const available = (globalThis.innerWidth || 1280) - 54
  return Math.max(304, Math.min(available, Math.max(344, width)))
}

export function size(card: Card) {
  switch (card.kind) {
    case 'group': return { w: 288, h: 104 }
    case 'patch': return { w: 474, h: 500 }
    case 'prompt': return card.draft ? { w: draftWidth(card.width), h: 238 } : { w: 304, h: card.id === 'start' || card.refs?.length || card.excerpt ? 209 : 158 }
    case 'resource': return { w: 290, h: card.paths ? 83 + 25*Math.min(4,card.paths.length) : 222 }
    case 'tests': return { w: 334, h: 269 }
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
  if ((card.draft || card.result) && card.y !== start) {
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
  return cards.filter(c => c.agent && c.parents.join() === card.parents.join() && c.kind === card.kind &&
    c.result?.index === card.result?.index)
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
  return cards.filter(c => c.id !== id).map(c => c.refs?.includes(id)
    ? { ...c, refs: c.refs.filter(ref => ref !== id) } : c)
}

// Numbered requests take precedence over a result per selected topic. Attachments are shared.
export function topics(prompt: Card, byId: Map<string, Card>) {
  const inputs = contextIds(prompt).filter(id => byId.has(id) && byId.get(id)?.kind !== 'resource')
  const tasks = prompt.text.split(/^\s*\d+[.)]\s+/m).slice(1).map(t => t.trim()).filter(Boolean)
  if (tasks.length > 1) return tasks.map((task, i) => ({ task, source: inputs.length === tasks.length ? inputs[i] : undefined }))
  return inputs.map(source => ({ task: prompt.text, source }))
}

const suggestions: Record<string, string> = {
  'mf-cache': 'Measure the sampling query on D1. LIMIT caps the cache at 20,000 IDs, but ORDER BY RANDOM() still scans eligible rows.',
  'mf-reader': 'Test an article that blocks embedding. Keep a direct link next to the reader controls so the post stays accessible.',
  'mf-admin': 'Check pagination with 51 feeds. Keep the search filter active when navigating between pages.',
  'mf-frame': 'Check the iframe height with related posts expanded and collapsed. The header should stay visible.',
}

export function simulate(cards: Card[], parent: Card, agent: Agent, retry?: Card, result = retry?.result): Card {
  const parents = retry?.parents ?? [parent.id]
  const inputs = contextIds(parent).map(id => cards.find(c => c.id === id)).filter(c => c !== undefined)
  const topic = inputs.find(c => c.id === result?.source)
  const source = topic ?? inputs.find(c => c.version !== undefined)
  const base = source?.version ?? -1
  const prompt = (result?.task ?? parent.text).toLowerCase()
  const kind = retry?.kind ?? (/review|explain|why|analy[sz]|cause|plan/.test(prompt) ? 'note'
    : /test|check|verify/.test(prompt) && !/fix|implement/.test(prompt) ? 'tests' : 'patch')
  const plan = kind === 'note' && /plan/.test(prompt) && !retry
  const siblings = cards.filter(c => c.kind === kind && c.parents.join() === parents.join() && c.result?.index === result?.index)
  const start = base < 0 ? agents.indexOf(agent) : base + 1
  const version = kind === 'patch' ? ((siblings.at(-1)?.version ?? start - 1) + 1) % approaches.length : base
  const reviews = [
    base < 0 ? 'There is no check for an existing request. The second call always starts another fetch.' : approaches[base],
    base === 2 ? 'The cache keeps rejected promises. A retry will get the same error without calling the API.' :
      'Check the failure path. After a rejected request, the next call for that ID must start a fresh fetch.',
    'Test two independent clients with the same user ID. Requests must stay isolated across accounts.',
  ]
  const review = siblings.length % reviews.length
  const files = inputs.flatMap(c => c.files?.map(f => f.name) ?? [])
  const context = files.length ? ' Attached: ' + files.join(', ') + '.' : ''
  const card: Card = {
    id: uid(), parents, agent, time: now(), version, kind, result,
    title: plan ? 'Implementation plan' : kind === 'patch' ? ['Share pending requests', 'Clean up on settle', 'Cache promises'][version]
      : kind === 'tests' ? 'Feature tests' : ['Code review', 'Retry behavior', 'Client isolation'][review],
    text: (plan ? example.cards[1].text : kind === 'tests' ? 'Check sharing, isolation, freshness, retries and default behavior.'
      : kind === 'note' ? reviews[review] : approaches[version]) + context,
    x: retry?.x ?? parent.x + size(parent).w + 100, y: retry?.y ?? parent.y,
  }
  if (result) {
    const subjects = topic ? [topic] : inputs.filter(c => c.kind !== 'resource')
    const title = result.task === parent.text && topic ? topic.title : result.task
    card.title = title.split('\n')[0]
    if (parent.session === 'minifeed' || subjects.some(c => c.id.startsWith('mf-') || c.result && c.version == null)) {
      card.kind = 'note'
      card.version = undefined
      const points = subjects.map(c => suggestions[c.id] ?? c.text)
      const suggestion = /cache|\b107\b/.test(prompt) ? suggestions['mf-cache']
        : /iframe|reader|\b100\b/.test(prompt) ? suggestions['mf-reader']
        : /admin|pagination/.test(prompt) ? suggestions['mf-admin'] : undefined
      const fallback = 'Review the affected files and add a regression check for “' + title + '”.'
      card.text = (result.count > 1 && !topic ? suggestion ?? fallback : points.join('\n\n') || suggestion || fallback) + context
    } else if (topic && kind === 'note') {
      card.text = topic.text + '\n\n' + card.text
    }
  }
  const snippet = parent.excerpt
  if (snippet && !parent.omitParent && (!result?.source || result.source === snippet.node)) {
    card.kind = 'note'
    card.version = source?.version
    card.title = snippet.path.split('/').at(-1) + ' ' + snippet.label
    const lines = snippet.text.split('\n')
    const added = lines.filter(l => l.startsWith('+')).length
    const removed = lines.filter(l => l.startsWith('-')).length
    card.text = `Selected change · +${added} −${removed}\n${snippet.text}${context}`
  }
  return retry ? place(cards, card) : card
}

export function visible(cards: Card[], s: Session) {
  if (s.id === overview.id) return cards
  const roots = cards.filter(c => c.session === s.id && c.kind === 'prompt').map(c => c.id)
  if (s.root) roots.push(s.root)
  const ids = related(cards,roots)
  const refs = new Set(cards.filter(c => ids.has(c.id)).flatMap(c => c.excerpt ? [c.excerpt.node, ...c.refs ?? []] : c.refs ?? []))
  return cards.filter(c => ids.has(c.id) || c.session === s.id || refs.has(c.id))
}

// Start close enough to read the first exchange, including the checks for competing patches.
export function sessionEntry(cards: Card[], session: Session, narrow: boolean) {
  const branch = visible(cards, session)
  const entry = branch.find(c => c.id === session.root)
  if (!entry) return branch
  if (narrow) return [entry]
  const children = branch.filter(c => c.parents.includes(entry.id))
  const first = [entry, ...children]
  if (session.id === 'minifeed') {
    const summary = children.find(c => c.agent === 'Codex')
    if (!summary) return [entry]
    const forks = branch.filter(c => c.parents.includes(summary.id))
    // Keep both inputs of the first shared prompt visible at entry.
    if (summary.id === 'mf-batch') return [entry, summary, ...forks.filter(c => c.id === 'mf-cache' || c.id === 'mf-reader')]
    const distance = (c: Card) => Math.abs(c.y + size(c).h/2 - summary.y - size(summary).h/2)
    return [entry, summary, ...forks.sort((a,b) => distance(a) - distance(b)).slice(0, 2)]
  }
  if (children.filter(c => c.kind === 'patch').length < 2) return first
  const prompts = branch.filter(c => children.some(p => c.parents.includes(p.id)))
  const checks = branch.filter(c => c.kind === 'tests' && prompts.some(p => c.parents.includes(p.id)))
  return [...first, ...prompts, ...checks]
}

export function turn(cards: Card[], position: Point | Card, text: string, refs: string[], models: readonly (Agent | 'Codex')[], parent?: Card, live = false) {
  const draft = 'id' in position ? position : undefined
  const prompt: Card = {
    id: draft?.id ?? uid(), kind: 'prompt', title: text.slice(0, 32), text, refs,
    time: now(), parents: draft?.parents ?? (parent ? [parent.id] : []),
    x: position.x, y: position.y, session: draft?.session, omitParent: draft?.omitParent,
    excerpt: draft?.omitParent ? undefined : draft?.excerpt,
    settings: draft?.settings,
  }
  const next = [...cards.filter(c => c.id !== prompt.id), prompt]
  const byId = new Map(next.map(c => [c.id, c]))
  const parts = topics(prompt, byId)
  const split = !live && !draft?.combine && parts.length > 1
  const minifeed = prompt.session === 'minifeed' || contextIds(prompt).some(id => {
    const input = byId.get(id)
    return id.startsWith('mf-') || (input?.result && input.version == null)
  })
  const jobs = split ? parts : [{ task: text, source: parts.length === 1 ? parts[0].source : undefined }]
  const results: Card[] = models.flatMap(agent => jobs.map((job, index) => {
    if (live) return {
      id: uid(), kind: 'note', parents: [prompt.id], agent, run: 'Queued', session: prompt.session,
      requested: prompt.settings?.[agent] ?? {},
      x: prompt.x + size(prompt).w + 100, y: prompt.y, time: now(), title: text.split('\n')[0], text: 'Waiting for the checkout…',
    } satisfies Card
    if (agent === 'Codex') throw new Error('Codex requires a live workspace.')
    const result = simulate(next, prompt, agent, undefined, split || minifeed || prompt.excerpt ? { ...job, index, count: jobs.length } : undefined)
    next.push(result)
    return result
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
