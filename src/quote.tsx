import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Quote } from 'lucide-react'

function selection() {
  const field = document.activeElement
  const range = window.getSelection()
  const input = field instanceof HTMLTextAreaElement && field.selectionStart !== field.selectionEnd
  if (!input && (!range?.rangeCount || range.isCollapsed)) return
  const source = input ? field : range!.getRangeAt(0).commonAncestorContainer
  const el = source instanceof Element ? source : source.parentElement
  const card = el?.closest<HTMLElement>('[data-card]')
  const id = card?.dataset.card
  if (!id) return
  const text = input ? field.value.slice(field.selectionStart,field.selectionEnd) : range!.toString()
  if (!text.trim()) return
  const rect = input ? field.getBoundingClientRect() : range!.getRangeAt(0).getBoundingClientRect()
  return { id, text, host:card.closest('dialog') ?? document.body,
    left: Math.max(8,Math.min(innerWidth-168,rect.left)), top: rect.top > 52 ? rect.top-44 : Math.min(innerHeight-44,rect.bottom+6) }
}

export function QuoteAction({ quote }: { quote: (id:string, text:string) => void }) {
  const [picked, set] = useState<ReturnType<typeof selection>>()
  useEffect(() => {
    const read = () => set(selection())
    const clear = () => set(undefined)
    function dismiss(e: PointerEvent) {
      if (!(e.target instanceof Element) || e.target.closest('.quoteAction') || e.button !== 0) return
      const field = document.activeElement
      if (field instanceof HTMLTextAreaElement && field !== e.target && field.selectionStart !== field.selectionEnd) {
        field.setSelectionRange(field.selectionEnd,field.selectionEnd)
        field.blur()
      }
      const range = window.getSelection()
      if (range && !range.isCollapsed) {
        const card = e.target.closest('[data-card]')
        if (!e.shiftKey || !card?.contains(range.anchorNode)) range.removeAllRanges()
      }
      clear()
    }
    document.addEventListener('pointerdown',dismiss,true)
    document.addEventListener('selectionchange',read)
    document.addEventListener('scroll',clear,true)
    window.addEventListener('resize',clear)
    return () => {
      document.removeEventListener('pointerdown',dismiss,true)
      document.removeEventListener('selectionchange',read)
      document.removeEventListener('scroll',clear,true)
      window.removeEventListener('resize',clear)
    }
  },[])
  return picked && createPortal(<button className="quoteAction" style={{ left:picked.left, top:picked.top }}
    onPointerDown={e => e.preventDefault()} onClick={() => {
      window.getSelection()?.removeAllRanges()
      set(undefined)
      quote(picked.id,picked.text)
    }}><Quote size={15}/>Quote in prompt</button>,picked.host)
}
