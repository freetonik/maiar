import { applyPatch, createTwoFilesPatch } from 'diff'
import bases from './demo/minifeed-bases.json' with { type: 'json' }
import { diffs, type History } from './file-history.ts'

// Keys are Git commit:path. Unchanged blobs refer to an earlier reconstructed version.
const originals: Record<string, string | undefined> = bases
const patches = new Map(Object.values(diffs).flatMap(({ base,tip,files }) =>
  files.map(file => [tip + ':' + file.path, {base,file}] as const)))

// Reconstruct from the bundled patches even when an earlier node was deleted.
const blobs = new Map<string,string>()
function contents(key: string): string | undefined {
  const cached = blobs.get(key)
  if (cached !== undefined) return cached
  const patch = patches.get(key)
  if (!patch) {
    const source = originals[key]
    return source && patches.has(source) ? contents(source) : source
  }
  const { base,file } = patch
  const before = file.status === 'Added' ? '' : contents(base + ':' + (file.rename ?? file.path))
  if (before === undefined) return undefined
  const text = applyPatch(before,file.hunks)
  if (text === false) throw new Error('Cannot reconstruct ' + key)
  blobs.set(key,text)
  return text
}

type Version = { id: string; name: string; path: string; text: string; step: History['steps'][number] }
export function versions(history: History) {
  const shown = new Set<string>()
  const parents = new Map<string, Version>()
  const results = history.steps.map((step,i) => {
    const name = (i+1) + ' · ' + step.title
    if (step.live) {
      const { before, after } = step.live
      if (!i || before !== history.steps[i-1].live?.after) {
        const id = 'before-' + step.id
        parents.set(id, { step, id, name:'Before ' + name, path:step.path, text:before })
      }
      return { step, id:step.id, name, path:step.path, text:after }
    }
    if (step.proposal) {
      if (!parents.has('original')) parents.set('original', { step, id: 'original', name: 'Original', path: step.path, text: step.proposal.before })
      return { step, id: step.id, name, path: step.path, text: step.proposal.source }
    }
    const { base, tip } = diffs[step.id]
    const path = step.rename ?? step.path
    const key = base + ':' + path
    const revision = tip + ':' + step.path
    const text = contents(revision)
    // Some single-change files in the replay only contain the diff hunks.
    if (text === undefined) return
    const source = originals[key]
    if (!parents.has(key) && !shown.has(key) && !(source && shown.has(source))) {
      parents.set(key, { step, id: key, name: 'Base · ' + base, path, text: step.status === 'Added' ? '' : contents(key)! })
    }
    shown.add(revision)
    return { step, id: step.id, name: name + ' · PR #' + step.pr, path: step.path, text }
  })
  return [...results.filter(v => v !== undefined),...parents.values()]
}

export function compareFiles(a: Version, b: Version) {
  const raw = createTwoFilesPatch(a.path, b.path, a.text, b.text)
  const hunks = raw.includes('@@ ') ? raw.slice(raw.indexOf('@@ ')) : ''
  const anchor = b.id !== b.step.id && a.id === a.step.id ? a.step : b.step
  return { anchor, path: b.path, hunks, added: hunks.match(/^\+/gm)?.length ?? 0, removed: hunks.match(/^-/gm)?.length ?? 0 }
}
