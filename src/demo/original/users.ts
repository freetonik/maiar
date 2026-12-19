import type { Options } from './types.ts'

export function client(options: Options) {
  const { fetchUser } = options
  return function getUser(id: number) {
    return fetchUser(id)
  }
}
