import test from 'node:test'
import assert from 'node:assert/strict'
import {
  declaredRights,
  optionalRights,
  permissionSet,
  coversOrigin,
} from '../../src/shared/extensionRights'

test('required origins and API permissions stay separate from removable access', () => {
  const manifest = {
    permissions: ['storage', 'tabs', 'https://legacy.example/*', 'tabs'],
    host_permissions: ['https://mail.example/*', 'https://legacy.example/*'],
    optional_permissions: ['tabs', 'webNavigation', 'webNavigation', 'scripting', 'nativeMessaging'],
  }
  assert.deepEqual(declaredRights(manifest), {
    permissions: ['storage', 'tabs'],
    origins: ['https://mail.example/*', 'https://legacy.example/*'],
  })
  assert.deepEqual(optionalRights(manifest), ['webNavigation'])
  assert.deepEqual(optionalRights({ optional_permissions: ['tabs'] }), ['tabs'])
  assert.deepEqual(optionalRights({ optional_permissions: 'tabs' }), [])
})

test('a collection can be optional without making a required permission revocable', () => {
  const permissions = ['bookmarks', 'readingList', 'bookmarks', 'unsupported', 'nativeMessaging']
  assert.deepEqual(optionalRights({ optional_permissions: permissions }), ['bookmarks', 'readingList'])
  assert.deepEqual(optionalRights({ permissions: ['readingList'], optional_permissions: permissions }), [
    'bookmarks',
  ])
})

test('visit history, recent tabs and top sites allow independent requests', () => {
  const optional_permissions = ['history', 'topSites', 'history', 'sessions', 'scripting']
  assert.deepEqual(optionalRights({ optional_permissions }), ['history', 'topSites', 'sessions'])
  assert.deepEqual(optionalRights({ optional_permissions, permissions: ['history'] }), [
    'topSites',
    'sessions',
  ])
})

test('runtime requests cannot smuggle an unreviewable permission or an extra field into an approval', () => {
  assert.deepEqual(permissionSet({ permissions: ['tabs', 'tabs'], origins: ['https://mail.test/*'] }), {
    permissions: ['tabs'],
    origins: ['https://mail.test/*'],
  })
  for (const input of [
    null,
    undefined,
    1234,
    'tabs',
    [],
    { permissions: 'tabs' },
    { instructions: 'unlisted' },
    { permissions: ['tabs', null] },
    { permissions: ['tabs', ''] },
    { permissions: ['tabs', ' webNavigation'] },
    { permissions: ['tabs', 'tabs\nbookmarks'] },
    { origins: ['https://ab\u202ecd.example/*'] },
    { origins: ['https://example.test/' + 'a'.repeat(500)] },
    { permissions: Array(8193).fill('tabs') },
  ])
    assert.equal(permissionSet(input), undefined)
})

test('host permission queries respect schemes, complete labels and the direction of subdomain coverage', () => {
  const shared = ['https://*.example.org/*']
  for (const url of [
    'https://example.org/books/*',
    'https://a.b.example.org/*',
    'https://*.example.org/',
  ])
    assert.equal(coversOrigin(shared, url), true)
  for (const url of [
    'http://example.org/*',
    '*://example.org/*',
    'https://notexample.org/*',
    'https://example.org.other/*',
    'https://*/*',
    '<all_urls>',
    'file:///x',
    'https://example.org@other.org/*',
  ])
    assert.equal(coversOrigin(shared, url), false)
  assert.equal(coversOrigin(['https://calendar.example.org/*'], 'https://*.example.org/*'), false)
  assert.equal(coversOrigin(['*://mail.example.org/*'], 'https://mail.example.org/*'), true)
  assert.equal(coversOrigin(['<all_urls>'], 'http://127.0.0.1/*'), true)
})

test('optional notifications do not make a required notification permission revocable', () => {
  const optional_permissions = ['notifications', 'notifications', 'nativeMessaging']
  assert.deepEqual(optionalRights({ optional_permissions }), ['notifications'])
  assert.deepEqual(optionalRights({ optional_permissions, permissions: ['notifications'] }), [])
})

test('managing downloads, opening a file and hiding download progress have separate grants', () => {
  const rights = ['downloads.open', 'downloads', 'downloads.shelf', 'downloads.ui']
  const optional_permissions = [...rights, 'downloads', 'downloads.ui', 'downloads.other']
  assert.deepEqual(optionalRights({ optional_permissions }), rights)
  for (const permission of rights) {
    assert.deepEqual(
      optionalRights({ optional_permissions, permissions: [permission] }),
      rights.filter((p) => p !== permission),
    )
  }
})

test('optional speech is limited to the local reader in Manifest V3', () => {
  const optional_permissions = ['ttsEngine', 'tts', 'tts']
  assert.deepEqual(optionalRights({ manifest_version: 3, optional_permissions }), ['tts'])
  assert.deepEqual(optionalRights({ manifest_version: 2, optional_permissions }), [])
  assert.deepEqual(
    optionalRights({ manifest_version: 3, optional_permissions, permissions: ['tts'] }),
    [],
  )
})

test('optional group metadata is independent of tab titles and cannot revoke a required right', () => {
  const optional_permissions = ['tabGroups', 'tabGroups', 'tabs', 'scripting']
  assert.deepEqual(optionalRights({ optional_permissions }), ['tabGroups', 'tabs'])
  assert.deepEqual(optionalRights({ optional_permissions, permissions: ['tabGroups'] }), ['tabs'])
  assert.deepEqual(optionalRights({ optional_permissions, permissions: ['tabs'] }), ['tabGroups'])
})

test('optional font and site settings stay separate from a required permission', () => {
  const optional_permissions = ['fontSettings', 'fontSettings', 'contentSettings']
  assert.deepEqual(optionalRights({ optional_permissions }), ['fontSettings', 'contentSettings'])
  assert.deepEqual(optionalRights({ optional_permissions, permissions: ['fontSettings'] }), [
    'contentSettings',
  ])
  assert.deepEqual(optionalRights({ optional_permissions, permissions: ['contentSettings'] }), [
    'fontSettings',
  ])
  assert.deepEqual(optionalRights({ optional_permissions, permissions: optional_permissions }), [])
})

test('sidePanel is requestable once in MV3 and never treated as optional if required', () => {
  const optional_permissions = ['sidePanel', 'sidePanel', 'tts']
  assert.deepEqual(optionalRights({ manifest_version: 3, optional_permissions }), ['sidePanel', 'tts'])
  assert.deepEqual(
    optionalRights({ manifest_version: 3, optional_permissions, permissions: ['sidePanel'] }),
    ['tts'],
  )
  assert.deepEqual(optionalRights({ manifest_version: 2, optional_permissions }), [])
})

test('optional menus never change a required menu grant or grant active tab access', () => {
  const optional_permissions = ['contextMenus', 'contextMenus', 'activeTab']
  assert.deepEqual(optionalRights({ optional_permissions }), ['contextMenus'])
  assert.deepEqual(optionalRights({ permissions: ['contextMenus'], optional_permissions }), [])
})

test('optional search access excludes undeclared and required rights', () => {
  const optional_permissions = ['search', 'search', 'activeTab', 'scripting']
  assert.deepEqual(optionalRights({ optional_permissions }), ['search'])
  assert.deepEqual(optionalRights({ permissions: ['search'], optional_permissions }), [])
  assert.deepEqual(optionalRights({ permissions: ['tabs'] }), [])
})
