import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeDrawTool, drawingReader, readDrawing } from '../server/drawing.mjs'
import { runAgent } from '../server/agents.mjs'
import { placeDrawing } from '../src/drawing.ts'
import { arrowGeometry } from '../src/edges.ts'
import { groupLayout } from '../src/groups.ts'
import { connected, removeCards, size } from '../src/graph.ts'

async function repo(t) {
  const cwd = await realpath(await mkdtemp(join(tmpdir(),'maiar-draw-')))
  t.after(() => rm(cwd,{recursive:true,force:true}))
  execFileSync('git',['init','-q',cwd])
  await writeFile(join(cwd,'a.js'),'one\ntwo\nthree\n')
  await writeFile(join(cwd,'.gitignore'),'secret\n')
  await writeFile(join(cwd,'secret'),'key\n')
  return cwd
}
const map = {title:'How it works',nodes:[{id:'a',title:'Starts',path:'a.js',start:1,end:2},{id:'b',title:'Then',text:'Waits.'}],links:[{from:'a',to:'b',label:'calls'}]}

test('a map takes its code from the checkout and explains what is wrong with a bad call', async t => {
  const cwd = await repo(t)
  const drawing = await readDrawing(cwd,map)
  assert.equal(drawing.nodes[0].code,'one\ntwo')
  const bad = (changes,message) => assert.rejects(readDrawing(cwd,{...map,...changes}),message)
  await bad({nodes:[{id:'a',title:'x',path:'a.js',start:2,end:9}],links:[]},/3 lines/)
  await bad({nodes:[{id:'a',title:'x',path:'secret',start:1}],links:[]},/cannot show secret/)
  await bad({nodes:[{id:'a',title:'x',path:'../a.js',start:1}],links:[]},/cannot show/)
  await bad({links:[{from:'a',to:'c'}]},/uses c/)
  await bad({links:[null]},/not a node id/)
  await bad({nodes:[...map.nodes,map.nodes[0]]},/share the id/)
  await bad({nodes:'x'},/1 to 12/)
  await assert.rejects(readDrawing(cwd,undefined),/title/)
})

test('the drawing tool speaks MCP and reports mistakes to the agent', async t => {
  const cwd = await repo(t)
  const {command,args} = JSON.parse(claudeDrawTool(cwd)[1]).mcpServers.maiar
  const child = spawn(command,args)
  const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const ask = async (id,method,params) => {
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
    return JSON.parse((await lines.next()).value)
  }
  assert.equal((await ask(1,'initialize',{protocolVersion:'2025-06-18'})).result.protocolVersion,'2025-06-18')
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\nnot json\n')
  assert.equal((await ask(2,'tools/list')).result.tools[0].name,'draw_map')
  assert.match((await ask(3,'tools/call',{name:'draw_map',arguments:map})).result.content[0].text,/2 nodes/)
  assert.ok((await ask(4,'tools/call',{name:'draw_map',arguments:{}})).result.isError)
  assert.ok((await ask(5,'resources/list')).error)
  child.stdin.end()
  assert.equal(await new Promise(done => child.once('close',done)),0)
})

test('maps come from the event stream, and drawing one again replaces it', async t => {
  const cwd = await repo(t)
  const claude = drawingReader('Claude',cwd)
  const draw = input => claude.read({type:'assistant',message:{content:[{type:'tool_use',name:'mcp__maiar__draw_map',input}]}})
  draw({title:'broken'})
  draw(map)
  draw({...map,nodes:[map.nodes[1]],links:[]})
  const drawn = await claude.list()
  assert.equal(drawn.length,1)
  assert.equal(drawn[0].nodes.length,1)
  const codex = drawingReader('Codex',cwd)
  codex.read({type:'item.completed',item:{type:'mcp_tool_call',server:'maiar',tool:'draw_map',arguments:'{broken'}})
  assert.equal(await codex.list(),undefined)
  codex.read({type:'item.completed',item:{type:'mcp_tool_call',server:'maiar',tool:'draw_map',arguments:map}})
  assert.equal((await codex.list())[0].title,'How it works')
})

