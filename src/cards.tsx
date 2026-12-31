import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Brain, ChevronLeft, ChevronRight, Expand, File, FileCode2, FileText, GitBranch, Image, Layers, Link2, MoreHorizontal, Paperclip, Pencil, PenLine, Plus, Quote, RotateCcw, Square, SquareTerminal, StickyNote, Wrench, X } from 'lucide-react'
import { siClaude, siGooglegemini, siOpenai } from 'simple-icons'
import { agentLabel, busy, contextIds, noteTitle, picture, resizable, resized, size, written, type Card, type Asset, type Point } from './graph.ts'
import { ExcerptChip } from './diff-lines.tsx'
import { Preview, Formatted } from './markdown.tsx'
import { maxRuns, useActivity } from './activity.ts'
import { bytes, duration, tokens } from './usage.ts'
import { Snippet } from './code.tsx'
import { Drawing } from './draw.tsx'
import { marksUrl } from './images.ts'
import Transcript from './transcript.tsx'
import { fileName } from './outputs.ts'
import { useShell } from './terminals.ts'

export function Mark({ agent }: { agent: NonNullable<Card['agent']> }) {
  // Monochrome Pi mark from https://pi.dev/
  if (agent === 'Local') return <svg width="20" height="20" viewBox="0 0 560 560" fill="currentColor" aria-hidden="true">
    <path d="M420 280H280V140H140V280H280V420H140V560H0V0H420V280Z M560 560H420V280H560V560Z"/>
  </svg>
  const logo = agent === 'Claude' ? siClaude : agent === 'Antigravity' ? siGooglegemini : siOpenai
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path d={logo.path} fill={agent === 'Claude' ? '#d97650' : agent === 'Antigravity' ? '#4285f4' : 'currentColor'} />
  </svg>
}

export function KindIcon({ card }: { card: Card }) {
  if (card.agent) return <Mark agent={card.agent}/>
  if (card.draft) return <Pencil/>
  if (card.kind === 'prompt') return <Quote/>
  if (card.snippet || card.paths) return <FileCode2/>
  if (card.terminal) return <SquareTerminal/>
  if (picture(card)) return <Image/>
  return card.files ? <Paperclip/> : card.kind === 'group' ? <Layers/> : <StickyNote/>
}

function Elapsed({ since }: { since?: number }) {
  const [now,tick] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()),1000)
    return () => clearInterval(timer)
  },[])
  const seconds = Math.max(0,Math.floor((now-(since ?? now))/1000))
  return <>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</>
}

// A finished reply speaks for itself. Only label the other states.
function RunTag({card}: {card: Card}) {
  if (!card.run || card.run === 'Complete') return null
  return <span className="runTag" data-status={card.run}>{card.run}{card.run === 'Running' && <> <Elapsed since={card.startedAt}/></>}</span>
}

const isImage = (path: string) => /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(path)
const kindName = (card: Card) => card.agent ? agentLabel(card.agent) : card.kind === 'prompt' ? 'You' :
  card.paths ? 'Project files' : picture(card) ? 'Image' : card.files ? 'Local files' : card.snippet ? 'Snippet' : card.terminal ? 'Terminal' : 'Note'

function modelName({ actualModel, requested }: Card) {
  return actualModel || requested?.model
}

export function Header({ card }: { card: Card }) {
  const model = modelName(card)
  return <>
    <span className={'kind ' + (card.agent ? 'agent' : card.kind)}><KindIcon card={card}/></span>
    <strong>{card.draft ? 'New prompt' : kindName(card)}</strong>
    {card.agent && model && <span className="modelName" title={(card.actualModel ? '' : 'Requested ') + model + (card.requested?.effort ? ' · ' + card.requested.effort + ' effort' : '')}>{model}</span>}
    {card.explore && !card.draft && (!card.run || card.run === 'Complete') && <span className="modeTag" title="This agent could only read">Explore</span>}
    <RunTag card={card}/>
    {!card.draft && (!card.run || card.run === 'Complete') && <time>{card.time}</time>}
  </>
}

