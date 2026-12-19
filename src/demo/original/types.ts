export type User = { id: number; name: string }

export interface Options {
  fetchUser: (id: number) => Promise<User>
}
