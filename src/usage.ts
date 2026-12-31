import type { Card } from './graph.ts'

export type Usage = { input: number; cached: number; output: number; thinking: number }

// A resumed Codex session reports its running total. Keep that total, and show only what this reply added.
export function replyUsage(agent: Card['agent'], reported?: Usage, resumed = false, before?: Usage): Pick<Card,'usage'|'sessionUsage'> {
  if (agent !== 'Codex' || !reported) return { usage:reported }
  if (!resumed) return { usage:reported, sessionUsage:reported }
  const usage = before && { input:reported.input-before.input, cached:reported.cached-before.cached,
    output:reported.output-before.output, thinking:reported.thinking-before.thinking }
  // Better to show nothing than a wrong number.
  return { usage:usage && Object.values(usage).every(n => n >= 0) ? usage : undefined, sessionUsage:reported }
}

export function tokens(n: number) {
  if (n < 1000) return String(n)
  const [value,unit] = n < 999_500 ? [n/1000,'k'] : [n/1e6,'M']
  return (value < 9.95 ? value.toFixed(1).replace(/\.0$/,'') : Math.round(value)) + unit
}

export function duration(ms: number) {
  const s = Math.max(1,Math.round(ms/1000)), m = Math.floor(s/60)
  if (s < 60) return s + 's'
  return m < 60 ? m + 'm' + (s%60 ? ' ' + s%60 + 's' : '') : Math.floor(m/60) + 'h' + (m%60 ? ' ' + m%60 + 'm' : '')
}

export const bytes = (n: number) => n < 1024 ? n + ' B' : n < 1024**2 ? Math.round(n/1024) + ' KB' : (n/1024**2).toFixed(1) + ' MB'
