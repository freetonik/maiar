import { test } from 'node:test'
import assert from 'node:assert/strict'
import { restoreLive } from '../src/restore.ts'

const card = (id, fields = {}) => ({ id, kind:'prompt', parents:[], title:id, text:id, time:'', x:0, y:0, ...fields })

test('restores legacy cards as context without losing content or cards', () => {
  const changes = [{path:'file', added:1}]
  const project = { sessions:[{id:'s',name:'Session',root:'brief',experiment:{base:'old'}}], cards:[
    card('brief'), card('parent'), card('ref'),
    card('draft', {session:'s', draft:['Codex'], parents:['parent'], refs:['ref'], planStep:{},
      dependencies:['parent','ref','brief','draft','missing','ref'], experiment:{}, worktree:{}, runNow:false, checkpoints:{}}),
    card('result', {run:'Complete', text:'done', changes, dependencies:['parent']}),
    card('busy', {run:'Running', text:'partial'}),
    card('omitted', {parents:['parent'], omitParent:true, dependencies:['parent']})
  ] }
  const original = structuredClone(project)
  const restored = restoreLive(project)
  assert.deepEqual(project, original)
  assert.equal(restored.cards.length, project.cards.length)
  assert.deepEqual(restored.sessions, [{id:'s',name:'Session',root:'brief'}])
  const [,,,draft,result,busy,omitted] = restored.cards
  assert.deepEqual(draft.refs, ['brief','ref'])
  for (const key of ['experiment','worktree','runNow','planStep','checkpoints','dependencies']) assert.equal(key in draft, false)
  assert.equal(result.text, 'done')
  assert.equal(result.run, 'Complete')
  assert.equal(result.changes, changes)
  assert.deepEqual(result.refs, ['parent'])
  assert.equal(busy.run, 'Stopped')
  assert.match(busy.text, /page closed/)
  assert.deepEqual(omitted.refs, ['parent'])
})
