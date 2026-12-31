import { memo, useMemo, type CSSProperties, useRef, useEffect, useLayoutEffect, useState, type PointerEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { bounds, contextIds, inRectangle, size, zoomAt, type Point, type Card, type Camera } from './graph.ts'
import { dragNodes, groupAt, type GroupFrame } from './groups.ts'
import { useCamera, type CameraStore } from './camera.ts'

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
  const dx = Math.abs(end.x-start.x), dy = Math.abs(end.y-start.y)
  const reach = (p: Port) => p.nx ? Math.max(36,Math.min(dx*.5 + dy*.12,320)) : Math.max(32,Math.min(dy*.6 + dx*.08,280))
  const c1 = { x:start.x + start.nx*reach(start), y:start.y + start.ny*reach(start) }
  const c2 = { x:end.x + end.nx*reach(end), y:end.y + end.ny*reach(end) }
  return { x:start.x, y:start.y, endX:end.x, endY:end.y, turn:end.nx < 0 ? 0 : end.nx ? 180 : end.ny > 0 ? -90 : 90,
    middle:{ x:(start.x + 3*c1.x + 3*c2.x + end.x)/8, y:(start.y + 3*c1.y + 3*c2.y + end.y)/8 },
    curve:`M${start.x},${start.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${end.x + end.nx*7},${end.y + end.ny*7}` }
}

type LinkProps = { cards: Card[]; path: Set<string> | null; lit?: Set<string>; spot?: string; camera: CameraStore; detach: (draft: string, id: string) => void }
type EdgeHover = { from: Card; to: Card; ref: boolean }

export const Links = memo(function Links({ cards, path, lit, spot, camera, detach }: LinkProps) {
  // Line weights follow the zoom in steps, so zooming does not restyle every link on every frame.
  const step = useCamera(camera,cam => Math.round(Math.log2(cam.zoom)*3)/3)
  const zoom = 2**step
  const [hover, setHover] = useState<EdgeHover>()
  const leave = useRef(0)
  const point = (edge?: EdgeHover) => {
    clearTimeout(leave.current)
    if (edge) setHover(edge)
    else leave.current = window.setTimeout(() => setHover(undefined),180)
  }
  useEffect(() => () => clearTimeout(leave.current),[])
  useEffect(() => camera.subscribe(() => setHover(undefined)),[camera])
  const byId = useMemo(() => new Map(cards.map(c => [c.id,c])),[cards])
  const weight = { '--normal':Math.max(1.7,1.5/zoom), '--active':Math.max(2.2,2.4/zoom), '--dash':Math.max(6,5.5/zoom), '--hit':18/zoom } as CSSProperties
  const tip = Math.max(1,.85/zoom)
  const from = hover && byId.get(hover.from.id), to = hover && byId.get(hover.to.id)
  const middle = from && to && edgeGeometry(from,to,hover.ref || !!to.files).middle
  return <>
    <svg className={'links' + (lit ? ' focused' : '')} width="1" height="1" style={weight}>
      {cards.map(to => [...new Set([...to.parents, ...to.refs ?? []])].map(id => {
        const from = byId.get(id)
        if (!from) return null
        const ref = !to.parents.includes(id) || !!(to.omitParent && to.refs?.includes(id))
        const excluded = !ref && !!to.omitParent
        const excerpt = !ref && !excluded && to.excerpt?.node === id
        const active = !excluded && !!(path ? path.has(id) && path.has(to.id) : lit?.has(to.id) && (ref || lit.has(id)))
        const { x, y, endX, endY, turn, curve } = edgeGeometry(from,to,ref || !!to.files)
        return <Edge key={id + to.id} from={from} to={to} refEdge={ref} hover={point} x={x} y={y} endX={endX} endY={endY} turn={turn} curve={curve}
          flow={to.run === 'Running'} tip={tip}
          kind={(ref ? 'reference' : excluded ? 'excluded' : excerpt ? 'excerptLink' : 'thread') +
            (active || spot === id && lit?.has(to.id) ? ' highlight' : path ? ' dim' : '') +
            (hover?.from.id === id && hover.to.id === to.id ? ' hover' : '')}/>
      }))}
    </svg>
    {middle && from && to && <div className={'edgeLabel' + (hover.ref ? ' context' : '')} style={{ translate:`${middle.x}px ${middle.y}px`, '--unscale':1/zoom } as CSSProperties}
      onPointerEnter={() => point(hover)} onPointerLeave={() => point()}>
      <span>{hover.ref ? 'Context' : to.files ? 'Made by this run' : to.omitParent ? 'Branch only, not in context' : to.excerpt?.node === from.id ? 'Selected lines' : from.agent || from.kind !== 'prompt' ? 'Continues' : 'Reply'}</span>
      {hover.ref && <em>{from.title}</em>}
      {to.draft && !to.omitParent && <button title="Remove from context" onClick={() => { setHover(undefined); detach(to.id,from.id) }}><X size={13}/></button>}
    </div>}
  </>
})

