import type { LiveDiff, LegacyDiff } from './file-history.ts'

export async function convertChanges(changes: (LiveDiff | LegacyDiff)[]) {
  const texts = new Map<string, string>()
  const converted = await Promise.all(changes.map(async change => {
    if (!('before' in change) && !('after' in change)) return change
    const { before, after, ...rest } = change as LegacyDiff
    async function add(text: string | undefined) {
      if (text === undefined) return undefined
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
      const id = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
      texts.set(id, text)
      return id
    }
    const [beforeId, afterId] = await Promise.all([add(before), add(after)])
    return { ...rest, ...(beforeId !== undefined && { beforeId }), ...(afterId !== undefined && { afterId }) }
  }))
  return { changes:converted, texts }
}

export function referencedTexts(cards: { changes?: LiveDiff[] }[]) {
  return new Set(cards.flatMap(card => card.changes?.flatMap(change => [change.beforeId, change.afterId].filter((id): id is string => id !== undefined)) ?? []))
}
