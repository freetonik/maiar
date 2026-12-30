import { execFile } from 'node:child_process'
import { promisify, stripVTControlCharacters } from 'node:util'

const exec = promisify(execFile)

export async function antigravityModels(env) {
  try {
    const {stdout} = await exec('agy',['models'],{env,timeout:8000})
    // agy lists effort variants as separate model slugs.
    return stripVTControlCharacters(stdout).split('\n').flatMap(line => {
      const match = line.trim().match(/^([a-z0-9][a-z0-9._-]*)\s+(.+)$/)
      return match ? [{id:match[1],name:match[2],efforts:[]}] : []
    })
  } catch (e) {
    // Keep the CLI default available while offline or signed out.
    return e.code === 'ENOENT' ? undefined : []
  }
}

export function antigravityArgs(explore) {
  const args = ['agy','--no-server','--input-format','stream-json','--output-format','stream-json',
    '--disable-slash-commands','--mode',explore ? 'plan' : 'accept-edits']
  if (explore) {
    const deny = ['write_file(*)','command(*)','mcp(*)','execute_url(*)','download_url(*)']
    args.push('--settings',JSON.stringify({permissions:{deny}}))
  }
  return args
}
