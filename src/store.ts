import { busy, overview, type Card, type Session, type Project, type Asset } from './graph.ts'
import type { WorktreeRun } from './deferred.ts'

type Model = { id: string; name: string; efforts: string[] }
export const workspace: { cwd: string; name: string; catalog: Record<string, Model[]> } = import.meta.env.MAIAR_WORKSPACE

export async function liveRequest<T>(path: string, data = {}, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ project:workspace.cwd, ...data }), signal,
  })
  if (!response.ok) throw new Error(await response.text() || 'Maiar request failed.')
  return response.json()
}

export const projectFiles = () => liveRequest<string[]>('/files')

type OldCard = Card & { experiment?: WorktreeRun; planStep?: object }
type OldSession = Session & { experiment?: {base?: string} }

function restoreLive(project: {cards: OldCard[]; sessions: OldSession[]; groups?: Project['groups']}): Project {
  const sessions = new Map(project.sessions.map(session => [session.id,session]))
  return {
    ...project,
    sessions:project.sessions.map(({id,name,root}) => ({id,name,root})),
    cards:project.cards.map(({experiment,planStep,...card}) => {
      if (experiment) {
        const { inputs,path,revision,readOnly } = experiment
        card.worktree = {inputs,path,revision,readOnly,base:sessions.get(card.session ?? '')?.experiment?.base}
      }
      if (planStep && card.draft) {
        card.runNow = false
        const brief = sessions.get(card.session ?? '')?.root
        if (brief && project.cards.some(c => c.id === brief)) card.refs = [...new Set([brief,...card.refs ?? []])]
      }
      if (busy(card)) {
        card.run = 'Stopped'
        card.text = 'The page closed before the reply arrived. Start a new run to try again.'
      }
      return card
    }),
  }
}

const key = 'live:' + workspace?.cwd
const db = workspace && new Promise<IDBDatabase>((resolve, reject) => {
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
      // Restore existing requirement cards as ordinary prompts.
      for (const card of request.result?.cards ?? []) {
        if (card.kind === 'requirement') card.kind = 'prompt'
      }
      resolve(restoreLive(request.result ?? { cards: [], sessions: [overview] }))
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
