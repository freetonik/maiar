import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contextIds, moveCards } from '../src/graph.ts'
import { cards } from './graph-fixture.mjs'
import { groupLayout, remainingGroups } from '../src/groups.ts'

const [start, plan, checks, patch] = cards
const group = { id:'review', name:'Planning', members:[plan.id,checks.id], collapsed:true }

test('a folded group joins repeated outside links and leaves the original graph intact', () => {
  const saved = structuredClone(cards)
  const { shown, layout, hidden } = groupLayout(cards,[group])
  assert.deepEqual(shown,[start,patch])
  assert.equal(layout.length,3)
  assert.equal(hidden.get(plan.id),hidden.get(checks.id))
  assert.deepEqual(layout.find(c => c.id === group.id).parents,[start.id])
  assert.deepEqual(layout.find(c => c.id === patch.id).parents,[group.id])
  assert.deepEqual(contextIds(patch),[plan.id,checks.id])
  assert.deepEqual(cards,saved)
  assert.deepEqual(groupLayout(cards,[{...group,collapsed:false}]).layout,cards)
})

test('internal edges disappear and outside context still points to the original node on expand', () => {
  const draft = { ...start, id:'draft', draft:['Claude'], parents:[], refs:[plan.id] }
  const first = { ...group, members:[start.id,plan.id] }
  const { layout } = groupLayout([...cards,draft],[first])
  assert.deepEqual(layout.find(c => c.id === group.id).parents,[])
  assert.deepEqual(layout.find(c => c.id === draft.id).refs,[group.id])
  assert.deepEqual(contextIds(draft),[plan.id])
})

test('dragging a folded group translates all members and leaves other nodes in place', () => {
  const before = groupLayout(cards,[group])
  const origins = new Map(before.frames[0].members.map(c => [c.id,c]))
  const moved = moveCards(cards,origins,{x:60,y:-40})
  const after = groupLayout(moved,[group])
  assert.equal(after.hidden.get(plan.id).x,before.hidden.get(plan.id).x+60)
  assert.equal(after.hidden.get(checks.id).y,before.hidden.get(checks.id).y-40)
  assert.equal(moved[1].y-moved[2].y,plan.y-checks.y)
  assert.equal(moved[0],start)
  assert.equal(moved[3],patch)
})

test('a partial session keeps its members visible and deletion removes undersized groups', () => {
  const partial = [start,plan]
  assert.deepEqual(groupLayout(partial,[group]).shown,partial)
  assert.deepEqual(remainingGroups([group],new Set([plan.id])),[])
  assert.deepEqual(remainingGroups([{...group,members:[start.id,...group.members]}],new Set([start.id])),[group])
})
