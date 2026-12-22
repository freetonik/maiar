import { contextIds, type Card } from './graph.ts'

export type Checkpoint = {
  id: string
  kind: 'initial' | 'manual' | 'agent'
  at: number
  agent?: string
  node?: string
  before?: string
}

export type CheckoutStatus = {
  checkpoints: Checkpoint[]
  current: string | null
  dirty: boolean
}

export type RunCheckpoints = { before?: string; after?: string }

export function checkpointsByNode(items: Checkpoint[]) {
  const runs = new Map<string, RunCheckpoints>()
  for (const item of items) {
    if (item.kind === 'agent' && item.node && !runs.has(item.node)) {
      runs.set(item.node, { before: item.before, after: item.id })
    }
  }
  return runs
}

export const shortCheckpoint = (id: string) => id.slice(0, 7)

export function historicalContext(draft: Card, runs: Map<string, RunCheckpoints>, status?: CheckoutStatus) {
  return contextIds(draft)
    .map(id => runs.get(id)?.after).find(id => id && (id !== status?.current || status?.dirty))
}
