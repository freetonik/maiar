import { useContext, useMemo, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { DiffContext, DiffLines } from './diff-lines.tsx'
import { diffRows } from './diff-context.ts'
import { compareFiles, versions } from './compare-files.ts'
import type { History } from './file-history.ts'

export default function CompareView({ file, pair }: { file: History; pair: [number, number] | [string, string] }) {
  const { highlight } = useContext(DiffContext)!
  const choices = useMemo(() => versions(file), [file])
  const [[a,b], set] = useState<[number,number]>(() => {
    const resolve = (id: number | string) => typeof id === 'number' ? id : choices.findIndex(v => v.id === id)
    return [resolve(pair[0]), resolve(pair[1])]
  })
  if (!choices[a] || !choices[b]) return <div className="read"><section data-card={highlight?.node}>
    <h2>{file.path}</h2>
    <p>A version in this comparison is no longer available.</p>
    {highlight && <div className="excerptPreview"><small>{highlight.revision}</small>
      <pre className="source">{highlight.text}</pre></div>}
  </section></div>
  const changes = compareFiles(choices[a], choices[b])
  const { anchor } = changes
  return <div className="read"><section className="fileComparison" data-card={anchor.id}>
    <h2>Compare versions</h2>
    <div className="messageBody diffView">
      <div className="row diffNav">
        {[a,b].map((current,i) => <select key={i} aria-label={i ? 'To version' : 'From version'} value={current}
          onChange={e => set(i ? [a, Number(e.target.value)] : [Number(e.target.value), b])}>
          {choices.map((v,j) => <option key={j} value={j}>{v.name}</option>)}
        </select>)}
        <button title="Swap versions" onClick={() => set([b,a])}><ArrowLeftRight size={16}/></button>
      </div>
      <div className="row diffInfo">
        <code>{choices[a].path === choices[b].path ? choices[b].path : choices[a].path + ' → ' + choices[b].path}</code>
        <span className="plus">+{changes.added}</span><span className="minus">−{changes.removed}</span>
      </div>
      {changes.hunks ? <DiffLines key={a + '-' + b} rows={diffRows(changes.hunks)} source={{
        node: anchor.id, index: anchor.index, path: changes.path, pair: [choices[a].id,choices[b].id],
        revision: choices[a].name + ' → ' + choices[b].name,
      }}/> : <p>These versions have identical contents.</p>}
    </div>
  </section></div>
}
