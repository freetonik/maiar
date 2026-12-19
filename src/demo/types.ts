export type User = { id: number; name: string }

export interface Options {
  fetchUser: (id: number) => Promise<User>
  /** Share concurrent reads of the same ID. Off by default. */
  deduplicate?: boolean
}
