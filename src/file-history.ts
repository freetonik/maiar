import type { Card } from './graph.ts'

export type FileDiff = { path: string; hunks: string; added: number; removed: number; status?: string; rename?: string }
export type LiveDiff = FileDiff & { beforeId?: string; afterId?: string; omitted?: string }
export type LegacyDiff = FileDiff & { before?: string; after?: string; omitted?: string }

type Step = LiveDiff & { id: string; index: number; title: string; agent?: string }
export type History = { path: string; steps: Step[] }

export function fileHistories(cards: Card[]): History[] {
  const paths = new Map<string, History>()
  for (const card of cards) {
    card.changes?.forEach((file, index) => {
      const old = file.rename || file.path
      const history = paths.get(old) ?? { path: old, steps: [] }
      history.steps.push({ ...file, id: card.id, title: card.title, agent: card.agent, index })
      history.path = file.path
      paths.delete(old)
      paths.set(file.path, history)
    })
  }
  return [...paths.values()].sort((a,b) => b.steps.length - a.steps.length || a.path.localeCompare(b.path))
}
