import { size, type Card, type Point } from './graph.ts'

// Conversation runs left to right. Context feeds in from above, below or the side,
// always at the same corner, so the two never read as one another.
type Port = Point & { nx: number; ny: number }
export function edgeGeometry(from: Card, to: Card, ref = false) {
  const a = size(from), b = size(to)
  const excerpt = to.excerpt?.node === from.id && !to.omitParent
  let start: Port, end: Port
  if (!ref) {
    start = { x:from.x + a.w, y:from.y + (excerpt && from.changes?.length ? a.h - 25 : a.h/2), nx:1, ny:0 }
    end = { x:to.x, y:to.y + b.h/2, nx:-1, ny:0 }
  } else {
    const port = to.x + Math.min(34,b.w/2)
    const below = from.y > to.y + b.h - 12, above = from.y + a.h < to.y + 12
    if (below || above) {
      const ny = below ? 1 : -1
      end = { x:port, y:below ? to.y + b.h : to.y, nx:0, ny }
      start = port > from.x + a.w ? { x:from.x + a.w, y:from.y + a.h/2, nx:1, ny:0 }
        : port < from.x ? { x:from.x, y:from.y + a.h/2, nx:-1, ny:0 }
        : { x:Math.max(from.x + 24,Math.min(from.x + a.w - 24,port)), y:below ? from.y : from.y + a.h, nx:0, ny:-ny }
    } else {
      const right = from.x + a.w/2 > to.x + b.w/2
      start = { x:right ? from.x : from.x + a.w, y:from.y + a.h/2, nx:right ? -1 : 1, ny:0 }
      end = { x:right ? to.x + b.w : to.x, y:to.y + b.h*.8, nx:right ? 1 : -1, ny:0 }
    }
  }
  return joined(start,end)
}

// Arrows in a map leave from the side that faces the other node. Going back uses a lane of its own.
// An arrow that would run through other nodes goes around them, wherever they have been moved.
export function arrowGeometry(from: Card, to: Card, others: Card[] = []) {
  const a = size(from), b = size(to)
  const right = to.x >= from.x + a.w + 16, left = from.x >= to.x + b.w + 16
  if (!right && !left) {
    const down = to.y + b.h/2 > from.y + a.h/2, side = down ? 1 : -1
    const middle = (Math.max(from.x,to.x) + Math.min(from.x + a.w,to.x + b.w))/2 + (down ? 0 : 60)
    return joined({ x:middle, y:down ? from.y + a.h : from.y, nx:0, ny:side },{ x:middle, y:down ? to.y : to.y + b.h, nx:0, ny:-side })
  }
  const side = right ? 1 : -1, lane = left ? 44 : 0
  const start = { x:right ? from.x + a.w : from.x, y:from.y + a.h/2 + lane, nx:side, ny:0 }
  const end = { x:right ? to.x : to.x + b.w, y:to.y + b.h/2 + lane, nx:-side, ny:0 }
  const between = others.map(c => ({ x:c.x, y:c.y, ...size(c) })).filter(c => c.x + c.w > Math.min(start.x,end.x) && c.x < Math.max(start.x,end.x))
  const top = Math.min(start.y,end.y) - 12, bottom = Math.max(start.y,end.y) + 12
  if (!between.some(c => c.y < bottom && c.y + c.h > top)) return joined(start,end)
  const cost = (y: number) => Math.abs(y-start.y) + Math.abs(y-end.y) + ((y > (start.y+end.y)/2) === right ? 90 : 0)
  const y = between.flatMap(c => [c.y - 28,c.y + c.h + 28]).filter(y => between.every(c => y <= c.y - 20 || y >= c.y + c.h + 20)).sort((a,b) => cost(a)-cost(b))[0]
  const x1 = start.x + side*44, x2 = end.x - side*44
  return { x:start.x, y:start.y, endX:end.x, endY:end.y, turn:right ? 0 : 180, middle:{ x:(x1+x2)/2, y },
    curve:rounded([start,{ x:x1, y:start.y },{ x:x1, y },{ x:x2, y },{ x:x2, y:end.y },{ x:end.x - side*7, y:end.y }]) }
}

function rounded(points: Point[], radius = 18) {
  const toward = (a: Point, b: Point) => {
    const far = Math.hypot(b.x-a.x,b.y-a.y), r = far && Math.min(radius,far/2)/far
    return `${a.x + (b.x-a.x)*r},${a.y + (b.y-a.y)*r}`
  }
  return points.map((p,i) => !i ? `M${p.x},${p.y}` : i === points.length-1 ? `L${p.x},${p.y}`
    : `L${toward(p,points[i-1])} Q${p.x},${p.y} ${toward(p,points[i+1])}`).join(' ')
}

function joined(start: Port, end: Port) {
  const dx = Math.abs(end.x-start.x), dy = Math.abs(end.y-start.y)
  const reach = (p: Port) => p.nx ? Math.max(36,Math.min(dx*.5 + dy*.12,320)) : Math.max(32,Math.min(dy*.6 + dx*.08,280))
  const c1 = { x:start.x + start.nx*reach(start), y:start.y + start.ny*reach(start) }
  const c2 = { x:end.x + end.nx*reach(end), y:end.y + end.ny*reach(end) }
  return { x:start.x, y:start.y, endX:end.x, endY:end.y, turn:end.nx < 0 ? 0 : end.nx ? 180 : end.ny > 0 ? -90 : 90,
    middle:{ x:(start.x + 3*c1.x + 3*c2.x + end.x)/8, y:(start.y + 3*c1.y + 3*c2.y + end.y)/8 },
    curve:`M${start.x},${start.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${end.x + end.nx*7},${end.y + end.ny*7}` }
}
