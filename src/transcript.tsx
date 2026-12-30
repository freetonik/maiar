import { useState } from 'react'
import { Formatted } from './markdown.tsx'
import Changes from './changes.tsx'
import { snippetCode } from './cards.tsx'
import { Snippet } from './code.tsx'
import type { Card } from './graph.ts'

export default function Transcript({ card, diff, fileIndex, trace }: {
  card: Card; diff: boolean; fileIndex?: number; trace?: (index: number) => void
}) {
  const [mode, setMode] = useState(fileIndex != null ? 'Changes' : 'Formatted')
  const [index, select] = useState(fileIndex ?? 0)

  return <>
    <div className="messageTitle row">
      <div className="previewTitle" title={card.title}><Formatted text={card.title.split('\n')[0]} preview/></div>
      {!card.snippet && <div className="messageMode end">
        {['Formatted','Markdown', ...diff ? ['Changes'] : []].map(label =>
          <button key={label} aria-pressed={mode === label} onClick={() => setMode(label)}>{label}</button>)}
      </div>}
    </div>
    {card.snippet ? <div className="messageBody snippetBody"><Snippet path={card.snippet.path} start={card.snippet.start} code={snippetCode(card.text)} diff={!!card.snippet.diffLabel}/></div>
    : mode === 'Changes' ? <Changes card={card} index={index} select={select} trace={trace}/> :
    <div className="messageBody" tabIndex={0} role="region" aria-label={card.kind === 'prompt' ? 'Original prompt' : 'Full reply'}>
      {mode === 'Markdown' ? <pre className="rawMessage">{card.text}</pre> : <div className="prose"><Formatted text={card.text}/></div>}
    </div>}
  </>
}
