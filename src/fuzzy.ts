export type Range = [number, number]
export type Match = { score: number; ranges: Range[] }
export type MatchOptions = { path?: boolean }

const MATCH = 16
const BONUS_CONSECUTIVE = 36
const BONUS_SLASH = 36
const BONUS_START = 32
const BONUS_DELIM = 28
const BONUS_CAMEL = 22
const BONUS_BASENAME = 32
const BONUS_IN_BASENAME = 48
const BONUS_CASE = 2
const BONUS_EXACT_SUBSTRING = 50
const BONUS_EXACT_FULL = 80
const BONUS_EXACT_BASE = 60
const PENALTY_GAP_START = 6
const PENALTY_GAP_EXTEND = 1
const NEG_INF = -1e9 | 0
const MAX_DP_LEN = 512
const MAX_QUERY_LEN = 64

let scoreBuf = new Int32Array(0)
let prevBuf = new Int32Array(0)

function ensureBuf(size: number) {
  if (scoreBuf.length < size) {
    const cap = Math.max(size, scoreBuf.length * 2, 4096)
    scoreBuf = new Int32Array(cap)
    prevBuf = new Int32Array(cap)
  }
}

const isSep = (c: number) => c === 47 || c === 92
const isDelim = (c: number) =>
  c === 32 || c === 45 || c === 95 || c === 46 || c === 58 || c === 40 || c === 41 || c === 91 || c === 93 || c === 44 || c === 59
const isUpper = (c: number) => c >= 65 && c <= 90
const isLower = (c: number) => c >= 97 && c <= 122
const isDigit = (c: number) => c >= 48 && c <= 57

function charBonus(text: string, j: number, baseStart: number, isPath: boolean) {
  const bonus = isPath && j >= baseStart ? BONUS_BASENAME : 0
  if (j === 0) return bonus + BONUS_START
  const prev = text.charCodeAt(j - 1)
  if (isSep(prev)) return bonus + BONUS_SLASH
  if (isDelim(prev)) return bonus + BONUS_DELIM
  const curr = text.charCodeAt(j)
  if ((isLower(prev) && isUpper(curr)) || (!isDigit(prev) && isDigit(curr))) return bonus + BONUS_CAMEL
  if (isUpper(prev) && isUpper(curr) && j + 1 < text.length && isLower(text.charCodeAt(j + 1))) return bonus + BONUS_CAMEL
  return bonus
}

function finalizeScore(score: number, ranges: Range[], text: string, baseStart: number, isPath: boolean) {
  if (isPath && ranges.length && ranges[0][0] >= baseStart) score += BONUS_IN_BASENAME
  if (ranges.length === 1) {
    const [start, end] = ranges[0]
    score += BONUS_EXACT_SUBSTRING
    if (start === 0 && end === text.length) score += BONUS_EXACT_FULL
    else if (isPath && start === baseStart && (end === text.length || text.charCodeAt(end) === 46)) score += BONUS_EXACT_BASE
  }
  return score - Math.min(text.length, 48)
}

function coalesce(indices: number[]): Range[] {
  const ranges: Range[] = []
  for (const idx of indices) {
    const last = ranges[ranges.length - 1]
    if (last && last[1] === idx) last[1] = idx + 1
    else ranges.push([idx, idx + 1])
  }
  return ranges
}

function mergeRanges(all: Range[]): Range[] {
  if (all.length <= 1) return all
  const sorted = [...all].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const out: Range[] = [[sorted[0][0], sorted[0][1]]]
  for (let i = 1; i < sorted.length; i++) {
    const [s, e] = sorted[i]
    const last = out[out.length - 1]
    if (s <= last[1]) {
      if (e > last[1]) last[1] = e
    } else out.push([s, e])
  }
  return out
}