const run = {id:'r',kind:'note',agent:'Claude',run:'Complete',parents:[],title:'Reply',text:'',time:'',x:0,y:0}
const project = {cards:[run],sessions:[]}
const nodes = ids => [...ids].map(id => ({id,title:id,text:id}))
const spread = drawing => {
  const next = placeDrawing(project,'r',drawing,'now')
  return {next,at:Object.fromEntries(next.cards.slice(1).map(c => [c.title,c]))}
}

test('a map runs left to right without overlaps, also with loops and loose nodes', () => {
  const {next,at} = spread({title:'Map',nodes:nodes('dcbaz'),links:[['a','b'],['b','c'],['a','c'],['c','d'],['d','a']].map(([from,to]) => ({from,to}))})
  assert.equal(next.cards.length,6)
  assert.deepEqual(next.groups[0].members.toSorted(),next.cards.slice(1).map(c => c.id).toSorted())
  const boxes = next.cards.map(c => ({...c,...size(c)}))
  boxes.forEach((a,i) => boxes.slice(i+1).forEach(b => assert.ok(a.x+a.w <= b.x || b.x+b.w <= a.x || a.y+a.h <= b.y || b.y+b.h <= a.y,a.title+b.title)))
  // The loop starts at the first node listed, d, and every further step moves right.
  assert.ok(at.d.x < at.a.x && at.a.x < at.b.x && at.b.x < at.c.x)
  assert.equal(next.cards.filter(c => c.drawn === 'entry').length,1)
  assert.ok(next.cards.slice(1).every(c => c.parents[0] === 'r' && c.y > size(run).h))
})

test('arrows go around nodes in between', () => {
  const box = (id,x,y,h = 100) => ({...run,id,x,y,width:200,height:h,agent:undefined})
  const a = box('a',0,0), b = box('b',300,-50,200), c = box('c',600,0)
  assert.match(arrowGeometry(a,b,[c]).curve,/C/)
  const over = arrowGeometry(a,c,[b]), back = arrowGeometry(c,a,[b])
  assert.equal(over.middle.y,-78)
  assert.equal(back.middle.y,178)
  assert.equal(back.turn,180)
  // Between two rows when there is room.
  assert.equal(arrowGeometry(a,c,[box('b1',300,-130,130),box('b2',300,56)]).middle.y,28)
})

test('removing or folding part of a map takes its arrows along', () => {
  const {next,at} = spread({title:'Map',nodes:nodes('ab'),links:[{from:'a',to:'b',label:'calls'}]})
  assert.deepEqual(at.a.arrows,[{to:at.b.id,label:'calls'}])
  assert.deepEqual(removeCards(next.cards,new Set([at.b.id])).find(c => c.id === at.a.id).arrows,[])
  assert.deepEqual(connected({...next,cards:next.cards.filter(c => c.id !== at.b.id)}).cards.find(c => c.id === at.a.id).arrows,[])
  const folded = groupLayout(next.cards,[{id:'g',name:'x',members:[at.b.id],collapsed:true}]).layout
  assert.deepEqual(folded.find(c => c.id === at.a.id).arrows,[])
  assert.equal(placeDrawing(project,'gone',{title:'x',nodes:nodes('a'),links:[]},'now'),project)
})

test('without a sandbox Claude still edits, and says why it ran nothing', async t => {
  const cwd = await repo(t)
  await writeFile(join(cwd,'claude'),`#!/usr/bin/env node
const args = process.argv.slice(2), sandbox = args.includes('--settings')
if (sandbox) console.error('Error: sandbox required but unavailable: dependencies are missing')
console.log(JSON.stringify({type:'result',is_error:sandbox,errors:sandbox ? ['sandbox required but unavailable'] : [],result:sandbox ? undefined : args[args.indexOf('--tools')+1]}))
process.exitCode = sandbox ? 1 : 0`,{mode:0o700})
  const reply = await runAgent({agent:'Claude',prompt:'hi',cwd,env:{PATH:cwd+':'+process.env.PATH}})
  assert.equal(reply.answer,'Read,Glob,Grep,Edit,Write')
  assert.match(reply.warning,/sandbox is not available/)
})
