import { ChevronLeft, ChevronRight, History, Users } from 'lucide-react'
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
  const sum = file.added + file.removed
  const addPct = sum ? Math.round((file.added / sum) * 100) : 0
  return <div className="messageBody diffView">
    <div className="row diffNav">
      <select aria-label="Changed file" value={index} onChange={e => select(Number(e.target.value))}>
        {files.map((f, i) => <option key={f.path} value={i}>{f.path} · +{f.added} −{f.removed}</option>)}
      </select>
      <span>{index + 1} / {files.length}</span>
      <button title="Previous file" disabled={!index} onClick={() => select(index - 1)}><ChevronLeft size={17}/></button>
      <button title="Next file" disabled={index === files.length - 1} onClick={() => select(index + 1)}><ChevronRight size={17}/></button>
    </div>
    <div className="mobilePath">{file.path}</div>
    <div className="row diffInfo">
      {trace && <button className="historyLink" onClick={() => trace(index)}><History size={15}/>File history</button>}
      <span>{file.rename ? 'Renamed from ' + file.rename : file.status ?? 'Modified'}</span>
      {file.added > 0 && <span className="plus">+{file.added}</span>}
      {file.removed > 0 && <span className="minus">−{file.removed}</span>}
      {sum > 0 && <span className="wtBar" aria-hidden="true">
        {addPct > 0 && <span className="wtBarAdd" style={{ width: addPct + '%' }}/>}
        {addPct < 100 && <span className="wtBarDel" style={{ width: (100 - addPct) + '%' }}/>}
      </span>}
      <code className="end">{revision}</code>
    </div>
    {card.sharedChanges && <p className="sharedNote"><Users size={14}/>Another agent was editing at the same time. Some of these changes may be its work.</p>}
    {'omitted' in file && typeof file.omitted === 'string' && <p>{file.omitted}</p>}
    {!file.omitted && <DiffLines key={file.path} rows={diffRows(file.hunks)} source={{ node: id, index, path: file.path, revision }}/>}
  </div>
}