type EdgeProps = Omit<ReturnType<typeof edgeGeometry>,'middle'> & { from: Card; to: Card; refEdge: boolean; flow: boolean; kind: string; tip: number; hover: (edge?: EdgeHover) => void }
// Plain geometry instead of a transform per arrow, which the browser would track on every frame.
function arrow(x: number, y: number, turn: number, scale: number) {
  const cos = Math.round(Math.cos(turn*Math.PI/180)), sin = Math.round(Math.sin(turn*Math.PI/180))
  const at = (dx: number, dy: number) => `${x + (dx*cos - dy*sin)*scale},${y + (dx*sin + dy*cos)*scale}`
  return `M${at(0,0)} L${at(-9,-5)} Q${at(-7,0)} ${at(-9,5)} Z`
}
const Edge = memo(function Edge({ from, to, refEdge, x, y, endX, endY, turn, curve, flow, kind, tip, hover }: EdgeProps) {
  return <g className={kind}>
    <path className="line" d={curve}/>
    {flow && <path className="flow" d={curve} pathLength={100}/>}
    <circle cx={x} cy={y} r={3.4}/>
    <path className="tip" d={arrow(endX,endY,turn,tip)}/>
    <path className="hit" d={curve} onPointerEnter={() => hover({ from, to, ref:refEdge })} onPointerLeave={() => hover()}/>
  </g>
},(a,b) => a.curve === b.curve && a.kind === b.kind && a.flow === b.flow && a.endY === b.endY && a.endX === b.endX && a.turn === b.turn && a.tip === b.tip)

// Applies the camera to the world and the dot grid without a React render.
export function World({ camera, className, children }: { camera: CameraStore; className: string; children: ReactNode }) {
  const world = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = world.current!, canvas = el.parentElement!, dots = grid.current!
    let faded = -1
    let rest = 0
    function place({ x, y, zoom }: Camera) {
      el.style.transform = `translate(${x}px,${y}px) scale(${zoom})`
      // The dot grid moves and scales as a layer too, so the camera never repaints it.
      const fine = 24*zoom*2**Math.max(0,Math.ceil(Math.log2(16/(24*zoom))))
      const wrap = (n: number) => (n % (fine*2) + fine*2) % (fine*2) - fine*2
      dots.style.transform = `translate(${wrap(x)}px,${wrap(y)}px) scale(${fine/24})`
      const fade = Math.round(Math.min(1,(fine-16)/8)*5)/5
      if (fade !== faded) dots.style.setProperty('--fine',String(faded = fade))
    }
    function settle() {
      canvas.classList.remove('moving')
      // Whole pixels keep text sharp at rest.
      const { x, y, zoom } = camera.get()
      place({ x:Math.round(x), y:Math.round(y), zoom })
    }
    function update() {
      canvas.classList.add('moving')
      clearTimeout(rest)
      rest = window.setTimeout(settle,160)
      place(camera.get())
    }
    settle()
    const off = camera.subscribe(update)
    return () => { off(); clearTimeout(rest) }
  },[camera])
  return <><div ref={grid} className="grid"/><div ref={world} className={className}>{children}</div></>
}

type Connection = { pointer: number; source: Card; start: Point; cursor?: Point; target?: string }

