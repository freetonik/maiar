import type { client } from './users.ts'

export async function checks(create: typeof client) {
  let calls = 0
  let offline = false
  const getUser = create({
    deduplicate: true,
    async fetchUser(id) {
      calls++
      if (offline) throw new Error('Offline')
      return { id, name: 'Taylor' }
    },
  })
  const pair = await Promise.all([getUser(1), getUser(1)])
  const shared = calls === 1 && pair.every(user => user.id === 1)
  const users = await Promise.all([getUser(2), getUser(3)])
  const distinct = users[0].id === 2 && users[1].id === 3
  const before = calls
  await getUser(1)
  const fresh = calls === before + 1
  offline = true
  const rejected = await getUser(4).then(() => false, () => true)
  offline = false
  const retried = await getUser(4).then(user => user.id === 4, () => false)
  let defaults = 0
  const getDefault = create({ async fetchUser(id) {
    defaults++
    return { id, name: 'Taylor' }
  } })
  await Promise.all([getDefault(1), getDefault(1)])
  return [
    { label: 'Coalesces duplicate calls', ok: shared },
    { label: 'Isolates different user IDs', ok: distinct },
    { label: 'Releases settled requests', ok: fresh },
    { label: 'Retries after failure', ok: rejected && retried },
    { label: 'Keeps sharing off by default', ok: defaults === 2 },
  ]
}
