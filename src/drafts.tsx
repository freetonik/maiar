import { useRef, useState } from 'react'
import { ArrowUp, ChevronDown, FolderTree, GitBranch, Paperclip, Plus, Trash2, X } from 'lucide-react'
import { agentLabel, contextIds, draftWidth, type Card } from './graph.ts'
import { FileChip, Header, Mark } from './cards.tsx'
import { ExcerptChip } from './diff-lines.tsx'
import { workspace } from './store.ts'
import { branchHistory } from './live.ts'
import { ModelPicker, effortName } from './model-picker.tsx'

type EditorProps = {
  card: Card; byId: Map<string, Card>; picking: boolean
  activate: () => void; closer: () => void; update: (changes: Partial<Card>) => void; toggle: (id: string) => void
  preview: (card: Card) => void; context: () => void; upload: () => void; pick: () => void
  send: () => void; discard: () => void; tree: () => void; spot: (id?: string) => void
}

export function Editor({ card, byId, picking, activate, closer, update, toggle, preview, context, upload, tree, pick, send, discard, spot }: EditorProps) {
  const models = card.draft!
  const trigger = useRef<HTMLButtonElement>(null)
  const resize = useRef<{ x: number; width: number; scale: number } | null>(null)
  const summary = models.map(agent => {
    const value = card.settings?.[agent]
    const model = workspace.catalog[agent]?.find(m => m.id === value?.model)
    return [model?.name ?? value?.model ?? agentLabel(agent), value?.effort && effortName(value.effort)].filter(Boolean).join(' · ')
  }).join('   /   ')
  const ids = contextIds(card)
  const parent = card.excerpt || card.omitParent ? undefined : card.parents[0]
  const thread = parent ? branchHistory(card,byId) : []
  // Codex runs commands in both modes. Only Claude needs a choice.
  const modes = [['Explore','Read-only investigation',{explore:true,shell:undefined}],
    ['Edit','Allow changes to the checkout',{explore:false,shell:undefined}],
    ...models.includes('Claude') ? [['Edit + run','Claude can also run commands such as tests. They can write only in this project and have no network',{explore:false,shell:true}] as const] : []] as const
  const mode = card.explore ? 'Explore' : card.shell && models.includes('Claude') ? 'Edit + run' : 'Edit'
  const detached = card.omitParent && card.parents.length === 1 && !ids.includes(card.parents[0]) && byId.has(card.parents[0])
  return <div className="composer" onPointerDownCapture={e => {
    if (!e.shiftKey && !e.metaKey && !e.ctrlKey && (e.target as Element).closest('textarea,button,input,select')) activate()
  }} onClick={e => { if (e.target instanceof HTMLTextAreaElement) closer() }}>
    <div className="meta row"><Header card={card}/>
      <div className="modeSwitch row" aria-label="Agent permissions">
        {modes.map(([name,title,changes]) => <button key={name} aria-pressed={mode === name} title={title}
          onClick={() => update(changes)}>{name}</button>)}
      </div>
      <button className="end" title="Discard draft" onClick={discard}><Trash2/></button>
    </div>
    <textarea id={'draft-' + card.id} aria-label="Prompt" placeholder={card.explore ? 'Ask about the code. The agent can read but not change anything.' : 'Describe a change, a question or a test…'} value={card.text}
      onChange={e => update({ text: e.target.value, title: e.target.value.trim().split('\n')[0].slice(0, 60) || 'Untitled prompt' })}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
      }}/>
    <div className="contextRow row">
      <div className="chips row">
        {ids.map(id => card.excerpt?.node === id ? <ExcerptChip key={id} part={card.excerpt} remove={() => toggle(id)}/> :
          id === parent && thread.length ? <span key={id} className="chip threadChip" title={'The agent sees the ' + thread.length + ' earlier messages on this branch'}
            onPointerEnter={() => spot(id)} onPointerLeave={() => spot()}>
            <button onClick={() => preview(byId.get(id)!)}><GitBranch/><span>Thread · {thread.length} {thread.length === 1 ? 'message' : 'messages'}</span></button>
            <button title="Start fresh, without the earlier messages" onClick={() => { spot(); toggle(id) }}><X/></button></span> :
          <FileChip key={id} card={byId.get(id)!} open={() => preview(byId.get(id)!)} remove={() => toggle(id)} spot={spot}/>)}
        {detached && <button className="addThread" title="Include the earlier messages on this branch" onClick={() => toggle(card.parents[0])}><Plus size={13}/>Thread</button>}
      </div>
      <button className="addContext" data-connect title="Click to choose context, or drag to a node" onClick={context}><Plus size={13}/>Context</button>
    </div>
    <div className="controls row">
      <button title="Attach local files" onClick={upload}><Paperclip size={18}/></button>
      <button className="trigger" title="Attach project files" onClick={tree}><FolderTree size={18}/></button>
      <button ref={trigger} title="Choose agents" aria-haspopup="dialog" aria-expanded={picking} className="trigger model" onClick={pick}>
        {models.map(m => <Mark key={m} agent={m}/>)}<span>{summary}</span><ChevronDown size={14}/>
      </button>
      <button className="send end" title={'Send to ' + models.map(agentLabel).join(' + ')} disabled={!card.text.trim()} onClick={send}><ArrowUp size={21}/></button>
    </div>
    <button className="resizeDraft" aria-label="Resize draft width" title="Drag to resize · Double-click to reset"
      onPointerDown={e => {
        if (e.button !== 0 || e.currentTarget.closest('.hand')) return
        const node = e.currentTarget.closest('article')!
        resize.current = { x:e.clientX, width:node.offsetWidth, scale:node.getBoundingClientRect().width/node.offsetWidth }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        const start = resize.current
        if (start && e.currentTarget.hasPointerCapture(e.pointerId)) {
          update({width:draftWidth(Math.round(start.width + (e.clientX-start.x)/start.scale))})
        }
      }}
      onDoubleClick={() => update({width:undefined})}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        e.stopPropagation()
        update({width:draftWidth(draftWidth(card.width) + (e.key === 'ArrowLeft' ? -32 : 32))})
      }}/>
    {picking && <ModelPicker card={card} trigger={trigger} update={update} close={pick}/>}
  </div>
}

