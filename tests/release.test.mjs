import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alternatives, fit, related, sessionEntry, size, visible } from '../src/graph.ts'
import { release } from '../src/demo/release.ts'

const { cards, sessions } = release
const find = id => cards.find(c => c.id === id)

test('release history has distinct conversations, valid references and no overlapping cards', () => {
  const prompts = cards.filter(c => c.kind === 'prompt')
  assert.ok(prompts.length >= 36)
  assert.equal(new Set(prompts.map(c => c.text)).size, prompts.length)
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length)
  for (const [i,c] of cards.entries()) {
    if (c.kind === 'prompt') assert.ok(cards.some(n => n.parents.includes(c.id) && n.agent), c.id)
    for (const id of [...c.parents, ...c.refs ?? []]) assert.ok(cards.slice(0,i).includes(find(id)), id)
    for (const other of cards.slice(0,i)) {
      assert.ok(c.x + size(c).w <= other.x || other.x + size(other).w <= c.x ||
        c.y + size(c).h <= other.y || other.y + size(other).h <= c.y, c.id + ' overlaps ' + other.id)
    }
  }
  assert.equal(related(cards, cards[0].id).size, cards.length)
  assert.ok(cards.filter(c => cards.filter(n => n.parents.includes(c.id)).length > 1).length >= 5)
})

test('each session leads to a specific decision with its original context available', () => {
  assert.ok(sessions.length >= 8)
  for (const session of sessions.slice(1)) {
    const branch = visible(cards, session)
    assert.ok(branch.length >= 4 && branch.length < cards.length, session.name)
    assert.ok(branch.includes(find(session.root)))
    assert.ok(find(session.root).parents.length)
  }
  const camera = fit(cards,1280,760)
  for (const card of cards) {
    assert.ok(camera.x + card.x*camera.zoom > 0 && camera.x + (card.x+size(card).w)*camera.zoom < 1280)
    assert.ok(camera.y + card.y*camera.zoom >= 90 && camera.y + (card.y+size(card).h)*camera.zoom < 620)
  }
})

test('each implementation has a separate test run and focus excludes competing implementations', () => {
  const patches = alternatives(cards,find('pending'))
  assert.deepEqual(patches.map(p => p.version).sort(),[0,1,2])
  for (const patch of patches) {
    const branch = related(cards,patch.id)
    const result = cards.find(c => branch.has(c.id) && c.kind === 'tests')
    assert.equal(result.version,patch.version)
    const path = new Set([...related(cards, result.id, true), ...related(cards, result.id)])
    assert.deepEqual(patches.filter(c => path.has(c.id)),[patch])
  }
})

test('switching between the three proposals and overview never adds duplicate nodes', () => {
  const original = cards.map(c => c.id)
  const fork = sessions.find(s => s.id === 'implement')
  const entry = sessionEntry(cards, fork, false)
  assert.equal(entry.filter(c => c.kind === 'tests').length, 3)
  assert.equal(entry.filter(c => c.kind === 'patch').length, 3)
  assert.deepEqual(sessionEntry(cards, sessions[0], false).map(c => c.id), original)
  assert.deepEqual(cards.map(c => c.id), original)
})