// What a finished run cost. The reader adds the parts that explain a large number.
export function RunStats({ card, full }: { card: Card; full?: boolean }) {
  const { took, usage:u } = card
  if (busy(card) || !(took || u)) return null
  const exact = u && [[u.input,'new input'],[u.cached,'cached input'],[u.output,'output'],...u.thinking ? [[u.thinking,'of the output was thinking']] : []]
    .map(([n,label]) => n.toLocaleString('en') + ' ' + label)
  return <span className="runStats" title={[took && 'Took ' + duration(took),u && 'Tokens: ' + exact!.join(', ')].filter(Boolean).join('\n')}>
    {[took && duration(took),u && tokens(u.input) + ' in',full && !!u?.cached && tokens(u.cached) + ' cached',u && tokens(u.output) + ' out',
      full && !!u?.thinking && tokens(u.thinking) + ' thinking'].filter(Boolean).join(' · ')}</span>
}

function Activity({ card }: { card: Card }) {
  const feed = useActivity(card.id)
  const recent = feed.slice(-Math.max(3,Math.floor((size(card).h-116)/25)))
  return <div className="activity" aria-live="off">
    {card.run === 'Queued' ? <p className="waiting">{maxRuns} agents are already running. This one starts when one of them finishes.</p>
      : !recent.length ? <p className="waiting">Starting…</p>
      : recent.map((a,i) => <p key={feed.length-recent.length+i} data-kind={a.kind} className={i === recent.length-1 ? 'now' : ''}>
        {a.kind === 'tool' ? <Wrench/> : a.kind === 'thinking' ? <Brain/> : <Pencil/>}<span>{a.label}</span></p>)}
  </div>
}

function Files({ files }: { files: Asset[] }) {
  const [index, setIndex] = useState(0)
  const file = files[index]
  return <div className="files">
    {file.type.startsWith('image/') ? <img src={file.url} alt={file.name} width={file.width} height={file.height}/> :
      /^(text\/|application\/(json|pdf))/.test(file.type) ? <iframe title={file.name} sandbox="" src={file.url}/> :
      <FileText size={72}/>}
    <div className="row">
      {files.length > 1 && <button title="Previous file" disabled={!index} onClick={() => setIndex(index-1)}><ChevronLeft/></button>}
      {files.length > 1 && <span>{index+1} / {files.length}</span>}
      <a href={file.url} download={file.name}>{file.name} ↓</a>
      {files.length > 1 && <button title="Next file" disabled={index === files.length - 1} onClick={() => setIndex(index+1)}><ChevronRight/></button>}
    </div>
  </div>
}

// Pinned code is stored as Markdown so agents read it as text. The card only needs the code.
export function snippetCode(text: string) {
  const lines = text.split('\n')
  const open = lines.findIndex(line => /^`{3,}/.test(line))
  if (open < 0) return text
  const fence = lines[open].match(/^`+/)![0]
  const close = lines.lastIndexOf(fence)
  return lines.slice(open+1,close > open ? close : undefined).join('\n')
}

function DiffButton({ card, expand }: { card: Card; expand: (fileIndex?: number) => void }) {
  if (!card.changes?.length) return null
  const added = card.changes.reduce((n,f) => n+f.added,0), removed = card.changes.reduce((n,f) => n+f.removed,0)
  const files = card.changes.length
  return <button className="openDiff" title={'Review changes in ' + files + (files === 1 ? ' file' : ' files') + (card.sharedChanges ? '\nSome may come from another agent that was running too' : '')} onClick={() => expand(0)}>
    <span className="diffLabel">{files === 1 ? card.changes[0].path.split('/').at(-1) : files + ' files'}</span>
    {(added > 0 || removed > 0) && <><span className="plus">+{added}</span><span className="minus">−{removed}</span></>}</button>
}

// Files a run made that cannot be shown as a picture or a diff.
export function Outputs({ card, save, max = 100 }: { card: Card; save: (path: string) => void; max?: number }) {
  const files = card.outputs
  if (!files?.length) return null
  return <div className="outputs row">
    {files.slice(0,max).map(f => <button key={f.path} title={f.path + ' · ' + bytes(f.size) + '\n' + (isImage(f.path) ? 'Put it on the canvas' : 'Save a copy')} onClick={() => save(f.path)}>
      {isImage(f.path) ? <Image/> : <File/>}<span>{fileName(f.path)}</span></button>)}
    {files.length > max && <small title={files.slice(max).map(f => f.path).join('\n')}>+{files.length-max} more</small>}
  </div>
}

