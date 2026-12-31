import { busy, connected, type Card, type Project } from './graph.ts'

// Runs report into the graph at any time. Undo never rewinds what an agent did.
const runtime = new Set(['id','run','startedAt','took','usage','sessionUsage','actualModel','cliSession','changes','sharedChanges','outputs','commands','time'])
type Before<T> = { present: false } | { present: true; fields: Partial<T> } | { present: true; removed: T; after?: string }
type Changes<T> = Map<string, Before<T>>
export type Step = { label: string; cards: Changes<Card>; groups: Changes<NonNullable<Project['groups']>[number]>; sessions: Changes<Project['sessions'][number]> }

// Record only the fields that changed, so later unrelated edits survive an undo.
function changes<T extends { id: string }>(before: T[], after: T[], skip?: (key: string, item: T) => boolean) {
  const found: Changes<T> = new Map()
  if (before === after) return found
  const old = new Map(before.map(item => [item.id,item]))
  for (const item of after) {
    const was = old.get(item.id)
    old.delete(item.id)
    if (was === item) continue
    if (!was) { found.set(item.id,{ present:false }); continue }
    const fields: Partial<T> = {}
    for (const key of new Set([...Object.keys(was),...Object.keys(item)]) as Set<keyof T & string>)
      if (was[key] !== item[key] && !skip?.(key,item)) fields[key] = was[key]
    if (Object.keys(fields).length) found.set(item.id,{ present:true, fields })
  }
  before.forEach((item,i) => { if (old.has(item.id)) found.set(item.id,{ present:true, removed:item, after:before[i-1]?.id }) })
  return found
}

function restore<T extends { id: string }>(list: T[], step: Changes<T>) {
  if (!step.size) return list
  const next = list.flatMap(item => {
    const was = step.get(item.id)
    if (!was || 'removed' in was) return [item]
    return was.present ? [{ ...item, ...was.fields }] : []
  })
  const present = new Set(next.map(item => item.id))
  for (const [id,was] of step) {
    if (!('removed' in was) || present.has(id)) continue
    next.splice(was.after === undefined ? 0 : next.findIndex(item => item.id === was.after)+1 || next.length,0,was.removed)
    present.add(id)
  }
  return next
}

export function record(label: string, before: Project, after: Project): Step | undefined {
  const step = { label,
    cards:changes(before.cards,after.cards,(key,card) => runtime.has(key) || (key === 'text' && (!!card.agent || !!card.terminal))),
    groups:changes(before.groups ?? [],after.groups ?? []),
    sessions:changes(before.sessions,after.sessions) }
  return step.cards.size || step.groups.size || step.sessions.size ? step : undefined
}

export function revert(project: Project, step: Step): Project {
  const was = new Set(project.cards.map(c => c.id))
  const cards = restore(project.cards,step.cards)
    .map(c => !was.has(c.id) && busy(c) ? { ...c, run:'Stopped' as const, text:'Stopped when this node was deleted.' } : c)
  return connected({ ...project, cards, groups:project.groups || step.groups.size ? restore(project.groups ?? [],step.groups) : undefined,
    sessions:restore(project.sessions,step.sessions) })
}

// Two tabs can save the same project. Put what this tab changed since `base` on top of what the other one saved.
export function combine(theirs: Project, base: Project, ours: Project): Project {
  return connected({ ...theirs, cards:restore(theirs.cards,changes(ours.cards,base.cards)),
    groups:theirs.groups || ours.groups ? restore(theirs.groups ?? [],changes(ours.groups ?? [],base.groups ?? [])) : undefined,
    sessions:restore(theirs.sessions,changes(ours.sessions,base.sessions)) })
}
