import { createTwoFilesPatch } from 'diff'
import type { History } from './file-history.ts'
import { agentLabel } from './graph.ts'

type Version = { id: string; name: string; path: string; textId?: string; step: History['steps'][number] }
export function versions(history: History) {
  const parents = new Map<string, Version>()
  const results = history.steps.map((step,i) => {
    if (step.omitted) return
    const name = (i+1) + ' · ' + (step.agent ? agentLabel(step.agent) + ' · ' : '') + step.title
    const { beforeId, afterId } = step
    if (!i || !beforeId || !history.steps[i-1].afterId || beforeId !== history.steps[i-1].afterId) {
      const id = 'before-' + step.id
      parents.set(id, { step, id, name:'Before ' + name, path:step.rename ?? step.path, textId:beforeId })
    }
    return { step, id:step.id, name, path:step.path, textId:afterId }
  })
  return [...results.filter(v => v !== undefined),...parents.values()]
}

export function compareFiles(a: Version, b: Version, before: string, after: string) {
  const raw = createTwoFilesPatch(a.path, b.path, before, after)
  const hunks = raw.includes('@@ ') ? raw.slice(raw.indexOf('@@ ')) : ''
  const anchor = b.id !== b.step.id && a.id === a.step.id ? a.step : b.step
  return { anchor, path: b.path, hunks, added: hunks.match(/^\+/gm)?.length ?? 0, removed: hunks.match(/^-/gm)?.length ?? 0 }
}