const ranText = (list: NonNullable<Card['commands']>) => {
  const failed = list.filter(c => c.failed).length
  return list.length + (list.length === 1 ? ' command' : ' commands') + (failed ? ' · ' + failed + ' failed' : '')
}

// What a run did in the shell. A pipe can hide a failure, so nothing here claims that a command passed.
export function Commands({ card }: { card: Card }) {
  const list = card.commands
  if (!list?.length) return null
  return <details className="commands"><summary><SquareTerminal size={14}/>Ran {ranText(list)}</summary>
    <ol>{list.map((c,i) => <li key={i} data-failed={!!c.failed}><code>{c.text}</code>{c.failed && <small>failed</small>}</li>)}</ol></details>
}

function TerminalFace({ card }: { card: Card }) {
  const live = useShell(card.id)
  const text = live?.text ?? card.text
  const lines = Math.max(1,Math.floor((size(card).h-58)/17))
  return <pre className="terminalText" data-alive={!!live?.alive}>{text.split('\n').slice(-lines).join('\n') || (live?.alive ? '' : 'Open this node to start a shell.')}</pre>
}
function TerminalStatus({ card }: { card: Card }) {
  const live = useShell(card.id)
  return <span className={'modelName' + (live?.job ? ' job' : '')}>{live?.job ?? (live?.alive ? 'Ready' : 'Not running')}</span>
}

// The body of a node in the reader.
export function Content({ card, fileIndex, trace, mark }: { card: Card; fileIndex?: number; trace?: (index: number) => void; mark: (marks?: string) => void }) {
  const image = picture(card)
  if (busy(card)) return <div className="messageBody"><Activity card={card}/></div>
  if (card.paths) return <div className="fileGroup messageBody">
    <strong>{card.title}</strong>
    {card.paths.map(path => <Formatted key={path} text={'`' + path + '`'}/>)}<p>{card.text}</p>
  </div>
  if (image) return <><h2>{card.title}</h2><div className="files"><Drawing key={card.id} file={image} save={mark}/></div></>
  if (card.kind === 'resource') return <><h2>{card.title}</h2><Files files={card.files!}/></>
  return <Transcript card={card} diff={!!card.changes?.length} fileIndex={fileIndex} trace={trace}/>
}

function Face({ card, expand, save }: { card: Card; expand: (fileIndex?: number) => void; save: (path: string) => void }) {
  const { files, text, title } = card
  const { w, h } = size(card)
  const length = Math.round(w*h/55)
  if (card.paths) return <div className="fileGroup">
    {card.customTitle && <strong>{title}</strong>}
    {card.paths.slice(0,3).map(path => <code key={path} title={path}>{path}</code>)}
    {card.paths.length > 3 && <button onClick={() => expand()}>+{card.paths.length-3} more</button>}
  </div>
  if (card.kind === 'resource') return <>
    <h2>{title} <small>{files!.length}</small></h2>
    <button className="stack" onClick={() => expand()} title="Open files">
      {files!.slice(0,3).map((file, i) => file.type.startsWith('image/') ?
        <img key={i} alt={file.name} src={file.url} draggable={false}/> :
        <span key={i}><FileText/>{file.name}</span>)}</button>
  </>
  if (busy(card)) return <Activity card={card}/>
  const inputs = card.kind === 'prompt' ? card.refs?.length ?? 0 : 0
  return <>
    {card.customTitle && <strong className="cardTitle">{title}</strong>}
    <Preview text={text} length={length}/>
    <Outputs card={card} save={save} max={2}/>
    {(card.excerpt || !!inputs || !!card.changes?.length || !!card.took || !!card.usage || !!card.commands?.length) && <div className="foot row">
      {card.excerpt ? <ExcerptChip part={card.excerpt}/> : !!inputs && <button className="attachment" title="Show what this prompt included" onClick={() => expand()}>
        <Link2 size={14}/>{contextIds(card).length} in context</button>}
      <DiffButton card={card} expand={expand}/>
      {!!card.commands?.length && <button className="ranCommands" data-failed={!!card.commands.at(-1)!.failed} title={'Ran ' + ranText(card.commands) + '\n' + card.commands.slice(-8).map(c => c.text.slice(0,90) + (c.failed ? ' (failed)' : '')).join('\n')} onClick={() => expand()}>
        <SquareTerminal size={14}/>{card.commands.length}</button>}
      <RunStats card={card}/>
    </div>}
  </>
}

