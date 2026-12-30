import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace } from '../../src/shared/workspace'
import {
  readException,
  removeException,
  saveException,
  type Exception,
} from '../../src/shared/siteExceptions'
import { sitePermission } from '../../src/shared/permissions'

const first = 'https://one.example'
const second = 'https://two.example:8080'
const blocked: Exception = { site: first, pattern: false, grant: 'deny' }
const pattern: Exception = { site: '*://[*.]two.example:*', pattern: true, grant: 'deny' }

test('the site editor accepts one origin, and whole-site patterns only for blocks', () => {
  const p = createWorkspace().profiles[0]
  assert.deepEqual(readException(p, 'images', 'deny', '  one.example '), blocked)
  assert.deepEqual(readException(p, 'images', 'deny', '*.two.example'), pattern)
  assert.deepEqual(readException(p, 'images', 'deny', '[*.]TWO.example'), pattern)
  assert.deepEqual(readException(p, 'images', 'allow', second + '/'), {
    site: second,
    grant: 'allow',
    pattern: false,
  })
  assert.deepEqual(readException(p, 'keyboardLock', 'allow', 'http://localhost:8675'), {
    site: 'http://localhost:8675',
    grant: 'allow',
    pattern: false,
  })
  for (const key of ['keyboardLock', 'automatic-fullscreen'])
    assert.match(String(readException(p, key, 'allow', 'http://example.test')), /secure site/)
  for (const site of [
    'https://',
    'javascript:print()',
    'ftp://one.example',
    'https://user@one.example',
    '[*.]one.example',
    'https://*.test',
    'https://*',
    'https://one.example:*',
    'https://one.example/?foo',
    'https://one.example/@',
    'https://one.example/content',
    'https://one.example/..',
    'http://two.example/#fragment',
    'https://example.test\\other',
    'https://one.example:\u200f411',
    'a b',
    'https://one.example:\n443',
  ]) {
    assert.equal(typeof readException(p, 'notifications', 'allow', site), 'string', site)
  }
  assert.equal(typeof readException(p, 'images', 'deny', 'http://[*.]example.test/path'), 'string')
  assert.deepEqual(p.sites, {})
})

test('editing one site rule moves just that permission and leaves sibling rules, ages and zoom intact', () => {
  const p = createWorkspace().profiles[0]
  saveException(p, 'images', 'deny', first)
  saveException(p, 'javascript', 'deny', first)
  p.sites[first].zoom = 1.2
  const previous = p.sites[first].permissionChanges?.javascript
  assert.ok(previous)
  assert.equal(saveException(p, 'images', 'deny', second, blocked), undefined)
  assert.equal(p.sites[first].zoom, 1.2)
  assert.equal(p.sites[first].permissionChanges?.images, undefined)
  assert.equal(p.sites[first].permissionChanges?.javascript, previous)
  assert.deepEqual(p.sites[first].permissions, { javascript: 'deny' })
  assert.equal(p.sites[second].permissions?.images, 'deny')
  assert.ok(p.sites[second].permissionChanges?.images)
  assert.equal(saveException(p, 'images', 'allow', second, { ...blocked, site: second }), undefined)
  assert.equal(p.sites[second].permissions?.images, 'allow')
  removeException(p, 'images', { ...blocked, site: second, grant: 'allow' })
  assert.equal(p.sites[second], undefined)
})

test('invalid, stale and colliding exception edits leave the original and the destination intact', () => {
  const p = createWorkspace().profiles[0]
  saveException(p, 'images', 'deny', first)
  saveException(p, 'images', 'allow', second)
  const before = structuredClone(p)
  assert.match(String(saveException(p, 'images', 'deny', second, blocked)), /already/)
  assert.match(String(saveException(p, 'images', 'deny', 'https://', blocked)), /valid/)
  const afterChange = { ...blocked, grant: 'allow' as const }
  assert.match(String(saveException(p, 'images', 'allow', 'new.example', afterChange)), /changed/)
  removeException(p, 'images', afterChange)
  assert.deepEqual(p, before)
})

test('editing a block can move between an exact origin and a domain without widening an Allow rule', () => {
  const p = createWorkspace().profiles[0]
  saveException(p, 'images', 'deny', first)
  saveException(p, 'images', 'deny', '[*.]two.example', blocked)
  assert.ok(!Object.hasOwn(p.sites, first))
  assert.deepEqual(p.blockedSitePatterns, { [pattern.site]: ['images'] })
  assert.equal(sitePermission(p, 'https://cdn.two.example', 'images'), 'deny')
  saveException(p, 'images', 'deny', first, pattern)
  assert.equal(p.blockedSitePatterns, undefined)
  assert.equal(p.sites[first].permissions?.images, 'deny')
  const until = Date.now() + 100_000
  p.timedSiteBlocks = { [pattern.site]: { images: until, javascript: until } }
  assert.match(String(saveException(p, 'images', 'deny', second, { ...pattern, until })), /changed/)
  removeException(p, 'images', { ...pattern, until: until - 10 })
  assert.equal(p.timedSiteBlocks[pattern.site].images, until)
  removeException(p, 'images', { ...pattern, until })
  assert.deepEqual(p.timedSiteBlocks, { [pattern.site]: { javascript: until } })
})
