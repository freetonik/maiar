import { lazy, Suspense, useState } from 'react'
import { Formatted } from './markdown.tsx'
import type { Card } from './graph.ts'

const Changes = lazy(() => import('./changes.tsx'))

export default function Transcript({ card, diff, fileIndex, trace }: {
  card: Card; diff: boolean; fileIndex?: number; trace?: (index: number) => void
}) {
  const [mode, setMode] = useState(fileIndex != null ? 'Diff' : 'Formatted')
  const [index, select] = useState(fileIndex ?? 0)

  return <>
    <div className="messageTitle row">
      <div className="previewTitle"><Formatted text={card.title.split('\n')[0]} preview/></div>
      <div className="messageMode end">
        {['Formatted','Markdown', ...diff ? ['Diff'] : []].map(label =>
          <button key={label} aria-pressed={mode === label} onClick={() => setMode(label)}>{label}</button>)}
      </div>
    </div>
    {mode === 'Diff' ? <Suspense fallback={<p aria-busy>Loading diff…</p>}><Changes card={card} index={index} select={select} trace={trace}/></Suspense> :
    <div className="messageBody" tabIndex={0} role="region" aria-label={card.kind === 'prompt' ? 'Original prompt' : 'Full ' + card.agent + ' reply'}>
      {mode === 'Markdown' ? <pre className="rawMessage">{card.text}</pre> : <Formatted text={card.text}/>}
    </div>}
  </>
}
