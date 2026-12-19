import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alternatives, contextIds, related, size, turn, example } from '../src/graph.ts'
import { withMinifeed } from '../src/demo/minifeed.ts'
import stats from '../src/demo/minifeed-stats.json' with { type: 'json' }
import diffs from '../src/demo/minifeed-diffs.json' with { type: 'json' }

const { cards } = withMinifeed(example)
const draft = { id: 'draft', x: 8000, y: 0, parents: ['mf-cache'], refs: ['mf-reader'], draft: ['Claude'], session: 'minifeed' }

test('the replay and new drafts use the same context rules and keep replies near a crowded prompt', () => {
  const prompt = cards.find(c => c.id === 'mf-ask-cost')
  assert.deepEqual(prompt.parents, draft.parents)
  assert.deepEqual(prompt.refs, draft.refs)
  const blocked = Array.from({length: 5}, (_,i) => ({...cards[1],id:'block'+i,x:8400,y:250*i}))
  const [,first,last] = turn([...cards,...blocked],draft,'Review both',draft.refs,draft.draft)
  assert.ok(first.y > -550 && last.y + size(last).h < 0)
})

test('a joint prompt continues one branch and produces independently addressable results', () => {
  const [prompt, cost, frame] = turn(cards, draft, 'Review both', draft.refs, draft.draft)
  assert.deepEqual(contextIds(prompt), ['mf-cache','mf-reader'])
  assert.deepEqual(prompt.parents, ['mf-cache'])
  assert.deepEqual([cost.result.source, frame.result.source], ['mf-cache','mf-reader'])
  assert.notEqual(cost.text, frame.text)
  assert.ok(frame.y >= cost.y + size(cost).h)
  const history = [...cards,prompt,cost,frame]
  assert.deepEqual(alternatives(history,cost), [cost])
  const [follow] = turn(history,{ x:9000, y:0 },'Follow up',[],['Claude'],frame)
  assert.deepEqual(follow.parents, [frame.id])
  assert.ok(!related([...history,follow],cost.id).has(follow.id))
  assert.ok(!related(history,'mf-reader').has(prompt.id))
})

test('combining, dropping context, and numbered requests control splitting per agent', () => {
  assert.equal(turn(cards,{ ...draft, combine:true },'Review',draft.refs,draft.draft).length,2)
  assert.equal(turn(cards,draft,'Review',[],draft.draft).length,2)
  const [,a,b,c,d] = turn(cards,draft,'1. Check cache\n2. Review layout',[],['Claude','Gemini'])
  assert.deepEqual([a,b,c,d].map(r=>r.result.task),['Check cache','Review layout','Check cache','Review layout'])
  assert.deepEqual(alternatives([a,b,c,d],a),[a,c])
})

test('each diff belongs to a code change and matches its canvas counts, including renames and deletions', () => {
  assert.equal(Object.keys(diffs).length,17)
  assert.equal(diffs['mf-cost'],undefined)
  assert.equal(diffs['mf-frame'].base,diffs['mf-reader'].tip)
  assert.ok(diffs['mf-surf'].files.some(f=>f.rename))
  assert.ok(diffs['mf-scope'].files.some(f=>f.status==='Deleted'))
  for(const [id,{files}] of Object.entries(diffs)){
    assert.ok(cards.find(c=>c.id===id).pr)
    const hunks=files.map(f=>f.hunks).join('')
    assert.deepEqual(stats[id], { files:files.length, added:hunks.match(/^\+/gm)?.length ?? 0, removed:hunks.match(/^-/gm)?.length ?? 0 })
  }
})