export function ContextPicker({ draft, cards, toggle, close }: {
  draft: Card; cards: Card[]; toggle: (id: string) => void; close: () => void
}) {
  const [query, search] = useState('')
  const ids = contextIds(draft)
  const options = cards.filter(c => c.id !== draft.id && [c.title, c.agent, c.text, ...c.paths ?? [], ...c.files?.map(f => f.name) ?? []]
    .join(' ').toLowerCase().includes(query.toLowerCase()))
  options.sort((a,b) => Number(ids.includes(b.id)) - Number(ids.includes(a.id)))
  return <div className="contextPicker">
    <h2>Agent context</h2>
    <p>{draft.draft!.map(agentLabel).join(' + ')} · Each provider receives checked inputs. A continuation includes earlier branch history. Uncheck the parent to start fresh.</p>
    <input autoFocus aria-label="Find context" placeholder="Find a node or file" value={query} onChange={e => search(e.target.value)}/>
    <div className="choices">
      {options.map(c => <label key={c.id} className="row">
        <input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggle(c.id)}/>
        <span><strong>{draft.excerpt?.node === c.id ? draft.excerpt.path + ' ' + draft.excerpt.label : c.title}</strong><small>{c.agent ? agentLabel(c.agent) : (c.paths ? 'Project files' : c.files ? 'Files' : c.terminal ? 'Terminal' : c.draft ? 'Draft' : 'You')} · {c.time}
          {draft.parents.includes(c.id) ? ' · Continuation' : ids.includes(c.id) && ' · Context'}{c.files && ' · ' + c.files.map(f => f.name).join(', ')}{c.paths && ' · ' + c.paths.join(', ')}</small></span>
      </label>)}
      {!options.length && <p>No matching nodes or files.</p>}
    </div>
    <div className="row">{ids.length} selected<button className="primary end" onClick={close}>Done</button></div>
  </div>
}
