import { bounds, place, size, type Point, type Project, type Card, type Group } from './graph.ts'

export function remainingGroups(groups: Group[] | undefined, removed: Set<string>) {
  return groups?.flatMap(g => {
    const members = g.members.filter(id => !removed.has(id))
    if (members.length === g.members.length) return [g]
    return members.length > 1 ? [{...g,members}] : []
  })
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
    if (c.kind !== 'group' && !c.parents.some(id => hidden.has(id)) && !c.refs?.some(id => hidden.has(id))) return c
    const parents = [...new Set(c.parents.map(project))].filter(id => id !== c.id)
    const refs = [...new Set(c.refs?.map(project))].filter(id => id !== c.id && !parents.includes(id))
    const excerpt = c.excerpt && { ...c.excerpt, node:project(c.excerpt.node) }
    return { ...c, parents, refs, excerpt }
  })
  return { shown, layout, frames, hidden }
}

export type GroupFrame = ReturnType<typeof groupLayout>['frames'][number]

export function toggleMembers(selection: string[], members: string[]) {
  const selected = new Set(selection)
  const remove = members.every(id => selected.has(id))
  for (const id of members) {
    if (remove) selected.delete(id)
    else selected.add(id)
  }
  return [...selected]
}

export function dragNodes(cards: Card[], frames: GroupFrame[], selection: string[], hit: Card[], header: boolean) {
  const together = selection.length > 1 && hit.every(c => selection.includes(c.id))
  const ids = new Set(together ? selection : hit.map(c => c.id))
  const moving = together ? [...cards,...frames.filter(f => f.group.collapsed).flatMap(f => f.members)]
    .filter(c => ids.has(c.id)) : hit
  const nodes = new Map(moving.map(c => [c.id,c]))
  // Moving a whole group is a layout operation, even alongside loose nodes.
  const whole = header || (together && frames.some(f => f.members.every(c => nodes.has(c.id))))
  const targets = whole || moving.some(c => c.draft) ? undefined : frames
  return {nodes,targets}
}

export function groupAt(frames: GroupFrame[], point: Point) {
  return frames.findLast(({rect:r,group}) => {
    const pad = group.collapsed ? 0 : 14
    return point.x >= r.x-pad && point.x <= r.x+r.w+pad &&
      point.y >= r.y-pad && point.y <= r.y+r.h+pad
  })
}

export function dropNodes(project: Project, moving: Set<string>, frames: GroupFrame[], target?: GroupFrame): Project {
  const ids = new Set(moving)
  const visible = new Set(frames.map(f => f.group.id))
  // A filtered session can show only part of a group. Leave those memberships intact.
  for (const g of project.groups ?? []) {
    if (!visible.has(g.id)) for (const id of g.members) ids.delete(id)
  }
  const added = new Set([...ids].filter(id => !target?.group.members.includes(id)))
  if (!added.size || (!target && !frames.some(f => f.members.some(c => ids.has(c.id))))) return project
  const groups = project.groups?.map(g => {
    if (g.id === target?.group.id) return {...g,members:[...g.members,...added]}
    return {...g,members:g.members.filter(id => !ids.has(id))}
  }).filter(g => g.members.length)
  if (!target) return {...project,groups}

  // Dropping directly onto a member (or a folded group) must leave the new
  // nodes reachable when expanded.
  const occupied = project.cards.filter(c => !added.has(c.id))
  const cards = project.cards.map(c => {
    if (!added.has(c.id)) return c
    const positioned = place(occupied,{...c},size(c),12)
    occupied.push(positioned)
    return positioned
  })
  return {...project,cards,groups}
}

// Treat complete groups as rigid blocks so arranging preserves their layout.
export function arrange(cards: Card[], selection: string[], frames: GroupFrame[]) {
  const ids = new Set(selection)
  const blocks = []
  for (const f of frames) {
    if (!f.members.every(c => ids.has(c.id))) continue
    blocks.push({members:f.members,rect:f.rect})
    for (const c of f.members) ids.delete(c.id)
  }
  for (const c of cards) if (ids.has(c.id)) blocks.push({members:[c],rect:{x:c.x,y:c.y,...size(c)}})
  if (blocks.length < 2) return cards
  const columns = Math.ceil(Math.sqrt(blocks.length))
  const left = Math.min(...blocks.map(b => b.rect.x))
  let y = Math.min(...blocks.map(b => b.rect.y))
  const positions = new Map<string,Point>()
  blocks.sort((a,b) => selection.indexOf(a.members[0].id)-selection.indexOf(b.members[0].id))
  for (let i=0;i<blocks.length;i+=columns) {
    const row = blocks.slice(i,i+columns)
    let x = left
    for (const {members,rect} of row) {
      for (const c of members) positions.set(c.id,{x:x+c.x-rect.x,y:y+c.y-rect.y})
      x += rect.w + 80
    }
    y += Math.max(...row.map(b => b.rect.h)) + 96
  }
  return cards.map(c => positions.has(c.id) ? {...c,...positions.get(c.id)} : c)
}
