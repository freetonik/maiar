import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addContext, contextIds, discardDraft, agents, alternatives, bounds, example, inRectangle, moveCards,
  place, quotedText, related, simulate, size, turn, visible, zoomAt } from '../src/graph.ts'

const cards = example.cards
const [start, analysis, suite, patch] = cards

test('a reverse drag selects intersecting nodes at the current zoom without including drafts', () => {
  const cam = {x:-100,y:50,zoom:.5}
  const draft = { ...analysis, id:'draft', draft:['Claude'] }
  assert.deepEqual(inRectangle([...cards,draft],cam,{x:280,y:200},{x:90,y:100}),['analysis','tests'])
})

test('group drag uses the initial positions on every move and keeps live updates', () => {
  const origins = new Map([[analysis.id,analysis],[start.id,start]])
  const first = moveCards(cards,origins,{x:40,y:20})
  const updated = first.map(c => c.id === analysis.id ? {...c,text:'Reply arrived'} : c)
  const moved = moveCards(updated,origins,{x:-12.5,y:80})
  assert.equal(moved[0].x,-12.5)
  assert.equal(moved[0].y,244)
  assert.equal(moved[1].x-moved[0].x,analysis.x-start.x)
  assert.equal(moved[1].y-moved[0].y,analysis.y-start.y)
  assert.equal(moved[1].text,'Reply arrived')
  assert.equal(moved[2],suite)
  assert.equal(moved[3],patch)
})

test('quoting code preserves blank lines and indentation and starts a fresh paragraph', () => {
  assert.equal(quotedText('first\n\n  second'),'> first\n> \n>   second\n\n')
})

test('following one branch includes the shared result but excludes its other source', () => {
  assert.deepEqual(related(cards, analysis.id), new Set([analysis.id, patch.id]))
  assert.deepEqual(related(cards, patch.id, true), new Set([analysis.id, patch.id, suite.id, start.id]))
})

test('focus across multiple roots visits shared descendants once and ignores context links', () => {
  const other = { ...start, id:'other', refs:[analysis.id] }
  const selected = [analysis.id,suite.id]
  assert.deepEqual(related([...cards,other],selected),new Set(['analysis','tests','patch']))
  assert.deepEqual(related(cards,selected,true),new Set(['analysis','tests','start']))
})

test('regeneration creates a sibling and keeps both input branches', () => {
  const result = simulate(cards, analysis, patch.agent, patch)
  assert.deepEqual(result.parents, patch.parents)
  assert.notEqual(result.version, patch.version)
  assert.deepEqual(alternatives([...cards, result], patch), [patch, result])
  assert.ok(result.y > patch.y + size(patch).h)
})

test('hidden branches cannot split a prompt from its parallel results', () => {
  const occupied = [{ ...patch, x: 404, y: 0 }]
  const [prompt, ...results] = turn(occupied, { x: 0, y: 0 }, 'Fix the issue', [], agents)
  assert.ok(prompt.y > size(patch).h)
  assert.equal(new Set(results.map(r => r.version)).size, 3)
  for (const result of results) assert.deepEqual(result.parents, [prompt.id])
  assert.equal(prompt.y + size(prompt).h/2, results[0].y + bounds(results).h/2)
  assert.ok(results[1].y >= results[0].y + size(results[0]).h)
})

test('a blank session excludes unrelated files until a prompt references one', () => {
  const file = { id: 'ref', kind: 'resource', parents: [], x:0, y:0, files: [{name:'trace.log'}] }
  const session = { id: 'blank', name: 'Blank' }
  assert.deepEqual(visible([...cards, file], session), [])
  const branch = turn([file], { x: 0, y: 0 }, 'Create a patch', ['ref'], ['Claude'])
  assert.deepEqual(visible([file, ...branch], { ...session, root: branch[0].id }), [file,...branch])
  assert.match(branch[1].text, /trace.log/)
})

test('zooming leaves the world point under the cursor in place', () => {
  const next = zoomAt({x:20, y:30, zoom:1}, 2, {x: 100, y: 100})
  assert.equal(next.x + 80*next.zoom, 100)
  assert.equal(next.y + 70*next.zoom, 100)
})

