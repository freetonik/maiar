import { example, type Project, type Asset } from './graph.ts'
import { release } from './demo/release.ts'
import { withMinifeed } from './demo/minifeed.ts'

// Keep the original four-card workspace and any local work in its own record.
export const original = new URLSearchParams(location.search).get('project') === 'original'
const key = original ? 'atlas' : 'atlas-release'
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
    request.onsuccess = () => resolve(original ? request.result ?? example : withMinifeed(request.result ?? release))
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
