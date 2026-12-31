import { sep } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

export function commandLabel(value) {
  if (typeof value !== 'string') return 'Run command'
  let command = value.trim()
  const wrapped = command.match(/^(?:\S*\/)?(?:bash|sh|zsh)\s+-[cl]+\s+(['"])([\s\S]*)\1$/)
  if (wrapped) command = wrapped[2].replaceAll("'\\''","'")
  const word = /^(?:"([^"]+)"|'([^']+)'|([^\s'";&|<>]+))/
  const read = command.match(/^(?:cat|head|tail)\s+(?:-\d+\s+|-n\s+\d+\s+|--\s+)*/)
    ?? command.match(/^sed\s+-n\s+['"]?[\d,]+p['"]?\s+/)
  const file = read && command.slice(read[0].length).match(word)
  if (file && !command.slice(read[0].length+file[0].length).trim()) return 'Read ' + (file[1] ?? file[2] ?? file[3])
  const search = command.match(/^(?:rg|grep)\s+(?:-[inwFrRsS]+\s+|--\s+)*/)
  const query = search && command.slice(search[0].length).match(word)
  const term = query && (query[1] ?? query[2] ?? query[3])
  if (term && !term.startsWith('-')) return 'Search “' + term + '”'
  return command ? 'Run ' + command : 'Run command'
}

function toolLabel(name, input, display = name) {
  if (typeof name !== 'string' || !name) return
  const file = input?.file_path ?? input?.path ?? input?.AbsolutePath ?? input?.TargetFile
  const path = typeof file === 'string' && file
  const pattern = input?.pattern ?? input?.query ?? input?.Query
  const term = typeof pattern === 'string' && pattern
  switch (name.toLowerCase()) {
    case 'read': case 'read_file': case 'view_file': return path ? 'Read ' + path : 'Read file'
    case 'edit': case 'write': case 'multiedit': case 'write_file': case 'write_to_file':
    case 'replace_file_content': case 'multi_replace_file_content':
      return path ? 'Edit ' + path : 'Edit file'
    case 'glob': case 'grep': case 'find': case 'grep_search': case 'find_by_name': case 'websearch':
      return term ? 'Search “' + term + '”' : 'Search'
    case 'ls': case 'list_directory': return path ? 'List ' + path : 'List files'
    case 'bash': case 'powershell': case 'run_command':
      return commandLabel(input?.command ?? input?.CommandLine)
    case 'mcp__maiar__draw_map': case 'maiar/draw_map': return typeof input?.title === 'string' ? 'Draw “' + input.title + '”' : 'Draw a map'
    case 'todowrite': case 'update_plan': return 'Update plan'
    default: return 'Use ' + display
  }
}

export function activityReader(agent,cwd,onActivity) {
  let stepIndex, stepText = ''
  const prefix = typeof cwd === 'string' && (cwd.endsWith(sep) ? cwd : cwd + sep)
  function report(kind,label) {
    if (typeof label !== 'string') return
    label = stripVTControlCharacters(label)
    if (prefix && prefix !== sep) label = label.replaceAll(prefix,'')
    if (prefix && label.endsWith(' '+cwd)) label = label.slice(0,-cwd.length)+'.'
    label = label.replace(/\s+/g,' ').trim().slice(0,140).replace(/[\uD800-\uDBFF]$/,'').trimEnd()
    if (label) {
      try { onActivity({kind,label}) } catch { /* Activity is best-effort. */ }
    }
  }
  function codex(event) {
    if (event.type !== 'item.started' && event.type !== 'item.completed') return
    const item = event.item
    switch (item?.type) {
      case 'command_execution': return report('tool',commandLabel(item.command))
      case 'file_change': {
        const path = item.changes?.[0]?.path
        return report('tool',typeof path === 'string' && path ? 'Edit ' + path : 'Edit files')
      }
      case 'mcp_tool_call': {
        const name = typeof item.server === 'string' ? item.server + '/' + item.tool : item.tool
        return report('tool',toolLabel(item.server === 'maiar' ? name : item.tool,item.arguments,name))
      }
      case 'web_search': return report('tool',item.query ? 'Search “' + item.query + '”' : 'Search the web')
      case 'todo_list': return report('tool','Update plan')
      case 'reasoning': return report('thinking','Thinking…')
      case 'agent_message': return report('text',item.text)
    }
  }
  function claude(event) {
    if (event.type !== 'assistant' || !Array.isArray(event.message?.content)) return
    for (const part of event.message.content) {
      if (part?.type === 'tool_use') report('tool',toolLabel(part.name,part.input))
      if (part?.type === 'text') report('text',part.text)
      if (part?.type === 'thinking' || part?.type === 'redacted_thinking') report('thinking','Thinking…')
    }
  }
  function pi(event) {
    if (event.type === 'tool_execution_start') return report('tool',toolLabel(event.toolName,event.args))
    if (event.message?.role !== 'assistant') return
    if (event.type === 'message_update') {
      const update = event.assistantMessageEvent
      if (update?.type?.startsWith('thinking_')) return report('thinking','Thinking…')
      if (update?.type?.startsWith('text_')) {
        const part = (update.partial ?? event.message).content?.[update.contentIndex]
        report('text',part?.text ?? update.content ?? update.delta)
      }
    } else if (event.type === 'message_end' && Array.isArray(event.message.content)) {
      const part = event.message.content.findLast(p => p?.type === 'text' && p.text?.trim())
      if (part) report('text',part.text)
      else if (event.message.content.some(p => p?.type === 'thinking')) report('thinking','Thinking…')
    }
  }
  function antigravity(event) {
    if (event.event !== 'step_update') return
    const step = event.step_update
    if (step?.step_type === 'tool') {
      report('tool',toolLabel(step.tool_name ?? step.tool_info?.name,step.tool_info?.parameters))
    } else if (step?.step_type === 'agent_response' && typeof step.text_delta === 'string') {
      if (stepIndex !== step.step_index) { stepIndex = step.step_index; stepText = '' }
      stepText = (stepText + step.text_delta).replace(/\s+/g,' ').trimStart().slice(0,2048)
      report('text',stepText)
    }
  }
  const read = {Codex:codex,Claude:claude,Local:pi,Antigravity:antigravity}[agent]
  return event => { try { read(event) } catch { /* Ignore malformed activity payloads. */ } }
}
