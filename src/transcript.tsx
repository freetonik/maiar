import { lazy, Suspense, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import messages from './demo/minifeed-messages.json'
import type { Card } from './graph.ts'

type Turn = { prompt: string } & ({ response: string } | { progress: string[] })
const turns: Record<string, Turn> = messages
const Changes = lazy(() => import('./changes.tsx'))

export default function Transcript({ card, turnId, diff, fileIndex, trace }: {
  card: Card; turnId: string; diff: boolean; fileIndex?: number; trace?: (index: number) => void
}) {
  const [mode, setMode] = useState(fileIndex != null ? 'Diff' : 'Formatted')
  const [index, select] = useState(fileIndex ?? 0)
  const turn = turns[turnId]
  const prompt = card.kind === 'prompt'
  const parts = prompt ? [turn.prompt] : 'response' in turn ? [turn.response] : turn.progress
  const incomplete = !prompt && 'progress' in turn

  return <>
    <div className="messageTitle row">
      <h2>{card.title}</h2>
      <div className="messageMode end">
        {['Formatted','Markdown', ...diff ? ['Diff'] : []].map(label =>
          <button key={label} aria-pressed={mode === label} onClick={() => setMode(label)}>{label}</button>)}
      </div>
    </div>
    {incomplete && <div className="incomplete">No final reply. Codex sent these progress updates before the turn stopped.</div>}
    {mode === 'Diff' ? <Suspense fallback={<p aria-busy>Loading diff…</p>}><Changes id={card.id} index={index} select={select} trace={trace}/></Suspense> :
    <div className="messageBody" tabIndex={0} role="region" aria-label={prompt ? 'Original prompt' : incomplete ? 'Progress updates' : 'Full Codex reply'}>
      {parts.map((text, i) => mode === 'Markdown' ? <pre className="rawMessage" key={i}>{text}</pre> :
        <Markdown key={i} remarkPlugins={[remarkGfm]} components={{
          a: ({ href, children }) => href?.startsWith('https://')
            ? <a href={href} target="_blank" rel="noreferrer">{children}</a>
            : <span className="fileRef" title={href}>{children}</span>,
          table: ({ children }) => <div className="messageTable"><table>{children}</table></div>,
        }}>{text}</Markdown>)}
    </div>}
  </>
}
