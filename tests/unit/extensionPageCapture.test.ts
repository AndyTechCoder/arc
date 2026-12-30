import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { archivePage, requestedTab } from '../../src/main/extensionPageCapture'
import { permissionLabel } from '../../src/shared/extensionCompatibility'
import { optionalRights } from '../../src/shared/extensionRights'

test('page capture names the whole page and accepts exactly one explicit tab ID', () => {
  assert.match(permissionLabel('pageCapture'), /complete active page/)
  const optional_permissions = ['pageCapture', 'activeTab', 'pageCapture']
  assert.deepEqual(optionalRights({ optional_permissions }), ['pageCapture'])
  assert.deepEqual(optionalRights({ optional_permissions, permissions: ['pageCapture'] }), [])
  assert.equal(requestedTab({ tabId: 12 }), 12)
  for (const raw of [
    null,
    undefined,
    12,
    {},
    [],
    { id: 12 },
    { tabId: '12' },
    { tabId: 12, frameId: 0 },
    { tabId: 0 },
    { tabId: -1 },
    { tabId: 1.5 },
    { tabId: Infinity },
    Object.create({ tabId: 12 }),
  ]) {
    assert.throws(() => requestedTab(raw), /active web tab/)
  }
})
const origin = 'https://example.test'
function setup() {
  let attached = false
  const events = new EventEmitter()
  const debuggerClient = Object.assign(events, {
    attach() {
      attached = true
    },
    isAttached() {
      return attached
    },
    detach() {
      attached = false
      events.emit('detach')
    },
    async sendCommand(name: string, args: unknown) {
      assert.equal(name, 'Page.captureSnapshot')
      assert.deepEqual(args, { format: 'mhtml' })
      return { data: 'page data' }
    },
  })
  const frame = { url: origin + '/', origin, isDestroyed: () => false, detached: false }
  const guest = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isDevToolsOpened: () => false,
    debugger: debuggerClient,
    mainFrame: { framesInSubtree: [frame] },
  })
  const run = (current = () => true) => archivePage(guest as unknown as WebContents, origin, current)
  const clean = () => {
    assert.equal(debuggerClient.isAttached(), false)
    assert.deepEqual(debuggerClient.eventNames(), [])
    assert.deepEqual(guest.eventNames(), [])
  }
  return { guest, debuggerClient, run, clean, frame }
}

test('saving never detaches a separate inspector and releases its own listeners on success and failure', async () => {
  const { run, guest, debuggerClient, clean } = setup()
  debuggerClient.attach()
  await assert.rejects(run(), /Developer Tools/)
  assert.equal(debuggerClient.isAttached(), true)
  debuggerClient.detach()
  guest.mainFrame.framesInSubtree.push({ ...guest.mainFrame.framesInSubtree[0], url: 'about:srcdoc' })
  assert.equal(await run(), 'page data')
  clean()
  debuggerClient.sendCommand = async () => {
    throw Error('interrupted')
  }
  await assert.rejects(run(), /interrupted/)
  clean()
  debuggerClient.sendCommand = async () => ({ data: '字'.repeat(12 * 1024 * 1024) })
  await assert.rejects(run(), /too large/)
  clean()
})

test('in-flight page saves drop the result on a frame, navigation, focus or permission change', async () => {
  const { run, guest, debuggerClient, clean, frame } = setup()
  let allowed = true
  for (const invalidate of [
    () => guest.emit('frame-created'),
    () => guest.emit('did-start-navigation'),
    () => guest.emit('did-frame-navigate'),
    () => {
      allowed = false
    },
    () => {
      frame.origin = 'https://different.example'
    },
    () => {
      frame.url = 'chrome-extension://different/other.html'
    },
    () => {
      frame.detached = true
    },
  ]) {
    debuggerClient.sendCommand = async () => {
      invalidate()
      return { data: 'stale' }
    }
    await assert.rejects(
      run(() => allowed),
      /changed|cannot be shared/,
    )
    clean()
    allowed = true
    Object.assign(frame, { origin, url: origin + '/', detached: false })
  }
})