function NoteEditor({ card, save }: { card: Card; save: (text?: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  // Notes written before inline editing keep their title apart from their text.
  const initial = noteTitle(card.text) === card.title || card.customTitle ? card.text : ('# ' + card.title + '\n\n' + card.text).trim()
  const cancelled = useRef(false)
  useLayoutEffect(() => {
    const el = field.current!
    el.focus({ preventScroll:true })
    el.setSelectionRange(el.value.length,el.value.length)
  },[])
  return <><textarea ref={field} className="noteText" aria-label="Note" placeholder="Write a note. Markdown works." defaultValue={initial}
    onKeyDown={e => {
      if (e.key !== 'Escape' && !(e.key === 'Enter' && (e.metaKey || e.ctrlKey))) return
      e.stopPropagation()
      e.preventDefault()
      e.currentTarget.blur()
    }}
    onBlur={e => { if (!cancelled.current) { cancelled.current = true; save(e.target.value === initial && (initial || card.customTitle) ? undefined : e.target.value) } }}/>
    <small className="noteHint"><kbd>Esc</kbd> to finish</small></>
}

// Zoomed out, a prompt shows its own words and a reply shows what was asked.
const headline = (card: Card) => card.kind === 'prompt' && !card.customTitle ? card.text.trim().slice(0,160) || 'New prompt' : card.title

export type TileApi = {
  stop: (card: Card) => void; retry: (card: Card) => void; branch: (card: Card) => void; context: (card: Card) => void
  inspect: (card: Card) => void; expand: (card: Card, fileIndex?: number) => void
  menu: (card: Card, at: Point) => void; edit: (id?: string) => void; write: (card: Card, text?: string) => void
  resize: (card: Card, to: Partial<Card> | 'start' | 'end') => void
  output: (card: Card, path: string) => void
}
type TileProps = {
  api: TileApi; order: number; card: Card; state: string; editing: boolean; children?: ReactNode
}

function ResizeHandle({ card, api }: { card: Card; api: TileApi }) {
  const start = useRef<{ x:number; y:number; w:number; h:number; scale:number }>(null)
  return <span className="resizeNode" data-resize title="Drag to resize · Double-click to reset"
    onDoubleClick={e => { e.stopPropagation(); api.resize(card,'start'); api.resize(card,{ width:undefined, height:undefined }); api.resize(card,'end') }}
    onPointerDown={e => {
      // Space turns any drag into a pan.
      if (e.button !== 0 || e.currentTarget.closest('.hand')) return
      const node = e.currentTarget.closest('article')!
      const { w, h } = size(card)
      start.current = { x:e.clientX, y:e.clientY, w, h, scale:node.getBoundingClientRect().width/node.offsetWidth }
      e.currentTarget.setPointerCapture(e.pointerId)
      api.resize(card,'start')
    }}
    onPointerMove={e => {
      const s = start.current
      if (s) api.resize(card,resized(card,s.w + (e.clientX-s.x)/s.scale,s.h + (e.clientY-s.y)/s.scale))
    }}
    onLostPointerCapture={() => { if (start.current) api.resize(card,'end'); start.current = null }}/>
}

export const Tile = memo(function Tile({ card, state, order, editing, api, children }: TileProps) {
  const { w, h } = size(card)
  const image = picture(card)
  const note = written(card)
  const kind = image ? 'image' : note ? 'written' : card.snippet ? 'snippet' : card.terminal ? 'snippet terminal' : ''
  const label = kindName(card) + ' · ' + card.title
  const actions = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    api.menu(card, { x: r.left, y: r.bottom + 5 })
  }
  const expand = (fileIndex?: number) => api.expand(card,fileIndex)
  const tools = <span className="tools end row">
    {!note && <button title={image ? 'Open and draw' : 'Open'} onClick={() => expand()}>{image ? <PenLine/> : <Expand/>}</button>}
    <button title="Actions" onClick={actions}><MoreHorizontal/></button>
  </span>
  return <article data-card={card.id} data-tint={card.tint} aria-label={label} style={{ translate:`${card.x}px ${card.y}px`, width: w, height: h }}
    className={[card.kind, kind, card.draft ? 'draft' : '', state, card.run === 'Running' ? 'running' : '', editing ? 'editing' : ''].join(' ')}
    onContextMenu={e => { if (!card.draft && !editing) { e.preventDefault(); e.stopPropagation(); api.menu(card, { x: e.clientX, y: e.clientY }) } }}
    onDoubleClick={e => {
      if ((e.target as Element).closest('button,textarea,a,[data-resize]')) return
      e.stopPropagation()
      api.inspect(card)
    }}>
    {order > 0 && <span className={'selectionOrder' + (order === 1 ? ' first' : '')} title={order === 1 ? 'A prompt from this selection continues here' : 'A prompt from this selection gets this as context'}>{order}</span>}
    <div className="face">
      {children ?? (image ? <><img src={image.url} alt={image.name} draggable={false}/>{image.marks && <img className="marks" src={marksUrl(image)} alt="" draggable={false}/>}<div className="caption row"><span>{card.customTitle ? card.title : image.name}</span>{tools}</div></>
        : note ? editing ? <NoteEditor card={card} save={text => api.write(card,text)}/> : <>{tools}
          {card.customTitle || (card.text && noteTitle(card.text) !== card.title) ? <strong className="cardTitle">{card.title}</strong> : null}
          <Preview text={card.text || '*Empty note*'} length={Math.round(w*h/45)}/></>
        : card.snippet ? <><div className="meta row"><FileCode2 size={15}/>
            <strong title={card.title}>{card.customTitle ? card.title : card.snippet.path.split('/').at(-1)}</strong><span className="modelName">{(card.customTitle ? card.snippet.path.split('/').at(-1) + ' ' : '') + (card.snippet.diffLabel ?? card.snippet.start + (card.snippet.end > card.snippet.start ? '–' + card.snippet.end : ''))}</span>{tools}</div>
          <Snippet path={card.snippet.path} start={card.snippet.start} code={snippetCode(card.text)} diff={!!card.snippet.diffLabel}/></>
        : card.terminal ? <><div className="meta row"><SquareTerminal size={15}/><strong title={card.title}>{card.title}</strong><TerminalStatus card={card}/>{tools}</div><TerminalFace card={card}/></>
        : <><div className="meta row"><Header card={card}/>{tools}</div><Face card={card} expand={expand} save={path => api.output(card,path)}/></>)}
    </div>
    {!image && <div className="brief" aria-hidden="true">
      <div className="row"><KindIcon card={card}/><RunTag card={card}/></div>
      <strong>{headline(card)}</strong>
    </div>}
    {busy(card) && <button className="stopRun" title="Stop this run" onClick={() => api.stop(card)}><Square size={11} fill="currentColor"/>Stop</button>}
    {card.agent && (card.run === 'Failed' || card.run === 'Stopped') && <button className="stopRun retry" title={'Run again with ' + agentLabel(card.agent)} onClick={() => api.retry(card)}><RotateCcw size={12}/>Try again</button>}
    {!card.draft && !busy(card) && !editing && <button className="branch" title="Continue from here" onClick={() => api.branch(card)}><Plus size={18}/></button>}
    {card.draft && <button className="contextPort" data-connect
      title="Drag to a node to add it as context" onClick={() => api.context(card)}><Link2 size={16}/></button>}
    {resizable(card) && !editing && <ResizeHandle card={card} api={api}/>}
  </article>
})

export function FileChip({ card, remove, open, spot }: { card: Card; remove?: () => void; open: () => void; spot?: (id?: string) => void }) {
  return <span className="chip" title={card.paths?.join(', ') ?? card.files?.map(f => f.name).join(', ') ?? card.title}
    onPointerEnter={() => spot?.(card.id)} onPointerLeave={() => spot?.()}>
    <button onClick={open}>{card.kind === 'prompt' ? <GitBranch/> : <KindIcon card={card}/>}<span>{card.title}</span></button>
    {remove && <button title="Remove from context" onClick={() => { spot?.(); remove() }}><X/></button>}</span>
}
