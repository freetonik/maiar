import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyPatch } from 'diff'
import { fileHistories } from '../src/file-history.ts'
import { convertChanges } from '../src/change-texts.ts'
import { versions, compareFiles } from '../src/compare-files.ts'

const card = (id,path,before,after,extra = {}) => ({
  id,title:id,changes:[{path,before,after,added:1,removed:1,...extra}],
})

test('history follows renames and keeps independent saved versions', async () => {
  const first = card('first','client.ts','original\n','one\n')
  const renamed = card('renamed','sdk.ts','one\n','two\n',{rename:'client.ts'})
  const alternative = card('alternative','sdk.ts','one\n','three\n')
  const texts = new Map()
  for (const card of [first,renamed,alternative]) {
    const converted = await convertChanges(card.changes)
    card.changes = converted.changes
    for (const [id, text] of converted.texts) texts.set(id,text)
  }
  const [history] = fileHistories([first,renamed,alternative])
  assert.equal(history.path,'sdk.ts')
  assert.deepEqual(history.steps.map(step => step.id),['first','renamed','alternative'])
  const choices = versions(history)
  assert.deepEqual(choices.map(version => texts.get(version.textId)),['one\n','two\n','three\n','original\n','one\n'])
  assert.equal(versions({...history,steps:[history.steps[1]]})[1].path,'client.ts')
  for (const a of choices) for (const b of choices) {
    const { hunks } = compareFiles(a,b,texts.get(a.textId),texts.get(b.textId))
    assert.equal(hunks ? applyPatch(texts.get(a.textId),hunks) : texts.get(a.textId),texts.get(b.textId))
  }
})

test('version ids remain stable when a middle step has no text', async () => {
  const cards = [card('first','a.txt','zero','one'), card('middle','a.txt','','',{omitted:'Binary file changed.'}), card('last','a.txt','two','three')]
  for (const item of cards) item.changes = (await convertChanges(item.changes)).changes
  const [history] = fileHistories(cards)
  const choices = versions(history)
  assert.deepEqual(history.steps.map(step => step.id),['first','middle','last'])
  assert.equal(choices.some(choice => choice.id === 'middle'),false)
  assert.equal(choices.find(choice => choice.id === 'last').step.id,'last')
})
