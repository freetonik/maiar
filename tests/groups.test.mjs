import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contextIds, moveCards } from '../src/graph.ts'
import { cards } from './graph-fixture.mjs'
import { dragNodes, dropNodes, groupAt, groupLayout, remainingGroups, toggleMembers } from '../src/groups.ts'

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

test('shift toggles all group members without duplicating an existing selection', () => {
  const ids = toggleMembers([start.id,plan.id],group.members)
  assert.deepEqual(ids,[start.id,plan.id,checks.id])
  assert.deepEqual(toggleMembers(ids,group.members),[start.id])
})

test('dragging a group header or another selected node moves folded and expanded members once', () => {
  for (const collapsed of [true,false]) {
    const {shown,frames} = groupLayout(cards,[{...group,collapsed}])
    const selected = [start.id,...group.members]
    for (const header of [true,false]) {
      const {nodes,targets} = dragNodes(shown,frames,selected,header ? frames[0].members : [start],header)
      assert.deepEqual([...nodes.keys()].sort(),[...selected].sort())
      assert.equal(targets,undefined)
      assert.deepEqual(moveCards(cards,nodes,{x:10,y:15}).map(c => c.x),[10,400,400,812])
    }
  }
})

test('a node can leave a frame and rejoin it using the original drag bounds', () => {
  const groups = [{...group,collapsed:false}]
  const {frames} = groupLayout(cards,groups)
  const {nodes,targets} = dragNodes(cards,frames,[],[plan],false)
  const moved = moveCards(cards,nodes,{x:900,y:0})
  assert.equal(groupAt(targets,{x:1300,y:20}),undefined)
  const outside = dropNodes({cards:moved,groups,sessions:[]},new Set(nodes.keys()),targets)
  assert.deepEqual(outside.groups[0].members,[checks.id])
  assert.deepEqual(remainingGroups(outside.groups,new Set([patch.id])),outside.groups)
  const next = groupLayout(moved,outside.groups).frames
  const destination = groupAt(next,{x:checks.x,y:checks.y})
  const back = dropNodes({...outside,cards},new Set([plan.id]),next,destination)
  assert.deepEqual(back.groups[0].members,[checks.id,plan.id])
  assert.deepEqual(back.cards,cards)
})

test('transferring into a folded group removes the old membership and avoids stacking on expansion', () => {
  const groups = [{...group,collapsed:false},{id:'other',members:[start.id,patch.id],collapsed:true}]
  const {frames} = groupLayout(cards,groups)
  const target = groupAt(frames,{x:100,y:210})
  const moved = cards.map(c => c === plan ? {...c,x:start.x,y:start.y} : c)
  const result = dropNodes({cards:moved,groups,sessions:[]},new Set([plan.id]),frames,target)
  assert.deepEqual(result.groups.map(g => g.members),[[checks.id],[start.id,patch.id,plan.id]])
  assert.ok(result.cards[1].y > start.y + 158)
  assert.equal(groupLayout(result.cards,result.groups).hidden.get(plan.id).id,'other')
})
