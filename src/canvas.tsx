import { memo, useMemo, type CSSProperties, type Dispatch, type SetStateAction, useRef, useEffect, useState, type PointerEvent } from 'react'
import { bounds, contextIds, inRectangle, size, zoomAt, type Point, type Card, type Camera } from './graph.ts'
import { dragNodes, groupAt, type GroupFrame } from './groups.ts'

type LinkProps = { cards: Card[]; path: Set<string> | null; selected?: Card }

export function Links({ cards, path, zoom, selected }: LinkProps & { zoom: number }) {
  const widths = { '--normal': Math.max(1.65, 1.35/zoom), '--active': Math.max(1.65, 2/zoom), '--dash': 6/zoom }
  return <svg className="links" width="1" height="1" style={widths as CSSProperties}>
    <Edges cards={cards} path={path} selected={selected}/>
  </svg>
}

// When the cards share a column, route the link around their left edges.
function edgeGeometry(from: Card, to: Card, ref = false) {
  const right = ref && from.x >= to.x + size(to).w
  const left = !ref || from.x + size(from).w <= to.x
  const excerpt = to.excerpt?.node === from.id && !to.omitParent
  const x = from.x + (left ? size(from).w : 0)
  const y = from.y + (excerpt && from.changes?.length ? size(from).h - 25 : size(from).h / 2)
  const endX = to.x + (right ? size(to).w : 0)
  const endY = to.y + size(to).h * (excerpt ? to.draft ? .66 : .84 : ref && to.draft ? .66 : .5)
  const d = Math.max(50, Math.abs(endX - x) * .54)
  const a = left ? x + d : x - d, b = right ? endX + d : endX - d
  return { x, y, endX, endY, curve: `M${x},${y} C${a},${y} ${b},${endY} ${endX},${endY}` }
}

const Edges = memo(function Edges({ cards, path, selected }: LinkProps) {
  const byId = new Map(cards.map(c => [c.id, c]))
  return cards.map(to => [...new Set([...to.parents, ...to.refs ?? []])].map(id => {
    const from = byId.get(id)
    if (!from) return null
    const ref = to.refs?.includes(id)
    const { x, y, endX, endY, curve } = edgeGeometry(from, to, !!ref)
    const excluded = to.omitParent && to.parents.includes(id)
    const active = !excluded && (selected?.id === to.id || (path?.has(id) && path.has(to.id)))
    return <g key={id + to.id} className={(ref ? 'reference ' : !excluded && to.excerpt?.node === id ? 'excerptLink ' : '') + (active ? 'highlight' : path || excluded ? 'dim' : '')}>
      <path strokeWidth={active ? 'var(--active)' : 'var(--normal)'} d={curve} strokeDasharray={ref ? 'var(--dash)' : undefined}/>
      <circle cx={x} cy={y} r={4.5}/><circle cx={endX} cy={endY} r={4.5}/>
    </g>
  }))
})

type Connection = { pointer: number; source: Card; start: Point; cursor?: Point; target?: string }

function targetAt(point: Point) {
  return document.elementFromPoint(point.x, point.y)?.closest('article')?.dataset.card
}

export function LinkPreview({ connection, cam, target }: { connection: Connection; cam: Camera; target?: Card }) {
  const { source, cursor } = connection
  if (!cursor) return null
  const snap = target && target.id !== source.id && edgeGeometry(target, source, !source.parents.includes(target.id))
  const x = cam.x + source.x * cam.zoom
  const y = cam.y + (source.y + size(source).h * .66) * cam.zoom
  const d = Math.max(45, Math.abs(cursor.x - x) * .45)
  const included = target && contextIds(source).includes(target.id)
  const label = !snap ? 'Drag to a node · Esc to cancel'
    : included ? 'Already in context' : 'Add · ' + target.title
  const top = snap ? cam.y + target.y * cam.zoom - 42 : cursor.y - 42
  return <div className="linkPreview">
    <svg width="100%" height="100%">
      {snap ? <g transform={`translate(${cam.x} ${cam.y}) scale(${cam.zoom})`}>
        <path d={snap.curve} vectorEffect="non-scaling-stroke"/>
        <circle cx={snap.x} cy={snap.y} r={5/cam.zoom} vectorEffect="non-scaling-stroke"/>
      </g> : <>
        <path d={`M${x},${y} C${x-d},${y} ${cursor.x+d},${cursor.y} ${cursor.x},${cursor.y}`}/>
        <circle cx={cursor.x} cy={cursor.y} r="5"/>
      </>}
    </svg>
    <span style={{ left: Math.max(8, Math.min(cursor.x + 14, innerWidth-242)), top: top < 8 ? cursor.y + 16 : top }}>{label}</span>
  </div>
}

