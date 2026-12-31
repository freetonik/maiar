import { useSyncExternalStore } from 'react'
import { pageKey, workspace } from './store.ts'

// Shells run in the Maiar server. The page keeps a short text of each, outside the project state,
// so output only ever redraws the node it belongs to.
export type Shell = { text: string; alive: boolean; job?: string }
type Viewer = { size: () => { cols: number; rows: number }; write: (data: string, done: () => void) => void; ended: (reason: string) => void }

const shells = new Map<string, Shell>()
const listeners = new Set<() => void>()
const viewers = new Map<string, Viewer>()
const doomed = new Set<string>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
let socket: WebSocket | undefined
let settled: (id: string, text: string) => void = () => {}

const changed = () => { for (const listener of listeners) listener() }
function post(type: string, id: string, rest = {}) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, id, ...rest }))
}

export function connect() {
  if (socket) return
  const mine = socket = new WebSocket(`ws://${location.host}/terminals?project=${encodeURIComponent(workspace.cwd)}&key=${pageKey()}`)
  mine.onopen = () => {
    for (const id of doomed) post('kill',id)
    doomed.clear()
    for (const [id,viewer] of viewers) post('open',id,viewer.size())
  }
  mine.onmessage = event => {
    const { preview, id, data, exit, error } = JSON.parse(event.data)
    if (preview) {
      const { id, ...shell } = preview
      shells.set(id,shell)
      // The node remembers its last output, for after a restart.
      clearTimeout(timers.get(id))
      timers.set(id,setTimeout(() => settled(id,shell.text),2000))
      return changed()
    }
    const viewer = viewers.get(id)
    if (data !== undefined) viewer?.write(data,() => post('ack',id,{ size:data.length }))
    else viewer?.ended(error ?? (exit ? 'The shell ended with code ' + exit + '.' : 'The shell ended.'))
  }
  mine.onclose = () => {
    socket = undefined
    for (const [id,shell] of shells) shells.set(id,{ text:shell.text, alive:false })
    changed()
    setTimeout(connect,2000)
  }
}

export function attach(id: string, viewer: Viewer) {
  viewers.set(id,viewer)
  connect()
  post('open',id,viewer.size())
  return {
    input: (data: string) => post('input',id,{ data }),
    resize: () => post('size',id,viewer.size()),
    restart: () => post('open',id,viewer.size()),
    leave() { viewers.delete(id); post('leave',id) },
  }
}

export function killShell(id: string) {
  clearTimeout(timers.get(id))
  shells.delete(id)
  if (socket?.readyState === WebSocket.OPEN) post('kill',id)
  else { doomed.add(id); connect() }
}

export const shell = (id: string) => shells.get(id)
export const onSettled = (listener: typeof settled) => { settled = listener }
export function useShell(id: string) {
  return useSyncExternalStore(listener => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },() => shells.get(id))
}
