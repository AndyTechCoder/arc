import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WorkspaceStore } from '../../src/main/storage'
import { notePermissionVisit, reviewUnusedPermissions } from '../../src/main/permissionReview'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { resetBrowserSettings, resetSitePermissions } from '../../src/shared/browsingData'
import { setGrant } from '../../src/shared/permissions'
import { notePermissionChanges } from '../../src/shared/siteActivity'
import {
  checkUnusedSite,
  finishPermissionReview,
  undoPermissionReview,
  setPermissionCleanup,
  permissionWeek,
  removedChoices,
  unusedSites,
} from '../../src/shared/unusedPermissions'
import type { SitePreferences } from '../../src/shared/types'
import { createWorkspace } from '../../src/shared/workspace'

const day = 86_400_000
const first = Date.UTC(2026, 11, 30, 17)
const week = permissionWeek(first)
const expired = week + 60 * day + 1
const site = 'https://meeting.example:8787'

test('removal applies after sixty days from the Chromium visit bucket, only to eligible saved grants', () => {
  const prefs: SitePreferences = {
    permissions: {
      geolocation: 'allow',
      'media:video': 'allow',
      'media:audio': 'deny',
      notifications: 'allow',
      sound: 'allow',
      sensors: 'allow',
      'automatic-fullscreen': 'allow',
      hid: 'allow',
      popups: 'allow',
      'openExternal:mailto': 'allow',
    },
    zoom: 1.6,
  }
  notePermissionChanges(prefs, undefined, first)
  assert.equal(week + 11644473600000, 13442889600000)
  assert.deepEqual(prefs.permissionVisits, { geolocation: week, 'media:video': week })
  checkUnusedSite(prefs, expired - 1, true)
  assert.equal(prefs.permissions?.geolocation, 'allow')
  checkUnusedSite(prefs, expired, true)
  assert.equal(prefs.zoom, 1.6)
  assert.deepEqual(prefs.permissions, {
    'media:audio': 'deny',
    notifications: 'allow',
    sound: 'allow',
    sensors: 'allow',
    'automatic-fullscreen': 'allow',
    hid: 'allow',
    popups: 'allow',
    'openExternal:mailto': 'allow',
  })
  assert.equal(prefs.permissionChanges?.geolocation, undefined)
  assert.equal(prefs.permissionChanges?.notifications, first)
  assert.equal(prefs.permissionVisits, undefined)
  assert.deepEqual(removedChoices(prefs, expired), ['geolocation', 'media:video'])
  assert.equal(prefs.removedPermissions?.until, expired + 30 * day)
  assert.deepEqual(removedChoices(prefs, expired + 30 * day), [])
  checkUnusedSite(prefs, expired + 30 * day, false)
  assert.equal(prefs.removedPermissions, undefined)
})

test('old combined decisions start this week and an older grant on the same origin can expire independently', () => {
  const prefs: SitePreferences = {
    permissions: { media: 'allow', 'media:audio': 'deny' },
    permissionChanges: { media: first - 70 * day },
  }
  checkUnusedSite(prefs, first, true)
  assert.deepEqual(prefs.permissionVisits, { 'media:video': week })
  const before = { ...prefs.permissions }
  setGrant(prefs.permissions!, 'idle-detection', 'allow')
  notePermissionChanges(prefs, before, first + 40 * day)
  checkUnusedSite(prefs, expired, true)
  assert.deepEqual(prefs.permissions, { 'media:audio': 'deny', 'idle-detection': 'allow' })
  assert.deepEqual(removedChoices(prefs, expired), ['media:video'])
})

test('only an exact committed visit updates a Profile, once per week, without marking it as a new decision', () => {
  const store = new WorkspaceStore()
  const p = store.data.profiles[0]
  p.sites[site] = {
    permissions: { keyboardLock: 'allow' },
    permissionVisits: { keyboardLock: week },
    permissionChanges: { keyboardLock: first },
  }
  const start = store.revision
  notePermissionVisit(store, p.id, site + '/studio', week + 6 * day)
  notePermissionVisit(store, p.id, 'https://meeting.example/studio', week + 23 * day)
  notePermissionVisit(store, 'other', site + '/studio', week + 23 * day)
  assert.equal(store.revision, start)
  notePermissionVisit(store, p.id, site + '/studio', week + 23 * day)
  notePermissionVisit(store, p.id, site + '/live', week + 24 * day)
  assert.equal(store.revision, start + 1)
  const saved = () => store.data.profiles[0].sites[site]
  assert.deepEqual(saved().permissionVisits, { keyboardLock: week + 21 * day })
  assert.deepEqual(saved().permissionChanges, { keyboardLock: first })
  reviewUnusedPermissions(store, expired)
  assert.equal(saved().permissions?.keyboardLock, 'allow')
  reviewUnusedPermissions(store, expired + 21 * day)
  assert.equal(saved().permissions, undefined)
  assert.deepEqual(removedChoices(saved(), expired + 21 * day), ['keyboardLock'])
  reviewUnusedPermissions(store, expired + 51 * day)
  assert.equal(saved(), undefined)
})

