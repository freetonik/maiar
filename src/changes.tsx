import { ChevronLeft, ChevronRight, History } from 'lucide-react'
import { diffRows } from './diff-context.ts'
import { DiffLines } from './diff-lines.tsx'
import type { Card } from './graph.ts'

export default function Changes({ card, index, select, trace }: {
  card: Card; index: number; select: (index: number) => void; trace?: (index: number) => void
}) {
  const { id } = card
  const files = card.changes ?? []
  const revision = 'Before → ' + card.agent + ' · ' + card.time
  const file = files[index]
  if (!file) return <p>No saved file changes.</p>
  return <div className="messageBody diffView">
    <div className="row diffNav">
      <select aria-label="Changed file" value={index} onChange={e => select(Number(e.target.value))}>
        {files.map((f,i) => <option key={f.path} value={i}>{f.path} · +{f.added} −{f.removed}</option>)}
      </select>
      <span>{index + 1} / {files.length}</span>
      <button title="Previous file" disabled={!index} onClick={() => select(index - 1)}><ChevronLeft size={17}/></button>
      <button title="Next file" disabled={index === files.length - 1} onClick={() => select(index + 1)}><ChevronRight size={17}/></button>
    </div>
    <div className="mobilePath">{file.path}</div>
    <div className="row diffInfo">
      {trace && <button className="historyLink" onClick={() => trace(index)}><History size={15}/>File history</button>}
      <span>{file.rename ? 'Renamed from ' + file.rename : file.status ?? 'Modified'}</span>
      <code className="end">{revision}</code>
    </div>
    {'omitted' in file && typeof file.omitted === 'string' && <p>{file.omitted}</p>}
    {!file.omitted && <DiffLines key={file.path} rows={diffRows(file.hunks)} source={{ node: id, index, path: file.path, revision }}/>}
  </div>
}
