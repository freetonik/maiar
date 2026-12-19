import { applyPatch, createTwoFilesPatch } from 'diff'
import bases from './demo/minifeed-bases.json' with { type: 'json' }
import { diffs, type History } from './file-history.ts'

// Keys are Git commit:path. Unchanged blobs refer to an earlier reconstructed version.
const originals: Record<string, string> = bases
type Version = { id: string; name: string; path: string; text: string; step: History['steps'][number] }
export function versions(history: History) {
  const blobs = new Map<string, string>()
  const parents = new Map<string, Version>()
  const results = history.steps.map((step,i) => {
    const name = (i+1) + ' · ' + step.title
    if (step.proposal) {
      if (!parents.has('original')) parents.set('original', { step, id: 'original', name: 'Original', path: step.path, text: step.proposal.before })
      return { step, id: step.id, name, path: step.path, text: step.proposal.source }
    }
    const { base, tip, files } = diffs[step.id]
    const path = step.rename ?? step.path
    const key = base + ':' + path
    const source = originals[key]
    const before = step.status === 'Added' ? '' : blobs.get(key) ?? blobs.get(source) ?? source
    const text = applyPatch(before, files[step.index].hunks)
    if (text === false) throw new Error('Cannot reconstruct ' + step.path + ' at ' + tip)
    if (!parents.has(key) && !blobs.has(key) && !blobs.has(source)) {
      parents.set(key, { step, id: key, name: 'Base · ' + base, path, text: before })
    }
    blobs.set(tip + ':' + step.path, text)
    return { step, id: step.id, name: name + ' · PR #' + step.pr, path: step.path, text }
  })
  return [...results,...parents.values()]
}

export function compareFiles(a: Version, b: Version) {
  const raw = createTwoFilesPatch(a.path, b.path, a.text, b.text)
  const hunks = raw.includes('@@ ') ? raw.slice(raw.indexOf('@@ ')) : ''
  const anchor = b.id !== b.step.id && a.id === a.step.id ? a.step : b.step
  return { anchor, path: b.path, hunks, added: hunks.match(/^\+/gm)?.length ?? 0, removed: hunks.match(/^-/gm)?.length ?? 0 }
}
