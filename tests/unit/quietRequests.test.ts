import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { noteRequestChoice, quietRequest } from '../../src/main/quietRequests'
import { resetBrowserSettings } from '../../src/shared/browsingData'
import {
  changePresentation,
  presentationFor,
  readPresentation,
} from '../../src/shared/requestPresentation'
import { createWorkspace } from '../../src/shared/workspace'

test('the switch keeps request display choices separately, without granting permissions', () => {
  const { changes, count } = profilePreferences(
    {
      profile: {
        content_settings: {
          enable_cpss: { geolocation: false, notifications: false },
          enable_quiet_permission_ui: { geolocation: false, notifications: true },
          exceptions: { notifications: { 'https://notify.example:8443,*': { setting: 1 } } },
        },
      },
    },
    {},
  )
  assert.deepEqual(changes.requestPresentation, { geolocation: 'expand', notifications: 'quiet' })
  assert.equal(count, 2)
  assert.equal(changes.sites, undefined)
  assert.equal(changes.blockedPermissions, undefined)
  assert.equal(readPresentation(undefined, false), 'expand')
  assert.equal(readPresentation(true, undefined), 'quiet')
  assert.equal(readPresentation(false, true), 'adaptive')
  assert.equal(readPresentation(undefined, undefined), 'adaptive')
  for (const [quiet, cpss] of [
    [true, true],
    [true, 'false'],
    [0, 0],
    [null, false],
    ['true', false],
  ]) {
    assert.equal(readPresentation(quiet, cpss), undefined)
  }
})

test('adaptive presentation counts only per-session choices for the requested permission', () => {
  const profile = createWorkspace().profiles[0]
  const first = {},
    another = {}
  const key = 'notifications'
  assert.equal(quietRequest(first, profile, key), false)
  for (let i = 0; i < 3; i++) {
    assert.equal(quietRequest(first, profile, key), false)
    noteRequestChoice(first, key, false)
  }
  assert.equal(quietRequest(first, profile, key), true)
  assert.equal(quietRequest(another, profile, key), false)
  assert.equal(quietRequest(first, profile, 'geolocation'), false)
  assert.equal(quietRequest(first, profile, 'media:video'), false)
  assert.equal(profile.requestPresentation, undefined)
  changePresentation(profile, key, 'expand')
  assert.equal(quietRequest(first, profile, key), false)
  changePresentation(profile, 'geolocation', 'quiet')
  assert.equal(quietRequest(first, profile, 'geolocation'), true)
  changePresentation(profile, key, 'adaptive')
  assert.deepEqual(profile.requestPresentation, { geolocation: 'quiet' })
  noteRequestChoice(first, key, true)
  assert.equal(quietRequest(first, profile, key), false)
  assert.equal(presentationFor(profile, 'geolocation'), 'quiet')
  resetBrowserSettings(profile)
  assert.equal(profile.requestPresentation, undefined)
  assert.equal(quietRequest(first, profile, 'geolocation'), false)
})
