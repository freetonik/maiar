import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkpointsByNode, historicalContext } from '../src/checkpoints.ts'

const initial = {id:'initial',kind:'initial',at:10}
const previous = {id:'previous',kind:'agent',node:'codex',before:initial.id,at:20}
const manual = {id:'manual',kind:'manual',at:30}
const latest = {id:'latest',kind:'agent',node:'claude',before:manual.id,at:40}
const checkpoints = [latest,manual,previous,initial]

test('saved history restores checkpoint links when the live response was interrupted', () => {
  const runs = checkpointsByNode(checkpoints)
  assert.deepEqual(runs.get('codex'),{before:'initial',after:'previous'})
  assert.deepEqual(runs.get('claude'),{before:'manual',after:'latest'})
  const uncertain = {id:'uncertain',kind:'agent',node:'claude',at:50}
  assert.deepEqual(checkpointsByNode([uncertain,...checkpoints]).get('claude'),{before:undefined,after:'uncertain'})
})

test('drafts identify older included context and disregard removed context', () => {
  const runs = checkpointsByNode(checkpoints)
  const status = {checkpoints,current:'latest',dirty:false}
  const current = {parents:['claude']}
  assert.equal(historicalContext(current,runs,status),undefined)
  assert.equal(historicalContext({parents:['codex']},runs,status),'previous')
  assert.equal(historicalContext({...current,refs:['codex']},runs,status),'previous')
  assert.equal(historicalContext({parents:['codex'],omitParent:true},runs,status),undefined)
  assert.equal(historicalContext(current,runs,{...status,dirty:true}),'latest')
})
