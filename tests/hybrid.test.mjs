import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alternatives, contextIds, related, size, turn } from '../src/graph.ts'
import { cards } from './graph-fixture.mjs'
const draft = { id: 'draft', x: 8000, y: 0, parents: ['analysis'], refs: ['tests'], draft: ['Codex','Claude'], session: 'plan' }

test('a joint prompt continues one branch and produces independently addressable results', () => {
  const [prompt, cost, frame] = turn(cards, draft, 'Review both', draft.refs, draft.draft)
  assert.deepEqual(contextIds(prompt), ['analysis','tests'])
  assert.deepEqual(prompt.parents, ['analysis'])
  assert.deepEqual([cost.agent, frame.agent], ['Codex','Claude'])
  assert.ok(frame.y >= cost.y + size(cost).h)
  const history = [...cards,prompt,cost,frame]
  assert.deepEqual(alternatives(history,cost), [cost,frame])
  const [follow] = turn(history,{ x:9000, y:0 },'Follow up',[],['Claude'],frame)
  assert.deepEqual(follow.parents, [frame.id])
  assert.ok(!related([...history,follow],cost.id).has(follow.id))
  assert.ok(!related(history,'tests').has(prompt.id))
})
