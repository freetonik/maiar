import { settle, size, uid, type Asset, type Card, type Project } from './graph.ts'

export type Output = { path: string; size: number }
export const fileName = (path: string) => path.split('/').at(-1)!

// Pictures a run made hang below its reply. Overlapping runs can report the same one, so show it once.
export function placeOutputs(project: Project, id: string, images: Asset[], time: string): Project {
  const run = project.cards.find(c => c.id === id)
  const fresh = images.filter(image => !project.cards.some(c => c.files?.some(f => f.path === image.path && f.url === image.url)))
  if (!run || !fresh.length) return project
  const cards = [...project.cards]
  let x = run.x
  const nodes = fresh.map(image => {
    const node: Card = { id:uid(), kind:'resource', files:[image], title:image.name, text:'Made by this run', parents:[id], session:run.session, time,
      x, y:run.y + size(run).h + 40, width:Math.max(120,Math.min(240,image.width!)) }
    settle(cards,node)
    cards.push(node)
    x = node.x + size(node).w + 24
    return node
  })
  return { ...project, cards, groups:project.groups?.map(g => g.members.includes(id) ? { ...g, members:[...g.members,...nodes.map(n => n.id)] } : g) }
}
