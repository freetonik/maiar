import { test } from 'node:test'
import assert from 'node:assert/strict'
import { size, turn } from '../src/graph.ts'
import { livePrompt, continuation, projectPaths } from '../src/live.ts'

const inputs = new Map([
  ['a', { id:'a', title:'Proposal', text:'Full response', agent:'Codex' }],
  ['b', { id:'b', title:'Review', text:'Check retries', agent:'Claude' }],
  ['c', { id:'c', text:'Unrelated canvas content' }],
  ['d', { id:'d', files:[{ name:'plan.md', type:'text/plain', url:'data:text/plain;base64,SGVsbG8=' }] }],
])
const draft = { parents:['a'], refs:['b'], text:'Which version?' }

test('linked checkout files send unique relative paths only, including on retry', () => {
  const nodes = new Map([...inputs,['f',{paths:['a.ts','src/b.ts'],text:'private contents'}],['g',{paths:['a.ts']}]])
  const request = { ...draft, id:'draft',kind:'prompt',x:0,y:0,draft:['Codex'],refs:['f','g'] }
  assert.deepEqual(projectPaths(request,nodes),['a.ts','src/b.ts'])
  const [prompt] = turn([request],request,request.text,request.refs,request.draft,undefined,true)
  const message = livePrompt(request,nodes)
  assert.ok(message.includes('src/b.ts'))
  assert.doesNotMatch(message,/private contents/)
  assert.equal(message.match(/a\.ts/g).length,1)
  assert.equal(livePrompt(prompt,nodes),message)
  assert.equal(projectPaths({...request,refs:[]},nodes).length,0)
})

test('live prompts include only the selected inputs and preserve the request', () => {
  const full = livePrompt(draft,inputs)
  assert.match(full,/Full response/)
  assert.match(full,/Check retries/)
  assert.doesNotMatch(full,/Unrelated/)
  assert.ok(full.endsWith(draft.text))
  assert.equal(livePrompt({ ...draft,omitParent:true,refs:[] },inputs),draft.text)
})

test('diff selections replace the parent reply and attached text is decoded', () => {
  const excerpt = { node:'a',path:'x.ts',label:'+42',revision:'a → b',text:'+return 1' }
  const text = livePrompt({ ...draft,excerpt,refs:['d'] },inputs)
  for (const value of ['x.ts','+42','a → b','+return 1','plan.md','Hello']) assert.ok(text.includes(value))
  assert.doesNotMatch(text,/Full response|Check retries/)
})

test('numbered tasks never multiply live calls and the two agents have independent results', () => {
  const request = { ...draft, id:'draft',kind:'prompt',x:0,y:0,draft:['Codex','Claude'] }
  const [prompt,...results] = turn([request],request,'1. Review\n2. Explain',request.refs,request.draft,undefined,true)
  assert.equal(prompt.id,request.id)
  assert.ok(!prompt.draft)
  assert.deepEqual(results.map(r=>r.agent),request.draft)
  assert.notEqual(results[0].id,results[1].id)
  assert.ok(results[0].y + size(results[0]).h < results[1].y)
  for (const result of results) {
    assert.equal(result.run,'Queued')
    assert.deepEqual(result.parents,[prompt.id])
    assert.equal(result.result,undefined)
    assert.equal(result.version,undefined)
  }
})

test('draft width doubles and the old draft never displaces its own results', () => {
  const request = { ...draft, id:'draft',kind:'prompt',x:0,y:0,draft:['Codex'] }
  assert.equal(size(request).w,688)
  request.width = 840
  assert.equal(size(request).w,840)
  const [prompt,result] = turn([request],request,request.text,[],request.draft,undefined,true)
  assert.equal(size(prompt).w,304)
  assert.equal(result.y + size(result).h/2, prompt.y + size(prompt).h/2)
})

test('live settings follow each result and remain on the sent prompt for retries', () => {
  const settings = {Codex:{model:'test-model',effort:'low'},Claude:{model:'sonnet',effort:'high'}}
  const request = { ...draft, id:'draft',kind:'prompt',x:0,y:0,draft:['Codex','Claude'],settings }
  const [prompt,codex,claude] = turn([request],request,request.text,[],request.draft,undefined,true)
  assert.deepEqual(codex.requested,settings.Codex)
  assert.deepEqual(claude.requested,settings.Claude)
  const [,retry] = turn([prompt,codex,claude],prompt,prompt.text,[],['Claude'],undefined,true)
  assert.deepEqual(retry.requested,settings.Claude)
  assert.equal(retry.actualModel,undefined)
  const cards = [prompt,codex,claude,retry]
  assert.deepEqual(continuation(cards,claude),{ draft:['Claude'], settings:{ Claude:settings.Claude } })
  assert.deepEqual(continuation(cards,prompt),{ draft:['Codex','Claude'], settings })
  assert.deepEqual(continuation(cards).draft,['Codex'])
})
