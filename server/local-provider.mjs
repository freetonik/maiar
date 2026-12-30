import { execFile } from 'node:child_process'
import { promisify, stripVTControlCharacters } from 'node:util'

const exec = promisify(execFile)
const flags = ['--offline','--no-approve','--no-extensions','--no-mcp','--no-skills','--no-prompt-templates','--no-themes']

// Ask the installed Pi for its catalog. Pi owns provider settings and credentials.
export async function piModels(env) {
  const result = await exec('pi',[...flags,'--list-models'],{env,timeout:10000,maxBuffer:4*1024*1024}).catch(() => null)
  if (!result) return []
  const lines = stripVTControlCharacters(result.stdout).split('\n')
  const header = lines.findIndex(line => /^provider\s+model\s+context\s+/i.test(line))
  if (header < 0) return []
  return lines.slice(header+1).flatMap(line => {
    const fields = line.trim().split(/\s+/)
    const [provider,model] = fields
    if (fields.length < 6 || provider.startsWith('-') || model.startsWith('-')) return []
    return [{id:provider+'/'+model,name:model+' · '+provider,efforts:[]}]
  })
}

export function piArgs(id,explore,resume) {
  const split = id.indexOf('/')
  const args = ['--print','--mode','json',...flags,'--provider',id.slice(0,split),'--model',id.slice(split+1),
    '--tools',explore ? 'read,grep,find,ls' : 'read,grep,find,ls,edit,write']
  if (resume) args.push('--session',resume)
  return args
}
