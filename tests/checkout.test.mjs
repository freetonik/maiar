import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { snapshot, changes, projectFiles } from '../server/checkout.mjs'
import { fileHistories } from '../src/file-history.ts'
import { versions } from '../src/compare-files.ts'
import { convertChanges } from '../src/change-texts.ts'

test('the tree returns tracked and untracked paths without ignored files or contents', async () => {
  const cwd = await mkdtemp(join(tmpdir(),'maiar-tree-'))
  const write = (name,text) => writeFile(join(cwd,name),text)
  execFileSync('git',['init','-q'],{cwd})
  await write('tracked.txt','old')
  execFileSync('git',['add','tracked.txt'],{cwd})
  await write('.gitignore','private.txt\n')
  await write('private.txt','ignored')
  await write('new.ts','untracked')
  assert.deepEqual(await projectFiles(cwd),['.gitignore','new.ts','tracked.txt'])
})

test('each live diff starts from the dirty checkout and includes new text files without staging anything', async () => {
  const cwd = await mkdtemp(join(tmpdir(),'maiar-diff-'))
  const write = (name,text) => writeFile(join(cwd,name),text)
  const git = (...args) => execFileSync('git',args,{cwd,encoding:'utf8'})
  git('init','-q')
  await write('file.txt','local work\n')
  await write('other.txt','unchanged\n')
  await write('.gitignore','ignored.txt\n')
  const start = await snapshot(cwd)
  await write('file.txt','first edit\n')
  await write('added.ts','export {}\n')
  await write('ignored.txt','ignored')
  const first = await changes(cwd,start)
  assert.deepEqual(first.map(f=>f.path).sort(),['added.ts','file.txt'])
  const next = await snapshot(cwd)
  await write('file.txt','second edit\n')
  const second = await changes(cwd,next)
  assert.match(second[0].hunks,/-first edit\n\+second edit/)
  assert.equal(git('diff','--cached','--name-only'),'')
  const converted = await Promise.all([first,second].map(convertChanges))
  const texts = new Map(converted.flatMap(c => [...c.texts]))
  const cards = converted.map(({changes},i) => ({ id:'run'+i, title:'Run '+i, changes }))
  const file = fileHistories(cards,[]).find(f=>f.path==='file.txt')
  assert.deepEqual(versions(file).map(v=>texts.get(v.textId)),['first edit\n','second edit\n','local work\n'])
})
