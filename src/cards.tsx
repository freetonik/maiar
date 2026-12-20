import { lazy, memo, Suspense, useState, type ReactNode } from 'react'
import { CodeXml, MessageSquare, Terminal, ChevronLeft, ChevronRight, Expand, FileText, GitBranch, Layers, Link2, MoreHorizontal, Paperclip, Pencil, Plus, UserRound, X } from 'lucide-react'
import { Outcome, SourceFiles, Patch, Results, type Tab } from './code.tsx'
import { siClaude, siGooglegemini, siOpenai } from 'simple-icons'
import { contextIds, size, type detailLevel, type Card, type Asset, type Point } from './graph.ts'
import { sourceTurns } from './demo/minifeed.ts'
import { ExcerptChip } from './diff-lines.tsx'
import { Preview, Formatted } from './markdown.tsx'
import { workspace } from './store.ts'
import stats from './demo/minifeed-stats.json'

const Transcript = lazy(() => import('./transcript.tsx'))
const changes: Record<string, { files: number; added: number; removed: number }> = stats

export function Mark({ agent }: { agent: NonNullable<Card['agent']> }) {
  const logo = { Claude: siClaude, Gemini: siGooglegemini, 'GPT-5': siOpenai, Codex: siOpenai }[agent]
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
    {agent === 'Gemini' && <linearGradient id="spark" x1="0%" y1="100%" x2="85%" y2="0%">
      <stop stopColor="#ea777c"/><stop offset=".48" stopColor="#7761ed"/><stop offset="1" stopColor="#26b0ff"/>
    </linearGradient>}
    <path d={logo.path} fill={agent === 'Claude' ? '#d97650' : agent === 'Gemini' ? 'url(#spark)' : '#1a1b1e'} />
  </svg>
}

