import { useState } from 'react'
import { ChevronLeft, ChevronRight, FileCode2, GitCompare, Maximize, X } from 'lucide-react'
import type { History } from './file-history.ts'
import { size, type Card, type Camera } from './graph.ts'

export function FilePicker({ files, pick }: { files: History[]; pick: (file: History) => void }) {
  const [query, search] = useState('')
  const matches = files.filter(f => f.steps.some(s => s.path.toLowerCase().includes(query.toLowerCase())))
  return <div className="search filePicker">
    <h2>File history</h2>
    <input autoFocus aria-label="Find a changed file" placeholder="Search current or previous filenames" value={query} onChange={e => search(e.target.value)}/>
    <div>{matches.map(file => <button key={file.path} onClick={() => pick(file)}>
      <FileCode2 size={17}/><span>{file.path}
        {file.steps[0].path !== file.path && <small>Previously {file.steps[0].path}</small>}
      </span>
      <small className="end">{file.steps.length} {file.steps.length === 1 ? 'node' : 'nodes'}</small>
    </button>)}</div>
    {!matches.length && <p>No matching files in this session.</p>}
  </div>
}

type TrailProps = {
  file: History; index: number; jump: (i: number) => void; compare: (a: number, b: number) => void
}

export function FilePins({ file, index, jump, compare, byId, cam }: TrailProps & { byId: Map<string, Card>; cam: Camera }) {
  const pins = file.steps.map(s => {
    const card = byId.get(s.id)!
    const w = size(card).w * cam.zoom
    return { x: cam.x + card.x*cam.zoom + w/2, y: cam.y + card.y*cam.zoom - 6, w }
  })
  // Only link successive revisions on the same PR. Other pins are parallel changes.
  const last = new Map<number, number>()
  return <>
    <svg className="fileLinks" width="100%" height="100%">
      {file.steps.map((s,i) => {
        if (!s.pr) return null
        const previous = last.get(s.pr)
        last.set(s.pr,i)
        if (previous == null) return null
        const a = pins[previous], b = pins[i]
        const y = Math.min(a.y,b.y) - Math.min(64, Math.abs(b.x-a.x)/7)
        return <path key={s.id} d={`M${a.x},${a.y} C${a.x},${y} ${b.x},${y} ${b.x},${b.y}`}/>
      })}
    </svg>
    {file.steps.map((s,i) => {
      const { x, y, w } = pins[i]
      return <button key={s.id} className={'filePin' + (w < 35 ? ' tiny' : '')} aria-pressed={i === index}
        title={s.title + ' · ' + s.path + (i !== index ? ' · Shift-click to compare' : '')}
        style={{ left: x, top: y }}
        onClick={e => e.shiftKey && i !== index ? compare(index,i) : jump(i)}>
        <strong>{i+1}</strong>
        {w > 60 && s.pr && <span>#{s.pr}</span>}
        {w > 140 && <><span className="plus">+{s.added}</span><span className="minus">−{s.removed}</span></>}
      </button>
    })}
  </>
}

export function FileBar({ file, index, jump, compare, fit, open, close, choose }: TrailProps & {
  fit: () => void; open: () => void; close: () => void; choose: () => void
}) {
  const step = file.steps[index]
  return <div className="fileBar panel">
    <div className="row">
      <button title="Choose another file" className="trailPath" onClick={choose}><FileCode2 size={17}/><span>{step.path}</span></button>
      <button title="Show all changes on canvas" className="end" onClick={fit}><Maximize size={16}/></button>
      <button title="Exit file history" onClick={close}><X size={17}/></button>
    </div>
    <div className="row">
      <button title="Previous change" disabled={!index} onClick={() => jump(index-1)}><ChevronLeft size={17}/></button>
      <span>{index+1} / {file.steps.length}</span>
      <button title="Next change" disabled={index === file.steps.length-1} onClick={() => jump(index+1)}><ChevronRight size={17}/></button>
      <strong title={step.title}>{step.title}</strong>
      <button className="secondary end" onClick={open}>Open diff</button>
      {file.steps.length > 1 && <button className="primary" onClick={() => compare(0, index || file.steps.length-1)}>
        <GitCompare size={15}/>Compare</button>}
    </div>
  </div>
}