test('review does not overwrite a newer choice, promote an unknown key or restore an expired item', () => {
  const p = createWorkspace().profiles[0]
  const prefs: SitePreferences = {
    permissions: { geolocation: 'deny' },
    removedPermissions: {
      keys: ['geolocation', 'media:audio', 'custom', '__proto__', 'notifications'],
      until: expired + day,
    },
  }
  p.sites[site] = prefs
  assert.deepEqual(unusedSites(p, expired), [{ origin: site, keys: ['media:audio'] }])
  finishPermissionReview(p, site, true, expired)
  assert.deepEqual(prefs.permissions, { 'media:audio': 'allow', geolocation: 'deny' })
  assert.deepEqual(prefs.permissionVisits, { 'media:audio': 'keep' })
  checkUnusedSite(prefs, expired + 400 * day, true)
  assert.equal(prefs.permissions?.['media:audio'], 'allow')
  prefs.removedPermissions = { keys: ['media:video'], until: expired + day }
  finishPermissionReview(p, site, true, expired + day)
  assert.equal(prefs.permissions?.['media:video'], undefined)
  const previous = { ...prefs.permissions }
  setGrant(prefs.permissions!, 'media:audio', 'deny')
  notePermissionChanges(prefs, previous, expired + day)
  assert.equal(prefs.permissionVisits, undefined)
})

test('the cleanup preference and the review are local to the Profile and the two resets have distinct scope', () => {
  const p = createWorkspace().profiles[0]
  p.removeUnusedPermissions = false
  p.sites[site] = {
    permissions: { keyboardLock: 'allow' },
    permissionVisits: { keyboardLock: week },
    zoom: 1.2,
  }
  checkUnusedSite(p.sites[site], expired, false)
  assert.equal(p.sites[site].permissions?.keyboardLock, 'allow')
  const visits = () => p.sites[site].permissionVisits
  assert.equal(visits(), undefined)
  setPermissionCleanup(p, true, expired)
  assert.equal(visits()?.keyboardLock, permissionWeek(expired))
  checkUnusedSite(p.sites[site], expired, true)
  assert.equal(p.sites[site].permissions?.keyboardLock, 'allow')
  checkUnusedSite(p.sites[site], expired + 61 * day, true)
  finishPermissionReview(p, site, false, expired + 61 * day)
  setPermissionCleanup(p, false, expired + 61 * day)
  assert.deepEqual(p.sites[site], { zoom: 1.2 })
  p.sites[site] = { zoom: 1.2, removedPermissions: { keys: ['keyboardLock'], until: expired + day } }
  resetSitePermissions(p)
  assert.equal(p.removeUnusedPermissions, false)
  assert.deepEqual(p.sites[site], { zoom: 1.2 })
  resetBrowserSettings(p)
  assert.equal(p.removeUnusedPermissions, undefined)
  assert.deepEqual(p.sites, {})
})

test('switch carries only the explicit Safety Hub preference and no prior grant or revoked list', () => {
  for (const enabled of [false, true, 'true', null]) {
    const { changes } = profilePreferences(
      {
        safety_hub: { unused_site_permissions_revocation: { enabled } },
        profile: {
          content_settings: {
            exceptions: {
              unused_site_permissions: { [site + ',*']: { setting: { revoked: ['geolocation'] } } },
              geolocation: { [site + ',*']: { setting: 1 } },
            },
          },
        },
      },
      {},
    )
    assert.equal(changes.removeUnusedPermissions, typeof enabled === 'boolean' ? enabled : undefined)
    assert.equal(changes.sites, undefined)
  }
})

test('Undo retracts only grants from the review, even if a second window has since blocked the camera', () => {
  const p = createWorkspace().profiles[0]
  const siteData = p.sites[site] as SitePreferences | undefined
  assert.equal(siteData, undefined)
  const prefs: SitePreferences = {
    removedPermissions: { keys: ['geolocation', 'media:video', 'media:audio'], until: expired + day },
  }
  p.sites[site] = prefs
  const receipt = finishPermissionReview(p, site, true, expired)!
  const before = { ...prefs.permissions }
  setGrant(prefs.permissions!, 'media:video', 'deny')
  setGrant(prefs.permissions!, 'media:audio')
  notePermissionChanges(prefs, before, expired + 33)
  undoPermissionReview(p, [receipt], expired + 69)
  assert.deepEqual(prefs.permissions, { 'media:video': 'deny' })
  assert.deepEqual(removedChoices(prefs, expired + 70), ['geolocation'])
  assert.equal(prefs.permissionVisits, undefined)
  assert.deepEqual(prefs.permissionChanges, { 'media:video': expired + 33 })
})

test('Undo after dismissing a review never reopens an expired item', () => {
  const p = createWorkspace().profiles[0]
  p.sites[site] = { removedPermissions: { keys: ['geolocation'], until: expired + day } }
  const receipt = finishPermissionReview(p, site, false, expired)!
  undoPermissionReview(p, [receipt], expired + day)
  assert.deepEqual(p.sites, {})
})
