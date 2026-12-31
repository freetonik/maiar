import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters, promisify } from 'node:util'
import { commandLabel } from './agent-activity.mjs'

const exec = promisify(execFile)

// Claude Code's own sandbox limits what a command can do, whatever the model decides to run.
export async function claudeShell(cwd,env) {
  // Go refuses to run without a cache it can write to. Sharing the usual one would let a command change your own builds.
  const cache = join(homedir(),'.cache','maiar','go-build')
  await mkdir(cache,{recursive:true})
  // Maiar runs git outside the sandbox after every run, so commands must not change what git does.
  const shared = await exec('git',['rev-parse','--path-format=absolute','--git-common-dir'],{cwd,env}).catch(() => undefined)
  const denyWrite = [...new Set([join(cwd,'.git'),shared?.stdout.trim()].filter(Boolean))]
  // On macOS local ports are all open or all closed, and tests need them. Linux gives each command its own.
  // Maiar's port is then open too, so commands must not read the key that a browser keeps for it.
  const library = join(homedir(),'Library')
  const denyRead = ['Application Support/**/Local Storage','Application Support/**/storage/default','WebKit','Safari','Containers/com.apple.Safari'].map(path => join(library,path))
  const sandbox = {
    enabled:true, failIfUnavailable:true, allowUnsandboxedCommands:false, autoAllowBashIfSandboxed:true,
    network:{allowLocalBinding:true}, filesystem:{allowWrite:[cache],denyWrite,denyRead},
  }
  // The rule covers commands that auto-allow would still ask about, such as FOO=1 npm test.
  return {args:['--allowedTools','Bash','--settings',JSON.stringify({sandbox})],env:{...env,GOCACHE:cache}}
}

// The commands a run used and whether they worked. Plain reads and searches are left out.
export function commandReader(agent,cwd) {
  const ran = new Map()
  const add = (id,command,failed) => {
    const label = commandLabel(command)
    if (!label.startsWith('Run ') || label === 'Run command') return
    ran.set(id,{text:stripVTControlCharacters(label.slice(4)).replaceAll(cwd+'/','').slice(0,500),...(failed && {failed})})
  }
  return {
    read(event) {
      if (agent === 'Codex') {
        const item = event?.type === 'item.completed' && event.item
        if (item?.type === 'command_execution') add(item.id ?? ran.size,item.command,item.status === 'failed' || !!item.exit_code)
      } else if (agent === 'Claude' && Array.isArray(event?.message?.content)) {
        for (const part of event.message.content) {
          if (part?.type === 'tool_use' && part.name === 'Bash') add(part.id,part.input?.command)
          const command = part?.type === 'tool_result' && part.is_error && ran.get(part.tool_use_id)
          if (command) command.failed = true
        }
      }
    },
    list() { return ran.size ? [...ran.values()].slice(-50) : undefined },
  }
}
