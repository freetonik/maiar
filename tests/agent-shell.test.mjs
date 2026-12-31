import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeShell, commandReader } from '../server/agent-shell.mjs'

test('a run lists its commands and which of them failed, without plain reads', () => {
  const claude = commandReader('Claude','/repo')
  const say = (type,...content) => claude.read({type,message:{content}})
  say('assistant',{type:'tool_use',id:'a',name:'Bash',input:{command:'go test /repo/pkg'}},{type:'tool_use',id:'b',name:'Bash',input:{command:'cat go.mod'}})
  say('user',{type:'tool_result',tool_use_id:'a',is_error:true,content:'Exit code 1'})
  say('assistant',{type:'tool_use',id:'c',name:'Bash',input:{command:'go vet ./...'}},{type:'tool_use',id:'d',name:'Read',input:{file_path:'x'}})
  say('user',{type:'tool_result',tool_use_id:'c',content:''})
  claude.read({type:'user',message:{content:'plain text'}})
  assert.deepEqual(claude.list(),[{text:'go test pkg',failed:true},{text:'go vet ./...'}])

  const codex = commandReader('Codex','/repo')
  for (const [id,command,exit_code] of [['1',"bash -lc 'npm test'",1],['2',"bash -lc 'rg foo'",1],['3',"bash -lc 'npm run lint'",0]])
    codex.read({type:'item.completed',item:{id,type:'command_execution',command,exit_code,status:exit_code ? 'failed' : 'completed'}})
  assert.deepEqual(codex.list(),[{text:'npm test',failed:true},{text:'npm run lint'}])
  assert.equal(commandReader('Local','/repo').list(),undefined)
})

test('commands cannot write to the git folder of a linked worktree', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(),'maiar-shell-')))
  t.after(() => rm(root,{recursive:true,force:true}))
  const main = join(root,'main'), linked = join(root,'linked')
  const git = (...args) => execFileSync('git',['-c','user.name=t','-c','user.email=t@example.com',...args],{stdio:'ignore'})
  git('init',main)
  git('-C',main,'commit','--allow-empty','-m','start')
  git('-C',main,'worktree','add',linked)
  const {args,env} = await claudeShell(linked,process.env)
  const {sandbox} = JSON.parse(args[args.indexOf('--settings')+1])
  assert.deepEqual(sandbox.filesystem.denyWrite,[join(linked,'.git'),join(main,'.git')])
  assert.deepEqual(sandbox.filesystem.allowWrite,[env.GOCACHE])
  // Tests may open local ports, so the keys that browsers keep for Maiar must stay unreadable.
  assert.equal(sandbox.network.allowLocalBinding,true)
  assert.ok(sandbox.filesystem.denyRead.some(path => path.endsWith('Library/Application Support/**/Local Storage')))
})
