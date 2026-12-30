import { test } from 'node:test'
import assert from 'node:assert/strict'
import { excerpt, fuzzyMatch, fuzzyRank } from '../src/fuzzy.ts'

function extract(text, ranges) {
  return ranges.map(([s, e]) => text.slice(s, e)).join('')
}

test('empty or whitespace query matches with zero score and no ranges', () => {
  assert.deepEqual(fuzzyMatch('', 'anything'), { score: 0, ranges: [] })
  assert.deepEqual(fuzzyMatch('   ', 'anything'), { score: 0, ranges: [] })
})

test('returns null when characters are missing or out of order for a single token', () => {
  assert.equal(fuzzyMatch('xyz', 'abc'), null)
  assert.equal(fuzzyMatch('ba', 'ab'), null)
  assert.equal(fuzzyMatch('longer', 'short'), null)
})

test('returns accurate half-open ranges matching the query case-insensitively', () => {
  const m = fuzzyMatch('pal', 'src/Palette.tsx', { path: true })
  assert.ok(m)
  assert.deepEqual(m.ranges, [[4, 7]])
  assert.equal(extract('src/Palette.tsx', m.ranges).toLowerCase(), 'pal')

  const split = fuzzyMatch('mp', 'model-picker.tsx', { path: true })
  assert.ok(split)
  assert.deepEqual(split.ranges, [[0, 1], [6, 7]])
  assert.equal(extract('model-picker.tsx', split.ranges).toLowerCase(), 'mp')
})

test('prefers word starts and camelCase boundaries over mid-word matches', () => {
  const boundary = fuzzyMatch('gp', 'graph-picker')
  const midWord = fuzzyMatch('gp', 'grouping')
  assert.ok(boundary && midWord)
  assert.ok(boundary.score > midWord.score)

  const camel = fuzzyMatch('of', 'openFile')
  const flat = fuzzyMatch('of', 'portfolio')
  assert.ok(camel && flat)
  assert.deepEqual(camel.ranges, [[0, 1], [4, 5]])
  assert.ok(camel.score > flat.score)
})

test('prefers consecutive runs and exact substrings over scattered characters', () => {
  const exact = fuzzyMatch('fuzzy', 'src/fuzzy.ts', { path: true })
  const scattered = fuzzyMatch('fuzzy', 'src/f_u_z_z_y.ts', { path: true })
  assert.ok(exact && scattered)
  assert.ok(exact.score > scattered.score)
  assert.deepEqual(exact.ranges, [[4, 9]])

  const laterExact = fuzzyMatch('cat', 'concat cat')
  assert.ok(laterExact)
  assert.deepEqual(laterExact.ranges, [[7, 10]])
})

test('prefers basename hits over directory hits for paths', () => {
  const ranked = fuzzyRank('palette', [
    'palette/src/index.ts',
    'src/components/palette.tsx',
    'src/palette-old/view.ts',
  ], p => p, { path: true })
  assert.equal(ranked[0].item, 'src/components/palette.tsx')
  assert.deepEqual(ranked[0].ranges, [[15, 22]])

  const stem = fuzzyRank('graph', [
    'src/graph-fixture.mjs',
    'src/graph.ts',
    'graph/readme.md',
  ], p => p, { path: true })
  assert.equal(stem[0].item, 'src/graph.ts')

  const deepBase = fuzzyMatch('p', 'packages/deep/nested/folder/structure/p_item.ts', { path: true })
  const shallowDir = fuzzyMatch('p', 'p/a.ts', { path: true })
  assert.ok(deepBase && shallowDir)
  assert.ok(deepBase.score > shallowDir.score)
})

test('supports space-separated multi-token queries across segments', () => {
  const m = fuzzyMatch('src pal', 'src/palette.tsx', { path: true })
  assert.ok(m)
  assert.deepEqual(m.ranges, [[0, 3], [4, 7]])

  const swapped = fuzzyMatch('pal src', 'src/palette.tsx', { path: true })
  assert.ok(swapped)
  assert.deepEqual(swapped.ranges, [[0, 3], [4, 7]])

  assert.equal(fuzzyMatch('src missing', 'src/palette.tsx', { path: true }), null)
})

test('ranking is deterministic and preserves input order on ties', () => {
  const items = ['alpha-1', 'alpha-2', 'alpha-3']
  const first = fuzzyRank('alpha', items, s => s)
  const second = fuzzyRank('alpha', items, s => s)
  assert.deepEqual(first, second)
  assert.deepEqual(first.map(r => r.item), items)
})

test('handles single-character queries and long body text fast and accurately', () => {
  const single = fuzzyMatch('p', 'src/palette.tsx', { path: true })
  assert.ok(single)
  assert.deepEqual(single.ranges, [[4, 5]])

  const body = 'lorem ipsum '.repeat(100) + 'targetKeyword here ' + 'dolor sit '.repeat(100)
  const hit = fuzzyMatch('targetkeyword', body)
  assert.ok(hit)
  assert.equal(extract(body, hit.ranges).toLowerCase(), 'targetkeyword')

  const ex = excerpt(body, hit.ranges, 60)
  assert.ok(ex.text.startsWith('…'))
  assert.ok(ex.text.endsWith('…'))
  assert.equal(extract(ex.text, ex.ranges).toLowerCase(), 'targetkeyword')
})

test('stays fast across 20,000 file paths', () => {
  const paths = Array.from({ length: 20000 }, (_, i) => `packages/pkg-${i % 80}/src/mod-${i % 250}/file-${i}.ts`)
  paths[17321] = 'src/palette.tsx'
  const start = performance.now()
  const ranked = fuzzyRank('pal', paths, p => p, { path: true, limit: 60 })
  const elapsed = performance.now() - start
  assert.equal(ranked.length, 60)
  assert.equal(ranked[0].item, 'src/palette.tsx')
  assert.ok(elapsed < 250, `Expected <250ms, took ${elapsed.toFixed(1)}ms`)
})