type PanProps = {
  cam: Camera; setCam: Dispatch<SetStateAction<Camera>>; cards: Card[]
  selection: string[]; move: (origins: Map<string, Point>, delta: Point) => void
  frames: GroupFrame[]
  drop: (ids: Set<string>, frames: GroupFrame[], target?: GroupFrame) => void
  select: (id: string, additive?: boolean) => void
  connect: (draft: Card, id?: string) => void
  selectArea?: (ids: string[]) => void
}

export function usePan({ cam, setCam, cards, frames, selection, move, drop, select, connect, selectArea }: PanProps) {
  const area = useRef<HTMLDivElement>(null)
  const drag = useRef<{ origin: Camera; start: Point; id?: string; targets?: GroupFrame[]; nodes?: Map<string, Point>; moved: boolean; box: boolean } | null>(null)
  const [dropping, setDropping] = useState<{frames: GroupFrame[]; target?: GroupFrame}>()
  const [rectangle, setRectangle] = useState<CSSProperties>()
  const fingers = useRef(new Map<number, Point>())
  const [panning, pan] = useState(false)
  const [connection, link] = useState<Connection>()
  const cursor = connection?.cursor
  useEffect(() => {
    if (!cursor) return
    const speed = (distance: number) => Math.max(0, 40 - Math.max(0, distance)) / 2
    const dx = speed(cursor.x) - speed(innerWidth - cursor.x)
    const dy = speed(cursor.y) - speed(innerHeight - cursor.y)
    if (!dx && !dy) return
    function tick() {
      setCam(prev => ({ ...prev, x: prev.x + dx, y: prev.y + dy }))
      frame = requestAnimationFrame(tick)
    }
    let frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [cursor, setCam])
  useEffect(() => {
    if (!cursor) return
    const target = targetAt(cursor)
    link(old => old && old.target !== target ? { ...old, target } : old)
  }, [cam])
  useEffect(() => {
    const el = area.current!
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey && (e.target as HTMLElement).closest('pre,textarea,.chips,.popup')) return
      e.preventDefault()
      if (e.ctrlKey || e.metaKey || (e.deltaY && !e.shiftKey)) {
        const pixels = e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? innerHeight : 1)
        const amount = Math.exp(Math.max(-.5, Math.min(.5, -pixels * (e.ctrlKey ? .009 : .0025))))
        setCam(prev => zoomAt(prev, amount, e))
      } else setCam(prev => ({ ...prev, x: prev.x - e.deltaX, y: prev.y - e.deltaY }))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [setCam])
  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    if (connection || e.button === 2) return
    const id = target.closest('article')?.dataset.card
    const card = cards.find(c => c.id === id)
    if (card?.draft && target.closest('[data-connect]')) {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      select(card.id)
      link({ pointer: e.pointerId, source: card, start: { x: e.clientX, y: e.clientY } })
      return
    }
    if (target.closest('button,a,textarea,input,.popup,.chips')) return
    const frameId = target.closest<HTMLElement>('[data-group]')?.dataset.group
    const frame = frames.find(f => f.group.id === frameId)
    const group = id && selection.length > 1 && selection.includes(id)
    if (group) e.preventDefault()
    else if (!e.shiftKey && target.closest('pre')) return
    else if (!e.shiftKey && !e.metaKey && !e.ctrlKey && target.closest('.preview')) {
      if (id) select(id)
      return
    }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const hit = frame?.members ?? (card ? [card] : [])
    const moving = hit.length ? dragNodes(cards,frames,selection,hit,!!frame) : undefined
    drag.current = fingers.current.size === 1 ? { origin: cam, id:id ?? frameId, ...moving,
      start: { x: e.clientX, y: e.clientY }, moved: false, box: !!selectArea && e.shiftKey && !id && !frame } : null
  }
  function destination(frames: GroupFrame[], e: PointerEvent) {
    const header = document.elementsFromPoint(e.clientX,e.clientY).find(el => el.hasAttribute('data-group'))
    if (header) return frames.find(f => f.group.id === header.getAttribute('data-group'))
    return groupAt(frames,{x:(e.clientX-cam.x)/cam.zoom,y:(e.clientY-cam.y)/cam.zoom})
  }
  function onPointerMove(e: PointerEvent) {
    if (connection?.pointer === e.pointerId) {
      const cursor = { x: e.clientX, y: e.clientY }
      if (connection.cursor || Math.hypot(cursor.x - connection.start.x, cursor.y - connection.start.y) >= 4) {
        link({ ...connection, cursor, target: targetAt(cursor) })
      }
      return
    }
    const pointers = fingers.current
    if (!pointers.has(e.pointerId)) return
    const before = [...pointers.values()]
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (before.length === 2) {
      const [a,b] = [...pointers.values()]
      const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y)
      setCam(prev => zoomAt(prev, distance(a,b)/Math.max(1, distance(before[0],before[1])), { x:(a.x+b.x)/2, y:(a.y+b.y)/2 }))
    }
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    e.currentTarget.setPointerCapture(e.pointerId)
    if (d.box) {
      setRectangle({ left: Math.min(d.start.x,e.clientX), top: Math.min(d.start.y,e.clientY), width: Math.abs(dx), height: Math.abs(dy) })
      return
    }
    pan(true)
    if (d.targets?.length) setDropping({frames:d.targets,target:destination(d.targets,e)})
    if (d.nodes) move(d.nodes, { x: dx/d.origin.zoom, y: dy/d.origin.zoom })
    else setCam({ ...cam, x: d.origin.x + dx, y: d.origin.y + dy })
  }
  function onPointerUp(e: PointerEvent) {
    if (connection?.pointer === e.pointerId) {
      link(undefined)
      if (e.type === 'pointerup') {
        const id = targetAt({ x: e.clientX, y: e.clientY })
        if (!connection.cursor) connect(connection.source)
        else if (id) connect(connection.source, id)
      }
      return
    }
    fingers.current.delete(e.pointerId)
    const d = drag.current
    if (d && e.type === 'pointerup') {
      if (d.box && d.moved) {
        const ids = inRectangle(cards,cam,d.start,{ x:e.clientX, y:e.clientY })
        for (const header of area.current!.querySelectorAll<HTMLElement>('[data-group]')) {
          const r = header.getBoundingClientRect()
          if (r.right < Math.min(d.start.x,e.clientX) || r.left > Math.max(d.start.x,e.clientX) ||
            r.bottom < Math.min(d.start.y,e.clientY) || r.top > Math.max(d.start.y,e.clientY)) continue
          const frame = frames.find(f => f.group.id === header.dataset.group)
          if (frame) ids.push(...frame.group.members)
        }
        selectArea?.(ids)
      } else if (d.moved && d.nodes && d.targets?.length) {
        drop(new Set(d.nodes.keys()),d.targets,destination(d.targets,e))
      }
      else if (!d.moved && !d.box && (d.id || !d.nodes)) select(d.id ?? '', e.shiftKey || e.metaKey || e.ctrlKey)
    }
    setDropping(undefined)
    setRectangle(undefined)
    drag.current = null
    pan(false)
  }
  return { dropping, connection, rectangle, cancelLink: () => link(undefined), ref: area,
    className: 'canvas' + (selection.length > 1 ? ' multi' : '') + (connection ? ' connecting' : panning ? ' panning' : ''),
    onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp,
    onLostPointerCapture: (e: PointerEvent) => { if (connection?.pointer === e.pointerId) link(undefined) } }
}

