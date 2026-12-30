import { useEffect, useRef, useState } from 'react'
import { MoveUpRight, Pencil, Square, Trash2, Undo2 } from 'lucide-react'
import { createDrauu, type Drauu } from '@drauu/core'
import type { Asset } from './graph.ts'

const tools = [
  { mode:'line', arrowEnd:true, name:'Arrow', icon:MoveUpRight },
  { mode:'rectangle', arrowEnd:false, name:'Box', icon:Square },
  { mode:'draw', arrowEnd:false, name:'Pen', icon:Pencil },
] as const
const colors = { Red:'#f5222d', Blue:'#1677ff', Yellow:'#fadb14' }

// Marks are a layer over the picture, so they can be changed later. Agents get both as one image.
export function Drawing({ file, save }: { file: Asset; save: (marks?: string) => void }) {
  const svg = useRef<SVGSVGElement>(null)
  const drawing = useRef<Drauu>(null)
  const [tool,pick] = useState<typeof tools[number]>(tools[0])
  const [color,paint] = useState(colors.Red)
  const [marked,setMarked] = useState(!!file.marks)
  const width = file.width!, height = file.height!

  function keep() {
    const marks = drawing.current!.dump()
    setMarked(!!marks)
    save(marks || undefined)
  }
  function undo() {
    const d = drawing.current!
    if (!svg.current!.lastElementChild) return
    // Marks from an earlier visit are not in the undo list. Take the last one off.
    if (!d.undo()) { svg.current!.lastElementChild.remove(); d.load(d.dump()) }
    keep()
  }
  const actions = useRef({ keep, undo })
  useEffect(() => { actions.current = { keep, undo } })
  useEffect(() => {
    const d = drawing.current = createDrauu({ el:svg.current! })
    d.load(file.marks ?? '')
    d.on('committed',node => queueMicrotask(() => { // undo works only once the stroke has ended
      const box = (node as SVGGraphicsElement | undefined)?.getBBox()
      if (box && Math.max(box.width,box.height) < d.brush.size) d.undo() // a click, not a drawing
      actions.current.keep()
    }))
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); actions.current.undo() }
    }
    window.addEventListener('keydown',key)
    return () => { window.removeEventListener('keydown',key); d.unmount() }
  // Load once. After that the marks on screen lead.
  },[])
  useEffect(() => {
    drawing.current!.brush = { mode:tool.mode, arrowEnd:tool.arrowEnd, color, size:Math.max(3,Math.max(width,height)/200), cornerRadius:Math.max(width,height)/160 }
  },[tool,color,width,height])

  return <>
    <div className="drawing"><img src={file.url} alt={file.name} width={width} height={height} draggable={false}/>
      <svg ref={svg} viewBox={`0 0 ${width} ${height}`} aria-label="Draw on this image"/></div>
    <div className="drawTools row">
      <div className="messageMode">{tools.map(t => <button key={t.name} aria-pressed={tool === t} onClick={() => pick(t)}><t.icon size={14}/>{t.name}</button>)}</div>
      {Object.entries(colors).map(([name,value]) => <button key={name} className="ink" title={name} aria-label={name} aria-pressed={color === value} style={{ color:value }} onClick={() => paint(value)}/>)}
      <button title="Undo the last mark" disabled={!marked} onClick={undo}><Undo2 size={16}/></button>
      <button title="Remove all marks" disabled={!marked} onClick={() => { drawing.current!.clear(); keep() }}><Trash2 size={16}/></button>
    </div>
  </>
}
