import { place, size, uid, type Card, type Project } from './graph.ts'

type Piece = { id: string; title: string; text?: string; path?: string; start?: number; end?: number; code?: string }
export type Drawing = { title: string; nodes: Piece[]; links: { from: string; to: string; label?: string }[] }

export function snippetText(title: string, code: string, lang = '') {
  const fence = '`'.repeat(Math.max(3,...Array.from(code.matchAll(/`+/g),m => m[0].length+1)))
  return title+'\n'+fence+lang+'\n'+code+'\n'+fence
}
export function snippetSize(code: string, widest = 620) {
  const lines = code.split('\n')
  return { width:Math.max(300,Math.min(widest,Math.max(...lines.map(l => l.length))*7.3 + 84)), height:Math.max(110,Math.min(420,lines.length*19 + 66)) }
}

// One column per step from the start. Links that close a loop do not push anything further.
function columns({ nodes, links }: Drawing) {
  const next = new Map(nodes.map(n => [n.id,links.filter(l => l.from === n.id).map(l => l.to)]))
  const forward: [string, string][] = [], state = new Map<string,'open' | 'done'>()
  function walk(id: string) {
    state.set(id,'open')
    for (const to of next.get(id)!) {
      if (state.get(to) === 'open') continue
      forward.push([id,to])
      if (!state.has(to)) walk(to)
    }
    state.set(id,'done')
  }
  const targets = new Set(links.map(l => l.to))
  for (const n of [...nodes.filter(n => !targets.has(n.id)),...nodes]) if (!state.has(n.id)) walk(n.id)
  const depth = new Map(nodes.map(n => [n.id,0]))
  for (let i = 0; i < nodes.length; i++) for (const [from,to] of forward) depth.set(to,Math.max(depth.get(to)!,depth.get(from)!+1))
  const result: string[][] = []
  for (const n of nodes) (result[depth.get(n.id)!] ??= []).push(n.id)
  // Put each node level with what leads to it, so fewer arrows cross.
  const row = new Map<string,number>()
  for (const column of result) {
    const wish = new Map(column.map((id,i) => {
      const above = forward.filter(([,to]) => to === id).map(([from]) => row.get(from)).filter(n => n !== undefined)
      return [id,above.length ? above.reduce((a,b) => a+b,0)/above.length : i/column.length]
    }))
    column.sort((a,b) => wish.get(a)! - wish.get(b)!)
    column.forEach((id,i) => row.set(id,(i+.5)/column.length))
  }
  return result
}

// A map an agent drew hangs below its reply as a group, so it moves, folds and goes away in one piece.
export function placeDrawing(project: Project, id: string, drawing: Drawing, time: string): Project {
  const run = project.cards.find(c => c.id === id)
  if (!run || !drawing.nodes.length) return project
  const ids = new Map(drawing.nodes.map(n => [n.id,uid()]))
  const made = new Map(drawing.nodes.map(n => {
    const code = n.path !== undefined && n.code !== undefined
    const place = n.path + ':' + n.start + (n.end === n.start ? '' : '–' + n.end)
    const text = n.text ?? ''
    const card: Card = { id:ids.get(n.id)!, kind:'note', title:n.title, customTitle:true, parents:[id], drawn:'part', session:run.session, time, x:0, y:0,
      ...code ? { text:snippetText(place,n.code!), snippet:{ path:n.path!, start:n.start!, end:n.end! }, ...snippetSize(n.code!,460) }
        : { text, tint:'blue' as const, width:280, height:Math.max(120,Math.min(320,76 + 23*text.split('\n').reduce((sum,line) => sum + Math.max(1,Math.ceil(line.length/32)),0))) } }
    const arrows = drawing.links.filter(l => l.from === n.id && ids.has(l.to)).map(l => ({ to:ids.get(l.to)!, ...(l.label && { label:l.label }) }))
    if (arrows.length) card.arrows = arrows
    return [n.id,card]
  }))
  const layout = columns(drawing).filter(Boolean).map(column => column.map(id => made.get(id)!))
  const gapX = 160, gapY = 56
  const tall = (column: Card[]) => column.reduce((sum,c) => sum + size(c).h + gapY,-gapY)
  const h = Math.max(...layout.map(tall)), w = layout.reduce((sum,column) => sum + Math.max(...column.map(c => size(c).w)) + gapX,-gapX)
  // Leaves room for the title of the group.
  const spot = place(project.cards,{ ...run, id:'', x:run.x, y:run.y + size(run).h + 110 },{ w, h },70)
  let x = spot.x
  for (const column of layout) {
    let y = spot.y + (h - tall(column))/2
    for (const card of column) {
      Object.assign(card,{ x:Math.round(x), y:Math.round(y) })
      y += size(card).h + gapY
    }
    x += Math.max(...column.map(c => size(c).w)) + gapX
  }
  const cards = layout.flat()
  cards[0].drawn = 'entry'
  return { ...project, cards:[...project.cards,...cards],
    groups:cards.length > 1 ? [...project.groups ?? [],{ id:uid(), name:drawing.title, members:cards.map(c => c.id), collapsed:false }] : project.groups }
}
