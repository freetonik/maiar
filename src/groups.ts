import { bounds, size, type Card, type Group } from './graph.ts'

export function remainingGroups(groups: Group[] | undefined, removed: Set<string>) {
  return groups?.map(g => ({ ...g, members:g.members.filter(id => !removed.has(id)) }))
    .filter(g => g.members.length > 1)
}

// Keep real IDs for prompts, history and selection. Only the canvas sees folded cards.
export function groupLayout(cards: Card[], groups: Group[] = []) {
  const hidden = new Map<string,Card>()
  const frames: { group: Group; members: Card[]; rect: ReturnType<typeof bounds> }[] = []
  const folded: Card[] = []
  if (groups.length) {
    const byId = new Map(cards.map(c => [c.id,c]))
    for (const group of groups) {
      if (!group.members.every(id => byId.has(id))) continue
      const members = group.members.map(id => byId.get(id)!)
      if (!group.collapsed) {
        frames.push({ group, members, rect:bounds(members) })
        continue
      }
      // Use space already occupied by the first member, even for disjoint selections.
      const first = members[0]
      const card: Card = {
        id:group.id, kind:'group', title:group.name, text:'', time:'', x:0, y:0,
        parents:members.flatMap(c => c.parents), refs:members.flatMap(c => c.refs ?? []),
        dependencies:members.flatMap(c => c.dependencies ?? []),
      }
      const { w,h } = size(card)
      card.x = first.x + (size(first).w-w)/2
      card.y = first.y + (size(first).h-h)/2
      for (const c of members) hidden.set(c.id,card)
      folded.push(card)
      frames.push({ group, members, rect:{x:card.x,y:card.y,w,h} })
    }
  }
  const shown = cards.filter(c => !hidden.has(c.id))
  const project = (id: string) => hidden.get(id)?.id ?? id
  const layout = !folded.length ? shown : [...shown,...folded].map(c => {
    if (c.kind !== 'group' && !c.parents.some(id => hidden.has(id)) && !c.refs?.some(id => hidden.has(id)) &&
        !c.dependencies?.some(id => hidden.has(id))) return c
    const parents = [...new Set(c.parents.map(project))].filter(id => id !== c.id)
    const refs = [...new Set(c.refs?.map(project))].filter(id => id !== c.id && !parents.includes(id))
    const excerpt = c.excerpt && { ...c.excerpt, node:project(c.excerpt.node) }
    const dependencies = [...new Set(c.dependencies?.map(project))].filter(id => id !== c.id)
    return { ...c, parents, refs, excerpt, dependencies }
  })
  return { shown, layout, frames, hidden }
}

export type GroupFrame = ReturnType<typeof groupLayout>['frames'][number]