function RunTag({ status }: { status: Card['run'] }) {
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

export function Header({ card }: { card: Card }) {
  return <>{card.agent ? <Mark agent={card.agent}/> : card.kind === 'prompt' ?
    <span className="person"><UserRound size={15}/></span> : <Layers size={19}/>}
    <strong>{card.agent ?? (card.kind === 'prompt' ? 'You' : card.paths ? 'Project files' : 'Local files')}</strong>
    {card.draft ? <span className="draftTag"><Pencil size={12}/> Draft</span> : <time>{card.time}</time>}
    <RunTag status={card.run}/>
    {card.result && <span className="resultTag" title={card.title}>Sim · {card.result.index + 1}/{card.result.count}
      {card.kind !== 'note' && ' · ' + card.title}</span>}</>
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

export function Content({ card, initial, expand, trace }: { card: Card; initial?: Tab; expand?: (tab?: Tab) => void; trace?: (index: number) => void }) {
  const [full, setFull] = useState(false)
  const { files, text, kind, title } = card
  const turnId = expand ? undefined : sourceTurns.get(card.id)
  const patch = card.changes?.length ? card.changes.reduce((counts,f) => ({
    files: counts.files+1, added: counts.added+f.added, removed: counts.removed+f.removed,
  }), {files:0,added:0,removed:0}) : changes[card.id]
  if (turnId || card.agent === 'Codex' || card.run || (workspace && !expand && kind === 'prompt')) return <>
    {card.run && <ModelLine card={card}/>}
    {!expand ? <Suspense fallback={<p aria-busy>Loading message…</p>}>
      <Transcript card={card} turnId={turnId} diff={!!patch} fileIndex={initial?.mode === 'Diff' ? initial.index : undefined} trace={trace}/>
    </Suspense> : <><div className="previewTitle"><Formatted text={title.slice(0,200)} preview/></div><Preview text={text}/></>}
    {card.pr && <a className="pullRequest" href={'https://github.com/freetonik/minifeed/pull/' + card.pr}
      target="_blank" rel="noreferrer" onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
      <GitBranch size={14}/>PR #{card.pr} ↗</a>}
    {expand && patch && <button className="openDiff" title={'Browse changes in ' + patch.files + ' files'}
      onClick={() => expand({mode:'Diff', index:0})}>Diff · {patch.files} {patch.files === 1 ? 'file' : 'files'}
      <span className="plus">+{patch.added}</span><span className="minus">−{patch.removed}</span></button>}
  </>
  if (card.result && kind === 'note') return <>
    <h2>{title}</h2>{expand ? <Preview text={text}/> : <p>{text}</p>}
    {!expand && <><h3>Prompt · simulated result</h3><p>{card.result.task}</p></>}
  </>
  const plan = title === 'Implementation plan' && kind === 'note'
  if (expand && plan) return <>
    <h2>{title}</h2>
    <div className="steps">{['Share pending calls', 'Add opt-in flag', 'Cover retries'].map((step,index) =>
      <button key={step} onClick={() => expand({mode: 'Code', index})}>
        <span className="ts">TS</span><code>{['users.ts','types.ts','users.test.ts'][index]}</code>{step}
      </button>)}</div>
  </>
  if (kind === 'patch') return <Patch card={card} initial={initial} expand={expand} trace={trace}/>
  if (kind === 'tests') return <Results card={card} expanded={!expand}/>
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
    {kind === 'note' && <h2>{title}</h2>}
    {expand ? <Preview text={text}/> : <p>{full ? text.split(/(?<=\.) /)[0] : text}</p>}
    {(card.id === 'start' || kind === 'note') && (expand
      ? <div className="attached row">{['users.ts','types.ts'].map((name,index) =>
        <button key={name} className="attachment" onClick={() => expand({mode:'Code', index})}>
          <span className="ts">TS</span>{name}
        </button>)}</div>
      : <SourceFiles version={card.version} plan={plan} initial={initial}/>)}
    {expand && card.excerpt ? <ExcerptChip part={card.excerpt}/> : expand && card.refs?.length ? <button className="attachment" onClick={() => expand()}>
      <Paperclip size={15}/>{contextIds(card).length} in context</button> : null}
    {!expand && kind === 'note' && <button className="secondary" onClick={() => setFull(!full)}>{full ? 'Full text' : 'Summary'}</button>}
  </>
}

type TileProps = {
  stop?: () => void
  order: number
  card: Card; selected: boolean; dim: boolean; included: boolean; target: boolean; level: ReturnType<typeof detailLevel>
  inspect: (card: Card) => void; expand: (card: Card, tab?: Tab) => void
  menu: (card: Card, at: Point) => void; branch?: () => void; context?: () => void; children?: ReactNode
}

export const Tile = memo(function Tile({ card, selected, order, dim, included, target, expand, menu, branch, stop, context, level, inspect, children }: TileProps) {
  const compact = level !== 'full'
  const label = (card.agent ?? (card.draft ? 'Draft' : card.kind === 'prompt' ? 'You' : 'File')) + ' · ' + card.title
  const promptIcon = card.draft ? <Pencil/> : <MessageSquare/>
  const icon = card.agent ? <Mark agent={card.agent}/> : card.kind === 'prompt' ? promptIcon : <Paperclip/>
  const { w, h } = size(card)
  return <article data-card={card.id} aria-label={label} title={compact ? label : undefined} style={{ left: card.x, top: card.y, width: w, height: h }}
    className={[card.kind, card.draft ? 'draft' : '', selected ? 'selected' : '', dim ? 'dim' : '', included ? 'included' : '', target ? 'linkTarget' : ''].join(' ')}
    onContextMenu={e => { if (!card.draft) { e.preventDefault(); menu(card, { x: e.clientX, y: e.clientY }) } }}
    onDoubleClick={e => { if (!(e.target as Element).closest('button,textarea')) { if (compact) inspect(card); else if (!card.draft) expand(card) } }}>
    {order > 0 && <span className={'selectionOrder' + (order === 1 ? ' first' : '')}>{order}</span>}
    {level === 'miniature' ? <>
      {icon}
      {card.kind === 'patch' && <CodeXml/>}
      {(card.kind === 'tests' || card.kind === 'patch') && <Outcome card={card}/>}
    </> : compact ? <>
      <div className="row">{icon}
        <RunTag status={card.run}/>
        {card.draft ? <button className="end" onClick={() => inspect(card)}>Edit draft</button> :
          <button className="end" title="Node actions" onClick={e => menu(card, { x:e.clientX, y:e.clientY })}><MoreHorizontal/></button>}
      </div>
      <strong>{card.title}</strong>
      {card.run && <ModelLine card={card}/>}
      {(card.kind === 'patch' || card.kind === 'tests') && <Outcome card={card}/>}
      {card.kind === 'patch' && <button className="inspect" onClick={() => expand(card)}><Terminal/>3 files</button>}
    </> : children ?? <>
    <div className="meta row"><Header card={card}/>
      <button className="end hover" title="Open node" onClick={() => expand(card)}><Expand/></button>
      <button title="Node actions" onClick={e => {
        const r = e.currentTarget.getBoundingClientRect()
        menu(card, { x: r.left, y: r.bottom + 5 })
      }}><MoreHorizontal/></button>
    </div>
    <Content card={card} expand={tab => expand(card, tab)}/>
    {stop && <button className="attachment" onClick={stop}>Stop run</button>}
    {branch && <button className="branch" title="Branch from here" onClick={branch}><Plus size={18}/></button>}
    </>}
    {card.draft && <button className="contextPort" data-connect title="Drag to a node to add context" onClick={context}>
      <Link2 size={17}/>
    </button>}
  </article>
})

export function FileChip({ card, remove, open }: { card: Card; remove?: () => void; open: () => void }) {
  return <span className="chip" title={card.paths?.join(', ') ?? card.files?.map(f => f.name).join(', ') ?? card.title}><button onClick={open}>{card.kind === 'resource' ? <Paperclip/> : <GitBranch/>}
    <span>{remove && card.pr ? '#' + card.pr : card.title}</span></button>{remove && <button title="Remove context" onClick={remove}><X/></button>}</span>
}
