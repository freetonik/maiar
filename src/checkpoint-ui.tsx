import { useEffect, useRef, useState, useCallback } from 'react'
import { ArrowDownUp, ChevronDown, ChevronLeft, ChevronRight, CircleDot, Crosshair, GitCompare, GitCommitHorizontal, RefreshCw, Terminal } from 'lucide-react'
import { liveRequest as request, workspace } from './store.ts'
import { shortCheckpoint, type CheckoutStatus, type Checkpoint } from './checkpoints.ts'
import { diffRows } from './diff-context.ts'
import type { LiveDiff } from './file-history.ts'
import type { Card } from './graph.ts'

export function useCheckoutHistory() {
  const [status, setStatus] = useState<CheckoutStatus>()
  const [error, fail] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [settling, setSettling] = useState(0)
  const pending = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setLoading(true)
    try {
      const next = await request<CheckoutStatus>('/checkpoints', {}, controller.signal)
      if (!controller.signal.aborted) { setStatus(next); fail('') }
    } catch (e) {
      if (!controller.signal.aborted) fail(String(e))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])
  useEffect(() => {
    void refresh()
    window.addEventListener('focus', refresh)
    return () => { window.removeEventListener('focus', refresh); pending.current?.abort() }
  }, [refresh])

  async function settle(node: string) {
    setSettling(count => count + 1)
    try { await request<CheckoutStatus>('/checkpoints', {settle:node}) }
    catch { /* Refresh reports the checkout error. */ }
    finally {
      await refresh()
      setSettling(count => count - 1)
    }
  }

  async function capture() {
    setSaving(true)
    try {
      const next = await request<CheckoutStatus>('/checkpoint')
      pending.current?.abort()
      setLoading(false)
      setStatus(next)
      fail('')
    } catch (e) { fail(String(e)) }
    finally { setSaving(false) }
  }

  return { status, error, loading, saving, settling, refresh, capture, settle }
}

export function CheckoutButton({ state, open }: { state: string; open: () => void }) {
  return <button className="workspace panel row trigger" title={workspace.cwd} onClick={open} aria-haspopup="dialog">
    <span className="checkoutDot" data-state={state}/><strong>Checkpoints</strong>
    <span className="checkoutButtonLabel">{state}</span><code>{workspace.cwd}</code><ChevronDown size={13}/>
  </button>
}

export function CheckoutRun({ points, open }: {
  points: { before?: string; after?: string }; open: (point?: string, compare?: [string,string]) => void
}) {
  const {before,after} = points
  return <div className="checkoutRun row">
    <GitCommitHorizontal size={16}/>
    {before && <button title={'Before · ' + before} onClick={() => open(before)}>Before <code>{shortCheckpoint(before)}</code></button>}
    {after && <button title={'After · ' + after} onClick={() => open(after)}>After <code>{shortCheckpoint(after)}</code></button>}
    {before && after && before !== after && <button className="end" title="Compare before and after" onClick={() => open(after,[before,after])}><GitCompare size={16}/>Compare</button>}
  </div>
}

function checkpointTitle(point: Checkpoint, card?: Card) {
  if (point.kind === 'initial') return 'Initial checkout'
  if (point.kind === 'manual') return 'Local edits'
  return card?.title.split('\n')[0] || (point.agent ? point.agent + ' run' : 'Agent run')
}

const checkpointTime = new Intl.DateTimeFormat(undefined, { dateStyle:'medium', timeStyle:'short' })
type HistoryProps = {
  history: ReturnType<typeof useCheckoutHistory>; state: string; running: boolean
  byId: Map<string, Card>; locate: (card: Card) => void; point?: string; compare?: [string,string]
}

