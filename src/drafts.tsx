import { useRef, useState } from 'react'
import { ArrowUp, Check, ChevronDown, FolderTree, GitCommitHorizontal, GitFork, Paperclip, Plus, Trash2 } from 'lucide-react'
import { contextIds, draftWidth, type AgentName, type Card, type ModelSettings } from './graph.ts'
import { FileChip, Header, Mark } from './cards.tsx'
import { ExcerptChip } from './diff-lines.tsx'
import { workspace } from './store.ts'
import { shortCheckpoint } from './checkpoints.ts'

export const availableAgents: readonly AgentName[] = ['Codex','Claude',...(workspace?.catalog.Local ? ['Local' as const] : [])]

function ModelPicker({ agent, value = {}, change }: {
  agent: string; value?: ModelSettings; change: (settings: ModelSettings) => void
}) {
  const options = workspace.catalog[agent] ?? []
  const current = options.find(m => m.id === value.model)
  const levels = (current ?? options[0])?.efforts ?? []
  return <div className="modelSettings">
    <select aria-label={agent + ' model'} value={value.model ?? ''} onChange={e => {
      const model = e.target.value || undefined
      const selected = options.find(m => m.id === model) ?? options[0]
      change({model, effort: value.effort && selected?.efforts.includes(value.effort) ? value.effort : undefined})
    }}>
      <option value="">Default model</option>
      {value.model && !current && <option disabled value={value.model}>{value.model} (unavailable)</option>}
      {options.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>
    <select aria-label={agent + ' reasoning effort'} value={value.effort ?? ''} disabled={!levels.length}
      onChange={e => change({...value,effort:e.target.value || undefined})}>
      <option value="">Default effort</option>
      {levels.map(level => <option key={level} value={level}>{level[0].toUpperCase()+level.slice(1)}</option>)}
    </select>
  </div>
}

type EditorProps = {
  card: Card; byId: Map<string, Card>; picking: boolean
  activate: () => void; update: (changes: Partial<Card>) => void; toggle: (id: string) => void
  preview: (card: Card) => void; context: () => void; upload: () => void; pick: () => void
  send: () => void; discard: () => void; tree: () => void
  historical?: string; openCheckpoints?: (point: string) => void
  dependencies?: () => void
}

export function Editor({ card, byId, picking, activate, update, toggle, preview, context, upload, tree, pick, send, discard,
  historical, openCheckpoints, dependencies }: EditorProps) {
  const models = card.draft!
  const resize = useRef<{ x: number; width: number; scale: number } | null>(null)
  const summary = models.map(agent => {
    const value = card.settings?.[agent]
    const model = workspace.catalog[agent]?.find(m => m.id === value?.model)
    return [model?.name ?? value?.model ?? agent, value?.effort].filter(Boolean).join(' · ')
  }).join('   /   ')
  const ids = contextIds(card)
  return <div className="composer" onPointerDownCapture={e => {
    if (!e.shiftKey && !e.metaKey && !e.ctrlKey && (e.target as Element).closest('textarea,button,input,select')) activate()
  }}>
    <div className="meta row"><Header card={card}/>
      <span className="runTag" title={card.runNow === false ? 'Runs in an isolated worktree' : 'Agent edits ' + workspace.cwd}>
        {card.runNow === false ? 'Isolated worktree' : 'Edits current checkout'}</span>
      <button className="end" title="Discard draft" onClick={discard}><Trash2/></button>
    </div>
    {historical && card.runNow !== false && <button className="historicalContext" title={historical}
      onClick={() => openCheckpoints?.(historical)}><GitCommitHorizontal size={15}/>Historical context <code>{shortCheckpoint(historical)}</code></button>}
    {card.runNow !== false && ids.some(id => byId.get(id)?.worktree) &&
      <span className="historicalContext">Context includes work from an isolated checkout</span>}
    <textarea id={'draft-' + card.id} aria-label="Prompt" placeholder="Describe a change, review or test…" value={card.text}
      onChange={e => update({ text: e.target.value, title: e.target.value.trim().slice(0, 40) || 'Untitled prompt' })}
      onKeyDown={e => {
        if (card.runNow !== false && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
      }}/>
    {card.runNow === false && <div className="dependencyRow row">
      <button onClick={dependencies} title="Edit dependencies"><GitFork size={15}/>Dependencies · {card.dependencies?.length ?? 0}</button>
      <small>Select this draft and click Run.</small>
    </div>}
    <div className="contextRow row">
      <button data-connect={card.runNow === false ? undefined : ''} title="Choose agent context" onClick={context}>Context · {ids.length}<Plus size={14}/></button>
      <div className="chips row">
        {ids.map(id => card.excerpt?.node === id ? <ExcerptChip key={id} part={card.excerpt} remove={() => toggle(id)}/> :
          <FileChip key={id} card={byId.get(id)!} open={() => preview(byId.get(id)!)} remove={() => toggle(id)}/>)}
        {!ids.length && <small>Prompt only</small>}
      </div>
    </div>
    <div className="controls row">
      <button title="Attach local files" onClick={upload}><Paperclip size={18}/></button>
      <button className="trigger" title="Attach project files" onClick={tree}><FolderTree size={18}/></button>
      <button title="Choose agents" aria-expanded={picking} className="trigger model" onClick={pick}>
        {models.map(m => <Mark key={m} agent={m}/>)}<span>{summary}</span><ChevronDown size={14}/>
      </button>
      <label className="runNow end"><input type="checkbox" checked={card.runNow !== false} disabled={!!card.dependencies?.length}
        title={card.dependencies?.length ? 'Remove prerequisites before running in the current checkout' : undefined}
        onChange={e => update({runNow:e.target.checked,draft:e.target.checked ? models : models.slice(0,1)})}/>Run now</label>
      {card.runNow !== false && <button className="send" title={'Send to ' + models.join(' + ')} disabled={!card.text.trim()} onClick={send}><ArrowUp size={21}/></button>}
    </div>
    <button className="resizeDraft" aria-label="Resize draft width" title="Drag to resize · Double-click to reset"
      onPointerDown={e => {
        if (e.button !== 0) return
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
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') update({width:draftWidth(draftWidth(card.width) + (e.key === 'ArrowLeft' ? -32 : 32))})
      }}/>
    {picking && <div className="popup above livePicker">
      <label>Live agents · Model and reasoning effort</label>
      {availableAgents.map(m => <div key={m} className="row agentChoice">
        <button onClick={() => update({ draft: [m] })}><Mark agent={m}/>{m}</button>
        {models.includes(m) && <ModelPicker agent={m} value={card.settings?.[m]}
          change={settings => update({settings:{...card.settings,[m]:settings}})}/>}
        {card.runNow !== false && <button title={models.includes(m) ? 'Selected ' + m : 'Also ask ' + m} className="multi" disabled={models.length === 1 && models[0] === m}
          onClick={() => update({ draft: models.includes(m) ? models.filter(a => a !== m) : [...models,m] })}>
          {models.includes(m) ? <Check/> : <Plus/>}
        </button>}</div>)}
      <hr/><div className="row"><small>{card.runNow === false ? 'One agent per deferred draft.' : 'Use + to run agents in sequence.'}</small>
        <button className="end multi" onClick={pick}>Done</button></div>
    </div>}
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
    <p>{draft.draft!.join(' + ')} · {draft.runNow === false ? 'Checked nodes and attached text go to the agent in its isolated worktree.' : 'Each provider receives the prompt, checked nodes and attached text. Agents can edit project files.'}</p>
    <input autoFocus aria-label="Find context" placeholder="Find a node or file" value={query} onChange={e => search(e.target.value)}/>
    <div className="choices">
      {options.map(c => <label key={c.id} className="row">
        <input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggle(c.id)}/>
        <span><strong>{draft.excerpt?.node === c.id ? draft.excerpt.path + ' ' + draft.excerpt.label : c.title}</strong><small>{c.agent ?? (c.paths ? 'Project files' : c.files ? 'Files' : c.draft ? 'Draft' : 'You')} · {c.time}
          {draft.parents.includes(c.id) ? ' · Continuation' : ids.includes(c.id) && ' · Context'}{c.files && ' · ' + c.files.map(f => f.name).join(', ')}{c.paths && ' · ' + c.paths.join(', ')}</small></span>
      </label>)}
      {!options.length && <p>No matching nodes or files.</p>}
    </div>
    <div className="row">{ids.length} selected<button className="primary end" onClick={close}>Done</button></div>
  </div>
}
