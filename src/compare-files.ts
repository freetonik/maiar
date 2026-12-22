import { createTwoFilesPatch } from 'diff'
import type { History } from './file-history.ts'

type Version = { id: string; name: string; path: string; text: string; step: History['steps'][number] }
export function versions(history: History) {
  const parents = new Map<string, Version>()
  const results = history.steps.map((step,i) => {
    if (step.omitted) return
    const name = (i+1) + ' · ' + step.title
    const { before, after } = step
    if (!i || before !== history.steps[i-1].after) {
      const id = 'before-' + step.id
      parents.set(id, { step, id, name:'Before ' + name, path:step.rename ?? step.path, text:before })
    }
    return { step, id:step.id, name, path:step.path, text:after }
  })
  return [...results.filter(v => v !== undefined),...parents.values()]
}

export function compareFiles(a: Version, b: Version) {
  const raw = createTwoFilesPatch(a.path, b.path, a.text, b.text)
  const hunks = raw.includes('@@ ') ? raw.slice(raw.indexOf('@@ ')) : ''
  const anchor = b.id !== b.step.id && a.id === a.step.id ? a.step : b.step
  return { anchor, path: b.path, hunks, added: hunks.match(/^\+/gm)?.length ?? 0, removed: hunks.match(/^-/gm)?.length ?? 0 }
}
