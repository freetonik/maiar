import test from 'node:test'
import assert from 'node:assert/strict'
import { flight } from '../src/camera.ts'
import { combine, record, revert } from '../src/undo.ts'
import { arrange } from '../src/groups.ts'
import { bounds, neighbor, noteTitle, nudge, resized, settle, size } from '../src/graph.ts'
import { conversation, promptImages } from '../src/live.ts'

const card = (id,extra = {}) => ({ id, kind:'note', title:id, text:id, time:'', parents:[], x:0, y:0, ...extra })
const project = cards => ({ cards, sessions:[] })
const overlap = (a,b) => a.x < b.x+size(b).w && b.x < a.x+size(a).w && a.y < b.y+size(b).h && b.y < a.y+size(a).h

test('undo restores moves and deletions but keeps what an agent did meanwhile', () => {
  const before = project([card('a'),card('b',{ agent:'Codex', run:'Running', text:'' })])
  const moved = project(before.cards.map(c => ({ ...c, x:90 })))
  const step = record('Move',before,moved)
  const later = project(moved.cards.map(c => c.id === 'b' ? { ...c, run:'Complete', text:'Answer' } : c))
  const undone = revert(later,step)
  assert.deepEqual(undone.cards.map(c => c.x),[0,0])
  assert.equal(undone.cards[1].text,'Answer')
  assert.equal(undone.cards[1].run,'Complete')
  assert.deepEqual(revert(undone,record('Move',later,undone)).cards.map(c => c.x),[90,90])

  const removed = record('Delete',before,project([before.cards[0]]))
  assert.equal(revert(project([before.cards[0]]),removed).cards[1].run,'Stopped')
  const added = record('New note',before,project([...before.cards,card('c')]))
  assert.equal(revert(project([...before.cards,card('c')]),added).cards.length,2)
  assert.equal(record('Nothing',before,before),undefined)
})

test('undo leaves later sessions, groups, links and node order alone', () => {
  const all = { id:'all', name:'All' }, s1 = { id:'s1', name:'One', root:'b' }, s2 = { id:'s2', name:'Two' }
  const group = { id:'g', name:'Old', members:['a','b','c'], collapsed:false }
  const before = { cards:[card('a'),card('b'),card('c')], sessions:[all,s1], groups:[group] }
  const deleted = { cards:[before.cards[0],before.cards[2]], sessions:[all,{ ...s1, root:undefined }], groups:[{ ...group, members:['a','c'] }] }
  const step = record('Delete',before,deleted)
  const later = { ...deleted, sessions:[...deleted.sessions,s2], groups:[{ ...deleted.groups[0], name:'New', collapsed:true }] }
  const undone = revert(later,step)
  assert.deepEqual(undone.cards.map(c => c.id),['a','b','c'])
  assert.deepEqual(undone.sessions,[all,s1,s2])
  assert.deepEqual(undone.groups,[{ ...group, name:'New', collapsed:true }])
  assert.deepEqual(revert(undone,record('Delete',later,undone)),later)

  const added = record('New note',project([]),project([card('n')]))
  const linked = revert({ cards:[card('n'),card('p',{ parents:['n'], refs:['n'] })], sessions:[{ ...s1, root:'n' }] },added)
  assert.deepEqual(linked.cards.map(c => [c.id,c.parents,c.refs]),[['p',[],[]]])
  assert.equal(linked.sessions[0].root,undefined)
})

test('saves from two tabs keep the work of both', () => {
  const base = project([card('a'),card('b')])
  const theirs = project([{ ...card('a'), text:'Theirs' },card('b'),card('t')])
  const ours = { ...base, cards:[base.cards[0],{ ...base.cards[1], x:50 },card('o',{ parents:['a'] })], groups:[{ id:'g', name:'G', members:['a','b'] }] }
  const both = combine(theirs,base,ours)
  assert.deepEqual(both.cards.map(c => c.id).sort(),['a','b','o','t'])
  assert.equal(both.cards.find(c => c.id === 'a').text,'Theirs')
  assert.equal(both.cards.find(c => c.id === 'b').x,50)
  assert.equal(both.groups.length,1)
  assert.deepEqual(combine(theirs,base,project([base.cards[0]])).cards.map(c => c.id),['a','t'])
  assert.deepEqual(combine(project([card('b')]),base,ours).cards.find(c => c.id === 'o').parents,[])
})

test('camera flights start and end exactly at their views', () => {
  const from = { x:0, y:0, zoom:.3 }, to = { x:-4200, y:900, zoom:1.1 }
  const path = flight(from,to,1440,900)
  for (const [t,want] of [[0,from],[1,to]]) for (const key of ['x','y','zoom']) assert.ok(Math.abs(path.at(t)[key]-want[key]) < .01,key+' at '+t)
  for (let t=0;t<=1;t+=.05) assert.ok(path.at(t).zoom > 0 && Number.isFinite(path.at(t).x))
})

test('new material settles in the closest free spot', () => {
  const cards = [card('a'),card('b',{ x:400 })]
  const placed = settle(cards,card('c',{ x:20, y:10 }))
  assert.ok(cards.every(c => !overlap(c,placed)))
  assert.deepEqual([settle(cards,card('d',{ x:3000 })).x],[3000])
})

test('arranging lines up a conversation and stacks its branches without overlaps', () => {
  const cards = [card('q',{ kind:'prompt', x:500 }),card('r1',{ parents:['q'] }),card('r2',{ parents:['q'], y:10 }),
    card('q2',{ kind:'prompt', parents:['r1'], x:-300 }),card('note',{ x:40 })]
  const result = arrange(cards,cards.map(c => c.id),[])
  const [q,r1,r2,q2,note] = result
  assert.ok(q.x < r1.x && r1.x === r2.x && r1.x < q2.x)
  assert.ok(note.y > r2.y)
  for (const [i,a] of result.entries()) for (const b of result.slice(i+1)) assert.ok(!overlap(a,b),a.id+' covers '+b.id)
  assert.equal(bounds(result).x,-300)
})

test('arrow keys, note titles and resizing', () => {
  const cards = [card('a'),card('right',{ x:500 }),card('below',{ y:500 })]
  assert.equal(neighbor(cards,cards[0],1,0).id,'right')
  assert.equal(neighbor(cards,cards[0],0,1).id,'below')
  assert.equal(neighbor(cards,cards[0],-1,0),undefined)
  assert.equal(noteTitle('## Plan **now**\nmore'),'Plan now')
  const { width, height } = resized(cards[0],10,10)
  assert.ok(width >= 100 && height >= 50)
  const cam = { x:0, y:0, zoom:1 }
  assert.deepEqual(nudge(cam,{ x:500, y:300, w:200, h:100 },1440,900),cam)
  assert.ok(nudge(cam,{ x:2000, y:300, w:200, h:100 },1440,900).x < 0)
})

test('attached images reach the agent as images', () => {
  const image = card('i',{ kind:'resource', files:[{ name:'a.png', type:'image/png', url:'data:image/png;base64,AAAA' }] })
  const draft = card('p',{ kind:'prompt', text:'Look', refs:['i'] })
  const nodes = new Map([image,draft].map(c => [c.id,c]))
  assert.deepEqual(promptImages(draft,nodes).map(f => f.name),['a.png'])
  const sent = conversation(draft,nodes)
  assert.equal(sent.images.length,1)
  assert.ok(sent.prompt.includes('a.png') && !sent.prompt.includes('base64'))
})
