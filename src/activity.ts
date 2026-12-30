import { useSyncExternalStore } from 'react'

export type Activity = { kind: 'tool' | 'text' | 'thinking'; label: string }

// Live progress is not part of the saved canvas, so it bypasses the project state.
const feeds = new Map<string, Activity[]>()
const listeners = new Set<() => void>()
const none: Activity[] = []

export function report(id: string, activity?: Activity) {
  if (activity) feeds.set(id,[...feeds.get(id) ?? none,activity].slice(-40))
  else feeds.delete(id)
  for (const listener of listeners) listener()
}

export function useActivity(id: string) {
  return useSyncExternalStore(listener => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },() => feeds.get(id) ?? none)
}

// Browsers allow six connections to one server, and every run holds one. Keep one for everything else.
export const maxRuns = 5
export function slots(max: number) {
  let used = 0
  const waiting: (() => void)[] = []
  return {
    async take(signal: AbortSignal) {
      signal.throwIfAborted()
      if (used < max) { used++; return }
      await new Promise<void>((resolve,reject) => {
        const quit = () => { waiting.splice(waiting.indexOf(turn),1); reject(signal.reason) }
        const turn = () => { signal.removeEventListener('abort',quit); resolve() }
        waiting.push(turn)
        signal.addEventListener('abort',quit,{ once:true })
      })
    },
    // Hands the slot to the next in line.
    release() {
      const next = waiting.shift()
      if (next) next()
      else used--
    },
  }
}
export const runSlots = slots(maxRuns)

// Newline-delimited JSON. A run ends with one result line.
export async function readRun<T>(response: Response, activity: (a: Activity) => void): Promise<T> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    buffer += value ?? ''
    const lines = buffer.split('\n')
    buffer = done ? '' : lines.pop()!
    for (const line of lines) {
      if (!line.trim()) continue
      const event = JSON.parse(line)
      if (event.activity) activity(event.activity)
      else if ('result' in event) return event.result
      else return event
    }
    if (done) throw new Error('The connection closed before the agent finished.')
  }
}
