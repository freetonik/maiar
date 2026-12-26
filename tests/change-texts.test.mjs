import { test } from 'node:test'
import assert from 'node:assert/strict'
import { convertChanges, referencedTexts } from '../src/change-texts.ts'

test('converts legacy changes, deduplicates texts and preserves converted and omitted entries', async () => {
  const existing = { path:'existing', beforeId:'old', afterId:'new', hunks:'', added:0, removed:0 }
  const omitted = { path:'omitted', omitted:'too large', hunks:'', added:0, removed:0 }
  const input = [{path:'a', before:'', after:'same', hunks:'h', added:1, removed:0},
    {path:'b', before:'same', after:'', rename:'c', hunks:'', added:0, removed:1}, existing, omitted]
  const { changes, texts } = await convertChanges(input)
  assert.deepEqual(changes.map(c => c.path), ['a','b','existing','omitted'])
  assert.equal(texts.size, 2)
  assert.equal(texts.get(changes[0].beforeId), '')
  assert.equal(texts.get(changes[0].afterId), 'same')
  assert.equal(changes[0].afterId, changes[1].beforeId)
  assert.equal(changes[1].rename, 'c')
  assert.equal(changes[2], existing)
  assert.equal(changes[3], omitted)
  assert.deepEqual(referencedTexts([{changes}]), new Set([changes[0].beforeId, changes[0].afterId, 'old', 'new']))
})