function targetAt(point: Point) {
  return document.elementFromPoint(point.x, point.y)?.closest('article')?.dataset.card
}

export function LinkPreview({ connection, camera, target }: { connection: Connection; camera: CameraStore; target?: Card }) {
  const cam = useCamera(camera,c => c)
  const { source, cursor } = connection
  if (!cursor) return null
  const snap = target && target.id !== source.id && edgeGeometry(target, source, !source.parents.includes(target.id))
  const x = cam.x + (source.x + 34) * cam.zoom
  const y = cam.y + (source.y + size(source).h) * cam.zoom
  const d = Math.max(45, Math.abs(cursor.y - y) * .5)
  const included = target && contextIds(source).includes(target.id)
  const label = !snap ? 'Drop on a node to add it as context'
    : included ? 'Already in context' : 'Add “' + target.title + '”'
  const top = snap ? cam.y + target.y * cam.zoom - 42 : cursor.y - 42
  return <div className="linkPreview">
    <svg width="100%" height="100%">
      {snap ? <g transform={`translate(${cam.x} ${cam.y}) scale(${cam.zoom})`}>
        <path d={snap.curve} vectorEffect="non-scaling-stroke"/>
        <circle cx={snap.x} cy={snap.y} r={5/cam.zoom} vectorEffect="non-scaling-stroke"/>
      </g> : <>
        <path d={`M${x},${y} C${x},${y+d} ${cursor.x},${cursor.y+(cursor.y > y ? -d : d)} ${cursor.x},${cursor.y}`}/>
        <circle cx={cursor.x} cy={cursor.y} r="5"/>
      </>}
    </svg>
    <span style={{ left: Math.max(8, Math.min(cursor.x + 14, innerWidth-242)), top: top < 8 ? cursor.y + 16 : top }}>{label}</span>
  </div>
}

type PanProps = {
  camera: CameraStore; cards: Card[]
  selection: string[]; move: (origins: Map<string, Point>, delta: Point) => void
  frames: GroupFrame[]
  start: (ids: Set<string>) => void
  drop: (ids: Set<string>, frames: GroupFrame[], target?: GroupFrame) => void
  select: (id: string, additive?: boolean, linking?: boolean) => void
  connect: (draft: Card, id?: string) => void
  selectArea?: (ids: string[]) => void
}

export const scrollPreference = { pans:false }

