import { overview, type Project, type Asset } from './graph.ts'
import { restoreLive } from './restore.ts'
import { convertChanges, referencedTexts } from './change-texts.ts'
import type { LegacyDiff } from './file-history.ts'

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

const key = 'live:' + workspace?.cwd
const db = workspace && new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('maiar', 2)
  let blocked = false
  request.onupgradeneeded = () => {
    for (const name of ['projects', 'texts']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name)
  }
  request.onblocked = () => { blocked = true; reject(new Error('Close other Maiar tabs to upgrade browser storage, then reload.')) }
  request.onsuccess = () => {
    if (blocked) { request.result.close(); return }
    request.result.onversionchange = () => request.result.close()
    resolve(request.result)
  }
  request.onerror = () => reject(request.error)
})

function complete(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage transaction failed.'))
    transaction.onerror = () => reject(transaction.error)
  })
}

// A CLI can append a turn even if the tab closes before the graph is saved.
// Reserve the next head atomically across tabs, independently of canvas saves.
// Keep the reservation after errors or deletion, since neither rewinds the CLI.
export async function claimSession(session: string, parent: string, next: string) {
  const transaction = (await db).transaction('projects', 'readwrite')
  const store = transaction.objectStore('projects')
  const id = [key, 'session', session]
  const head = store.get(id)
  let claimed = false
  head.onsuccess = () => {
    if (head.result !== undefined && head.result !== parent) return
    store.put(next, id)
    claimed = true
  }
  await complete(transaction)
  return claimed
}

export async function writeTexts(texts: Map<string, string>) {
  const transaction = (await db).transaction('texts', 'readwrite')
  for (const [id, text] of texts) transaction.objectStore('texts').put(text, [key, id])
  await complete(transaction)
}

export async function getText(id: string) {
  const transaction = (await db).transaction('texts')
  return new Promise<string | undefined>((resolve, reject) => {
    const request = transaction.objectStore('texts').get([key, id])
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function load() {
  const database = await db
  const project = await new Promise<Project>((resolve, reject) => {
    const request = database.transaction('projects').objectStore('projects').get(key)
    request.onsuccess = () => resolve(request.result ?? { cards: [], sessions: [overview] })
    request.onerror = () => reject(request.error)
  })
  for (const card of project.cards) if (card.kind as string === 'requirement') card.kind = 'prompt'
  let restored = restoreLive(project)
  let storageFailed = false
  const legacy = restored.cards.some(card => card.changes?.some(change => 'before' in change || 'after' in change))
  if (legacy) {
    try {
      const texts = new Map<string, string>()
      const cards = await Promise.all(restored.cards.map(async card => {
        if (!card.changes) return card
        const converted = await convertChanges(card.changes as LegacyDiff[])
        for (const [id, text] of converted.texts) texts.set(id, text)
        return { ...card, changes:converted.changes }
      }))
      const converted = { ...restored, cards }
      const transaction = database.transaction(['projects', 'texts'], 'readwrite')
      for (const [id, text] of texts) transaction.objectStore('texts').put(text, [key, id])
      transaction.objectStore('projects').put(converted, key)
      await complete(transaction)
      restored = converted
    } catch { storageFailed = true }
  }
  if (!storageFailed) {
    try {
      const refs = referencedTexts(restored.cards)
      const transaction = database.transaction('texts', 'readwrite')
      const store = transaction.objectStore('texts')
      const request = store.openKeyCursor(IDBKeyRange.bound([key, ''], [key, '\uffff']))
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        if (!refs.has((cursor.key as string[])[1])) store.delete(cursor.key)
        cursor.continue()
      }
      await complete(transaction)
    } catch { /* Cleanup is best effort. */ }
  }
  return { project:restored, storageFailed }
}

export async function save(project: Project) {
  const transaction = (await db).transaction('projects', 'readwrite')
  transaction.objectStore('projects').put(project, key)
  await complete(transaction)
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
