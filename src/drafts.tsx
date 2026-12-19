import { useState } from 'react'
import { ArrowUp, Check, ChevronDown, GitFork, Paperclip, Plus, Trash2 } from 'lucide-react'
import { agents, contextIds, topics, type Card } from './graph.ts'
import { FileChip, Header, Mark } from './cards.tsx'
import { ExcerptChip } from './diff-lines.tsx'

type EditorProps = {
  card: Card; byId: Map<string, Card>; picking: boolean
  activate: () => void; update: (changes: Partial<Card>) => void; toggle: (id: string) => void
  preview: (card: Card) => void; context: () => void; upload: () => void; pick: () => void
  send: () => void; discard: () => void
}

export function Editor({ card, byId, picking, activate, update, toggle, preview, context, upload, pick, send, discard }: EditorProps) {
  const models = card.draft!
  const ids = contextIds(card)
  const count = topics(card, byId).length
  return <div className="composer" onPointerDownCapture={activate} onFocus={activate}>
    <div className="meta row"><Header card={card}/>
      {count > 1 && <button className="splitMode" aria-pressed={!card.combine}
        title={card.combine ? 'Split into independent results per agent' : 'Combine into one result per agent'}
        onClick={() => update({ combine: !card.combine })}>
        <GitFork/>{card.combine ? '1 result' : count + ' results'}{models.length > 1 && ' each'}
      </button>}
      <button className="end" title="Discard draft" onClick={discard}><Trash2/></button>
    </div>
    <textarea id={'draft-' + card.id} aria-label="Prompt" placeholder="Describe a change, review or test…" value={card.text}
      onChange={e => update({ text: e.target.value, title: e.target.value.trim().slice(0, 40) || 'Untitled prompt' })}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
      }}/>
    <div className="contextRow row">
      <button data-connect title="Choose agent context" onClick={context}>Context · {ids.length}<Plus size={14}/></button>
      <div className="chips row">
        {ids.map(id => card.excerpt?.node === id ? <ExcerptChip key={id} part={card.excerpt} remove={() => toggle(id)}/> :
          <FileChip key={id} card={byId.get(id)!} open={() => preview(byId.get(id)!)} remove={() => toggle(id)}/>)}
        {!ids.length && <small>Prompt only</small>}
      </div>
    </div>
    <div className="controls row">
      <button title="Attach local files" onClick={upload}><Paperclip size={18}/></button>
      <button title="Choose agents" className="trigger model" onClick={pick}>
        {models.map(m => <Mark key={m} agent={m}/>)}{models.length > 1 ? models.length + ' agents' : models[0]}<ChevronDown size={14}/>
      </button>
      <button className="send end" title="Send prompt" disabled={!card.text.trim()} onClick={send}><ArrowUp size={21}/></button>
    </div>
    {picking && <div className="popup above">
      <label>Simulated agents</label>
      {agents.map(m => <div key={m} className="row">
        <button onClick={() => { update({ draft: [m] }); pick() }}><Mark agent={m}/>{m}</button>
        <button title={models.includes(m) ? 'Selected ' + m : 'Also ask ' + m} className="multi" disabled={models.length === 1 && models[0] === m}
          onClick={() => update({ draft: models.includes(m) ? models.filter(a => a !== m) : [...models,m] })}>
          {models.includes(m) ? <Check/> : <Plus/>}
        </button></div>)}
      <hr/><small>Use + to run agents together.</small>
    </div>}
  </div>
}

export function ContextPicker({ draft, cards, toggle, close }: {
  draft: Card; cards: Card[]; toggle: (id: string) => void; close: () => void
}) {
  const [query, search] = useState('')
  const ids = contextIds(draft)
  const options = cards.filter(c => c.id !== draft.id && [c.title, c.agent, c.text, ...c.files?.map(f => f.name) ?? []]
    .join(' ').toLowerCase().includes(query.toLowerCase()))
  options.sort((a,b) => Number(ids.includes(b.id)) - Number(ids.includes(a.id)))
  return <div className="contextPicker">
    <h2>Agent context</h2>
    <p>{draft.draft!.join(' + ')} · Simulated. Only the prompt and checked items are included. Local files contribute names only.</p>
    <input autoFocus aria-label="Find context" placeholder="Find a node or file" value={query} onChange={e => search(e.target.value)}/>
    <div className="choices">
      {options.map(c => <label key={c.id} className="row">
        <input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggle(c.id)}/>
        <span><strong>{draft.excerpt?.node === c.id ? draft.excerpt.path + ' ' + draft.excerpt.label : c.title}</strong><small>{c.agent ?? (c.files ? 'Files' : c.draft ? 'Draft' : 'You')} · {c.time}
          {draft.parents.includes(c.id) ? ' · Continuation' : ids.includes(c.id) && ' · Context'}{c.files && ' · ' + c.files.map(f => f.name).join(', ')}</small></span>
      </label>)}
      {!options.length && <p>No matching nodes or files.</p>}
    </div>
    <div className="row">{ids.length} selected<button className="primary end" onClick={close}>Done</button></div>
  </div>
}
