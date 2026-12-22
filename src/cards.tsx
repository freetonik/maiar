import { lazy, memo, Suspense, useState, type ReactNode } from 'react'
import { Cpu, MessageSquare, Terminal, ChevronLeft, ChevronRight, Expand, FileText, GitBranch, GitCommitHorizontal, Layers, Link2, MoreHorizontal, Paperclip, Pencil, Plus, UserRound, X } from 'lucide-react'
import { siClaude, siOpenai } from 'simple-icons'
import { contextIds, size, type detailLevel, type Card, type Asset, type Point } from './graph.ts'
import { ExcerptChip } from './diff-lines.tsx'
import { Preview, Formatted } from './markdown.tsx'
import { shortCheckpoint } from './checkpoints.ts'

const Transcript = lazy(() => import('./transcript.tsx'))

export function Mark({ agent }: { agent: NonNullable<Card['agent']> }) {
  if (agent === 'Local') return <Cpu size={22} aria-hidden="true"/>
  const logo = agent === 'Claude' ? siClaude : siOpenai
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
    <path d={logo.path} fill={agent === 'Claude' ? '#d97650' : '#1a1b1e'} />
  </svg>
}

function RunTag({ status }: { status?: string }) {
  return status && <span className="runTag" data-status={status}>{status === 'Complete' ? 'Live' : status}</span>
}

function ModelLine({ card }: { card: Card }) {
  const { actualModel, requested, run } = card
  const model = actualModel || (requested?.model ? 'Requested ' + requested.model :
    run === 'Complete' ? 'Model not reported' : 'Default model')
  return <div className="modelLine" title={model}>
    <span>{model}</span>
    {requested?.effort && <span title="Requested reasoning effort">{requested.effort} effort</span>}
  </div>
}

export function Header({ card, displayRun }: { card: Card; displayRun?: string }) {
  return <>{card.agent ? <Mark agent={card.agent}/> : card.kind === 'prompt' ?
    <span className="person"><UserRound size={15}/></span> : <Layers size={19}/>}
    <strong>{card.agent ?? (card.kind === 'prompt' ? 'You' : card.paths ? 'Project files' : 'Local files')}</strong>
    {card.draft ? <span className="draftTag"><Pencil size={12}/> Draft</span> : <time>{card.time}</time>}
    <RunTag status={displayRun ?? card.run}/>
  </>
}

function Files({ files }: { files: Asset[] }) {
  const [index, setIndex] = useState(0)
  const file = files[index]
  return <div className="files">
    {file.type.startsWith('image/') ? <img src={file.url} alt={file.name}/> :
      /^(text\/|application\/(json|pdf))/.test(file.type) ? <iframe title={file.name} sandbox="" src={file.url}/> :
      <FileText size={72}/>}
    <div className="row"><button title="Previous file" disabled={!index} onClick={() => setIndex(index-1)}><ChevronLeft/></button>
      {index+1} / {files.length}<a href={file.url} download={file.name}>{file.name} ↓</a>
      <button title="Next file" disabled={index === files.length - 1} onClick={() => setIndex(index+1)}><ChevronRight/></button></div>
  </div>
}

export function Content({ card, fileIndex, expand, trace }: { card: Card; fileIndex?: number; expand?: (fileIndex?: number) => void; trace?: (index: number) => void }) {
  const { files, text, kind, title } = card
  const patch = card.changes?.length ? card.changes.reduce((counts,f) => ({
    files: counts.files+1, added: counts.added+f.added, removed: counts.removed+f.removed,
  }), {files:0,added:0,removed:0}) : undefined
  if (card.agent || (!expand && kind === 'prompt')) return <>
    {card.run && <ModelLine card={card}/>}
    {!expand ? <Suspense fallback={<p aria-busy>Loading message…</p>}>
      <Transcript card={card} diff={!!patch} fileIndex={fileIndex} trace={trace}/>
    </Suspense> : <><div className="previewTitle"><Formatted text={title.slice(0,200)} preview/></div><Preview text={text}/></>}
    {expand && patch && <button className="openDiff" title={'Browse changes in ' + patch.files + ' files'}
      onClick={() => expand(0)}><span className="diffLabel">Diff · {patch.files} {patch.files === 1 ? 'file' : 'files'}</span>
      <span className="plus">+{patch.added}</span><span className="minus">−{patch.removed}</span></button>}
  </>
  if (card.paths) return <div className="fileGroup">
    {(expand ? card.paths.slice(0,3) : card.paths).map(path => <code key={path} title={path}>{path}</code>)}
    {expand && card.paths.length > 3 && <button onClick={() => expand()}>+{card.paths.length-3} more</button>}
    {!expand && <p>{text}</p>}
  </div>
  if (kind === 'resource') return <>
    <h2>{title} <small>{files!.length}</small></h2>
    {expand ? <button className="stack" onClick={() => expand()} title="Open stack">
      {files!.slice(0,3).map((file, i) => file.type.startsWith('image/') ?
        <img key={i} alt={file.name} src={file.url} draggable={false}/> :
        <span key={i}><FileText/>{file.name}</span>)}</button> :
      <><p>{text}</p><Files files={files!}/></>}
  </>
  return <>
    <Preview text={text}/>
    {expand && card.excerpt ? <ExcerptChip part={card.excerpt}/> : expand && card.refs?.length ? <button className="attachment" onClick={() => expand()}>
      <Paperclip size={15}/>{contextIds(card).length} in context</button> : null}
  </>
}

