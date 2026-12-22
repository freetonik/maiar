import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, mkdir, mkdtemp, readFile, readdir, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { capture, checkoutStatus, compare, history, materialize } from '../server/checkpoints.mjs'

function git(cwd,...args) {
  return execFileSync('git',args,{cwd,encoding:'utf8'}).trimEnd()
}

async function repo(t) {
  const cwd = await mkdtemp(join(tmpdir(),'maiar-history-test-'))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  git(cwd,'init','-q')
  return cwd
}

test('captures an unborn dirty checkout and preserves staged content, binaries and symlinks', async t => {
  const cwd = await repo(t)
  await writeFile(join(cwd,'.gitignore'),'ignored.txt\napp.txt\n')
  await writeFile(join(cwd,'ignored.txt'),'private\n')
  await writeFile(join(cwd,'app.txt'),'staged\n')
  git(cwd,'add','-f','app.txt')
  const index = await readFile(join(cwd,'.git','index'))
  await writeFile(join(cwd,'app.txt'),'working\n')
  const bytes = Buffer.from([0,31,255])
  await writeFile(join(cwd,'asset.bin'),bytes)
  await symlink('app.txt',join(cwd,'app-link'))
  const head = await readFile(join(cwd,'.git','HEAD'),'utf8')

  assert.deepEqual(await history(cwd),[])
  const first = await capture(cwd,{kind:'manual'})
  assert.equal(first.kind,'initial')
  assert.deepEqual(await checkoutStatus(cwd),{current:first.id,dirty:false})
  assert.deepEqual(await capture(cwd,{kind:'manual'}),first)
  assert.deepEqual(await history(cwd),[first])

  const hook = join(cwd,'.git','hooks','post-checkout')
  await writeFile(hook,'#!/bin/sh\nexit 1\n',{mode:0o700})
  const env = await materialize(cwd,first.id)
  t.after(() => rm(env,{recursive:true,force:true}))
  assert.equal(git(env,'rev-parse','HEAD'),first.id)
  assert.equal(git(env,'rev-parse','--abbrev-ref','HEAD'),'HEAD')
  assert.equal(await readFile(join(env,'app.txt'),'utf8'),'working\n')
  assert.deepEqual(await readFile(join(env,'asset.bin')),bytes)
  assert.equal(await readlink(join(env,'app-link')),'app.txt')
  await assert.rejects(lstat(join(env,'ignored.txt')),{code:'ENOENT'})

  await writeFile(join(env,'app.txt'),'terminal edit\n')
  assert.equal(await readFile(join(cwd,'app.txt'),'utf8'),'working\n')
  assert.deepEqual(await readFile(join(cwd,'.git','index')),index)
  assert.equal(await readFile(join(cwd,'.git','HEAD'),'utf8'),head)
  assert.equal(git(cwd,'diff','--cached','--name-only'),'app.txt')
  assert.deepEqual(await history(env),[])
  await assert.rejects(compare(env,first.id,first.id),/checkpoint/i)
})

test('tracks manual divergence and two unmodified agent runs without advancing the branch', async t => {
  const cwd = await repo(t)
  await writeFile(join(cwd,'main.txt'),'before\n')
  git(cwd,'add','main.txt')
  git(cwd,'-c','commit.gpgsign=false','-c','user.name=Test','-c','user.email=test@local','commit','-qm','Baseline')
  const branchHead = git(cwd,'rev-parse','HEAD')
  const first = await capture(cwd,{kind:'manual'})
  const changedPath = join(cwd,'main.txt')
  await writeFile(changedPath,'after\n')
  const index = await readFile(join(cwd,'.git','index'))
  const objects = join(cwd,'.git','objects')
  const originalObjects = await readdir(objects,{recursive:true})
  assert.deepEqual(await checkoutStatus(cwd),{current:first.id,dirty:true})
  assert.deepEqual(await readdir(objects,{recursive:true}),originalObjects)
  const manual = await capture(cwd,{kind:'manual'})
  assert.equal(manual.kind,'manual')
  const firstReply = await capture(cwd,{kind:'agent',agent:'Codex',node:'result-1',before:manual.id})
  const secondReply = await capture(cwd,{kind:'agent',agent:'Claude',node:'result-2',before:firstReply.id})
  assert.notEqual(firstReply.id,secondReply.id)
  assert.deepEqual(await compare(cwd,firstReply.id,secondReply.id),[])
  assert.equal(git(cwd,'rev-parse','HEAD'),branchHead)
  assert.deepEqual(await readFile(join(cwd,'.git','index')),index)
  const entries = [secondReply,firstReply,manual,first]
  assert.deepEqual(await history(cwd),entries)
  assert.deepEqual(await history(cwd,firstReply.id),entries.slice(1))
  assert.deepEqual(await history(cwd,null),[])
  assert.equal((await history(cwd))[0].before,firstReply.id)
  const fresh = execFileSync(process.execPath,['--input-type=module','-e',
    "import {history} from './server/checkpoints.mjs'; console.log(JSON.stringify(await history(process.argv[1])))",
    cwd],{encoding:'utf8'})
  assert.deepEqual(JSON.parse(fresh),entries)
  await assert.rejects(materialize(cwd,branchHead),/checkpoint/i)
  await assert.rejects(materialize(cwd,'--force'),/checkpoint/i)
})

