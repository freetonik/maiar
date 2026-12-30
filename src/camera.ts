import { useSyncExternalStore } from 'react'
import { zoomAt, type Camera, type Point } from './graph.ts'

export const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
export const easeOut = (t: number) => 1 - (1-t)**4

// The optimal zoom and pan path from van Wijk and Nuij. Long trips pull back
// first, so you can see where you are going.
export function flight(from: Camera, to: Camera, width: number, height: number) {
  const center = (c: Camera) => ({ x:(width/2 - c.x)/c.zoom, y:(height/2 - c.y)/c.zoom, w:width/c.zoom })
  const a = center(from), b = center(to)
  const rho = 1.1
  const dx = b.x-a.x, dy = b.y-a.y, d2 = dx*dx + dy*dy, d1 = Math.sqrt(d2)
  let length: number, at: (s: number) => [number, number]
  if (d1 < width/Math.max(from.zoom,to.zoom)*1e-4) {
    length = Math.abs(Math.log(b.w/a.w))/rho
    at = s => [0, a.w*Math.exp((b.w < a.w ? -1 : 1)*rho*s)]
  } else {
    const r = (w: number, sign: number) => {
      const n = (b.w*b.w - a.w*a.w + sign*rho**4*d2)/(2*w*rho*rho*d1)
      return Math.log(Math.sqrt(n*n + 1) - n)
    }
    const start = r(a.w,1)
    length = (r(b.w,-1) - start)/rho
    at = s => {
      const cosh = Math.cosh(start)
      return [a.w/(rho*rho*d1)*(cosh*Math.tanh(rho*s + start) - Math.sinh(start)), a.w*cosh/Math.cosh(rho*s + start)]
    }
  }
  return {
    ms: Math.max(220,Math.min(560,length*330)),
    at(t: number): Camera {
      if (t >= 1) return to
      const [u,w] = at(t*length)
      const zoom = width/w
      return { zoom, x:width/2 - (a.x + u*dx)*zoom, y:height/2 - (a.y + u*dy)*zoom }
    },
  }
}

// The camera lives outside React. Panning and zooming write one transform.
export function createCamera(initial: Camera) {
  let cam = initial
  let frame = 0
  let goal: Camera | undefined
  const listeners = new Set<() => void>()
  function commit(next: Camera) {
    if (next.x === cam.x && next.y === cam.y && next.zoom === cam.zoom) return
    cam = next
    for (const listener of listeners) listener()
  }
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
    goal = undefined
  }
  function run(step: (elapsed: number) => boolean) {
    cancelAnimationFrame(frame)
    let last = performance.now()
    function tick(now: number) {
      const more = step(Math.min(48,Math.max(1,now-last)))
      last = now
      if (more) frame = requestAnimationFrame(tick)
      else stop()
    }
    frame = requestAnimationFrame(tick)
  }
  return {
    get: () => cam,
    // Where an animation is heading. Use this to plan the next move.
    goal: () => goal ?? cam,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    stop,
    set(next: Camera | ((prev: Camera) => Camera)) {
      stop()
      commit(typeof next === 'function' ? next(cam) : next)
    },
    fly(to: Camera) {
      stop()
      if (reducedMotion() || document.hidden) return commit(to)
      const path = flight(cam,to,innerWidth,innerHeight)
      let elapsed = 0
      goal = to
      run(ms => {
        elapsed += ms
        commit(path.at(easeOut(Math.min(1,elapsed/path.ms))))
        return elapsed < path.ms
      })
    },
    // Mouse wheels move in coarse steps. Ease toward the requested zoom.
    glide(amount: number, point: Point) {
      const to = zoomAt(goal ?? cam,amount,point)
      if (reducedMotion()) { stop(); return commit(to) }
      goal = to
      run(ms => {
        const k = 1 - Math.exp(-ms/55)
        const zoom = cam.zoom*(to.zoom/cam.zoom)**k
        if (Math.abs(Math.log(to.zoom/zoom)) < .002) { commit(to); return false }
        commit(zoomAt(cam,zoom/cam.zoom,point))
        return true
      })
    },
    coast(velocity: Point) {
      if (reducedMotion() || Math.hypot(velocity.x,velocity.y) < .25) return
      let { x, y } = velocity
      run(ms => {
        const decay = Math.exp(-ms/190)
        commit({ ...cam, x:cam.x + x*ms, y:cam.y + y*ms })
        x *= decay
        y *= decay
        return Math.hypot(x,y) > .02
      })
    },
  }
}
export type CameraStore = ReturnType<typeof createCamera>

export function useCamera<T extends string | number | boolean | Camera>(camera: CameraStore, select: (cam: Camera) => T) {
  return useSyncExternalStore(camera.subscribe,() => select(camera.get()))
}
