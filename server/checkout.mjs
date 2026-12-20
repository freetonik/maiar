import { execFile } from 'node:child_process'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { createTwoFilesPatch } from 'diff'

const exec = promisify(execFile)
const maxFile = 1024 * 1024
async function git(cwd,...args) {
  return (await exec('git',args,{cwd,encoding:'buffer',maxBuffer:8 * maxFile})).stdout
}

async function current(cwd,path) {
  const file = join(cwd,path)
  try {
    const stat = await lstat(file)
    if (!stat.isFile() || stat.size > maxFile) return null
    const bytes = await readFile(file)
    return bytes.includes(0) ? null : bytes.toString()
  } catch (e) {
    if (e.code === 'ENOENT') return undefined
    throw e
  }
}

export async function projectFiles(cwd) {
  const raw = await git(cwd,'ls-files','-z','--cached','--others','--exclude-standard','--','.')
  return [...new Set(raw.toString().split('\0').filter(Boolean))].sort()
}

// Save only dirty files. Clean files can be read from the starting commit after the run.
export async function snapshot(cwd, base) {
  if (base === undefined) {
    const head = await git(cwd,'rev-parse','--verify','--quiet','HEAD').catch(e => {
      if (e.code !== 1) throw e
    })
    base = head?.toString().trim() ?? ''
  }
  const dirty = base ? await git(cwd,'diff','--relative','--name-only','--no-renames','-z',base,'--','.') : ''
  const others = await git(cwd,'ls-files','-z','--others','--exclude-standard',...base ? [] : ['--cached'])
  const files = new Map()
  for (const path of (dirty.toString() + others.toString()).split('\0').filter(Boolean)) {
    files.set(path,await current(cwd,path))
  }
  return {base,files}
}

export async function changes(cwd, start) {
  const end = await snapshot(cwd,start.base)
  const files = []
  for (const path of new Set([...start.files.keys(),...end.files.keys()])) {
    let before = start.files.get(path)
    if (!start.files.has(path) && start.base) {
      const named = await git(cwd,'--literal-pathspecs','ls-tree','-z',start.base,'--',path)
      if (named.length) {
        const spec = start.base + ':./' + path
        if (Number(await git(cwd,'cat-file','-s',spec)) > maxFile) continue
        const bytes = await git(cwd,'cat-file','blob',spec)
        if (bytes.includes(0)) continue
        before = bytes.toString()
      }
    }
    const after = end.files.has(path) ? end.files.get(path) : await current(cwd,path)
    if (before === null || after === null || before === after) continue
    const raw = createTwoFilesPatch(path,path,before ?? '',after ?? '')
    const hunks = raw.includes('@@ ') ? raw.slice(raw.indexOf('@@ ')) : ''
    files.push({path, before:before ?? '', after:after ?? '', hunks,
      status:before === undefined ? 'Added' : after === undefined ? 'Deleted' : 'Modified',
      added:hunks.match(/^\+/gm)?.length ?? 0, removed:hunks.match(/^-/gm)?.length ?? 0})
  }
  return files
}
