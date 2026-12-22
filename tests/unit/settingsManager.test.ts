import test from 'node:test'
import assert from 'node:assert/strict'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import type { WindowState } from '../../src/shared/bridge'
import { settingsURL } from '../../src/shared/browserSettings'
import { managerForPage } from '../../src/shared/settingsManager'
import { asAddress, internalURL } from '../../src/shared/urls'
import { webUIEntry } from '../../src/shared/webUI'
import { createWorkspace, newProfile, openTab } from '../../src/shared/workspace'

test('Arc and Chromium links use the named manager, with no arbitrary arguments', () => {
  for (const address of [
    'chrome://password-manager',
    'arc://password-manager/',
    'arc://password-manager/passwords',
    'chrome://password-manager/passwords/',
    'arc://settings/passwords',
  ])
    assert.equal(asAddress(address), 'arc://password-manager/passwords')
  assert.equal(asAddress('arc://settings/content/siteDetails'), 'arc://settings/content/all')
  for (const address of [
    'arc://password-manager//passwords',
    'arc://password-manager/payments',
    'arc://password-manager/passwords?profile=2',
    'arc://settings/payments#123',
    'arc://settings/addresses?export',
    'arc://password-manager/../passwords',
    'arc://other@password-manager/passwords',
  ]) {
    assert.equal(internalURL(address), false)
    assert.equal(webUIEntry(address), undefined)
    assert.equal(asAddress(address), null)
  }
})

test('only the active, canonical manager page in this window can request its own Profile', () => {
  const data = createWorkspace()
  const profile = newProfile('Studio')
  data.profiles.push(profile)
  const space = data.spaces[1]
  space.profileId = profile.id
  const tab = openTab(data, settingsURL('passwords'), { spaceId: space.id, zone: 'today' })
  const other = openTab(data, settingsURL('addresses'), { spaceId: space.id, zone: 'today' })
  const id = tab.pages[0].id
  const state: WindowState = {
    spaceId: space.id,
    layout: { sidebarWidth: 228, sidebarHidden: false, toolbar: false, collapsed: {}, folders: {} },
    protectedIds: [],
    activePageId: id,
    selected: { [space.id]: tab.id },
  }
  assert.deepEqual(managerForPage(data, state, id), { profileId: profile.id, section: 'passwords' })
  assert.equal(managerForPage(data, state, other.pages[0].id), undefined)
  assert.equal(managerForPage(data, { ...state, selected: {} }, id), undefined)
  assert.equal(managerForPage(data, { ...state, selected: { [space.id]: null } }, id), undefined)
  const otherSpace = data.spaces[0].id
  assert.equal(
    managerForPage(data, { ...state, spaceId: otherSpace, selected: { [otherSpace]: tab.id } }, id),
    undefined,
  )
  for (const [url, section] of [
    [settingsURL('payments'), 'cards'],
    [settingsURL('addresses'), 'addresses'],
  ]) {
    tab.pages[0].url = url
    assert.deepEqual(managerForPage(data, state, id), { profileId: profile.id, section })
  }
  for (const url of [
    settingsURL('autofill'),
    'https://example.test/arc://settings/payments',
    'arc://settings/passwords',
  ]) {
    tab.pages[0].url = url
    assert.equal(managerForPage(data, state, id), undefined)
  }
})

test('switch honors address and card opt-outs independently and never infers filling from password saving', () => {
  const read = (autofill: object) =>
    profilePreferences({ autofill, credentials_enable_service: false }, {}).changes.disabledFill
  assert.deepEqual(read({ enabled: false }), ['addresses', 'cards'])
  assert.deepEqual(read({ enabled: false, profile_enabled: true }), ['cards'])
  assert.deepEqual(read({ credit_card_enabled: true, profile_enabled: false }), ['addresses'])
  assert.equal(read({ enabled: 'false', credit_card_enabled: 0 }), undefined)
  assert.equal(read({}), undefined)
})