export function usePan({ camera, cards, frames, selection, move, start, drop, select, connect, selectArea }: PanProps) {
  const area = useRef<HTMLDivElement>(null)
  const drag = useRef<{ origin: Camera; start: Point; id?: string; targets?: GroupFrame[]; nodes?: Map<string, Point>; moved: boolean; box: boolean } | null>(null)
  const [dropping, setDropping] = useState<{frames: GroupFrame[]; target?: GroupFrame}>()
  const [rectangle, setRectangle] = useState<CSSProperties>()
  const fingers = useRef(new Map<number, Point>())
  const trace = useRef<(Point & { t: number })[]>([])
  const [panning, pan] = useState<'' | 'canvas' | 'nodes'>('')
  const [hand, setHand] = useState(false)
  const [connection, link] = useState<Connection>()
  const cursor = connection?.cursor
  useEffect(() => {
    if (!cursor) return
    const speed = (distance: number) => Math.max(0, 40 - Math.max(0, distance)) / 3
    const dx = speed(cursor.x) - speed(innerWidth - cursor.x)
    const dy = speed(cursor.y) - speed(innerHeight - cursor.y)
    if (!dx && !dy) return
    function tick() {
      camera.set(prev => ({ ...prev, x: prev.x + dx, y: prev.y + dy }))
      const target = targetAt(cursor!)
      link(old => old && old.target !== target ? { ...old, target } : old)
      frame = requestAnimationFrame(tick)
    }
    let frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [cursor, camera])
  useEffect(() => {
    const el = area.current!
    function wheel(e: WheelEvent) {
      const over = (e.target as HTMLElement).closest<HTMLElement>('pre,textarea,.chips,.popup,.scrolls')
      // Text that fits has nothing to scroll. Let the canvas have the gesture.
      if (!e.ctrlKey && !e.metaKey && over && (over.scrollHeight > over.clientHeight+1 || over.scrollWidth > over.clientWidth+1)) return
      e.preventDefault()
      const zooms = e.ctrlKey || e.metaKey || (e.deltaY && !e.shiftKey && !scrollPreference.pans)
      if (zooms) {
        const pixels = e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? innerHeight : 1)
        const amount = Math.exp(Math.max(-.5, Math.min(.5, -pixels * (e.ctrlKey ? .009 : .0025))))
        if (Math.abs(pixels) >= 50) camera.glide(amount,e)
        else camera.set(prev => zoomAt(prev, amount, e))
      } else {
        const sideways = e.shiftKey && !e.deltaX
        camera.set(prev => ({ ...prev, x: prev.x - (sideways ? e.deltaY : e.deltaX), y: prev.y - (sideways ? 0 : e.deltaY) }))
      }
    }
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target instanceof Element && !!e.target.closest('button,dialog,.popup'))
    const press = (e: KeyboardEvent) => { if (e.key === ' ' && !typing(e)) { e.preventDefault(); setHand(true) } }
    const release = (e: KeyboardEvent) => { if (e.key === ' ') setHand(false) }
    const blur = () => setHand(false)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown',press)
    window.addEventListener('keyup',release)
    window.addEventListener('blur',blur)
    return () => {
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown',press)
      window.removeEventListener('keyup',release)
      window.removeEventListener('blur',blur)
    }
  }, [camera])
  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    if (connection || e.button === 2) return
    camera.stop()
    trace.current = []
    // The first pointer down means no finger is left, even if its release went unseen.
    if (e.isPrimary) fingers.current.clear()
    const grab = hand || e.button === 1
    const id = target.closest('article')?.dataset.card
    const card = cards.find(c => c.id === id)
    if (!grab) {
      if (card?.draft && target.closest('[data-connect]')) {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        select(card.id,false,true)
        link({ pointer: e.pointerId, source: card, start: { x: e.clientX, y: e.clientY } })
        return
      }
      if (target.closest('button,a,textarea,input,.popup,.chips,[data-resize]')) return
    } else e.preventDefault()
    const frameId = target.closest<HTMLElement>('[data-group]')?.dataset.group
    const frame = frames.find(f => f.group.id === frameId)
    const group = id && selection.length > 1 && selection.includes(id)
    if (group) e.preventDefault()
    else if (!grab && !e.shiftKey && !e.metaKey && !e.ctrlKey && target.closest('.preview') && card && selection.includes(card.id)) {
      // Text is selectable once its node is selected. Before that, a drag moves the node.
      return
    }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const hit = grab ? [] : frame?.members ?? (card ? [card] : [])
    const moving = hit.length ? dragNodes(cards,frames,selection,hit,!!frame) : undefined
    drag.current = fingers.current.size === 1 ? { origin: camera.get(), id:grab ? undefined : id ?? frameId, ...moving,
      start: { x: e.clientX, y: e.clientY }, moved: false, box: !grab && !!selectArea && e.shiftKey && !id && !frame } : null
  }
  function destination(frames: GroupFrame[], e: PointerEvent) {
    const cam = camera.get()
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
      camera.set(prev => zoomAt(prev, distance(a,b)/Math.max(1, distance(before[0],before[1])), { x:(a.x+b.x)/2, y:(a.y+b.y)/2 }))
    }
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved && d.nodes) start(new Set(d.nodes.keys()))
    d.moved = true
    e.currentTarget.setPointerCapture(e.pointerId)
    if (d.box) {
      setRectangle({ left: Math.min(d.start.x,e.clientX), top: Math.min(d.start.y,e.clientY), width: Math.abs(dx), height: Math.abs(dy) })
      return
    }
    pan(d.nodes ? 'nodes' : 'canvas')
    if (d.targets?.length) {
      const target = destination(d.targets,e)
      setDropping(old => old && old.target === target ? old : {frames:d.targets!,target})
    }
    if (d.nodes) move(d.nodes, { x: dx/d.origin.zoom, y: dy/d.origin.zoom })
    else {
      trace.current = [...trace.current.slice(-5),{ x:e.clientX, y:e.clientY, t:e.timeStamp }]
      camera.set(prev => ({ ...prev, x: d.origin.x + dx, y: d.origin.y + dy }))
    }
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
        const ids = inRectangle(cards,camera.get(),d.start,{ x:e.clientX, y:e.clientY })
        for (const header of area.current!.querySelectorAll<HTMLElement>('[data-group]')) {
          const r = header.getBoundingClientRect()
          if (r.right < Math.min(d.start.x,e.clientX) || r.left > Math.max(d.start.x,e.clientX) ||
            r.bottom < Math.min(d.start.y,e.clientY) || r.top > Math.max(d.start.y,e.clientY)) continue
          const frame = frames.find(f => f.group.id === header.dataset.group)
          if (frame) ids.push(...frame.group.members)
        }
        selectArea?.(ids)
      }
      else if (!d.moved && !d.box && (d.id || !d.nodes)) select(d.id ?? '', e.shiftKey || e.metaKey || e.ctrlKey)
      else if (d.moved && !d.nodes) {
        const first = trace.current[0], last = trace.current.at(-1)
        const elapsed = first && last ? last.t - first.t : 0
        if (elapsed > 8 && e.timeStamp - last!.t < 45) camera.coast({ x:(last!.x-first.x)/elapsed, y:(last!.y-first.y)/elapsed })
      }
    }
    if (d?.moved && d.nodes) {
      const targets = e.type === 'pointerup' && d.targets || []
      drop(new Set(d.nodes.keys()),targets,targets.length ? destination(targets,e) : undefined)
    }
    setDropping(undefined)
    setRectangle(undefined)
    drag.current = null
    pan('')
  }
  return { dropping, connection, rectangle, cancelLink: () => link(undefined), area, handlers: {
    className: 'canvas' + (selection.length > 1 ? ' multi' : '') + (connection ? ' connecting' : panning ? ' panning ' + panning : hand ? ' hand' : ''),
    onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp,
    onLostPointerCapture: (e: PointerEvent) => {
      if (connection?.pointer === e.pointerId) link(undefined)
      else if (e.target === e.currentTarget && drag.current && fingers.current.has(e.pointerId)) onPointerUp(e)
    } } }
}

