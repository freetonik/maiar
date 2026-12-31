import { fileURLToPath, URL } from 'node:url'
import process from 'node:process'
import { readProjectFile } from './checkout.mjs'

const maxNodes = 12, maxLines = 40, maxLinks = 24
const text = (value,max) => typeof value === 'string' ? value.trim().slice(0,max) : ''

export const drawTool = {
  name:'draw_map',
  title:'Draw a map',
  description:`Draw a map on the user's canvas: code snippets and notes joined by labelled arrows. The user can move the pieces and ask about each one.
Use it when the user asks how something works, wants to follow a flow or see how parts relate, or asks for a map, diagram or drawing. Do not use it for small questions, or for changes you made.
Read the code first, then send the whole map in one call. Aim for 4 to 8 nodes. Show only the lines that matter in each file (${maxLines} at most) and point arrows the way the flow goes. Maiar arranges the nodes, left to right. Afterwards answer briefly in text without repeating the map.`,
  inputSchema:{
    type:'object', required:['title','nodes','links'], additionalProperties:false,
    properties:{
      title:{type:'string',description:'What the map shows, such as "How login works"'},
      nodes:{type:'array',minItems:1,maxItems:maxNodes,items:{
        type:'object', required:['id','title'], additionalProperties:false,
        properties:{
          id:{type:'string',description:'Short name used by links'},
          title:{type:'string',description:'What this part does, in a few words'},
          path:{type:'string',description:'For code: file path relative to the project folder'},
          start:{type:'integer',minimum:1,description:'For code: first line'},
          end:{type:'integer',minimum:1,description:'For code: last line'},
          text:{type:'string',description:'For a note instead of code: one or two sentences of Markdown'},
        }}},
      links:{type:'array',maxItems:maxLinks,items:{
        type:'object', required:['from','to'], additionalProperties:false,
        properties:{from:{type:'string'},to:{type:'string'},label:{type:'string',description:'What happens here, in one to four words'}}}},
    },
  },
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
}

// The agent names files and lines. The code itself comes from the checkout, so a map cannot misquote it.
export async function readDrawing(cwd,input) {
  const title = text(input?.title,80)
  if (!title) throw new Error('Give the map a title.')
  if (!Array.isArray(input.nodes) || !input.nodes.length || input.nodes.length > maxNodes) throw new Error(`Use 1 to ${maxNodes} nodes.`)
  const files = new Map(), ids = new Set()
  const nodes = []
  for (const node of input.nodes) {
    const id = text(node?.id,60), name = text(node?.title,80)
    if (!id || !name) throw new Error('Every node needs an id and a title.')
    if (ids.has(id)) throw new Error('Two nodes share the id ' + id + '.')
    ids.add(id)
    if (!node.path) {
      const note = text(node.text,600)
      if (!note) throw new Error('Node ' + id + ' needs either path, start and end, or text.')
      nodes.push({id,title:name,text:note})
      continue
    }
    const path = text(node.path,1000).replace(/^\.\//,'')
    if (!files.has(path)) {
      try { files.set(path,(await readProjectFile(cwd,path)).replace(/\n$/,'').split('\n')) }
      catch (e) { throw new Error('Node ' + id + ': cannot show ' + path + '. ' + e.message,{cause:e}) }
    }
    const lines = files.get(path), {start,end = start} = node
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lines.length) {
      throw new Error(`Node ${id}: ${path} has ${lines.length} lines. Give a start and end within them.`)
    }
    if (end - start >= maxLines) throw new Error(`Node ${id}: show at most ${maxLines} lines.`)
    nodes.push({id,title:name,path,start,end,code:lines.slice(start-1,end).join('\n')})
  }
  const links = []
  for (const link of (Array.isArray(input.links) ? input.links : []).slice(0,maxLinks)) {
    for (const id of [link?.from,link?.to]) if (!ids.has(id)) throw new Error('A link uses ' + id + ', which is not a node id.')
    if (link.from !== link.to) links.push({from:link.from,to:link.to,...(text(link.label,40) && {label:text(link.label,40)})})
  }
  return {title,nodes,links}
}

const server = (cwd) => ({command:process.execPath,args:[fileURLToPath(new URL('./draw-tool.mjs',import.meta.url)),cwd]})
export const claudeDrawTool = cwd => ['--mcp-config',JSON.stringify({mcpServers:{maiar:server(cwd)}}),'--allowedTools','mcp__maiar__draw_map']
export function codexDrawTool(cwd) {
  const {command,args} = server(cwd)
  // Nobody can answer an approval prompt here, and drawing changes nothing on disk.
  return ['-c','mcp_servers.maiar.command=' + JSON.stringify(command),'-c','mcp_servers.maiar.args=' + JSON.stringify(args),
    '-c','mcp_servers.maiar.default_tools_approval_mode="approve"']
}

// Maiar picks the map up from the agent's own event stream, so the tool needs no way to reach Maiar.
export function drawingReader(agent,cwd) {
  const maps = []
  const add = async input => readDrawing(cwd,typeof input === 'string' ? JSON.parse(input) : input)
  const keep = input => { maps.push(add(input).catch(() => undefined)) }
  return {
    read(event) {
      const item = agent === 'Codex' && event?.type === 'item.completed' && event.item
      if (item?.type === 'mcp_tool_call' && item.server === 'maiar') keep(item.arguments)
      if (agent !== 'Claude' || event?.type !== 'assistant' || !Array.isArray(event.message?.content)) return
      for (const part of event.message.content) if (part?.type === 'tool_use' && part.name === 'mcp__maiar__draw_map') keep(part.input)
    },
    // Invalid calls were already turned down by the tool. A map drawn again replaces the first one.
    async list() {
      const drawn = new Map((await Promise.all(maps)).filter(Boolean).map(map => [map.title,map]))
      return drawn.size ? [...drawn.values()].slice(-3) : undefined
    },
  }
}
