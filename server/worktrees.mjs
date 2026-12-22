import { createHash } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname } from 'node:path'
import { git, line, checkoutRevision, checkpointRef, compareRevisions, history } from './checkpoints.mjs'

const isNode = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)
// Keep the ref names used by saved worktree results in older canvases.
const ref = id => 'refs/worktree/maiar/experiments/' + id
const identity = ['-c','user.name=Maiar','-c','user.email=maiar@local','-c','commit.gpgsign=false']
const isRevision = id => typeof id === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id)

export async function isolated({cwd,agents,catalog,signal,request}) {
  const {node,base,inputs,agent,prompt,requested,readOnly = false} = request
  if (!isNode(node) || !isRevision(base) || !Array.isArray(inputs) || inputs.length > 8 || !inputs.every(isNode) ||
      typeof readOnly !== 'boolean') throw new Error('Invalid worktree run.')
  if (!(await history(cwd)).some(point => point.id === base)) throw new Error('Starting checkpoint is unavailable.')
  await agents.subscription(agent)
  const revisions = await Promise.all(inputs.map(id => line(cwd,['rev-parse','--verify',ref(id)])))
  for (const revision of revisions) {
    await git(cwd,['merge-base','--is-ancestor',base,revision])
  }
  signal.throwIfAborted()
  const path = await checkoutRevision(cwd,revisions[0] ?? base)
  try {
    for (const revision of [...new Set(revisions.slice(1))].filter(id => id !== revisions[0])) {
      try {
        await git(path,[...identity,'-c','merge.autoStash=false','-c','rerere.enabled=false',
          'merge','--no-edit','--no-ff','--no-verify','--',revision])
      } catch (e) {
        throw new Error('Cannot combine prerequisites in this worktree. ' + (e.stdout?.toString().trim() || e.message))
      }
    }
    const before = await line(path,['rev-parse','HEAD'])
    signal.throwIfAborted()
    const reply = await agents.runAgent({agent,prompt,cwd:path,signal,catalog,requested,readOnly})
    signal.throwIfAborted()
    let revision = before
    let files
    if (!readOnly) {
      await git(path,['add','-A'])
      const tree = await line(path,['write-tree'])
      revision = await line(path,[...identity,'commit-tree','--no-gpg-sign',tree,'-p',before,'-m','Maiar worktree run ' + node])
      files = await compareRevisions(cwd,before,revision)
      await git(path,['update-ref','--no-deref','HEAD',revision,before])
    }
    await git(cwd,['update-ref',ref(node),revision,'0'.repeat(revision.length)])
    return {...reply,path,files,revision}
  } catch (e) {
    return {path,error:e.message}
  }
}

export async function registeredWorktree(cwd,path) {
  const temp = await realpath(tmpdir())
  if (typeof path !== 'string' || dirname(path) !== temp || !/^maiar-worktree-[a-zA-Z0-9]+$/.test(basename(path)) ||
      await realpath(path).catch(() => '') !== path) throw new Error('This worktree is unavailable.')
  const registered = (await git(cwd,['worktree','list','--porcelain','-z'])).toString().split('\0')
  if (!registered.includes('worktree ' + path)) throw new Error('This worktree does not belong to the current project.')
  return path
}

async function worktreePatch(cwd,node) {
  if (!isNode(node)) throw new Error('Invalid worktree result ID.')
  const revision = await line(cwd,['rev-parse','--verify',ref(node)])
  // The result includes its prerequisites. Start the patch at the common checkpoint.
  const base = await line(cwd,['merge-base',checkpointRef,revision])
  const patch = await git(cwd,['diff','--no-ext-diff','--no-textconv','--no-color','--no-renames',
    '--no-relative','--src-prefix=a/','--dst-prefix=b/','--submodule=short','--binary','--full-index','--unified=3',base,revision])
  const confirmation = createHash('sha256').update(base).update(revision).update(patch).digest('hex')
  return {base,revision,patch,confirmation}
}

function applyArgs(check) {
  return ['-c','apply.ignoreWhitespace=no','apply','--whitespace=nowarn',...check ? ['--check'] : [],'-']
}

async function conflict(cwd,patch) {
  if (!patch.length) return 'This result has no saved file changes.'
  if (/^(?:index [\da-f]+\.\.[\da-f]+ |(?:old mode|new mode|new file mode|deleted file mode) )160000$/m.test(patch.toString())) {
    return 'This patch changes a submodule revision. Apply it manually to update the submodule.'
  }
  try { await git(cwd,applyArgs(true),undefined,patch) }
  catch (e) { return e.stderr?.toString().trim() || e.message }
}

export async function previewWorktreeApply(cwd,node) {
  const saved = await worktreePatch(cwd,node)
  return {...saved,patch:saved.patch.toString(),conflict:await conflict(cwd,saved.patch)}
}

export async function applyWorktree(cwd,node,confirmation,signal) {
  if (typeof confirmation !== 'string' || !/^[0-9a-f]{64}$/.test(confirmation)) {
    throw new Error('Open the worktree diff before applying.')
  }
  const saved = await worktreePatch(cwd,node)
  if (saved.confirmation !== confirmation) throw new Error('The saved patch changed. Open the diff again.')
  const blocked = await conflict(cwd,saved.patch)
  if (blocked) return {conflict:blocked}
  signal.throwIfAborted()
  await git(cwd,applyArgs(false),undefined,saved.patch)
  return {applied:true}
}
