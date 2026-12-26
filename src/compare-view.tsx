import { useContext, useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { DiffContext, DiffLines } from './diff-lines.tsx'
import { diffRows } from './diff-context.ts'
import { compareFiles, versions } from './compare-files.ts'
import { getText } from './store.ts'
import type { History } from './file-history.ts'

export default function CompareView({ file, pair }: { file: History; pair: [string, string] }) {
  const { highlight } = useContext(DiffContext)!
  const choices = useMemo(() => versions(file), [file])
  const [[a,b], set] = useState<[number,number]>(() => {
    const resolve = (id: string) => choices.findIndex(v => v.id === id)
    return [resolve(pair[0]), resolve(pair[1])]
  })
  const first = choices[a]?.textId, second = choices[b]?.textId
  const [loaded, setLoaded] = useState<{ key: string; texts?: [string, string] }>({ key:'' })
  const key = JSON.stringify([first, second])
  useEffect(() => {
    let active = true
    if (first === undefined || second === undefined) {
      setLoaded({ key })
      return () => { active = false }
    }
    Promise.all([getText(first), getText(second)]).then(([left, right]) => {
      if (active) setLoaded({ key, texts:left !== undefined && right !== undefined ? [left, right] : undefined })
    }).catch(() => { if (active) setLoaded({ key }) })
    return () => { active = false }
  }, [first, second, key])
  if (!choices[a] || !choices[b]) return <div className="read"><section data-card={highlight?.node}>
    <h2>{file.path}</h2>
    <p>{pair.some(id => file.steps.some(step => step.id === id && step.omitted)) ? 'This version has no text to compare.' : 'A version in this comparison is no longer available.'}</p>
    {highlight && <div className="excerptPreview"><small>{highlight.revision}</small>
      <pre className="source">{highlight.text}</pre></div>}
  </section></div>
  const changes = loaded.key === key && loaded.texts ? compareFiles(choices[a], choices[b], ...loaded.texts) : null
  const anchor = changes?.anchor ?? choices[b].step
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
        {changes && <><span className="plus">+{changes.added}</span><span className="minus">−{changes.removed}</span></>}
      </div>
      {loaded.key !== key ? <p>Loading versions…</p> : !changes ? <p>Text for this version is unavailable.</p> : changes.hunks ? <DiffLines key={a + '-' + b} rows={diffRows(changes.hunks)} source={{
        node: anchor.id, index: anchor.index, path: changes.path, pair: [choices[a].id,choices[b].id],
        revision: choices[a].name + ' → ' + choices[b].name,
      }}/> : <p>These versions have identical contents.</p>}
    </div>
  </section></div>
}
