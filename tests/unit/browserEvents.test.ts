import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { Session, WebContents } from 'electron'
import { whenMainCommit } from '../../src/main/windows'
import { whenExtensionLoads, whenExtensionUnloads } from '../../src/main/extensionEvents'

test('new page observers begin with the next document commit, separately for each tab', () => {
  const page = new EventEmitter()
  const first = page as unknown as WebContents
  const second = new EventEmitter() as unknown as WebContents
  const seen: string[] = []
  whenMainCommit(first, (url) => {
    seen.push(url)
    if (url === 'a') whenMainCommit(first, (url) => seen.push('late ' + url))
  })
  whenMainCommit(second, () => assert.fail('Other tab'))
  whenMainCommit(first, (url) => seen.push('next ' + url))
  page.emit('did-navigate-in-page', {}, 'a#hash', true)
  page.emit('did-navigate', {}, 'a')
  page.emit('did-navigate', {}, 'b')
  assert.deepEqual(seen, ['a', 'next a', 'b', 'next b', 'late b'])
  assert.equal(page.listenerCount('did-navigate'), 1)
})

test('closing extension windows during unload preserves registration order and releases temporary observers', () => {
  const extensions = new EventEmitter()
  const profile = { extensions } as unknown as Session
  const other = { extensions: new EventEmitter() } as unknown as Session
  const seen: string[] = []
  const close: Array<() => void> = []
  whenExtensionLoads(profile, ({ id }) => seen.push('load ' + id))
  whenExtensionUnloads(other, () => assert.fail('Other Profile'))
  whenExtensionUnloads(profile, ({ id }) => {
    seen.push('unload ' + id)
    for (const unsubscribe of close) unsubscribe()
  })
  for (let n = 0; n < 20; n++) close.push(whenExtensionUnloads(profile, ({ id }) => seen.push(id + n)))
  extensions.emit('extension-unloaded', {}, { id: 'a' })
  extensions.emit('extension-loaded', {}, { id: 'b' })
  extensions.emit('extension-unloaded', {}, { id: 'b' })
  assert.deepEqual(seen, [
    'unload a',
    ...Array.from({ length: 20 }, (_, n) => 'a' + n),
    'load b',
    'unload b',
  ])
  assert.equal(extensions.listenerCount('extension-loaded'), 1)
  assert.equal(extensions.listenerCount('extension-unloaded'), 1)
})
