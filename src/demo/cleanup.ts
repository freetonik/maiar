import type { Options, User } from './types.ts'

export function client(options: Options) {
  const { fetchUser } = options
  const pending = new Map<number, Promise<User>>()
  return async function getUser(id: number) {
    if (!options.deduplicate) return fetchUser(id)
    if (pending.has(id)) return pending.get(id)!
    try {
      const task = fetchUser(id)
      pending.set(id, task)
      return await task
    } finally {
      pending.delete(id)
    }
  }
}
