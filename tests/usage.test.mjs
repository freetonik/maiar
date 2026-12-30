import { test } from 'node:test'
import assert from 'node:assert/strict'
import { usageReader } from '../server/agent-usage.mjs'
import { duration, replyUsage, tokens } from '../src/usage.ts'

const read = (agent,...events) => { const usage = usageReader(agent); events.forEach(usage.read); return usage.total() }

test('usage from every CLI ends up in the same shape', () => {
  assert.deepEqual(read('Codex',{type:'turn.started'},{type:'turn.completed',usage:{input_tokens:11675,cached_input_tokens:9600,output_tokens:5,reasoning_output_tokens:2}}),
    {input:2075,cached:9600,output:5,thinking:2})
  assert.deepEqual(read('Claude',{type:'assistant',message:{usage:{input_tokens:9}}},{type:'result',usage:{input_tokens:2,cache_creation_input_tokens:2892,cache_read_input_tokens:3310,output_tokens:3,output_tokens_details:{thinking_tokens:1}}}),
    {input:2894,cached:3310,output:3,thinking:1})
  const pi = (input,output) => ({type:'message_end',message:{role:'assistant',usage:{input,output,cacheRead:10,cacheWrite:0}}})
  assert.deepEqual(read('Local',{type:'message_end',message:{role:'user'}},pi(100,5),pi(20,7)),{input:120,cached:20,output:12,thinking:0})
  const step = (step_index,input_tokens,output_tokens) => ({event:'step_update',step_update:{step_index,usage:{input_tokens,output_tokens,cache_read_tokens:4,thinking_tokens:1}}})
  assert.deepEqual(read('Antigravity',{event:'init'},step(2,50,1),step(2,60,2),step(3,5,5),{event:'result',result:{usage:{input_tokens:9999}}}),
    {input:65,cached:8,output:7,thinking:2})
  for (const agent of ['Codex','Claude','Local','Antigravity']) assert.equal(read(agent,null,{type:'result'},pi(0,0)) && agent,agent === 'Local' ? 'Local' : undefined)
})

test('a resumed Codex session counts only the new reply', () => {
  const first = {input:2075,cached:9600,output:5,thinking:0}, both = {input:2270,cached:21272,output:10,thinking:0}
  assert.deepEqual(replyUsage('Codex',first),{usage:first,sessionUsage:first})
  assert.deepEqual(replyUsage('Codex',both,true,first),{usage:{input:195,cached:11672,output:5,thinking:0},sessionUsage:both})
  assert.deepEqual(replyUsage('Codex',both,true),{usage:undefined,sessionUsage:both})
  assert.equal(replyUsage('Codex',first,true,both).usage,undefined)
  assert.deepEqual(replyUsage('Claude',both,true,first),{usage:both})
})

test('token counts and durations stay short', () => {
  assert.deepEqual([0,999,1000,2894,9960,42300,999400,999500,1234567].map(tokens),['0','999','1k','2.9k','10k','42k','999k','1M','1.2M'])
  assert.deepEqual([200,59400,60000,80000,3600000,3900000].map(duration),['1s','59s','1m','1m 20s','1h','1h 5m'])
})
