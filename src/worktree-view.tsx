import { useMemo, useState } from 'react'
import { Decoration, Diff, Hunk, getChangeKey } from 'react-diff-view'
import 'react-diff-view/style/index.css'
import { parseWorkingTree, worktreeSelection } from './worktree.ts'
import type { Card } from './graph.ts'

type Choose = (range: NonNullable<Card['snippet']>, text: string, ask: boolean) => void

export default function Worktree({text,choose}: {text:string; choose:Choose}) {
  const files = useMemo(() => parseWorkingTree(text),[text])
  const [index,show] = useState(0)
  if (!files.length) return <p>No changes from HEAD.</p>
  const total = files.reduce((n,f) => ({added:n.added+f.added,removed:n.removed+f.removed}),{added:0,removed:0})
  return <>
    <div className="patchStats row">{files.length} changed {files.length === 1 ? 'file' : 'files'}
      <span className="plus">+{total.added}</span><span className="minus">−{total.removed}</span>
    </div>
    <div className="patchLayout">
      <nav aria-label="Changed files">{files.map(({path,file,added,removed},i) =>
        <button key={path} aria-current={index === i} title={path} onClick={() => show(i)}>
          <b className={file.type}>{file.type[0].toUpperCase()}</b>
          <span dir="rtl"><bdi>{path}</bdi></span>
          {added > 0 && <small className="plus">+{added}</small>}
          {removed > 0 && <small className="minus">−{removed}</small>}
        </button>)}</nav>
      <Patch key={index} diff={files[index]} choose={choose}/>
    </div>
  </>
}

function Patch({diff,choose}: {diff: ReturnType<typeof parseWorkingTree>[number]; choose: Choose}) {
  const {file,path} = diff
  const [range,pick] = useState<[string,string]>()
  const selection = range && worktreeSelection(diff,...range)
  function readSelection() {
    const s = window.getSelection()
    if (!s || s.isCollapsed) return
    const cell = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-change-key]')?.dataset.changeKey
    const a = cell(s.anchorNode), b = cell(s.focusNode)
    if (a && b) pick([a,b])
  }
  return <section>
    <div className="patchPath">{file.type === 'rename' && file.oldPath+' → '}{path}</div>
    <div className="patchScroll" onMouseUp={readSelection} onKeyUp={readSelection}>
      {file.hunks.length ? <Diff viewType="unified" diffType={file.type} hunks={file.hunks} selectedChanges={selection?.keys}
        renderGutter={({renderDefault,change}) => {
          const number = renderDefault()
          if (!number) return null
          return <button title="Select line · Shift-click to extend" onClick={e => {
            window.getSelection()?.removeAllRanges()
            const key = getChangeKey(change)
            pick([e.shiftKey && range ? range[0] : key,key])
          }}>{number}</button>
        }}>
        {hunks => hunks.flatMap((h,i) => [<Decoration key={'header'+i}>{h.content}</Decoration>,<Hunk key={i} hunk={h}/>])}
      </Diff> : <p>{file.isBinary ? 'Binary file' : 'No text changes'}</p>}
    </div>
    <div className="row sourceActions">
      <small>{selection?.range.diffLabel ?? 'Select text or Shift-click line numbers'}</small>
      <button className="secondary end" disabled={!selection} onClick={() => selection && choose(selection.range,selection.text,false)}>Pin snippet</button>
      <button className="primary" disabled={!selection} onClick={() => selection && choose(selection.range,selection.text,true)}>Ask about lines</button>
    </div>
  </section>
}
