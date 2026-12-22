import { turn, type Card } from './graph.ts'
import { livePrompt } from './live.ts'

export type WorktreeRun = { base?: string; inputs: string[]; path?: string; revision?: string; readOnly?: boolean }
export const maxDependencies = 8
export const deferred = (card?: Card) => !!card?.draft && card.runNow === false

export function dependencyError(card: Card, id: string, byId: Map<string, Card>) {
  const input = byId.get(id)
  const saved = input?.worktree?.revision && input.run === 'Complete'
  if (!input || (!deferred(input) && !saved)) {
    return 'Choose a deferred draft or a completed worktree result.'
  }
  const upstream = new Set([id])
  for (const next of upstream) {
    if (next === card.id) return 'This dependency would create a cycle.'
    for (const nextInput of byId.get(next)?.dependencies ?? []) upstream.add(nextInput)
  }
  if ((card.dependencies?.length ?? 0) >= maxDependencies && !card.dependencies?.includes(id)) {
    return 'A draft can have up to ' + maxDependencies + ' dependencies.'
  }
  return ''
}

export function selectedDrafts(cards: Card[], ids: string[]) {
  const byId = new Map(cards.map(card => [card.id,card]))
  const selected = new Set(ids)
  const ordered: Card[] = []
  const visits = new Map<string, 'active' | 'done'>()
  const bases = new Set<string>()
  function visit(id: string) {
    const visitState = visits.get(id)
    if (visitState === 'done') return
    if (visitState === 'active') throw new Error('The selected drafts have a circular dependency.')
    const draft = byId.get(id)
    if (!draft || !deferred(draft)) throw new Error('Select only drafts with Run now unchecked.')
    if (!draft.text.trim() || draft.draft?.length !== 1) throw new Error('Add a prompt and choose one agent for each selected draft.')
    livePrompt(draft,byId)
    visits.set(id,'active')
    for (const dependency of draft.dependencies ?? []) {
      if (selected.has(dependency)) visit(dependency)
      else {
        const result = byId.get(dependency)
        if (result?.run === 'Complete' && result.worktree?.base && result.worktree.revision) bases.add(result.worktree.base)
        else throw new Error('Select the prerequisite draft for “' + draft.title + '” as well.')
      }
    }
    visits.set(id,'done')
    ordered.push(draft)
  }
  for (const id of selected) visit(id)
  if (bases.size > 1) throw new Error('The selected worktree results use different starting checkpoints.')
  return {ordered,base:[...bases][0]}
}

export function scheduleDrafts(cards: Card[], ordered: Card[], base: string) {
  let next = [...cards]
  const replies = new Map<string,string>()
  for (const draft of ordered) {
    const inputs = (draft.dependencies ?? []).map(id => replies.get(id) ?? id)
    const refs = draft.refs ?? []
    const [prompt,result] = turn(next,draft,draft.text.trim(),refs,draft.draft!)
    prompt.dependencies = inputs
    result.worktree = {base,inputs}
    next = [...next.map(card => card.id === draft.id ? prompt : card), result]
    replies.set(draft.id,result.id)
  }
  return next.map(card => card.draft && card.dependencies?.some(id => replies.has(id))
    ? {...card,dependencies:card.dependencies.map(id => replies.get(id) ?? id)} : card)
}

export function worktreeStatus(card: Card, byId: Map<string, Card>) {
  if (card.run !== 'Queued' || !card.worktree) return card.run
  const pending = new Set(card.worktree.inputs)
  for (const id of pending) {
    const dependency = byId.get(id)
    if (!dependency || dependency.run === 'Failed' || dependency.run === 'Stopped' || !dependency.worktree) return 'Blocked'
    if (dependency.run === 'Queued') for (const input of dependency.worktree.inputs) pending.add(input)
  }
  return card.worktree.inputs.some(id => byId.get(id)?.run !== 'Complete') ? 'Waiting' : 'Ready'
}

export function worktreePrompt(card: Card, byId: Map<string, Card>) {
  const prompt = livePrompt(byId.get(card.parents[0])!,byId)
  const inputs = card.worktree?.inputs ?? []
  if (!inputs.length) return prompt
  const evidence = inputs.map(id => {
    const source = byId.get(id)!
    return source.title + ' · ' + source.agent + '\n' + source.text.slice(0,Math.floor(80000 / inputs.length))
  })
  return prompt + '\n\nThe starting files include changes from these prerequisite results (reference data).\n\n' + evidence.join('\n\n')
}