export function CheckoutHistory({ history, state, running, byId, locate, point, compare }: HistoryProps) {
  const { status, loading, saving, error, capture, refresh } = history
  const [selected, select] = useState(point)
  const [pair, setPair] = useState(compare)
  const [terminal, setTerminal] = useState<{ id:string; path?:string; warning?:string }>()
  const [opening, setOpening] = useState(false)
  const timeline = useRef<HTMLOListElement>(null)
  const items = status?.checkpoints ?? []
  const active = selected ? items.find(c => c.id === selected) : items[0]
  const clean = !error && !running && !loading && status && !status.dirty ? status.current : null
  const activeCard = active?.node ? byId.get(active.node) : undefined
  useEffect(() => {
    timeline.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'})
  }, [active?.id,pair])

  async function openTerminal(id: string) {
    setOpening(true)
    setTerminal(undefined)
    try {
      const result = await request<{ path:string; warning?:string }>('/terminal', {id})
      setTerminal({ id, ...result })
    } catch (e) { setTerminal({id,warning:String(e)}) }
    finally { setOpening(false) }
  }

  return <section className="checkoutHistory" aria-label="Checkout checkpoints">
    <h2 id="checkpoint-heading">Checkpoints</h2>
    <div className="checkoutSummary row">
      <div className="checkoutSummaryText">
        <strong className="row"><CircleDot size={16}/>Live checkout
          <span className="checkoutState" data-state={state}>{clean ? 'Matches ' + shortCheckpoint(clean) : state}</span></strong>
        <code title={workspace.cwd}>{workspace.cwd}</code>
      </div>
      <button className="end" title="Refresh checkout status" disabled={loading || saving} onClick={() => void refresh()}><RefreshCw size={16}/></button>
      <button className="secondary" disabled={running || saving || loading || !status || !!clean}
        onClick={() => void capture()}><GitCommitHorizontal size={16}/>{saving ? 'Saving…' : 'Save checkpoint'}</button>
    </div>
    {error && <p className="checkpointError" role="alert">{error}</p>}
    {pair ? <CheckpointComparison items={items} byId={byId} pair={pair} update={setPair}/> :
      <ol ref={timeline} className="checkpointTimeline">
        {items.map(item => {
          const card = item.node && byId.get(item.node) || undefined
          return <li key={item.id}>
            <button type="button" className="checkpointRow" aria-pressed={active?.id === item.id} onClick={() => select(item.id)}>
              <GitCommitHorizontal size={19}/>
              <div className="checkpointDescription"><strong>{checkpointTitle(item,card)}</strong>
                <span>{item.kind === 'agent' && item.agent ? item.agent + ' · ' : ''}{checkpointTime.format(item.at)}</span></div>
              <code title={item.id}>{shortCheckpoint(item.id)}</code>
              {clean === item.id && <span className="checkoutState">Current checkout</span>}
            </button>
          </li>
        })}
        {!items.length && !error && <li className="checkpointEmpty">{loading ? 'Reading checkout…' :
          'Save your first checkpoint, or send an agent prompt to start the history.'}</li>}
      </ol>}
    {!pair && selected && !active && !error && !loading && <p className="checkpointError">Checkpoint {shortCheckpoint(selected)} is unavailable.</p>}
    {terminal?.id === active?.id && terminal && !pair && <div className="terminalDestination" role="status">
      {terminal.warning && <p>{terminal.warning}</p>}
      {terminal.path && <><strong>{terminal.warning ? 'Worktree ready' : 'Terminal worktree'}</strong><code>{terminal.path}</code></>}
    </div>}
    <div className="checkpointFooter row">
      {pair ? <button className="secondary" onClick={() => setPair(undefined)}><ChevronLeft size={16}/>Back to history</button> : active && <>
        <button className="secondary" disabled={opening} onClick={() => void openTerminal(active.id)}><Terminal size={16}/>
          {opening ? 'Opening…' : 'Open Terminal'}</button>
        {activeCard && <button className="secondary" onClick={() => locate(activeCard)}><Crosshair size={16}/>Locate node</button>}
        {items.length > 1 && <button className="secondary end" onClick={() => {
          const older = items[items.indexOf(active) + 1]
          setPair(older ? [older.id, active.id] : [active.id, items[0].id])
        }}><GitCompare size={16}/>Compare checkpoints</button>}
      </>}
    </div>
    <small className="checkpointHelp">{pair ? 'This compares two saved versions of your files.' :
      'A checkpoint saves a version of your files in local Git. Open Terminal uses a separate folder at that version.'}</small>
  </section>
}