function runDp(query: string, qLower: string, text: string, tLower: string, firstIdx: number, lastIdx: number, baseStart: number, isPath: boolean): Match {
  const qLen = query.length
  const w = lastIdx - firstIdx + 1
  ensureBuf(qLen * w)
  const D = scoreBuf
  const P = prevBuf
  const q0 = qLower.charCodeAt(0)
  const q0Raw = query.charCodeAt(0)

  for (let col = 0; col < w; col++) {
    const j = firstIdx + col
    if (tLower.charCodeAt(j) === q0) {
      const lead = isPath && j >= baseStart ? Math.min(j - baseStart, 12) : Math.min(j, 12)
      D[col] = MATCH + charBonus(text, j, baseStart, isPath) + (text.charCodeAt(j) === q0Raw ? BONUS_CASE : 0) - lead
    } else {
      D[col] = NEG_INF
    }
  }

  for (let i = 1; i < qLen; i++) {
    const prevRow = (i - 1) * w
    const row = i * w
    const qc = qLower.charCodeAt(i)
    const qRaw = query.charCodeAt(i)
    let bestGap = NEG_INF
    let bestGapCol = -1
    for (let col = 0; col < w; col++) {
      if (bestGap > NEG_INF) bestGap -= PENALTY_GAP_EXTEND
      if (col >= 2) {
        const cand = D[prevRow + col - 2]
        if (cand > NEG_INF) {
          const g = cand - PENALTY_GAP_START
          if (g >= bestGap) { bestGap = g; bestGapCol = col - 2 }
        }
      }
      const j = firstIdx + col
      if (col < i || tLower.charCodeAt(j) !== qc) {
        D[row + col] = NEG_INF
        continue
      }
      const consec = D[prevRow + col - 1]
      const consecScore = consec > NEG_INF ? consec + BONUS_CONSECUTIVE : NEG_INF
      let prevScore: number
      let prevCol: number
      if (consecScore >= bestGap) { prevScore = consecScore; prevCol = col - 1 }
      else { prevScore = bestGap; prevCol = bestGapCol }
      if (prevScore <= NEG_INF) {
        D[row + col] = NEG_INF
        continue
      }
      D[row + col] = prevScore + MATCH + charBonus(text, j, baseStart, isPath) + (text.charCodeAt(j) === qRaw ? BONUS_CASE : 0)
      P[row + col] = prevCol
    }
  }

  const lastRow = (qLen - 1) * w
  let bestScore = NEG_INF
  let bestCol = -1
  for (let col = qLen - 1; col < w; col++) {
    const s = D[lastRow + col]
    if (s > bestScore) { bestScore = s; bestCol = col }
  }

  const indices = new Array<number>(qLen)
  let col = bestCol
  for (let i = qLen - 1; i >= 0; i--) {
    indices[i] = firstIdx + col
    if (i > 0) col = P[i * w + col]
  }
  const ranges = coalesce(indices)
  return { score: finalizeScore(bestScore, ranges, text, baseStart, isPath), ranges }
}

function matchSingle(query: string, text: string, isPath: boolean): Match | null {
  const qLen = query.length
  const tLen = text.length
  if (!qLen) return { score: 0, ranges: [] }
  if (qLen > tLen) return null
  const qLower = query.toLowerCase()
  const tLower = text.toLowerCase()
  const baseStart = isPath ? Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\')) + 1 : 0

  if (qLen === 1) {
    const qc = qLower.charCodeAt(0)
    const qRaw = query.charCodeAt(0)
    let bestScore = NEG_INF
    let bestIdx = -1
    for (let j = 0; j < tLen; j++) {
      if (tLower.charCodeAt(j) !== qc) continue
      const lead = isPath && j >= baseStart ? Math.min(j - baseStart, 12) : Math.min(j, 12)
      const s = MATCH + charBonus(text, j, baseStart, isPath) + (text.charCodeAt(j) === qRaw ? BONUS_CASE : 0) - lead
      if (s > bestScore) { bestScore = s; bestIdx = j }
    }
    if (bestIdx === -1) return null
    const ranges: Range[] = [[bestIdx, bestIdx + 1]]
    return { score: finalizeScore(bestScore, ranges, text, baseStart, isPath), ranges }
  }

  let qi = 0
  let firstIdx = -1
  let forwardEnd = -1
  let qc = qLower.charCodeAt(0)
  for (let j = 0; j < tLen; j++) {
    if (tLower.charCodeAt(j) === qc) {
      if (qi === 0) firstIdx = j
      qi++
      if (qi === qLen) { forwardEnd = j; break }
      qc = qLower.charCodeAt(qi)
    }
  }
  if (forwardEnd === -1) return null

  if (tLen <= MAX_DP_LEN && qLen <= MAX_QUERY_LEN) {
    const lastChar = qLower.charCodeAt(qLen - 1)
    let lastIdx = tLen - 1
    while (lastIdx > forwardEnd && tLower.charCodeAt(lastIdx) !== lastChar) lastIdx--
    return runDp(query, qLower, text, tLower, firstIdx, lastIdx, baseStart, isPath)
  }

  // Long text or query: prefer an exact substring occurrence, else DP on the tightest subsequence window.
  let subIdx = tLower.indexOf(qLower, firstIdx)
  if (subIdx !== -1) {
    let bestSub = subIdx
    let bestSubScore = NEG_INF
    for (let tries = 0; subIdx !== -1 && tries < 8; tries++) {
      const lead = isPath && subIdx >= baseStart ? Math.min(subIdx - baseStart, 12) : Math.min(subIdx, 12)
      let s = MATCH * qLen + BONUS_CONSECUTIVE * (qLen - 1) - lead
      for (let k = 0; k < qLen; k++) {
        s += charBonus(text, subIdx + k, baseStart, isPath) + (text.charCodeAt(subIdx + k) === query.charCodeAt(k) ? BONUS_CASE : 0)
      }
      if (s > bestSubScore) { bestSubScore = s; bestSub = subIdx }
      subIdx = tLower.indexOf(qLower, subIdx + 1)
    }
    const ranges: Range[] = [[bestSub, bestSub + qLen]]
    return { score: finalizeScore(bestSubScore, ranges, text, baseStart, isPath), ranges }
  }

  const indices = new Array<number>(qLen)
  let bi = qLen - 1
  for (let j = forwardEnd; j >= firstIdx && bi >= 0; j--) {
    if (tLower.charCodeAt(j) === qLower.charCodeAt(bi)) {
      indices[bi] = j
      bi--
    }
  }
  const winStart = Math.max(0, indices[0] - 16)
  const winEnd = Math.min(tLen - 1, forwardEnd + 16)
  if (winEnd - winStart + 1 <= MAX_DP_LEN && qLen <= MAX_QUERY_LEN) {
    return runDp(query, qLower, text, tLower, winStart, winEnd, baseStart, isPath)
  }
  const ranges = coalesce(indices)
  let score = MATCH * qLen
  for (let k = 0; k < qLen; k++) {
    score += charBonus(text, indices[k], baseStart, isPath)
    if (k > 0) {
      const gap = indices[k] - indices[k - 1] - 1
      score += gap === 0 ? BONUS_CONSECUTIVE : -(PENALTY_GAP_START + (gap - 1) * PENALTY_GAP_EXTEND)
    }
  }
  return { score: finalizeScore(score, ranges, text, baseStart, isPath), ranges }
}

