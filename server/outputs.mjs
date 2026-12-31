import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const images = { '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.webp':'image/webp', '.avif':'image/avif', '.svg':'image/svg+xml' }
const maxShown = 4, maxImage = 5 * 1024 * 1024, maxFile = 50 * 1024 * 1024

// The path inside the project, with links resolved. Undefined for everything else.
async function inside(cwd,path) {
  const root = await realpath(cwd)
  const full = await realpath(resolve(root,path)).catch(() => undefined)
  const local = full && relative(root,full)
  if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep) || local.split(sep)[0] === '.git') return
  return local
}

async function read(cwd,path,limit) {
  const local = await inside(cwd,path)
  if (!local) throw new Error('This file is not in the project any more.')
  const file = await open(join(cwd,local),constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile()) throw new Error('This is not a file.')
    return { path:local.split(sep).join('/'), size:stat.size, changed:stat.mtimeMs, bytes:stat.size <= limit ? await file.readFile() : undefined }
  } finally { await file.close() }
}

export async function readOutput(cwd,path) {
  if (typeof path !== 'string') throw new Error('Choose a file.')
  const { bytes } = await read(cwd,path,maxFile)
  if (!bytes) throw new Error('This file is larger than 50 MB. Open it from the project folder.')
  return bytes
}

// Anything in the reply that looks like a file: `dist/chart.png`, [chart](dist/chart.png), dist/chart.png
function mentioned(reply) {
  const found = [...reply.matchAll(/`([^`\n]+\.\w{1,8})`|\]\(<?([^)>\n]+\.\w{1,8})>?\)|([\w@~./\\-]+\.\w{1,8})/g)].map(m => m[1] ?? m[2] ?? m[3])
  return [...new Set(found)].slice(0,60)
}

// What a run made that a diff cannot show. Git leaves out ignored folders, so also look for new files the reply names.
export async function outputs(cwd,files,reply = '',since = Infinity) {
  const paths = files.filter(f => f.status !== 'Deleted' && (f.omitted || images[extname(f.path).toLowerCase()])).map(f => f.path)
  const known = new Set(files.map(f => f.path))
  for (const path of mentioned(reply)) {
    const local = await inside(cwd,path)
    if (!local || known.has(local)) continue
    known.add(local)
    const { changed } = await read(cwd,local,0).catch(() => ({}))
    if (changed >= since) paths.push(local)
  }
  const made = []
  let shown = 0
  for (const path of paths) {
    const type = images[extname(path).toLowerCase()]
    const file = await read(cwd,path,type && shown < maxShown ? maxImage : 0).catch(() => undefined)
    if (!file) continue
    const data = type && file.bytes?.length ? file.bytes.toString('base64') : undefined
    if (data) shown++
    made.push({ path:file.path, size:file.size, ...(data && { type, data }) })
  }
  return made.length ? made : undefined
}
