export type DiffSource = {
  node: string; path: string; index: number; revision: string; pair?: [string, string]
}
export type Excerpt = DiffSource & { start: number; end: number; label: string; text: string }
export type DiffRow = { raw: string; before?: number; after?: number }

export function diffRows(hunks: string): DiffRow[] {
  if (!hunks) return []
  let before = 0, after = 0
  return hunks.replace(/\n$/, '').split('\n').map(raw => {
    if (raw.startsWith('\\')) return { raw }
    const range = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/)
    if (range) {
      before = Number(range[1])
      after = Number(range[2])
      return { raw }
    }
    return { raw, before: raw[0] === '+' ? undefined : before++, after: raw[0] === '-' ? undefined : after++ }
  })
}

export function excerpt(source: DiffSource, rows: DiffRow[], a: number, b: number): Excerpt {
  const start = Math.min(a,b), end = Math.max(a,b)
  const selected = rows.slice(start,end+1)
  function range(side: 'before' | 'after', prefix: string) {
    const numbers = selected.map(row => row[side]).filter(n => n !== undefined)
    if (!numbers.length) return ''
    return prefix + numbers[0] + (numbers.length > 1 ? '–' + numbers.at(-1) : '')
  }
  const removed = selected.some(row => row.raw.startsWith('-'))
  const label = [removed && range('before','−'), range('after', selected.some(row => row.raw.startsWith('+')) ? '+' : 'L')].filter(Boolean).join(' ')
  return { ...source, start, end, label, text: selected.map(row => row.raw).join('\n') }
}
