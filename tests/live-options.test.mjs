import { test } from 'node:test'
import assert from 'node:assert/strict'
import { liveOptions } from '../server/live-options.mjs'

test('live uses the default port, then the environment, then the command line', () => {
  assert.deepEqual(liveOptions([]), { port:4173, project:'.' })
  assert.deepEqual(liveOptions(['repo'],'4180'), { port:4180, project:'repo' })
  assert.deepEqual(liveOptions(['--port','4181','repo'],'4180'), { port:4181, project:'repo' })
  assert.deepEqual(liveOptions(['repo','--port=65535']), { port:65535, project:'repo' })
})

test('live rejects missing and invalid ports', () => {
  assert.throws(() => liveOptions(['--port'],'4180'), /--port/)
  for (const raw of ['', '0', '65536', '1.5', 'abc']) {
    assert.throws(() => liveOptions(['--port=' + raw],'4180'), /--port/)
  }
  assert.throws(() => liveOptions([],'invalid'), /MAIAR_PORT/)
})
