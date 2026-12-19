import { test } from 'node:test'
import assert from 'node:assert/strict'
import { related, size, visible } from '../src/graph.ts'
import { release } from '../src/demo/release.ts'
import { sourceTurns, withMinifeed } from '../src/demo/minifeed.ts'
import messages from '../src/demo/minifeed-messages.json' with { type: 'json' }

test('saved summaries resolve to their original turn, including PRs split across cards', () => {
  const saved = structuredClone(withMinifeed(release))
  const history = saved.cards.filter(c => c.session === 'minifeed')
  assert.equal(sourceTurns.size, history.length)
  for (const card of history) {
    const turn = messages[sourceTurns.get(card.id)]
    assert.ok(turn, card.title)
    if (card.kind === 'prompt') assert.equal(sourceTurns.get(card.id), card.id)
    assert.notEqual(card.text, card.kind === 'prompt' ? turn.prompt : turn.response)
  }
  assert.equal(sourceTurns.get('mf-cache'), 'mf-issues')
  assert.equal(sourceTurns.get('mf-frame'), 'mf-ask-cost')
  assert.equal(sourceTurns.get('mf-roles'), 'mf-ask-fixes')
  assert.equal(sourceTurns.get('my-draft'), undefined)
  assert.match(messages['mf-ask-color'].prompt, /```css\n    border-bottom:/)
  assert.equal(messages[sourceTurns.get('mf-findings')].response.length, 11474)
  const pilot = messages[sourceTurns.get('mf-pilot')]
  assert.equal(pilot.response, undefined)
  assert.equal(pilot.progress.length, 2)
})

test('the two Codex conversations share one session but retain separate starting points', () => {
  const { cards, sessions } = withMinifeed(release)
  const session = sessions.find(s => s.id === 'minifeed')
  const history = visible(cards, session)
  assert.equal(history.filter(c => c.kind === 'prompt').length, 11)
  assert.equal(history.filter(c => !c.parents.length).length, 2)
  assert.ok(history.every(c => c.kind === 'prompt' || c.agent === 'Codex'))
  assert.deepEqual([...new Set(history.map(c => c.pr).filter(Boolean))].sort(), [146,147,148,149,150,151,153,154,155,156,157])
  const first = related(history, session.root)
  assert.ok(first.has('mf-surf') && first.has('mf-feeds'))
  assert.ok(!first.has('mf-pilot'))
  assert.match(history.find(c => c.id === 'mf-pilot').title, /incomplete/i)
})

test('adding the replay preserves saved edits, avoids overlap and runs only once', () => {
  const draft = { ...release.cards[0], id: 'my-plan', draft: ['Claude'], text: 'Keep me', y: 3800 }
  const saved = { cards: [...release.cards, draft], sessions: [...release.sessions, {id:'custom', name:'My session'}] }
  const merged = withMinifeed(saved)
  assert.equal(merged.sessions.length, saved.sessions.length + 1)
  assert.deepEqual(merged.cards.slice(0, saved.cards.length), saved.cards)
  assert.ok(merged.sessions.includes(saved.sessions.at(-1)))
  assert.equal(withMinifeed(merged), merged)
  const seen = new Set()
  for (const [i,c] of merged.cards.entries()) {
    assert.ok(!seen.has(c.id))
    for (const id of c.parents) assert.ok(seen.has(id))
    seen.add(c.id)
    if (i < saved.cards.length) continue
    for (const other of merged.cards.slice(0,i)) {
      assert.ok(c.x + size(c).w <= other.x || other.x + size(other).w <= c.x ||
        c.y + size(c).h <= other.y || other.y + size(other).h <= c.y, c.id + ' overlaps ' + other.id)
    }
  }
})
