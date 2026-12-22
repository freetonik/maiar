import { isUtf8 } from 'node:buffer'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { createTwoFilesPatch } from 'diff'

const exec = promisify(execFile)
export const checkpointRef = 'refs/worktree/maiar/history'
const maxFile = 1024 * 1024

export async function git(cwd,args,env = process.env,stdin) {
  const result = exec('git',['-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false',...args],{
    cwd,env,encoding:'buffer',maxBuffer:8 * maxFile,
  })
  if (stdin !== undefined) {
    result.child.stdin.on('error',() => {})
    result.child.stdin.end(stdin)
  }
  return (await result).stdout
}

export async function line(cwd,args,env) {
  return (await git(cwd,args,env)).toString().replace(/\n$/,'')
}

async function ensureWorktree(cwd) {
  let root
  try { root = await line(cwd,['rev-parse','--show-toplevel']) }
  catch { throw new Error('Checkpoint history requires a Git working tree.') }
  if (await realpath(root) !== await realpath(cwd)) {
    throw new Error('Open Maiar at the root of the Git working tree to use checkpoints.')
  }
}

async function latest(cwd) {
  return line(cwd,['rev-parse','--verify','--quiet',checkpointRef]).catch(e => {
    if (e.code !== 1) throw e
    return ''
  })
}

async function tree(cwd,transient = false) {
  const dir = await mkdtemp(join(tmpdir(),'maiar-index-'))
  try {
    // Keep entries the user already stages even if they now match an ignore rule.
    const staged = await git(cwd,['ls-files','--stage','-z'])
    const env = {...process.env,GIT_INDEX_FILE:join(dir,'index')}
    if (transient) {
      const objects = await line(cwd,['rev-parse','--path-format=absolute','--git-path','objects'])
      await mkdir(join(dir,'objects'))
      env.GIT_OBJECT_DIRECTORY = join(dir,'objects')
      env.GIT_ALTERNATE_OBJECT_DIRECTORIES = [JSON.stringify(objects),env.GIT_ALTERNATE_OBJECT_DIRECTORIES].filter(Boolean).join(':')
    }
    // Rebuild entries without cached stat information or assume-unchanged flags.
    const config = ['-c','core.splitIndex=false','-c','core.sparseCheckout=false']
    if (staged.length) await git(cwd,[...config,'update-index','-z','--index-info'],env,staged)
    await git(cwd,[...config,'add','-A'],env)
    return await line(cwd,[...config,'write-tree'],env)
  } finally {
    await rm(dir,{recursive:true,force:true})
  }
}

export async function history(cwd,tip) {
  await ensureWorktree(cwd)
  const head = tip === undefined ? await latest(cwd) : tip
  if (!head) return []
  const rows = (await git(cwd,['log','--no-notes','--format=%H%x00%B','-z',head])).toString().split('\0')
  const entries = []
  for (let i=0;i<rows.length-1;i+=2) entries.push({...JSON.parse(rows[i+1]),id:rows[i]})
  return entries
}

export async function capture(cwd,meta) {
  await ensureWorktree(cwd)
  const prev = await latest(cwd)
  const revision = await tree(cwd)
  if (prev && meta.kind === 'manual' && revision === await line(cwd,['rev-parse',prev + '^{tree}'])) {
    return {...JSON.parse(await line(cwd,['log','-1','--no-notes','--format=%B',prev])),id:prev}
  }
  const { agent, node, before } = meta
  const entry = {kind:meta.kind === 'manual' && !prev ? 'initial' : meta.kind,at:Date.now(),agent,node,before}
  const env = {...process.env,
    GIT_AUTHOR_NAME:'Maiar',GIT_AUTHOR_EMAIL:'maiar@local',
    GIT_COMMITTER_NAME:'Maiar',GIT_COMMITTER_EMAIL:'maiar@local',
  }
  const id = await line(cwd,['commit-tree','--no-gpg-sign',revision,...prev ? ['-p',prev] : [],'-m',JSON.stringify(entry)],env)
  await git(cwd,['update-ref',checkpointRef,id,prev || '0'.repeat(id.length)])
  return {...JSON.parse(JSON.stringify(entry)),id}
}

export async function checkoutStatus(cwd) {
  await ensureWorktree(cwd)
  const current = await latest(cwd)
  if (!current) return {current:null,dirty:true}
  const expected = await line(cwd,['rev-parse',current + '^{tree}'])
  return {current,dirty:expected !== await tree(cwd,true)}
}

