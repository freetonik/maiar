import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changes, snapshot } from '../server/checkout.mjs'
import { outputs, readOutput } from '../server/outputs.mjs'
import { placeOutputs } from '../src/outputs.ts'
import { size } from '../src/graph.ts'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')

async function project(t) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(),'maiar-outputs-')))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  execFileSync('git',['init','-q'],{cwd})
  await writeFile(join(cwd,'.gitignore'),'dist/\n')
  await mkdir(join(cwd,'dist'))
  return cwd
}

test('a run returns its first images with their data and lists its other files', async t => {
  const cwd = await project(t)
  await writeFile(join(cwd,'old.png'),png)
  const start = await snapshot(cwd)
  for (const name of ['1.png','2.png','3.png','4.png','5.png']) await writeFile(join(cwd,name),png)
  await writeFile(join(cwd,'report.pdf'),Buffer.from([37,80,68,70,0,1]))
  await writeFile(join(cwd,'notes.md'),'Text has a diff.\n')
  const made = await outputs(cwd,await changes(cwd,start))
  assert.deepEqual(made.filter(f => f.data).map(f => [f.path,f.type,f.data === png.toString('base64')]),['1','2','3','4'].map(n => [n+'.png','image/png',true]))
  assert.deepEqual(made.filter(f => !f.data),[{ path:'5.png', size:png.length },{ path:'report.pdf', size:6 }])
})

test('files in ignored folders count only when the reply names them and the run wrote them', async t => {
  const cwd = await project(t)
  await writeFile(join(cwd,'dist/old.png'),png)
  await utimes(join(cwd,'dist/old.png'),new Date(1000),new Date(1000))
  const since = Date.now()-1000
  await writeFile(join(cwd,'dist/chart.png'),png)
  await writeFile(join(cwd,'dist/unnamed.png'),png)
  await writeFile(join(cwd,'dist/data file.csv'),'a,b\n')
  const reply = 'Saved [the chart](dist/chart.png), `dist/data file.csv` and dist/old.png. See ../secret.png, /etc/hosts.conf and `dist/missing.png`.'
  const made = await outputs(cwd,[],reply,since)
  assert.deepEqual(made.map(f => f.path).sort(),['dist/chart.png','dist/data file.csv'])
  assert.equal(await outputs(cwd,[],'Nothing here.',since),undefined)
})

test('output files are read from inside the project only', async t => {
  const cwd = await project(t)
  const outside = await realpath(await mkdtemp(join(tmpdir(),'maiar-outside-')))
  t.after(() => rm(outside,{recursive:true,force:true}))
  await writeFile(join(outside,'secret.png'),png)
  await symlink(join(outside,'secret.png'),join(cwd,'link.png'))
  await writeFile(join(cwd,'dist/a.png'),png)
  assert.deepEqual(await readOutput(cwd,'dist/a.png'),png)
  for (const path of ['link.png',join(outside,'secret.png'),'../x.png','.git/config','','dist',undefined]) await assert.rejects(readOutput(cwd,path),undefined,String(path))
  assert.equal(await outputs(cwd,[],'`link.png` and '+join(outside,'secret.png'),0),undefined)
})

test('images land under their run without covering anything, once, and join its group', () => {
  const run = { id:'run', kind:'note', agent:'Codex', parents:[], title:'', text:'', time:'', x:0, y:0, session:'all' }
  const below = { ...run, id:'below', agent:undefined, y:260 }
  const image = n => ({ name:n+'.png', path:n+'.png', type:'image/png', url:'data:'+n, width:800, height:400 })
  const start = { cards:[run,below], sessions:[], groups:[{ id:'g', name:'', members:['run'], collapsed:false }] }
  const after = placeOutputs(start,'run',[image('a'),image('b')],'10:00')
  const nodes = after.cards.slice(2)
  assert.deepEqual(nodes.map(n => [n.parents,n.files.length]),[[['run'],1],[['run'],1]])
  assert.deepEqual(after.groups[0].members,['run',...nodes.map(n => n.id)])
  for (const a of after.cards) for (const b of after.cards) if (a !== b)
    assert.ok(a.x + size(a).w <= b.x || b.x + size(b).w <= a.x || a.y + size(a).h <= b.y || b.y + size(b).h <= a.y,'overlap')
  assert.equal(placeOutputs(after,'below',[image('a')],'10:01'),after)
  assert.equal(placeOutputs(start,'deleted',[image('a')],'10:01'),start)
})
