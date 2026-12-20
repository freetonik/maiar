import snapshots from './demo/minifeed-diffs.json' with { type: 'json' }
import type { Card } from './graph.ts'

export type FileDiff = { path: string; hunks: string; added: number; removed: number; status?: string; rename?: string }
export type LiveDiff = FileDiff & { before: string; after: string }
export const diffs: Record<string, { base: string; tip: string; files: FileDiff[] }> = snapshots

type Proposal = { path: string; before: string; source: string; changes: { sign: string }[] }
type Step = Pick<FileDiff,'path'|'added'|'removed'|'status'|'rename'> & {
  id: string; index: number; title: string; pr?: number; proposal?: Proposal; live?: LiveDiff
}
export type History = { path: string; steps: Step[] }

export function fileHistories(cards: Card[], proposals: Proposal[][]): History[] {
  const paths = new Map<string, History>()
  for (const card of cards) {
    const files = card.changes ?? diffs[card.id]?.files ?? (card.kind === 'patch' ? proposals[card.version ?? 0] : [])
    files.forEach((file: FileDiff | Proposal, index: number) => {
      const old = 'rename' in file && file.rename || file.path
      const history = paths.get(old) ?? { path: old, steps: [] }
      const details = 'changes' in file
        ? { proposal: file, added: file.changes.filter(l => l.sign === '+').length, removed: file.changes.filter(l => l.sign === '-').length }
        : { added: file.added, removed: file.removed, status: file.status, rename: file.rename }
      history.steps.push({ id: card.id, title: card.title, pr: card.pr, index, path: file.path, live: card.changes?.[index], ...details })
      history.path = file.path
      paths.delete(old)
      paths.set(file.path, history)
    })
  }
  return [...paths.values()].sort((a,b) => b.steps.length - a.steps.length || a.path.localeCompare(b.path))
}
