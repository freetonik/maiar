import { useEffect, useState } from 'react'
import { Bell, BellOff, GitBranch } from 'lucide-react'
import { liveRequest, workspace } from './store.ts'

// Start from the last known status so the toolbar keeps its size while Git answers.
const remembered = () => { try { return JSON.parse(localStorage.getItem('maiar-git:'+workspace.cwd) ?? 'null') ?? undefined } catch { return undefined } }
export function GitStatus({open}: {open: () => void}) {
  const [status,set] = useState<{branch:string; dirty:number} | undefined>(remembered)
  const [missing,fail] = useState(false)
  useEffect(() => {
    let active = true
    let pending = false
    async function refresh() {
      if (pending || document.hidden) return
      pending = true
      try {
        const data = await liveRequest<{branch:string; dirty:number}>('/status')
        if (!active) return
        set(old => old && old.branch === data.branch && old.dirty === data.dirty ? old : data)
        fail(false)
        try { localStorage.setItem('maiar-git:'+workspace.cwd,JSON.stringify(data)) } catch { /* Only affects the first frame. */ }
      } catch { if (active) fail(true) }
      finally { pending = false }
    }
    void refresh()
    const timer = setInterval(refresh,5000)
    window.addEventListener('focus',refresh)
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus',refresh) }
  },[])
  if (missing && !status) return null
  return <button className="workspace row" title={status ? status.branch+' · Review uncommitted changes' : 'Checking Git'} onClick={open}>
    <GitBranch size={15}/><span>{status?.branch ?? 'main'}</span>{!status || status.dirty ? <b>{status?.dirty ?? '·'}</b> : null}
  </button>
}

const preference = 'maiar-notifications'
export function Alerts({fail}: {fail:(message:string) => void}) {
  const [on,set] = useState(() => { try { return localStorage.getItem(preference) === 'on' && globalThis.Notification?.permission === 'granted' } catch { return false } })
  return <button className="toggle" role="switch" aria-checked={on} title="Show a desktop notification when an agent finishes"
    onClick={async () => {
      if (!on && (!globalThis.Notification || await Notification.requestPermission() !== 'granted')) {
        fail('Enable notifications for this site in your browser settings.')
        return
      }
      localStorage.setItem(preference,on ? 'off' : 'on')
      set(!on)
    }}>{on ? <Bell/> : <BellOff/>}Notify when done<span className="switch end"/></button>
}

export function notify(agent: string, failed: boolean, locate: () => void) {
  try {
    if (localStorage.getItem(preference) !== 'on' || globalThis.Notification?.permission !== 'granted') return
    const alert = new Notification(workspace.name,{body:agent + (failed ? ' failed' : ' finished')})
    alert.onclick = () => { window.focus(); locate(); alert.close() }
  } catch { /* Unsupported desktop notifications must not affect the run. */ }
}
