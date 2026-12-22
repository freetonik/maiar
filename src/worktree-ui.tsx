import { useEffect, useState } from 'react'
import { Copy, FileDown, Terminal } from 'lucide-react'
import { liveRequest, workspace } from './store.ts'
import { deferred, dependencyError } from './deferred.ts'
import type { Card } from './graph.ts'

export function WorktreeDetails({ path, revision, review }: { path: string; revision?: string; review?: () => void }) {
  const [opening, setOpening] = useState(false)
  const [message, setMessage] = useState('')
  async function terminal() {
    setOpening(true)
    setMessage('')
    try {
      const {warning} = await liveRequest<{warning?:string}>('/worktree-terminal',{path})
      setMessage(warning ?? 'Opened in Terminal.')
    } catch (e) { setMessage(String(e)) }
    finally { setOpening(false) }
  }
  return <div className="worktreeDetails">
    <div className="row"><strong>Isolated worktree</strong>{revision && <code title={revision}>{revision.slice(0,7)}</code>}</div>
    <code className="worktreePath">{path}</code>
    <div className="row">
      <button className="secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(path); setMessage('Path copied.') }
        catch { setMessage('Select the path above to copy it.') }
      }}><Copy size={14}/>Copy path</button>
      <button className="secondary" disabled={opening} onClick={() => void terminal()}><Terminal size={14}/>Open Terminal</button>
      {review && <button className="secondary" onClick={review}><FileDown size={14}/>Apply to checkout</button>}
      {message && <span role="status">{message}</span>}
    </div>
  </div>
}

type ApplyPreview = { base: string; revision: string; patch: string; confirmation: string; conflict?: string }

export function WorktreeApply({ card, back, applied }: { card: Card; back: () => void; applied: () => void }) {
  const [preview, setPreview] = useState<ApplyPreview>()
  const [check, setCheck] = useState(0)
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    liveRequest<ApplyPreview>('/worktree-preview',{node:card.id},controller.signal)
      .then(setPreview)
      .catch(e => { if (!controller.signal.aborted) fail(String(e)) })
    return () => controller.abort()
  },[card.id,check])

  async function apply() {
    if (!preview || preview.conflict || !preview.patch || pending || done) return
    fail('')
    setPending(true)
    try {
      const result = await liveRequest<{applied?: true; conflict?: string}>('/worktree-apply',{
        node:card.id,confirmation:preview.confirmation,
      })
      if (result.conflict) setPreview({...preview,conflict:result.conflict})
      else if (result.applied) { setDone(true); applied() }
    } catch (e) { fail(String(e)) }
    finally { setPending(false) }
  }

  return <section className="worktreeApply" aria-labelledby="apply-heading">
    <h2 id="apply-heading">Apply to checkout</h2>
    <p><strong>{card.title}</strong></p>
    <p>Review the saved changes before applying them to <code>{workspace.cwd}</code>.</p>
    {preview && <div className="row worktreeRevisions">
      <span>Starting checkpoint <code title={preview.base}>{preview.base.slice(0,7)}</code></span>
      <span>Worktree result <code title={preview.revision}>{preview.revision.slice(0,7)}</code></span>
    </div>}
    {preview?.patch && <pre tabIndex={0} className="worktreePatch" aria-label="Full worktree diff">{preview.patch}</pre>}
    <div role="status" className="worktreeApplyStatus">
      {done ? <p>Applied as unstaged changes. Your staging area is unchanged.</p> :
        preview?.conflict ? <><strong>Cannot apply this patch</strong><pre>{preview.conflict}</pre></> :
        error ? <p>{error}</p> :
        preview ? <p>The patch applies cleanly to the current files. Maiar will check again before writing.</p> :
        <p>Loading the patch and checking the current files…</p>}
    </div>
    <div className="row">
      <button className="secondary" disabled={pending} onClick={back}>{done ? 'Done' : 'Cancel'}</button>
      {!done && (preview?.conflict || error) && <button className="secondary" disabled={pending} onClick={() => {
        fail('')
        setPreview(undefined)
        setCheck(n => n + 1)
      }}>Check again</button>}
      {!done && <button className="primary end" disabled={pending || !preview?.patch || !!preview.conflict || !!error}
        onClick={() => void apply()}>{pending ? 'Applying…' : 'Apply unstaged changes'}</button>}
    </div>
  </section>
}

export function Dependencies({ card, cards, toggle, close }: {
  card: Card; cards: Card[]; toggle: (id:string) => void; close: () => void
}) {
  const selected = card.dependencies ?? []
  const options = cards.filter(step => step.id !== card.id && (selected.includes(step.id) || deferred(step) ||
    (step.worktree?.revision && step.run === 'Complete')))
  const byId = new Map(cards.map(step => [step.id,step]))
  return <section className="contextPicker">
    <h2>Dependencies</h2>
    <p>{card.title} waits for these steps to finish. It receives their changes and replies.</p>
    <div className="choices">{options.map(step => {
      const checked = selected.includes(step.id)
      const error = checked ? '' : dependencyError(card,step.id,byId)
      return <label className="row" key={step.id}>
        <input type="checkbox" checked={checked} disabled={!!error} onChange={() => toggle(step.id)}/>
        <span><strong>{step.title}</strong>{error && <small>{error}</small>}</span>
      </label>
    })}</div>
    {!options.length && <p>Uncheck Run now on another draft to make it a prerequisite.</p>}
    <button className="primary" onClick={close}>Done</button>
  </section>
}