test('parallel reviews give different feedback and follow-up tests run against the reviewed patch', () => {
  const branch = turn(cards, {x: 1500,y: 0}, 'Review', [], agents, patch)
  assert.equal(new Set(branch.slice(1).map(c => c.text)).size, 3)
  for (const review of branch.slice(1)) {
    const [,checks] = turn([...cards,...branch], {x:2400,y:0}, 'Run tests', [], ['Claude'], review)
    assert.equal(checks.version, patch.version)
  }
})

test('sending a planned prompt keeps its position, identity and sibling drafts', () => {
  const a = { ...start, id: 'a', parents: [suite.id], draft: ['Claude', 'Gemini'], text: 'Review retries' }
  const b = { ...a, id: 'b', y: 460, draft: ['GPT-5'], text: 'Test retries' }
  const [prompt, one, two] = turn([...cards.slice(1), a, b], a, a.text, [], a.draft)
  assert.deepEqual([prompt.id, prompt.x, prompt.y], [a.id, a.x, a.y])
  assert.deepEqual(prompt.parents, [suite.id])
  assert.equal(prompt.draft, undefined)
  assert.deepEqual([one.agent, two.agent], a.draft)
  assert.deepEqual(one.parents, [a.id])
  assert.ok(one.y >= suite.y + size(suite).h)
  assert.ok(two.y >= one.y + size(one).h)
  assert.equal(b.text, 'Test retries')
})

test('excluding a parent changes the simulated test target without removing the branch', () => {
  const draft = { ...start, parents: [patch.id], text: 'Run tests', draft: ['Claude'] }
  assert.equal(simulate(cards, draft, 'Claude').version, patch.version)
  const excluded = { ...draft, omitParent: true }
  assert.equal(simulate(cards, excluded, 'Claude').version, -1)
  const replacement = { ...patch, id: 'alt', version: 2 }
  const [sent, result] = turn([...cards, replacement], excluded, draft.text, ['alt'], draft.draft)
  assert.equal(result.version, 2)
  assert.deepEqual(sent.parents, [patch.id])
  assert.equal(sent.omitParent, true)
})

test('independent plans and their replies remain in the session after the first send', () => {
  const session = { id: 'blank', name: 'Blank', root: start.id }
  const plan = { ...start, id: 'plan', session: session.id, draft: ['Claude'], refs: [patch.id] }
  const reply = { ...analysis, id: 'reply', parents: [plan.id] }
  assert.deepEqual(visible([start, patch, plan], session), [start, patch, plan])
  const sent = { ...plan, draft: undefined }
  assert.deepEqual(visible([start, patch, sent, reply], session), [start, patch, sent, reply])
})

test('sibling drafts use nearby space on both sides of an occupied row', () => {
  const occupied = { ...start, x: 0, y: 0 }
  const plan = { ...start, id: 'a', x: 0, y: -15, draft: ['Claude'] }
  const first = place([occupied], { ...plan })
  const second = place([occupied, first], { ...plan, id: 'b' })
  assert.ok(first.y >= size(occupied).h)
  assert.ok(second.y + size(second).h <= occupied.y)
})

test('connecting adds context once and restores excluded parents without reparenting', () => {
  const draft = { ...start, id: 'a', draft: ['Claude'], parents: [patch.id], omitParent: true }
  assert.equal(addContext(draft, draft.id), draft)
  const linked = addContext(draft, suite.id)
  assert.deepEqual(contextIds(linked), [suite.id])
  assert.equal(addContext(linked, suite.id), linked)
  const restored = addContext(linked, patch.id)
  assert.deepEqual(contextIds(restored), [patch.id, suite.id])
  assert.deepEqual(restored.refs, [suite.id])
  assert.deepEqual(restored.parents, draft.parents)
  assert.equal(addContext(restored, patch.id), restored)
})

test('discarding a linked draft removes its references and preserves other context', () => {
  const draft = { ...start, id: 'a', draft: ['Claude'], refs: [suite.id] }
  const plan = { ...start, id: 'b', draft: ['Gemini'] }
  const linked = addContext(draft, plan.id)
  assert.deepEqual(contextIds(linked), [suite.id, plan.id])
  assert.deepEqual(discardDraft([suite, linked, plan], plan.id), [suite, draft])
})