type TileProps = {
  stop?: () => void
  order: number
  card: Card; selected: boolean; dim: boolean; included: boolean; target: boolean; level: ReturnType<typeof detailLevel>
  inspect: (card: Card) => void; expand: (card: Card, fileIndex?: number) => void
  menu: (card: Card, at: Point) => void; branch?: () => void; context?: () => void; children?: ReactNode
  checkpoint?: string; atCheckout?: boolean; openCheckpoints?: (point: string) => void
  displayRun?: string
}

export const Tile = memo(function Tile({ card, selected, order, dim, included, target, expand, menu, branch, stop, context, level, inspect,
  checkpoint, atCheckout, openCheckpoints, displayRun, children }: TileProps) {
  const compact = level !== 'full'
  const label = (card.agent ?? (card.draft ? 'Draft' : card.kind === 'prompt' ? 'You' : 'File')) + ' · ' + card.title
  const promptIcon = card.draft ? <Pencil/> : <MessageSquare/>
  const icon = card.agent ? <Mark agent={card.agent}/> : card.kind === 'prompt' ? promptIcon : <Paperclip/>
  const { w, h } = size(card)
  return <article data-card={card.id} aria-label={label} title={compact ? label : undefined} style={{ left: card.x, top: card.y, width: w, height: h }}
    className={[card.kind, card.draft ? 'draft' : '', selected ? 'selected' : '', dim ? 'dim' : '', included ? 'included' : '', target ? 'linkTarget' : '',
      checkpoint || card.worktree?.path ? 'hasCheckpoint' : ''].join(' ')}
    onContextMenu={e => { if (!card.draft) { e.preventDefault(); menu(card, { x: e.clientX, y: e.clientY }) } }}
    onDoubleClick={e => { if (!(e.target as Element).closest('button,textarea')) { if (compact) inspect(card); else if (!card.draft) expand(card) } }}>
    {order > 0 && <span className={'selectionOrder' + (order === 1 ? ' first' : '')}>{order}</span>}
    {level === 'miniature' ? icon : compact ? <>
      <div className="row">{icon}
        <RunTag status={displayRun ?? card.run}/>
        {card.draft ? <button className="end" onClick={() => inspect(card)}>Edit draft</button> :
          <button className="end" title="Node actions" onClick={e => menu(card, { x:e.clientX, y:e.clientY })}><MoreHorizontal/></button>}
      </div>
      <strong>{card.title}</strong>
      {card.run && <ModelLine card={card}/>}
    </> : children ?? <>
    <div className="meta row"><Header card={card} displayRun={displayRun}/>
      <button className="end hover" title="Open node" onClick={() => expand(card)}><Expand/></button>
      <button title="Node actions" onClick={e => {
        const r = e.currentTarget.getBoundingClientRect()
        menu(card, { x: r.left, y: r.bottom + 5 })
      }}><MoreHorizontal/></button>
    </div>
    <Content card={card} expand={fileIndex => expand(card, fileIndex)}/>
    {stop && <button className="attachment" onClick={stop}>Stop run</button>}
    {branch && <button className="branch" title="Branch from here" onClick={branch}><Plus size={18}/></button>}
    </>}
    {card.draft && <button className={'contextPort' + (card.runNow === false ? ' dependencyPort' : '')} data-connect
      title={card.runNow === false ? 'Drag to a prerequisite draft or worktree' : 'Drag to a node to add context'} onClick={context}>
      <Link2 size={17}/>
    </button>}
    {checkpoint && !stop && <button className="checkpointBadge" data-current={atCheckout}
      title={(atCheckout ? 'Current checkout' : 'Open checkpoint') + ' · ' + checkpoint}
      onClick={() => openCheckpoints?.(checkpoint)}>
      <GitCommitHorizontal size={15}/><span>{atCheckout ? 'Current checkout' : shortCheckpoint(checkpoint)}</span>
    </button>}
    {card.worktree?.path && <button className="checkpointBadge worktreeBadge" title="Show isolated worktree" onClick={() => expand(card)}>
      <Terminal size={15}/><span>Worktree</span>
    </button>}
  </article>
})

export function FileChip({ card, remove, open }: { card: Card; remove?: () => void; open: () => void }) {
  return <span className="chip" title={card.paths?.join(', ') ?? card.files?.map(f => f.name).join(', ') ?? card.title}><button onClick={open}>{card.kind === 'resource' ? <Paperclip/> : <GitBranch/>}
    <span>{card.title}</span></button>{remove && <button title="Remove context" onClick={remove}><X/></button>}</span>
}
