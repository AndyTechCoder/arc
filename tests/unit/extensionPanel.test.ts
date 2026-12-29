import { test } from 'node:test'
import assert from 'node:assert/strict'
import { panelURL, panelWidth } from '../../src/shared/extensionPanel'
import { PanelPreferences, allowsPanel, panelId } from '../../src/main/extensionPanelOptions'
import { decodePreferences, preferenceLabels } from '../../src/main/arcSwitch/preferences'

const id = 'abcdefghijklmnop'.repeat(2)
const page = 'panels/right.html?from=toolbar#/notes'

test('panel resources keep routes but cannot leave the extension package', () => {
  assert.equal(panelURL(id, page)?.href, 'chrome-extension://' + id + '/' + page)
  assert.equal(panelURL(id, '/' + page)?.href, panelURL(id, page)?.href)
  for (const path of [
    null,
    4,
    {},
    false,
    '',
    '/',
    '?',
    '#notes',
    ' javascript:void(0)',
    'javascript:alert(1)',
    'file:/notes',
    'https://example.test/a',
    '//other/index',
    'chrome-extension://' + id + '/pane.html',
    'blob:https://example.test/1',
    'about:blank',
    'a/../panel.html',
    '%2e%2e/panel.html',
    'folder%2fpanel.html',
    './test',
    'panel\\file',
    'panel%5Cfile',
    'a%00b',
    'a%xy',
    'a\nb',
    'x'.repeat(4100),
  ]) {
    assert.equal(panelURL(id, path), undefined, String(path))
  }
  assert.equal(panelURL('other', page), undefined)
})

test('global defaults and tab-specific extension options update independently', () => {
  const preferences = new PanelPreferences(id, page)
  assert.deepEqual(preferences.read(42), { enabled: true, path: page })
  preferences.write({ tabId: 42, enabled: false })
  assert.deepEqual(preferences.read(42), { enabled: false, tabId: 42 })
  preferences.write({ tabId: 42, path: 'special.html' })
  assert.deepEqual(preferences.read(42), { enabled: false, tabId: 42, path: 'special.html' })
  preferences.write({ tabId: 42, enabled: true })
  preferences.write({ enabled: false })
  assert.deepEqual(preferences.read(), { enabled: false, path: page })
  assert.deepEqual(preferences.read(8), preferences.read())
  assert.deepEqual(preferences.read(42), { tabId: 42, enabled: true, path: 'special.html' })
  preferences.forget(42)
  assert.deepEqual(preferences.read(42), preferences.read())
  assert.throws(() => preferences.write({ path: 'https://example.test' }))
  assert.throws(() => preferences.write({ enabled: 1 }))
  for (const key of [0, null, '1', NaN, Infinity, -1, -2, 1.3, 1e18]) assert.throws(() => panelId(key))
  const empty = new PanelPreferences(id)
  assert.deepEqual(empty.read(), {})
  assert.deepEqual(empty.write({ path: page }), { enabled: true, path: page })
  const allowed = (manifest_version: number, permissions: unknown) =>
    allowsPanel({ manifest: { manifest_version, permissions } } as Electron.Extension)
  assert.equal(allowed(3, ['sidePanel']), true)
  assert.equal(allowed(2, ['sidePanel']), false)
  assert.equal(allowed(3, 'sidePanel'), false)
  assert.equal(allowed(3, ['tabs']), false)
})

test('Arc switch previews the side panel width without baking in a narrow window limit', () => {
  function read(source: string) {
    return decodePreferences(
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>extensionSidePanelPreferredWidth</key>' +
          source +
          '</dict></plist>',
      ),
    ).settings
  }
  const settings = read('<real>414.25</real>')
  assert.equal(settings.extensionPanelWidth, 414)
  assert.ok(preferenceLabels(settings).includes('Extension side panel width · 414 pt'))
  assert.equal(panelWidth(settings.extensionPanelWidth, 524), 272)
  assert.equal(panelWidth(settings.extensionPanelWidth, 900), 414)
  assert.equal(read('<integer>900</integer>').extensionPanelWidth, 800)
  assert.equal(read('<integer>0</integer>').extensionPanelWidth, undefined)
  assert.equal(read('<string>414</string>').extensionPanelWidth, undefined)
  assert.equal(panelWidth(Infinity), 360)
  assert.equal(read('<real>Infinity</real>').extensionPanelWidth, undefined)
  assert.equal(read('<real>1.3e997</real>').extensionPanelWidth, undefined)
  const binary = Buffer.from(
    'YnBsaXN0MDDRAQJfECBleHRlbnNpb25TaWRlUGFuZWxQcmVmZXJyZWRXaWR0aCNAd0gAAAAAAAgLLgAAAAAAAAEBAAAAAAAAAAMAAAAAAAAAAAAAAAAAAAA3',
    'base64',
  )
  assert.equal(decodePreferences(binary).settings.extensionPanelWidth, 373)
  binary.writeDoubleBE(Infinity, 47)
  assert.equal(decodePreferences(binary).settings.extensionPanelWidth, undefined)
})

test('only MV3 panels can use a separate grant and the manifest must still declare it', () => {
  const panel = (manifest_version: number, optional_permissions: unknown) =>
    ({ manifest: { manifest_version, optional_permissions } }) as Electron.Extension
  const ext = panel(3, ['sidePanel'])
  assert.equal(allowsPanel(ext), false)
  assert.equal(allowsPanel(ext, true), true)
  assert.equal(allowsPanel(panel(2, ['sidePanel']), true), false)
  assert.equal(allowsPanel(panel(3, 'sidePanel'), true), false)
  assert.equal(allowsPanel(panel(3, []), true), false)
  assert.equal(allowsPanel(undefined, true), false)
})
