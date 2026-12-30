import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Check, Plus, Search, Star, X } from 'lucide-react'
import { Mark } from './cards.tsx'
import { agentLabel, type AgentName, type Card } from './graph.ts'
import { workspace } from './store.ts'

const availableAgents: readonly AgentName[] = ['Codex','Claude',
  ...(workspace?.catalog.Antigravity ? ['Antigravity' as const] : []),
  ...(workspace?.catalog.Local ? ['Local' as const] : [])]

export function effortName(level: string) {
  return level === 'xhigh' ? 'Extra high' : level[0].toUpperCase()+level.slice(1)
}

const choices = availableAgents.flatMap(agent => {
  const models = workspace?.catalog[agent] ?? []
  return (agent === 'Local' ? models : [{id:'',name:agent+' default',efforts:models[0]?.efforts ?? []},...models])
    .map(model => ({...model,agent,key:agent+':'+model.id}))
})
type Choice = typeof choices[number]
const favoritesKey = 'maiar-favorite-models'
function loadFavorites(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch { return [] }
}

export function ModelPicker({card,trigger,update,close}: {
  card: Card; trigger: RefObject<HTMLButtonElement | null>; update: (changes: Partial<Card>) => void; close: () => void
}) {
  const agents = card.draft!
  const [filter,browse] = useState<AgentName | 'Favorites'>(agents[0])
  const [favorites,saveFavorites] = useState(loadFavorites)
  const [query,search] = useState('')
  const [cursor,highlight] = useState<string>()
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const term = query.trim().toLowerCase()
  const rows = choices.filter(m => term ? (agentLabel(m.agent)+' '+m.name+' '+m.id).toLowerCase().includes(term)
    : filter === 'Favorites' ? favorites.includes(m.key) : filter === m.agent)
  const selected = (m: Choice) => agents.includes(m.agent) && (card.settings?.[m.agent]?.model ?? '') === m.id
  const active = rows.find(m => m.key === cursor) ?? rows.find(selected) ?? rows[0]
  const index = rows.indexOf(active)
  const value = active && card.settings?.[active.agent]?.effort
  const effort = active?.efforts.includes(value ?? '') ? value : undefined

  useLayoutEffect(() => {
    const el = panel.current!
    function position() {
      const rect = trigger.current!.getBoundingClientRect()
      const left = Math.max(8,Math.min(rect.left-54,innerWidth-el.offsetWidth-8))
      const above = rect.top-el.offsetHeight-8
      const below = rect.bottom+30
      const preferred = above >= 8 || rect.top > innerHeight-rect.bottom ? above : below
      const top = Math.max(8,Math.min(preferred,innerHeight-el.offsetHeight-8))
      Object.assign(el.style,{left:left+'px',top:top+'px'})
    }
    position()
    window.addEventListener('resize',position)
    return () => window.removeEventListener('resize',position)
  },[trigger])
  useLayoutEffect(() => {
    panel.current?.querySelector('.modelRow.current')?.scrollIntoView({block:'nearest'})
  },[index,filter,term])

  function choose(m: Choice, add = false, level = card.settings?.[m.agent]?.effort) {
    const draft = agents.includes(m.agent) ? agents : add ? [...agents,m.agent] : [m.agent]
    const settings = {model:m.id || undefined,effort:level && m.efforts.includes(level) ? level : undefined}
    update({draft,settings:{...card.settings,[m.agent]:settings}})
    highlight(m.key)
  }
  function star(key: string) {
    const next = favorites.includes(key) ? favorites.filter(k => k !== key) : [...favorites,key]
    saveFavorites(next)
    try { localStorage.setItem(favoritesKey,JSON.stringify(next)) } catch { /* Keep in memory. */ }
  }
  function finish() {
    close()
    document.getElementById('draft-'+card.id)?.focus()
  }

  return createPortal(<div ref={panel} className="modelPicker" role="dialog" aria-label="Choose model and reasoning"
    onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
    onKeyDown={e => {
      e.stopPropagation()
      if (e.key === 'Escape') { e.preventDefault(); finish() }
      if (e.target !== input.current || !active || e.nativeEvent.isComposing) return
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        highlight(rows[(index+(e.key === 'ArrowUp' ? -1 : 1)+rows.length)%rows.length].key)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        choose(active,e.shiftKey)
        finish()
      }
    }}>
    <div className="providerRail">
      {(['Favorites',...availableAgents] as const).map(agent => <button key={agent} title={agentLabel(agent)} aria-label={agentLabel(agent)}
        aria-pressed={!term && filter === agent} onClick={() => {
          browse(agent); search(''); highlight(undefined); input.current?.focus()
        }}>{agent === 'Favorites' ? <Star size={19} fill="currentColor"/> : <Mark agent={agent}/>}</button>)}
    </div>
    <div className="modelList">
      <div className="modelSearch row"><Search size={17}/>
        <input ref={input} autoFocus aria-label="Search models" placeholder="Search models…" value={query}
          onChange={e => {search(e.target.value); highlight(undefined)}}/>
        {query && <button title="Clear search" onClick={() => {search(''); highlight(undefined); input.current?.focus()}}><X size={15}/></button>}
      </div>
      <div className="modelRows">
        {rows.map(m => <div key={m.key} className={'modelRow row'+(active === m ? ' current' : '')}>
          <button className="chooseModel" aria-pressed={selected(m)} title={agentLabel(m.agent)+' · '+m.name}
            onClick={() => choose(m)}><Mark agent={m.agent}/><span>{m.name}</span>{selected(m) && <Check size={15}/>}</button>
          {!agents.includes(m.agent) && <button className="optionAction" title={'Also ask '+agentLabel(m.agent)} onClick={() => choose(m,true)}><Plus size={16}/></button>}
          <button className="optionAction" title={(favorites.includes(m.key) ? 'Unstar ' : 'Star ')+m.name}
            aria-pressed={favorites.includes(m.key)} onClick={() => star(m.key)}><Star size={15} fill={favorites.includes(m.key) ? 'currentColor' : 'none'}/></button>
        </div>)}
        {!active && <p>{filter === 'Local' && !term ? 'Check pi --list-models and restart Maiar.' : term ? 'No matching models.' : 'Star a model to keep it here.'}</p>}
      </div>
    </div>
    <div className="reasoningList">
      <div className="row" title={active?.name}>Reasoning</div>
      {active && (active.efforts.length ? ['',...active.efforts].map(level =>
        <button key={level} aria-pressed={(effort ?? '') === level} onClick={() => choose(active,false,level)}>
          {level ? effortName(level) : 'Default'}{(effort ?? '') === level && <Check size={15}/>}
        </button>) : <p>Managed by the model</p>)}
    </div>
    <div className="pickerFooter row">
      {agents.map(agent => <button key={agent} disabled={agents.length === 1} title={agents.length > 1 ? 'Remove '+agentLabel(agent) : agentLabel(agent)}
        onClick={() => update({draft:agents.filter(a => a !== agent)})}><Mark agent={agent}/>{agentLabel(agent)}{agents.length > 1 && <X size={13}/>}</button>)}
      <span className="end keyHints">↑ ↓ Browse · ↵ Select</span>
      <button className="done" onClick={finish}>Done</button>
    </div>
  </div>,document.body)
}
