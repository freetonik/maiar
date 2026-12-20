import { busy, example, overview, type Project, type Asset } from './graph.ts'
import { release } from './demo/release.ts'
import { withMinifeed } from './demo/minifeed.ts'

// Keep the original four-card workspace and any local work in its own record.
export const original = new URLSearchParams(location.search).get('project') === 'original'
type Model = { id: string; name: string; efforts: string[] }
export const workspace: { cwd: string; name: string; catalog: Record<string, Model[]> } | undefined = import.meta.env.MAIAR_WORKSPACE

export async function projectFiles(): Promise<string[]> {
  const response = await fetch('/files', {
    method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ project:workspace?.cwd }),
  })
  if (!response.ok) throw new Error(await response.text() || 'Cannot read project files.')
  return response.json()
}

const key = workspace ? 'live:' + workspace.cwd : original ? 'atlas' : 'atlas-release'
const db = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('maiar', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('projects')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export async function load() {
  const database = await db
  return new Promise<Project>((resolve, reject) => {
    const request = database.transaction('projects').objectStore('projects').get(key)
    request.onsuccess = () => {
      // Preserve text and links from the retired prototype as ordinary user nodes.
      for (const card of request.result?.cards ?? []) {
        if (card.kind === 'requirement') card.kind = 'prompt'
      }
      if (!workspace) return resolve(original ? request.result ?? example : withMinifeed(request.result ?? release))
      const project: Project = request.result ?? { cards: [], sessions: [overview] }
      for (const c of project.cards) if (busy(c)) {
        c.run = 'Stopped'
        c.text = 'The page closed before the reply arrived. Start a new run to try again.'
      }
      resolve(project)
    }
    request.onerror = () => reject(request.error)
  })
}

export async function save(project: Project) {
  const transaction = (await db).transaction('projects', 'readwrite')
  transaction.objectStore('projects').put(project, key)
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })
}

export function read(file: File) {
  return new Promise<Asset>((resolve, reject) => {
    const reader = new FileReader()
    const type = /\.(md|txt|css|tsx?|jsx?|json|html|py)$/i.test(file.name) ? 'text/plain' : file.type
    reader.onload = () => resolve({ name: file.name, type, url: String(reader.result) })
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file.slice(0, file.size, type))
  })
}
