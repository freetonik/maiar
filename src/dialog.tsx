import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { reducedMotion } from './camera.ts'

const frames = { duration:230, easing:'cubic-bezier(.2,.8,.2,1)' }

// The node itself grows into the reader. One uniform scale and a clip, so text never stretches.
function fromNode(el: HTMLElement, id?: string) {
  const node = id && document.querySelector<HTMLElement>(`article[data-card="${CSS.escape(id)}"]`)
  if (!node) return
  const r = node.getBoundingClientRect()
  if (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) return
  const image = node.classList.contains('image') && el.querySelector<HTMLElement>('.read img')
  if (image && image.offsetWidth) {
    // The picture on the canvas and the one in the reader line up exactly.
    const outer = el.getBoundingClientRect(), inner = image.getBoundingClientRect(), now = outer.width/el.offsetWidth
    const x = (inner.left-outer.left)/now, y = (inner.top-outer.top)/now, w = inner.width/now, h = inner.height/now
    const scale = r.width/w
    return { transformOrigin:'0 0', transform:`translate(${r.left - el.offsetLeft - x*scale}px,${r.top - el.offsetTop - y*scale}px) scale(${scale})`,
      clipPath:`inset(${y}px ${el.offsetWidth-x-w}px ${el.offsetHeight-y-h}px ${x}px round 16px)` }
  }
  const scale = r.width/node.offsetWidth
  const right = Math.max(0,el.offsetWidth - node.offsetWidth), bottom = Math.max(0,el.offsetHeight - node.offsetHeight)
  return { transformOrigin:'0 0', transform:`translate(${r.left - el.offsetLeft}px,${r.top - el.offsetTop}px) scale(${scale})`, clipPath:`inset(0 ${right}px ${bottom}px 0 round 16px)` }
}
const open = { transformOrigin:'0 0', transform:'none', clipPath:'inset(-90px -90px -90px -90px round 20px)' }

// React removes a dialog at once. A copy fades out in its place.
function leave(el: HTMLDialogElement) {
  if (reducedMotion()) return
  const ghost = document.createElement('div')
  ghost.className = 'dialogGhost'
  ghost.inert = true
  const copy = el.cloneNode(true) as HTMLElement
  Object.assign(copy.style,{ left:el.offsetLeft+'px', top:el.offsetTop+'px', width:el.offsetWidth+'px', height:el.offsetHeight+'px' })
  copy.querySelectorAll('iframe').forEach(f => f.remove())
  copy.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'))
  copy.querySelectorAll('[autofocus]').forEach(e => e.removeAttribute('autofocus'))
  ghost.append(copy)
  document.body.append(ghost)
  const before = el.getElementsByTagName('*'), after = copy.getElementsByTagName('*')
  if (before.length === after.length) for (let i=0;i<before.length;i++) if (before[i].scrollTop) after[i].scrollTop = before[i].scrollTop
  copy.animate([{ transform:'none' },{ transform:'scale(.985)' }],{ duration:130, easing:'ease-in', fill:'forwards' })
  ghost.animate([{ opacity:1 },{ opacity:0 }],{ duration:130, easing:'ease-in', fill:'forwards' }).onfinish = () => ghost.remove()
  setTimeout(() => ghost.remove(),400)
}

export function Dialog({ children, close, node, className = '', labelledBy, onKeyDown }: {
  children: ReactNode; close: () => void; node?: string; className?: string; labelledBy?: string; onKeyDown?: (e: React.KeyboardEvent) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const closing = useRef(false)
  const pressed = useRef(false)
  useLayoutEffect(() => {
    const el = dialog.current!
    if (!el.open) el.showModal()
    // Without this the browser focuses the close button.
    const field = el.querySelector<HTMLElement>('[data-autofocus],input:not([type=checkbox],[type=file]),textarea')
    ;(field ?? el).focus({ preventScroll:true })
    const start = !reducedMotion() && fromNode(el,node)
    if (start) el.animate([start,open],frames)
    else if (!reducedMotion()) el.animate([{ opacity:0, transform:'translateY(8px) scale(.985)' },{ opacity:1, transform:'none' }],{ ...frames, duration:170 })
    return () => { if (!closing.current) leave(el) }
  },[])
  function dismiss() {
    if (closing.current) return
    const el = dialog.current!
    const end = !reducedMotion() && fromNode(el,node)
    if (!end) return close()
    closing.current = true
    el.dataset.closing = ''
    const { transform, clipPath } = getComputedStyle(el)
    const animation = el.animate([{ transformOrigin:'0 0', transform, clipPath:clipPath === 'none' ? open.clipPath : clipPath },end],{ duration:190, easing:'cubic-bezier(.3,0,.2,1)', fill:'forwards' })
    animation.onfinish = close
    animation.oncancel = close
  }
  return <dialog ref={dialog} tabIndex={-1} aria-labelledby={labelledBy} className={className}
    onCancel={e => { e.preventDefault(); dismiss() }} onKeyDown={onKeyDown}
    onPointerDown={e => { pressed.current = e.target === e.currentTarget }}
    onClick={e => { if (e.target === e.currentTarget && pressed.current) dismiss() }}>
    <div className="window"><button className="close" title="Close (Esc)" onClick={dismiss}><X size={18}/></button>{children}</div>
  </dialog>
}