export function fuzzyMatch(query: string, text: string, options?: MatchOptions): Match | null {
  const trimmed = query.trim()
  if (!trimmed) return { score: 0, ranges: [] }
  const isPath = !!options?.path
  const direct = matchSingle(trimmed, text, isPath)
  if (direct) return direct
  const tokens = trimmed.split(/\s+/)
  if (tokens.length <= 1) return null
  let total = -20
  const ranges: Range[] = []
  for (const token of tokens) {
    const m = matchSingle(token, text, isPath)
    if (!m) return null
    total += m.score
    for (const r of m.ranges) ranges.push(r)
  }
  return { score: total, ranges: mergeRanges(ranges) }
}

export function fuzzyRank<T>(
  query: string,
  items: readonly T[],
  getText: (item: T) => string,
  options?: MatchOptions & { limit?: number },
): { item: T; score: number; ranges: Range[] }[] {
  const trimmed = query.trim()
  const limit = options?.limit
  if (!trimmed) {
    const slice = limit !== undefined ? items.slice(0, limit) : items
    return slice.map(item => ({ item, score: 0, ranges: [] }))
  }
  const hits: { item: T; score: number; ranges: Range[]; order: number }[] = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const m = fuzzyMatch(trimmed, getText(item), options)
    if (m) hits.push({ item, score: m.score, ranges: m.ranges, order: i })
  }
  hits.sort((a, b) => b.score - a.score || a.order - b.order)
  const out = limit !== undefined ? hits.slice(0, limit) : hits
  return out.map(({ item, score, ranges }) => ({ item, score, ranges }))
}

export function excerpt(text: string, ranges: Range[], maxLength = 96): { text: string; ranges: Range[] } {
  if (!text) return { text: '', ranges: [] }
  if (text.length <= maxLength) return { text, ranges }
  const anchor = ranges.length ? ranges[0][0] : 0
  let start = Math.max(0, Math.min(anchor - Math.floor(maxLength * 0.3), text.length - maxLength))
  if (start > 0) {
    const space = text.indexOf(' ', start)
    if (space !== -1 && space < anchor && space - start < 14) start = space + 1
  }
  const end = Math.min(text.length, start + maxLength)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < text.length ? '…' : ''
  const shift = prefix.length - start
  const clipped: Range[] = []
  for (const [s, e] of ranges) {
    if (e <= start || s >= end) continue
    clipped.push([Math.max(s, start) + shift, Math.min(e, end) + shift])
  }
  return { text: prefix + text.slice(start, end) + suffix, ranges: clipped }
}
