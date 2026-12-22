import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diffRows, excerpt } from '../src/diff-context.ts'
import { contextIds, turn } from '../src/graph.ts'
import { cards } from './graph-fixture.mjs'
import { livePrompt } from '../src/live.ts'

const rows = diffRows('@@ -8,2 +8,3 @@\n keep\n-old\n+one\n+two\n@@ -42 +43 @@\n-x\n+y\n')
const origin = { node: 'patch', index: 0, path: 'retry.ts', revision: 'Fix duplicate retries' }

test('a missing final newline marker does not move the next added line', () => {
  const rows = diffRows('@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n')
  assert.equal(excerpt(origin, rows, 3, 3).label, '+1')
  assert.equal(rows[2].before, undefined)
  assert.deepEqual(diffRows(''), [])
})

test('a range preserves added and removed sides, direction, whitespace, and hunk offsets', () => {
  const part = excerpt(origin, rows, 4, 2)
  assert.equal(part.text, '-old\n+one\n+two')
  assert.equal(part.label, '−9 +9–10')
  assert.equal(excerpt(origin, rows, 6, 6).label, '−42')
  assert.equal(excerpt(origin, rows, 7, 7).label, '+43')
  assert.equal(excerpt(origin, rows, 1, 1).text, ' keep')
  assert.equal(excerpt(origin, rows, 3, 7).text, '+one\n+two\n@@ -42 +43 @@\n-x\n+y')
})

test('the selected lines narrow the source context and survive sending as context for the live agent', () => {
  const selection = excerpt(origin, rows, 3, 4)
  const draft = { ...cards[0], id:'q', parents:['patch'], draft:['Claude'], excerpt:selection }
  const [prompt] = turn(cards,structuredClone(draft),'Review this',[],draft.draft)
  assert.deepEqual(prompt.excerpt, selection)
  assert.deepEqual(contextIds(prompt),['patch'])
  const byId = new Map(cards.map(c => [c.id,c]))
  const request = livePrompt(prompt,byId)
  assert.match(request,/\+one\n\+two/)
  assert.doesNotMatch(request,/old|keep/)
  const [excluded] = turn(cards,{ ...draft,omitParent:true },'Review this',[],draft.draft)
  assert.equal(excluded.excerpt,undefined)
  assert.doesNotMatch(livePrompt(excluded,byId),/\+one/)
})
