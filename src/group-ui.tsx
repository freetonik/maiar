import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Layers, Pencil, Ungroup } from 'lucide-react'
import type { Group } from './graph.ts'
import type { GroupFrame } from './groups.ts'

export function GroupForm({ group, count, save, ungroup }: {
  group: Group | null; count: number; save: (name:string) => void; ungroup: () => void
}) {
  const [name, setName] = useState(group?.name ?? '')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { field.current?.focus(); field.current?.select() },[])
  return <form onSubmit={e => { e.preventDefault(); if (name.trim()) save(name.trim()) }}>
    <h2>{group ? 'Edit group' : 'Group ' + count + ' nodes'}</h2>
    <input ref={field} aria-label="Group name" placeholder="Group name" value={name}
      onChange={e => setName(e.target.value)} maxLength={70} required/>
    <div className="row">
      {group && <button type="button" className="secondary" onClick={ungroup} title="Keep all nodes and connections">
        <Ungroup size={16}/>Ungroup</button>}
      <button className="primary end" disabled={!name.trim()}>{group ? 'Save name' : 'Group and collapse'}</button>
    </div>
  </form>
}

export function NodeGroup({ frame, selected, receiving, dim, toggle, edit }: {
  frame: GroupFrame; selected: boolean; receiving: boolean; dim: boolean; toggle: () => void; edit: () => void
}) {
  const { group, rect, members } = frame
  const { x,y,w,h } = rect
  const folded = group.collapsed
  const action = folded ? 'Expand group' : 'Collapse group'
  return <div className={'nodeGroup ' + (folded ? 'folded' : 'expanded') + (selected ? ' selected' : '') + (receiving ? ' receiving' : '') + (dim ? ' dim' : '') + (members[0]?.drawn ? ' drawn' : '')}
    style={{ left:x, top:y, width:w, height:h }}>
    <div className="groupHead row" data-group={group.id} title={group.name}
      onDoubleClick={e => { if (!(e.target as Element).closest('button')) toggle() }}>
      <Layers size={18}/><strong>{group.name}</strong><span>{members.length} {members.length === 1 ? 'node' : 'nodes'}</span>
      <button title="Edit group" onClick={edit}><Pencil size={15}/></button>
      <button title={action} aria-label={action} aria-expanded={!folded} onClick={toggle}>
        {folded ? <ChevronRight size={18}/> : <ChevronDown size={18}/>}
      </button>
    </div>
  </div>
}
