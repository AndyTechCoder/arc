import test from 'node:test'
import assert from 'node:assert/strict'
import type { Session } from 'electron'
import { frameReferrerPolicy, siteRequests } from '../../src/main/siteRequests'

function partition() {
  const scripts = new Set<string>()
  const session = {
    registerPreloadScript({ id }: { id: string }) {
      assert(!scripts.has(id))
      scripts.add(id)
    },
    unregisterPreloadScript(id: string) {
      assert(scripts.delete(id))
    },
    webRequest: { onBeforeSendHeaders() {} },
  } as unknown as Session
  return { session, scripts }
}

test('the Profile referrer default preserves other frame policies and unmodified profiles', (t) => {
  // The packaged main process is CommonJS. This test runs the TypeScript
  // source as an ES module and records registrations without loading code.
  if (typeof __dirname === 'undefined') {
    Object.defineProperty(globalThis, '__dirname', { value: import.meta.dirname, configurable: true })
    t.after(() => {
      Reflect.deleteProperty(globalThis, '__dirname')
    })
  }
  const { session, scripts } = partition()
  const other = partition().session
  const headers = Object.freeze({
    'Content-Security-Policy': ["frame-ancestors 'self'", "object-src 'none'"],
    'Referrer-policy': ['origin'],
    'referrer-Policy': ['unsafe-url'],
    'Permissions-Policy': ['camera=()'],
  })
  assert.equal(frameReferrerPolicy(session, headers), headers)
  siteRequests(session, { referrers: false })
  siteRequests(session, { referrers: false })
  assert.equal(frameReferrerPolicy(other, headers), headers)
  assert.equal(frameReferrerPolicy(session, undefined), undefined)
  assert.deepEqual(frameReferrerPolicy(session, headers), {
    'Content-Security-Policy': headers['Content-Security-Policy'],
    'Referrer-Policy': ['no-referrer'],
    'Permissions-Policy': headers['Permissions-Policy'],
  })
  assert.deepEqual([...scripts], ['arc-no-referrer-frame'])
  siteRequests(session, { doNotTrack: true, globalPrivacyControl: true, referrers: false })
  siteRequests(session, { doNotTrack: true, globalPrivacyControl: true, referrers: true })
  assert.equal(frameReferrerPolicy(session, headers), headers)
  assert.deepEqual(
    [...scripts],
    [
      'arc-do-not-track-frame',
      'arc-global-privacy-control-frame',
      'arc-global-privacy-control-service-worker',
    ],
  )
  siteRequests(session, {})
  assert.equal(scripts.size, 0)
})
