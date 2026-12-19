import { test } from 'node:test'
import assert from 'node:assert/strict'
import { client } from '../src/demo/original/users.ts'
import { client as pending } from '../src/demo/users.ts'
import { client as cleanup } from '../src/demo/cleanup.ts'
import { client as cache } from '../src/demo/cache.ts'
import { checks } from '../src/demo/users.test.ts'

test('the original reproduces the duplicate request, both cleanup strategies fix it', async () => {
  for (const [factory, expected] of [[client, [false,true,true,true,true]], [pending, [true,true,true,true,true]], [cleanup, [true,true,true,true,true]]]) {
    assert.deepEqual((await checks(factory)).map(r => r.ok), expected)
  }
})
test('the permanent cache alternative exposes stale reads and failed retries', async () => {
  assert.deepEqual((await checks(cache)).map(r => r.ok), [true,true,false,false,true])
})
