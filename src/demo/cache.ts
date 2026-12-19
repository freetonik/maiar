import type { Options, User } from './types.ts'

export function client(options: Options) {
  const { fetchUser } = options
  const cache = new Map<number, Promise<User>>()
  return function getUser(id: number) {
    if (!options.deduplicate) return fetchUser(id)
    if (!cache.has(id)) {
      cache.set(id, fetchUser(id))
    }
    return cache.get(id)!
  }
}
