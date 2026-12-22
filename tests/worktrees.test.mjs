import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { capture, line, git } from '../server/checkpoints.mjs'
import { isolated, previewWorktreeApply } from '../server/worktrees.mjs'
import { dependencyError, scheduleDrafts, selectedDrafts, worktreeStatus, worktreePrompt } from '../src/deferred.ts'
import { discardDraft, inRectangle } from '../src/graph.ts'
import { cards as fixture } from './graph-fixture.mjs'

test('parallel runs fork one checkpoint and join only their own revisions', {timeout:10000}, async t => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(),'maiar-worktree-test-')))
  const paths = []
  t.after(() => Promise.all([...paths,cwd].map(path => rm(path,{recursive:true,force:true}))))
  await git(cwd,['init','-q'])
  const source = join(cwd,'client.ts')
  await writeFile(source,'export function getUser() {}\n')
  await git(cwd,['add','client.ts'])
  await git(cwd,['-c','user.name=Test','-c','user.email=test@local','commit','--no-gpg-sign','-qm','Introduce getUser'])
  const head = await line(cwd,['rev-parse','HEAD'])
  await writeFile(source,'export function getUser() {}\n// Local edit\n')
  const index = await readFile(join(cwd,'.git','index'))
  const {id:base} = await capture(cwd,{kind:'manual'})
  let running = 0, overlap = 0
  const both = Promise.withResolvers()
  const agents = {
    subscription: async () => {},
    runAgent: async ({cwd:path,prompt,readOnly}) => {
      assert.notEqual(path,cwd)
      assert.match(await readFile(join(path,'client.ts'),'utf8'),/Local edit/)
      if (prompt === 'integration') {
        assert.equal(await readFile(join(path,'server.ts'),'utf8'),'server')
        assert.equal(await readFile(join(path,'ui.ts'),'utf8'),'ui')
        assert.equal(await readFile(join(path,'docs.ts'),'utf8'),'docs')
      } else if (prompt.startsWith('conflict-')) {
        await writeFile(join(path,'overlap.ts'),prompt)
      } else {
        assert.equal(readOnly,false)
        overlap = Math.max(overlap,++running)
        if (running === 2) both.resolve()
        await both.promise
        await writeFile(join(path,prompt + '.ts'),prompt)
        running--
      }
      return {answer:'Finished ' + prompt}
    },
  }
  async function run(prompt,inputs = [],readOnly = false) {
    const node = randomUUID()
    const result = await isolated({cwd,agents,signal:new AbortController().signal,
      request:{agent:'Codex',prompt,node,base,inputs,readOnly}})
    if (result.path) paths.push(result.path)
    assert.equal(result.error,undefined,result.error)
    return {...result,node}
  }
  const [server,ui] = await Promise.all([run('server'),run('ui')])
  assert.equal(overlap,2)
  assert.deepEqual(server.files.map(f => f.path),['server.ts'])
  assert.deepEqual(ui.files.map(f => f.path),['ui.ts'])
  const docs = await run('docs')
  const merged = await run('integration',[server.node,ui.node,docs.node])
  assert.equal(await line(merged.path,['rev-parse','HEAD']),merged.revision)
  const preview = await previewWorktreeApply(cwd,merged.node)
  assert.equal(preview.base,base)
  assert.equal(preview.conflict,undefined)
  for (const name of ['server.ts','ui.ts','docs.ts']) assert.ok(preview.patch.includes('+++ b/' + name))
  assert.ok(!preview.patch.includes('client.ts'))
  const [a,b] = await Promise.all([run('conflict-a'),run('conflict-b')])
  const failed = await isolated({cwd,agents:{...agents,runAgent:async () => assert.fail('Conflicting inputs started an agent')},
    signal:new AbortController().signal,
    request:{agent:'Codex',prompt:'integration',node:randomUUID(),base,inputs:[a.node,b.node],readOnly:false}})
  paths.push(failed.path)
  assert.match(failed.error,/Cannot combine prerequisites/)
  assert.match(await readFile(join(failed.path,'overlap.ts'),'utf8'),/<<<<<<< HEAD/)
  assert.equal(await line(cwd,['rev-parse','HEAD']),head)
  assert.deepEqual(await readFile(join(cwd,'.git','index')),index)
  assert.equal(await line(cwd,['status','--porcelain']),' M client.ts')
})

const draft = (id, dependencies = []) => ({...fixture[0],id,title:id,text:'Implement ' + id,runNow:false,draft:['Codex'],dependencies})

test('selected deferred drafts start independently and wait for every prerequisite', () => {
  const design = draft('design')
  const backend = draft('backend',[design.id])
  const client = draft('client',[design.id])
  const integration = draft('integration',[backend.id,client.id])
  const other = draft('other')
  const cards = [integration,backend,design,client,other]
  assert.throws(() => selectedDrafts(cards,[integration.id]),/Select the prerequisite/)
  const {ordered} = selectedDrafts(cards,cards.filter(c => c !== other).map(c => c.id))
  assert.equal(ordered[0],design)
  assert.equal(ordered.at(-1),integration)
  const next = scheduleDrafts(cards,ordered,'checkpoint')
  const byId = new Map(next.map(card => [card.id,card]))
  const [api,server,ui,test] = next.filter(c => c.worktree)
  const state = card => worktreeStatus(card,byId)
  assert.equal(byId.get(other.id),other)
  assert.deepEqual(byId.get(integration.id).dependencies,[server.id,ui.id])
  assert.equal(state(api),'Ready')
  assert.equal(state(test),'Waiting')
  api.run = 'Complete'
  assert.equal(state(server),'Ready')
  assert.equal(state(ui),'Ready')
  server.run = 'Complete'
  ui.run = 'Failed'
  assert.equal(state(test),'Blocked')
  ui.run = 'Complete'
  assert.equal(state(test),'Ready')
  assert.match(worktreePrompt(test,byId),/changes from these prerequisite results/)
})

test('deferred drafts can be rectangle-selected and cannot form cycles', () => {
  const first = draft('first')
  const second = draft('second',[first.id])
  const cards = [first,second]
  assert.deepEqual(inRectangle(cards,{x:0,y:0,zoom:1},{x:0,y:0},{x:1000,y:1000}),['first','second'])
  assert.match(dependencyError(first,second.id,new Map(cards.map(c => [c.id,c]))),/cycle/)
  assert.deepEqual(discardDraft(cards,first.id)[0].dependencies,[])
})

test('a later batch inherits a completed prerequisite checkpoint', () => {
  const before = draft('before')
  const a = draft('a',['before'])
  const started = scheduleDrafts([a,before],[before],'previous')
  const saved = started.find(card => card.worktree)
  assert.deepEqual(started.find(card => card.id === 'a').dependencies,[saved.id])
  assert.throws(() => selectedDrafts(started,['a']),/Select the prerequisite/)
  saved.run = 'Complete'
  saved.worktree.revision = 'revision'
  assert.equal(selectedDrafts(started,['a']).base,'previous')
})
