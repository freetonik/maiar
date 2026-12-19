import type { Options, User } from './types.ts'

export function client(options: Options) {
  const { fetchUser } = options
  const pending = new Map<number, Promise<User>>()
  return function getUser(id: number) {
    if (!options.deduplicate) return fetchUser(id)
    const active = pending.get(id)
    if (active) return active
    const task = fetchUser(id)
      .finally(() => pending.delete(id))
    pending.set(id, task)
    return task
  }
}
