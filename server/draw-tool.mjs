// The tool an agent's CLI starts to draw on the canvas. It speaks MCP over stdin and stdout.
import { createInterface } from 'node:readline'
import process from 'node:process'
import { drawTool, readDrawing } from './drawing.mjs'

const cwd = process.argv[2]
const say = message => process.stdout.write(JSON.stringify({jsonrpc:'2.0',...message}) + '\n')

async function answer(method,params) {
  if (method === 'initialize') return {protocolVersion:params?.protocolVersion ?? '2025-11-25',capabilities:{tools:{}},serverInfo:{name:'maiar',version:'1.0.0'}}
  if (method === 'ping') return {}
  if (method === 'tools/list') return {tools:[drawTool]}
  if (method !== 'tools/call' || params?.name !== drawTool.name) return
  try {
    const {nodes} = await readDrawing(cwd,params.arguments)
    return {content:[{type:'text',text:`Drawn with ${nodes.length} nodes. The user sees the map below your reply once you finish.`}]}
  } catch (e) {
    return {isError:true,content:[{type:'text',text:e.message + ' Nothing was drawn. Correct the call and send the whole map again.'}]}
  }
}

createInterface({input:process.stdin}).on('line',async line => {
  let request
  try { request = JSON.parse(line) } catch { return }
  // Notifications get no answer.
  if (request?.id === undefined || !request.method) return
  const result = await answer(request.method,request.params)
  say(result ? {id:request.id,result} : {id:request.id,error:{code:-32601,message:'Not supported'}})
})
