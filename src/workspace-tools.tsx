import { useEffect, useState } from 'react'
import { Bell, BellOff, GitBranch } from 'lucide-react'
import { liveRequest, workspace } from './store.ts'

export function GitStatus({open}: {open: () => void}) {
  const [status,set] = useState<{branch:string; dirty:number}>()
  useEffect(() => {
    let active = true
    let pending = false
    async function refresh() {
      if (pending || document.hidden) return
      pending = true
      try {
        const data = await liveRequest<{branch:string; dirty:number}>('/status')
        if (active) set(data)
      } catch { if (active) set(undefined) }
      finally { pending = false }
    }
    void refresh()
    const timer = setInterval(refresh,5000)
    window.addEventListener('focus',refresh)
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus',refresh) }
  },[])
  return <button className="workspace row" title={status ? status.branch+' · View all working tree changes' : 'Git unavailable'} onClick={open}>
    <GitBranch size={15}/>{status ? <><span>{status.branch}</span><b>{status.dirty ? status.dirty : 'Clean'}</b></> : <span>Git unavailable</span>}
  </button>
}

const preference = 'maiar-notifications'
export function Alerts({fail}: {fail:(message:string) => void}) {
  const [on,set] = useState(() => localStorage.getItem(preference) === 'on' && globalThis.Notification?.permission === 'granted')
  return <button title={on ? 'Disable desktop notifications' : 'Notify me when agents finish'} aria-pressed={on}
    onClick={async () => {
      if (!on && (!globalThis.Notification || await Notification.requestPermission() !== 'granted')) {
        fail('Enable notifications for this site in your browser settings.')
        return
      }
      localStorage.setItem(preference,on ? 'off' : 'on')
      set(!on)
    }}>{on ? <Bell/> : <BellOff/>}</button>
}

export function notify(agent: string, failed: boolean, locate: () => void) {
  try {
    if (localStorage.getItem(preference) !== 'on' || globalThis.Notification?.permission !== 'granted') return
    const alert = new Notification(workspace.name,{body:agent + (failed ? ' failed' : ' finished')})
    alert.onclick = () => { window.focus(); locate(); alert.close() }
  } catch { /* Unsupported desktop notifications must not affect the run. */ }
}