async function requireCheckpoints(cwd,...ids) {
  if (ids.some(id => typeof id !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id))) {
    throw new Error('Unknown Maiar checkpoint.')
  }
  const known = new Set((await history(cwd)).map(c => c.id))
  if (ids.some(id => !known.has(id))) throw new Error('Unknown Maiar checkpoint.')
}

export async function materialize(cwd,id) {
  await requireCheckpoints(cwd,id)
  return checkoutRevision(cwd,id)
}

export async function checkoutRevision(cwd,id) {
  const path = await mkdtemp(join(await realpath(tmpdir()),'maiar-worktree-'))
  try {
    await git(cwd,['-c','core.sparseCheckout=false','worktree','add','--detach','--',path,id])
    return path
  } catch (e) {
    await rm(path,{recursive:true,force:true})
    throw e
  }
}

async function readBlobs(cwd,ids) {
  const blobs = new Map()
  if (!ids.size) return blobs
  const input = list => list.join('\n') + '\n'
  const info = await git(cwd,['cat-file','--batch-check'],undefined,input([...ids]))
  let batch = [], buffered = 0

  async function flush() {
    if (!batch.length) return
    const data = await git(cwd,['cat-file','--batch'],undefined,input(batch.map(blob => blob.id)))
    let offset = 0
    for (const { id,size } of batch) {
      const end = data.indexOf(10,offset)
      const start = end + 1
      if (end < 0 || data.toString('utf8',offset,end) !== `${id} blob ${size}` || data[start+size] !== 10) {
        throw new Error('Cannot read Git blob ' + id + '.')
      }
      const bytes = data.subarray(start,start+size)
      blobs.set(id,bytes.includes(0) || !isUtf8(bytes)
        ? {value:'',omitted:'Binary file changed.'} : {value:bytes.toString()})
      offset = start + size + 1
    }
    batch = []
    buffered = 0
  }

  for (const row of info.toString().trimEnd().split('\n')) {
    const [id,type,length] = row.split(' ')
    if (type !== 'blob') throw new Error('Cannot read Git blob ' + id + '.')
    const size = Number(length)
    if (size > maxFile) {
      blobs.set(id,{value:'',omitted:'File exceeds the 1 MiB comparison limit.'})
      continue
    }
    // Include the response header and leave room below the Git stdout limit.
    const capacity = size + row.length + 2
    if (buffered + capacity > 4 * maxFile) await flush()
    batch.push({id,size})
    buffered += capacity
  }
  await flush()
  return blobs
}

export async function compare(cwd,from,to) {
  await requireCheckpoints(cwd,from,to)
  return compareRevisions(cwd,from,to)
}

export async function compareRevisions(cwd,from,to) {
  const changes = (await git(cwd,['diff-tree','--raw','-r','--no-abbrev','--no-renames','-z',from,to])).toString().split('\0')
  const paths = [], ids = new Set()
  const file = (mode,id) => {
    if (mode !== '000000' && mode !== '160000') ids.add(id)
    return {mode,id}
  }
  for (let i=0;i<changes.length-1;i+=2) {
    const [oldMode,mode,oldId,id,kind] = changes[i].slice(1).split(' ')
    paths.push({path:changes[i+1],kind,from:file(oldMode,oldId),to:file(mode,id)})
  }
  const blobs = await readBlobs(cwd,ids)
  function text({mode,id}) {
    if (mode === '000000') return {value:''}
    if (mode === '160000') return {value:'',omitted:'Submodule revision changed.'}
    return blobs.get(id)
  }
  return paths.map(({path,kind,from,to}) => {
    const before = text(from), after = text(to)
    let omitted = before.omitted ?? after.omitted ?? (from.mode !== to.mode && from.id === to.id ? 'File mode changed.' : undefined)
    const raw = omitted ? '' : createTwoFilesPatch('Before','After',before.value,after.value,
      undefined,undefined,{maxEditLength:2000,timeout:125})
    if (raw === undefined) omitted = 'Text changes exceed the comparison limit.'
    const start = raw?.indexOf('\n@@ ') ?? -1
    const hunks = start < 0 ? '' : raw.slice(start+1)
    return {path, before:before.value, after:after.value, hunks, omitted,
      status:kind === 'A' ? 'Added' : kind === 'D' ? 'Deleted' : 'Modified',
      added:hunks.match(/^\+/gm)?.length ?? 0, removed:hunks.match(/^-/gm)?.length ?? 0}
  })
}
