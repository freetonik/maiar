import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, rm, symlink, chmod } from 'node:fs/promises'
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

test('omitted files are compared by content without exposing it', async () => {
  const cwd = await mkdtemp(join(tmpdir(),'maiar-omitted-'))
  execFileSync('git',['init','-q'],{cwd})
  const path = name => join(cwd,name)
  await writeFile(path('binary'),Buffer.from([0,1]))
  await writeFile(path('same'),Buffer.from([0,2]))
  await writeFile(path('large'),Buffer.alloc(1024 * 1024 + 1,1))
  await symlink('old',path('link'))
  const start = await snapshot(cwd)
  await writeFile(path('binary'),Buffer.from([0,3]))
  await rm(path('large'))
  await rm(path('link'))
  await symlink('new',path('link'))
  await writeFile(path('added'),Buffer.from([0,4]))
  const result = await changes(cwd,start)
  assert.deepEqual(result.map(f => [f.path,f.status,f.omitted]).sort(),[
    ['added','Added','Binary file changed.'], ['binary','Modified','Binary file changed.'],
    ['large','Deleted','File exceeds the 1 MiB limit.'], ['link','Modified','Symbolic link changed.'],
  ])
  for (const file of result) {
    assert.equal('before' in file,false)
    assert.equal('after' in file,false)
    assert.equal(file.hunks,'')
  }
  await rm(cwd,{recursive:true,force:true})
})

test('clean tracked files are read from the commit and unchanged content is not reported', async () => {
  const cwd = await mkdtemp(join(tmpdir(),'maiar-clean-'))
  const path = name => join(cwd,name)
  const git = (...args) => execFileSync('git',['-c','user.name=Test','-c','user.email=test@local',...args],{cwd})
  git('init','-q')
  await writeFile(path('text'),'old\n')
  await writeFile(path('ignored-later'),'same\n')
  for (const name of ['binary','mode','gone','becomes-text']) await writeFile(path(name),Buffer.from([0,1]))
  await writeFile(path('large'),Buffer.alloc(1024 * 1024 + 1,1))
  await symlink('old',path('link'))
  git('add','text','binary','mode','gone','becomes-text','large','link')
  git('commit','--no-gpg-sign','-qm','Initial')
  const start = await snapshot(cwd)
  assert.deepEqual([...start.files.keys()],['ignored-later'])
  await writeFile(path('text'),'new\n')
  await writeFile(path('binary'),Buffer.from([0,2]))
  await writeFile(path('becomes-text'),'text\n')
  await writeFile(path('large'),Buffer.alloc(1024 * 1024 + 1,2))
  await chmod(path('mode'),0o755)
  await rm(path('gone'))
  await rm(path('link'))
  await symlink('new',path('link'))
  await writeFile(path('.gitignore'),'ignored-later\n')
  git('commit','--no-gpg-sign','-qam','Agent commit')
  const result = await changes(cwd,start)
  assert.deepEqual(result.map(f => [f.path,f.status,f.omitted]).sort(),[
    ['.gitignore','Added',undefined], ['becomes-text','Modified','Binary file changed.'], ['binary','Modified','Binary file changed.'],
    ['gone','Deleted','Binary file changed.'], ['large','Modified','File exceeds the 1 MiB limit.'],
    ['link','Modified','Symbolic link changed.'], ['text','Modified',undefined],
  ])
  assert.equal(result.find(f => f.path === 'text').before,'old\n')
  await rm(cwd,{recursive:true,force:true})
})
