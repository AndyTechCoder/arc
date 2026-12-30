import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace } from '../../src/shared/workspace'
import { resetSitePermissions } from '../../src/shared/browsingData'
import { notePermissionChanges, recentPermissions } from '../../src/shared/siteActivity'
import { setGrant } from '../../src/shared/permissions'
import type { SitePreferences } from '../../src/shared/types'

const names = new Map([
  ['geolocation', 'location'],
  ['media:audio', 'microphone'],
  ['media:video', 'camera'],
  ['notifications', 'notifications'],
  ['background-sync', 'background sync'],
  ['javascript', 'JavaScript'],
  ['images', 'images'],
  ['sound', 'sound'],
])
const a = 'https://a.test'
const b = 'https://b.test'
const c = 'http://localhost:8210'
const d = 'https://d.test'

test('the fourth site defines the oldest visible change even on a more recent site', () => {
  const profile = createWorkspace().profiles[0]
  profile.sites[a] = {
    permissions: { 'media:audio': 'allow', geolocation: 'allow', sound: 'deny', images: 'deny' },
    permissionChanges: { 'media:audio': 1, geolocation: 3, sound: 7, images: 5 },
  }
  profile.sites[b] = { permissions: { javascript: 'deny' }, permissionChanges: { javascript: 6 } }
  profile.sites[c] = { permissions: { 'media:video': 'allow' }, permissionChanges: { 'media:video': 3 } }
  profile.sites[d] = { permissions: { notifications: 'allow' }, permissionChanges: { notifications: 4 } }
  assert.deepEqual(recentPermissions(profile, names), [
    { origin: a, detail: 'Allowed location. Blocked sound, images.' },
    { origin: b, detail: 'Blocked JavaScript' },
    { origin: d, detail: 'Allowed notifications' },
  ])
  delete profile.sites[b]
  assert.deepEqual(recentPermissions(profile, names), [
    { origin: a, detail: 'Allowed location, microphone. Blocked sound, images.' },
    { origin: d, detail: 'Allowed notifications' },
    { origin: c, detail: 'Allowed camera' },
  ])
  resetSitePermissions(profile)
  assert.deepEqual(profile.sites, {})
  assert.deepEqual(recentPermissions(profile, names), [])
})

test('camera and microphone keep distinct times even when editing an older joint grant', () => {
  const site: SitePreferences = { permissions: { media: 'allow' } }
  const edit = (key: string, value?: 'allow' | 'deny', now = 10) => {
    const before = { ...site.permissions }
    setGrant(site.permissions!, key, value)
    notePermissionChanges(site, before, now)
  }
  edit('media:video', 'deny')
  assert.deepEqual(site.permissionChanges, { 'media:video': 10 })
  edit('media:video', 'deny', 30)
  edit('media:audio', 'deny', 40)
  assert.deepEqual(site.permissionChanges, { 'media:video': 10, 'media:audio': 40 })
  edit('media:audio', undefined, 50)
  assert.deepEqual(site.permissionChanges, { 'media:video': 10 })
  edit('media:video', undefined, 60)
  assert.equal(site.permissionChanges, undefined)
})

test('the most important setting leads each short list and missing or stale grants are absent', () => {
  const sites: Record<string, SitePreferences> = {
    [a]: {
      permissions: {
        'media:video': 'allow',
        notifications: 'allow',
        images: 'allow',
        sound: 'deny',
        javascript: 'deny',
        unlisted: 'allow',
      },
      permissionChanges: {
        'media:video': 1,
        notifications: 9,
        images: 10,
        sound: 4,
        javascript: 8,
        unlisted: 12,
      },
    },
    [b]: { permissions: { images: 'deny' } },
    [c]: { permissions: { sound: 'allow' }, permissionChanges: { images: 3, sound: NaN } },
    [d]: { permissions: { unlisted: 'deny' }, permissionChanges: { unlisted: 15 } },
    [d + '/path']: { permissions: { images: 'deny' }, permissionChanges: { images: 16 } },
  }
  assert.deepEqual(recentPermissions({ sites }, names), [
    { origin: a, detail: 'Allowed camera and 2 more. Blocked JavaScript, sound.' },
  ])
  const before = sites[a].permissions
  delete sites[a].permissions
  notePermissionChanges(sites[a], before)
  assert.equal(sites[a].permissionChanges, undefined)
  assert.deepEqual(recentPermissions({ sites }, names), [])
})
