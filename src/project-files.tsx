import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronRight, FileCode2, Folder, Link2, X } from 'lucide-react'
import { projectFiles } from './store.ts'

type FolderNode = { dirs: Map<string,FolderNode>; files: string[] }

function folder(): FolderNode { return { dirs:new Map(), files:[] } }

function tree(paths: string[], query: string) {
  const root = folder()
  for (const path of paths) {
    if (!path.toLowerCase().includes(query)) continue
    let node = root
    for (const name of path.split('/').slice(0,-1)) {
      if (!node.dirs.has(name)) node.dirs.set(name,folder())
      node = node.dirs.get(name)!
    }
    node.files.push(path)
  }
  return root
}

function Directory({ name, expanded, children }: { name:string; expanded:boolean; children: () => ReactNode }) {
  const [open, toggle] = useState(expanded)
  return <details open={open} onToggle={e => toggle(e.currentTarget.open)}>
    <summary><ChevronRight size={14}/><Folder size={16}/>{name}</summary>
    {open && <div>{children()}</div>}
  </details>
}

export function ProjectFiles({ attached, editing, attach, open, close }: {
  open: (path:string) => void; attached: string[]; editing: boolean; attach: (paths:string[]) => void; close: () => void
}) {
  const [paths, setPaths] = useState<string[]>()
  const [error, fail] = useState('')
  const [query, search] = useState('')
  const [picked, pick] = useState<string[]>([])
  useEffect(() => { projectFiles().then(setPaths).catch(e => fail(String(e))) },[])
  const root = useMemo(() => tree(paths ?? [],query.toLowerCase()),[paths,query])

  function rows(node: FolderNode) {
    return <>
      {[...node.dirs].map(([name,dir]) => <Directory key={name} name={name} expanded={!!query}>{() => rows(dir)}</Directory>)}
      {node.files.map(path => <label key={path} title={path} draggable
        onDragStart={e => e.dataTransfer.setData('application/x-maiar-file',path)}>
        <input type="checkbox" checked={attached.includes(path) || picked.includes(path)} disabled={attached.includes(path)}
          onChange={e => pick(e.target.checked ? [...picked,path] : picked.filter(p => p !== path))}/>
        <button type="button" className="fileOpen" onClick={e => { e.preventDefault(); open(path) }}><FileCode2 size={15}/><span>{path.split("/").at(-1)}</span></button>
      </label>)}
    </>
  }
  return <div className="popup projectTree">
    <div className="row"><strong>Project files</strong><button className="end" title="Close files" onClick={close}><X/></button></div>
    <input type="search" autoFocus aria-label="Find project files" placeholder="Filter by path" value={query} onChange={e => search(e.target.value)}/>
    <div className="treeRows" key={query ? 'results' : 'all'}>
      {error || (!paths ? 'Loading files…' : root.dirs.size || root.files.length ? rows(root) : 'No matching files.')}
    </div>
    <small>Drag a file onto a node or select files together. Only paths go to the agent.</small>
    <button className="primary" disabled={!picked.length} onClick={() => attach(picked)}>
      <Link2/>{editing ? 'Attach to draft' : 'Start a prompt'}{picked.length > 0 && ' · ' + picked.length}
    </button>
  </div>
}
