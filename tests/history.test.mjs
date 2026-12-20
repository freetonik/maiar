import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyPatch } from 'diff'
import { withMinifeed } from '../src/demo/minifeed.ts'
import { release } from '../src/demo/release.ts'
import { diffs, fileHistories } from '../src/file-history.ts'
import { versions, compareFiles } from '../src/compare-files.ts'

const cards = withMinifeed(release).cards.filter(c => c.session === 'minifeed')
const histories = fileHistories(cards, [])
const find = name => histories.find(h => h.path === name)

test('history follows renamed files and counts actual changes, independent of canvas positions', () => {
  assert.equal(histories.length, 37)
  assert.equal(histories.flatMap(h => h.steps).length, 73)
  const css = find('public/assets/surf.css')
  assert.deepEqual(css.steps.map(s => s.id), ['mf-frame','mf-height','mf-color','mf-surf'])
  assert.equal(css.steps[0].path, 'public/assets/random-reader.css')
  assert.equal(find('src/index.ts').steps.length, 8)
  assert.ok(!histories.some(h => h.steps.some(s => s.id === 'mf-cost')))
})

test('compare reconstructs skipped steps and honors direction and renamed paths', () => {
  const css = versions(find('public/assets/surf.css'))
  const changes = compareFiles(css[0], css[3])
  assert.match(changes.hunks, /hsl\(275/)
  const reverse = compareFiles(css[3],css[0])
  assert.equal(reverse.removed,changes.added)
  assert.equal(reverse.added,changes.removed)
  assert.equal(compareFiles(css[0], css[0]).hunks, '')
})

test('deleting earlier nodes does not change the file contents of surviving revisions', () => {
  const diffOnly = []
  for (const history of histories) {
    const all = versions(history)
    if (!all.length) {
      assert.equal(history.steps.length,1)
      diffOnly.push(history.path)
      continue
    }
    history.steps.forEach((step,i) => {
      const [alone] = versions({...history,steps:[step]})
      assert.equal(alone.text,all[i].text,step.path)
    })
  }
  assert.deepEqual(diffOnly,['package-lock.json','package.json','public/assets/style.css','src/handlers/feeds/feedAdmin.ts',
    'src/handlers/search/search.ts','src/items.ts','src/utils.ts','wrangler.toml'])
})

test('parallel PRs use their own bases and deleted files have an empty final state', () => {
  const parallel = versions(find('src/index.ts'))
  assert.match(parallel[0].text, /handleRandom/)
  assert.doesNotMatch(parallel[1].text, /handleRandom/)
  const [added, deleted] = versions(find('src/health.ts'))
  assert.equal(deleted.text,'')
  assert.equal(compareFiles(added,deleted).removed,17)
})

test('a selection between base revisions links to the first change on the target base', () => {
  const file = find('src/index.ts')
  const bases = versions(file).slice(file.steps.length)
  assert.equal(bases.length, 2)
  for (const [i,base] of bases.entries()) {
    const first = file.steps.find(s => diffs[s.id].base + ':' + s.path === base.id)
    assert.equal(compareFiles(bases[1-i], base).anchor, first)
  }
})

test('every selectable comparison can reproduce the target version from its source', () => {
  for (const h of histories.filter(h => h.steps.length > 1)) {
    const choices = versions(h)
    for (const a of choices) for (const b of choices) {
      const { hunks } = compareFiles(a,b)
      assert.equal(hunks ? applyPatch(a.text, hunks) : a.text, b.text, h.path)
    }
  }
})