export function MapView({ cards, selected, camera }: { cards: Card[]; selected?: string; camera: CameraStore }) {
  const { x, y, w, h } = useMemo(() => bounds(cards), [cards])
  const scale = Math.min(140/w,76/h)
  const left = 82 - (x+w/2)*scale, top = 50 - (y+h/2)*scale
  const dots = useMemo(() => cards.map(c => <rect key={c.id} x={left+c.x*scale} y={top+c.y*scale} width={Math.max(2,size(c).w*scale)}
      height={Math.max(1.5,size(c).h*scale)} rx={1.5} className={selected === c.id ? 'current' : c.draft ? 'draft' : c.run === 'Running' ? 'running' : c.kind}/>), [cards, left, top, scale, selected])
  function jump(e: PointerEvent<SVGSVGElement>, first: boolean) {
    const r = e.currentTarget.getBoundingClientRect()
    const { zoom } = camera.get()
    const to = { zoom, x: innerWidth/2 - (e.clientX-r.left-left)/scale*zoom, y: innerHeight/2 - (e.clientY-r.top-top)/scale*zoom }
    if (first) camera.fly(to)
    else camera.set(to)
  }
  return <svg className="map panel" width={164} height={100} aria-label="Canvas map"
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); jump(e,true) }}
    onPointerMove={e => { if (e.buttons & 1 && (e.movementX || e.movementY)) jump(e,false) }}>
    {dots}<MapFrame camera={camera} left={left} top={top} scale={scale}/>
  </svg>
}

function MapFrame({ camera, left, top, scale }: { camera: CameraStore; left: number; top: number; scale: number }) {
  const cam = useCamera(camera,c => c)
  return <rect className="view" x={left-cam.x/cam.zoom*scale} y={top-cam.y/cam.zoom*scale} width={innerWidth/cam.zoom*scale}
    height={innerHeight/cam.zoom*scale} rx={4}/>
}