export function MapView({ cards, selected, cam, setCam }: Pick<PanProps, 'cam'|'setCam'|'cards'> & { selected?: string }) {
  const { x, y, w, h } = useMemo(() => bounds(cards), [cards])
  const scale = Math.min(140/w,76/h)
  const left = 82 - (x+w/2)*scale, top = 50 - (y+h/2)*scale
  const dots = useMemo(() => cards.map(c => <rect key={c.id} x={left+c.x*scale} y={top+c.y*scale} width={size(c).w*scale}
      height={size(c).h*scale} rx={2} fill={selected === c.id ? '#6396fa' : c.kind === 'group' ? '#9782da' : c.draft ? '#d38e20' : c.kind === 'prompt' ? '#f5d490' : '#dfe3e9'}/>), [cards, left, top, scale, selected])
  return <svg className="map panel" width={164} height={100} onPointerDown={e => {
    const r = e.currentTarget.getBoundingClientRect()
    setCam({ ...cam, x: innerWidth/2 - (e.clientX-r.left-left)/scale*cam.zoom,
      y: innerHeight/2-40 - (e.clientY-r.top-top)/scale*cam.zoom })
  }}>
    {dots}
    <rect x={left-cam.x/cam.zoom*scale} y={top-cam.y/cam.zoom*scale} width={innerWidth/cam.zoom*scale}
      height={innerHeight/cam.zoom*scale} fill="#5689ee09" stroke="#90b3f6" rx={4}/>
  </svg>
}