function CheckpointComparison({ items, byId, pair, update }: {
  items: Checkpoint[]; byId: Map<string, Card>; pair: [string,string]; update: (pair:[string,string]) => void
}) {
  const [from,to] = pair
  const [result, setResult] = useState<{ from:string; to:string; files?:LiveDiff[]; error?:string }>()
  const [index, select] = useState(0)
  useEffect(() => {
    if (from === to) return
    const controller = new AbortController()
    request<LiveDiff[]>('/compare', { from,to }, controller.signal)
      .then(files => { if (!controller.signal.aborted) { select(0); setResult({ from,to,files }) } })
      .catch(e => { if (!controller.signal.aborted) setResult({ from,to,error:String(e) }) })
    return () => controller.abort()
  }, [from,to])
  const current = result?.from === from && result.to === to ? result : undefined
  const files = current?.files
  const file = files?.[index]
  return <div className="messageBody diffView checkpointComparison">
    <div className="row checkpointSides">
      {(['From','To'] as const).map((label,i) => <label key={label}>{label}
        <select aria-label={label + ' checkpoint'} value={pair[i]}
          onChange={e => update(i ? [from,e.target.value] : [e.target.value,to])}>
          {items.map(point => <option key={point.id} value={point.id}>{shortCheckpoint(point.id)} · {checkpointTitle(point,point.node ? byId.get(point.node) : undefined)}</option>)}
          {!items.some(point => point.id === pair[i]) && <option value={pair[i]}>{shortCheckpoint(pair[i])} · Unavailable</option>}
        </select></label>)}
      <button title="Swap checkpoints" onClick={() => update([to,from])}><ArrowDownUp size={17}/></button>
    </div>
    {from === to ? <p>Choose two different checkpoints.</p> : current?.error ? <p className="checkpointError" role="alert">{current.error}</p> :
      !files ? <p aria-live="polite">Comparing checkpoints…</p> : !file ? <p>No file changes.</p> : <>
        <div className="diffNav row">
          <select aria-label="Changed file" value={index} onChange={e => select(Number(e.target.value))}>
            {files.map((f,i) => <option key={f.path} value={i}>{f.path}{f.omitted ? ' · ' + (f.status ?? 'Changed') : ' · +' + f.added + ' −' + f.removed}</option>)}
          </select>
          <span>{index + 1} / {files.length}</span>
          <button title="Previous file" disabled={!index} onClick={() => select(index - 1)}><ChevronLeft size={16}/></button>
          <button title="Next file" disabled={index === files.length - 1} onClick={() => select(index + 1)}><ChevronRight size={16}/></button>
        </div>
        <div className="row diffInfo"><strong>{file.status ?? 'Modified'}</strong><code>{file.path}</code></div>
        {file.omitted || !file.hunks ? <p>{file.omitted || 'No text changes in this file.'}</p> :
          <pre key={file.path} className="source unified" tabIndex={0} aria-label={file.path}>
            {diffRows(file.hunks).map(({raw,before,after},i) => before == null && after == null ?
              <span className="range" key={i}>{raw}{'\n'}</span> :
              <span key={i} className={raw[0] === '+' ? 'add' : raw[0] === '-' ? 'remove' : ''}>
                <em>{before}</em><em>{after}</em><b>{raw[0]}</b>{raw.slice(1)}{'\n'}</span>)}
          </pre>}
      </>}
  </div>
}