test('compares exact historical states across nonadjacent checkpoints and lists files without text diffs', async t => {
  const cwd = await repo(t)
  await writeFile(join(cwd,'change\nname.txt'),'original\n')
  await writeFile(join(cwd,'deleted.txt'),'gone\n')
  const first = await capture(cwd,{kind:'manual'})
  await writeFile(join(cwd,'change\nname.txt'),'intermediate\n')
  await capture(cwd,{kind:'manual'})
  await writeFile(join(cwd,'change\nname.txt'),'latest\n')
  await rm(join(cwd,'deleted.txt'))
  await writeFile(join(cwd,'added.txt'),'new\n')
  await writeFile(join(cwd,'binary.dat'),Buffer.from([0,255]))
  await writeFile(join(cwd,'large.txt'),'x'.repeat(1024 * 1024 + 1))
  const last = await capture(cwd,{kind:'manual'})

  const files = Object.fromEntries((await compare(cwd,first.id,last.id)).map(f => [f.path,f]))
  assert.deepEqual(Object.keys(files),['added.txt','binary.dat','change\nname.txt','deleted.txt','large.txt'])
  assert.equal(files['added.txt'].status,'Added')
  assert.equal(files['deleted.txt'].status,'Deleted')
  assert.equal(files['change\nname.txt'].before,'original\n')
  assert.equal(files['change\nname.txt'].after,'latest\n')
  assert.match(files['change\nname.txt'].hunks,/-original\n\+latest/)
  assert.equal(files['change\nname.txt'].added,1)
  assert.equal(files['change\nname.txt'].removed,1)
  assert.match(files['binary.dat'].omitted,/binary/i)
  assert.match(files['large.txt'].omitted,/1 MiB/)
})

test('preserves blob boundaries across multiple batches and caps large rewrites', async t => {
  const cwd = await repo(t)
  const body = ('x'.repeat(1023) + '\n').repeat(840)
  async function write(label) {
    for (let i=0;i<5;i++) await writeFile(join(cwd,i + '.txt'),`${label} ${i} ☕\n` + body)
    await writeFile(join(cwd,'rewrite.txt'),(label + '\n').repeat(1100))
  }
  await write('before')
  const first = await capture(cwd,{kind:'manual'})
  await write('after')
  const last = await capture(cwd,{kind:'manual'})

  const files = await compare(cwd,first.id,last.id)
  assert.equal(files.length,6)
  for (let i=0;i<5;i++) {
    assert.equal(files[i].before,`before ${i} ☕\n` + body)
    assert.equal(files[i].after,`after ${i} ☕\n` + body)
    assert.equal(files[i].added,1)
    assert.equal(files[i].removed,1)
  }
  assert.equal(files[5].hunks,'')
  assert.match(files[5].omitted,/Text changes exceed/)
})

test('captures actual edits to files marked assume-unchanged', async t => {
  const cwd = await repo(t)
  const file = join(cwd,'app.txt')
  await writeFile(file,'aaaa\n')
  git(cwd,'add','app.txt')
  git(cwd,'update-index','--assume-unchanged','app.txt')
  const first = await capture(cwd,{kind:'manual'})
  const index = await readFile(join(cwd,'.git','index'))
  await writeFile(file,'bbbb\n')

  assert.deepEqual(await checkoutStatus(cwd),{current:first.id,dirty:true})
  const second = await capture(cwd,{kind:'manual'})
  assert.equal((await compare(cwd,first.id,second.id))[0].after,'bbbb\n')
  assert.deepEqual(await readFile(join(cwd,'.git','index')),index)
})

test('rejects project subdirectories before creating checkpoint history', async t => {
  const cwd = await repo(t)
  const sub = join(cwd,'src')
  await mkdir(sub)
  await writeFile(join(cwd,'notes.txt'),'outside the project\n')
  await assert.rejects(capture(sub,{kind:'manual'}),/root of the Git working tree/)
  assert.deepEqual(await history(cwd),[])
})
