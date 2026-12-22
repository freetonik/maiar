import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyPatch } from 'diff'
import { fileHistories } from '../src/file-history.ts'
import { versions, compareFiles } from '../src/compare-files.ts'

const card = (id,path,before,after,extra = {}) => ({
  id,title:id,changes:[{path,before,after,added:1,removed:1,...extra}],
})

test('history follows renames and keeps independent saved versions', () => {
  const first = card('first','client.ts','original\n','one\n')
  const renamed = card('renamed','sdk.ts','one\n','two\n',{rename:'client.ts'})
  const alternative = card('alternative','sdk.ts','one\n','three\n')
  const [history] = fileHistories([first,renamed,alternative])
  assert.equal(history.path,'sdk.ts')
  assert.deepEqual(history.steps.map(step => step.id),['first','renamed','alternative'])
  const choices = versions(history)
  assert.deepEqual(choices.map(version => version.text),['one\n','two\n','three\n','original\n','one\n'])
  assert.equal(versions({...history,steps:[history.steps[1]]})[1].path,'client.ts')
  for (const a of choices) for (const b of choices) {
    const { hunks } = compareFiles(a,b)
    assert.equal(hunks ? applyPatch(a.text,hunks) : a.text,b.text)
  }
})
