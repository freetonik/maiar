import { execFile } from 'node:child_process'
import { lstat, readlink, realpath, open } from 'node:fs/promises'
import { constants, createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { createTwoFilesPatch } from 'diff'

const exec = promisify(execFile)
const maxFile = 1024 * 1024
const links = 'Symbolic link changed.', large = 'File exceeds the 1 MiB limit.', binaries = 'Binary file changed.'
async function git(cwd,...args) {
  // Agents run Git here too. Never take the index lock just to refresh it.
  return (await exec('git',['-c','diff.autoRefreshIndex=false','--no-optional-locks',...args],{cwd,encoding:'buffer',maxBuffer:8 * maxFile})).stdout
}

async function current(cwd,path,retry = true) {
  const file = join(cwd,path)
  try {
    const stat = await lstat(file)
    if (stat.isSymbolicLink()) return { hash:await readlink(file), omitted:links }
    if (!stat.isFile()) return undefined
    if (stat.size > 64 * maxFile) return { hash:stat.size + ':' + stat.mtimeMs, omitted:large }
    const hash = createHash('sha256')
    let binary = false
    const chunks = []
    for await (const chunk of createReadStream(file)) {
      hash.update(chunk)
      if (stat.size <= maxFile) { chunks.push(chunk); if (chunk.includes(0)) binary = true }
    }
    const omitted = stat.size > maxFile ? large : binary ? binaries : undefined
    return { hash:hash.digest('hex'), omitted, text:omitted ? undefined : Buffer.concat(chunks).toString() }
  } catch (e) {
    if (['ENOENT','ENOTDIR','EISDIR','ELOOP','EINVAL'].includes(e.code)) {
      return retry ? current(cwd,path,false) : undefined
    }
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

async function committed(cwd,base,path,after) {
  const row = (await git(cwd,'--literal-pathspecs','ls-tree','-z',base,'--',path)).toString()
  const [mode,type,id] = row.split(/\s/)
  if (type !== 'blob') return undefined
  const size = Number(await git(cwd,'cat-file','-s',id))
  const bytes = size > maxFile ? undefined : await git(cwd,'cat-file','blob',id)
  if (mode === '120000') return { hash:bytes?.toString(), omitted:links }
  if (bytes && !bytes.includes(0)) return { hash:createHash('sha256').update(bytes).digest('hex'), text:bytes.toString() }
  // Git also lists files whose mode alone changed. Compare the blob without loading it.
  const same = after && after.omitted !== links && (await git(cwd,'hash-object','--',path)).toString().trim() === id
  return { hash:same ? after.hash : id, omitted:bytes ? binaries : large }
}

export async function changes(cwd, start) {
  const end = await snapshot(cwd,start.base)
  const files = []
  for (const path of new Set([...start.files.keys(),...end.files.keys()])) {
    const after = end.files.has(path) ? end.files.get(path) : await current(cwd,path)
    const before = start.files.has(path) || !start.base ? start.files.get(path) : await committed(cwd,start.base,path,after)
    if (before?.hash === after?.hash && before?.omitted === after?.omitted) continue
    const status = !before ? 'Added' : !after ? 'Deleted' : 'Modified'
    const omitted = after?.omitted ?? before?.omitted
    if (omitted) { files.push({path,hunks:'',status,added:0,removed:0,omitted}); continue }
    const raw = createTwoFilesPatch(path,path,before?.text ?? '',after?.text ?? '')
    const hunks = raw.includes('@@ ') ? raw.slice(raw.indexOf('@@ ')) : ''
    files.push({path, before:before?.text ?? '', after:after?.text ?? '', hunks,status,
      added:hunks.match(/^\+/gm)?.length ?? 0, removed:hunks.match(/^-/gm)?.length ?? 0})
  }
  return files
}

export async function readProjectFile(cwd,path) {
  if (typeof path !== 'string' || !(await projectFiles(cwd)).includes(path)) throw new Error('File is outside the project file list.')
  const file = join(cwd,path)
  if (await realpath(file) !== file) throw new Error('Cannot open symbolic links.')
  const handle = await open(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > maxFile) throw new Error('Choose a text file up to 1 MiB.')
    const bytes = await handle.readFile()
    if (bytes.includes(0)) throw new Error('Cannot display binary files.')
    return bytes.toString()
  } finally { await handle.close() }
}

export async function gitStatus(cwd) {
  const output = await git(cwd,'status','--porcelain=v1','--no-renames','--untracked-files=all','-z','--','.')
  const branch = await git(cwd,'symbolic-ref','--short','-q','HEAD').catch(() => git(cwd,'rev-parse','--short','HEAD'))
  return {branch:branch.toString().trim(),dirty:output.toString().split('\0').length-1}
}

export async function workingDiff(cwd) {
  const head = await git(cwd,'rev-parse','--verify','--quiet','HEAD').catch(e => {
    if (e.code !== 1) throw e
    return git(cwd,'hash-object','-t','tree','/dev/null')
  })
  const flags = ['diff','--no-ext-diff','--no-textconv','--no-color','--relative']
  const tracked = await git(cwd,...flags,head.toString().trim(),'--','.')
  const paths = (await git(cwd,'ls-files','--others','--exclude-standard','-z','--','.')).toString().split('\0').filter(Boolean)
  const patches = [tracked.toString()]
  for (const path of paths) {
    const patch = await git(cwd,...flags,'--no-index','--','/dev/null',path).catch(e => {
      if (e.code === 1) return e.stdout
      throw e
    })
    patches.push(patch.toString())
  }
  return patches.join('')
}
