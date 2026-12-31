import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, rm, symlink, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { workingDiff, readProjectFile, gitStatus } from '../server/checkout.mjs'
import { fileLocation, linkPaths } from '../src/file-links.ts'
import { arrange, groupLayout } from '../src/groups.ts'
import { cards } from './graph-fixture.mjs'
import { turn } from '../src/graph.ts'
import { conversation } from '../src/live.ts'

test('source reads and Git changes are limited to project files and include unstaged, staged and new work', async t => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(),'maiar-workspace-')))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  const git = (...args) => execFileSync('git',args,{cwd,encoding:'utf8'})
  const write = (name,text) => writeFile(join(cwd,name),text)
  git('init','-q','-b','main')
  await write('a.ts','first\n')
  await write('b.ts','second\n')
  await write('.gitignore','private\n')
  await write('private','secret')
  git('add','.')
  assert.match(await workingDiff(cwd),/first/)
  git('-c','user.name=Test','-c','user.email=test@example.com','commit','-qm','base')
  assert.deepEqual(await gitStatus(cwd),{branch:'main',dirty:0})
  await write('a.ts','staged\n')
  git('add','a.ts')
  await write('b.ts','changed\n')
  await write('new file.ts','new file contents\n')
  assert.deepEqual(await gitStatus(cwd),{branch:'main',dirty:3})
  const patch = await workingDiff(cwd)
  assert.match(patch,/\+staged/)
  assert.match(patch,/\+changed/)
  assert.match(patch,/\+new file contents/)
  assert.doesNotMatch(patch,/secret/)
  assert.equal(await readProjectFile(cwd,'new file.ts'),'new file contents\n')
  await symlink('private',join(cwd,'alias'))
  await write('binary','\0')
  for (const path of ['private','alias','../a.ts','.git/config','binary']) await assert.rejects(readProjectFile(cwd,path))
})

test('recognize file mentions and line links while leaving code blocks alone', () => {
  const root = {type:'root',children:[{type:'text',value:'Look at src/foo.ts:23 and bar.js, e.g. 0.4 ms, 1.5x or v2.0.1.'},{type:'inlineCode',value:'a/b.ts#L42'},{type:'code',value:'a.ts'}]}
  linkPaths()(root)
  assert.deepEqual(root.children.filter(c => c.type === 'link').map(c => c.url),['src/foo.ts:23','bar.js','a/b.ts#L42'])
  assert.deepEqual(fileLocation('/project/src/a.ts:12:4','/project'),{path:'src/a.ts',line:12})
  assert.deepEqual(fileLocation('./some%20file.js#L42-L60','/project'),{path:'some file.js',line:42})
  assert.deepEqual(fileLocation('IDEAS.md:19–21','/project'),{path:'IDEAS.md',line:19})
  assert.equal(fileLocation('../other','/project'),undefined)
})

test('arranging selection preserves groups and leaves unselected cards in place', () => {
  const selected = cards.slice(0,3).map(c => c.id)
  const {frames} = groupLayout(cards,[{members:selected.slice(1),collapsed:false}])
  const result = arrange(cards,selected,frames)
  assert.equal(result[1].y-result[2].y,cards[1].y-cards[2].y)
  assert.notEqual(result[0].y,cards[0].y)
  assert.equal(result[3],cards[3])
})

test('Explore survives sends and retries, and Codex and Claude keep their session when the mode changes', () => {
  const parent = {...cards[1],agent:'Codex',cliSession:'session',explore:false}
  const draft = {...cards[0],id:'draft',parents:[parent.id],explore:true,draft:['Codex']}
  const nodes = new Map([[parent.id,parent]])
  const session = (agent,from,to) => {
    const reply = {...parent,agent,explore:from}
    return conversation({...draft,explore:to},new Map([[reply.id,reply]])).cliSession
  }
  for (const [from,to] of [[false,true],[true,false],[undefined,true]]) {
    for (const agent of ['Codex','Claude']) assert.equal(session(agent,from,to),'session')
    for (const agent of ['Local','Antigravity']) assert.equal(session(agent,from,to),undefined)
  }
  assert.equal(session('Local',undefined,false),'session')
  // A second branch still starts over, so it cannot see the first.
  const sibling = {...cards[0],id:'sibling',parents:[parent.id]}
  assert.equal(conversation(draft,new Map([...nodes,[sibling.id,sibling]])).cliSession,undefined)
  const [prompt,result] = turn([],draft,'Explain',[],['Codex'])
  assert.ok(result.explore)
  assert.ok(turn([],prompt,'Explain',[],['Codex'])[1].explore)
})
