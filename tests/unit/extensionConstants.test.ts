import test from 'node:test'
import assert from 'node:assert/strict'
import { extensionConstants } from '../../src/preload/extensionConstants'

test('extension constants preserve native values, sealed objects and absent permissions', () => {
  const tabs = Object.freeze({ TAB_INDEX_NONE: -2 })
  const definitions = { NAME: 'host' }
  const downloads = { State: definitions }
  const custom = {
    tabs,
    downloads,
    contextMenus: Object.freeze({}),
    storage: { sync: { QUOTA_BYTES: 1024 } },
  }
  extensionConstants(custom as unknown as typeof chrome)
  assert.deepEqual(Object.keys(custom), ['tabs', 'downloads', 'contextMenus', 'storage'])
  assert.deepEqual(tabs, { TAB_INDEX_NONE: -2 })
  assert.deepEqual(custom.contextMenus, {})
  assert.equal(downloads.State, definitions)
  assert.deepEqual(custom.storage.sync, { QUOTA_BYTES: 1024 })
  const conflicts = Reflect.get(downloads, 'FilenameConflictAction')
  assert.equal(conflicts.UNIQUIFY, 'uniquify')
  extensionConstants(custom as unknown as typeof chrome)
  assert.equal(Reflect.get(downloads, 'FilenameConflictAction'), conflicts)
})

test('Chrome constants keep URL, menu, transition and download identifiers distinct', () => {
  const source = {
    tabs: {},
    bookmarks: {},
    downloads: {},
    contextMenus: {},
    webNavigation: {},
    history: {},
    windows: {},
    tts: {},
    cookies: {},
    declarativeContent: { ShowAction: class {} },
  }
  extensionConstants(source as unknown as typeof chrome)
  const v = source as unknown as Record<string, Record<string, Record<string, string>>>
  assert.equal(v.bookmarks.ROOT_NODE_ID, '0')
  assert.equal(v.bookmarks.FolderType.BOOKMARKS_BAR, 'bookmarks-bar')
  assert.equal(v.downloads.DangerType.SENSITIVE_CONTENT_WARNING, 'sensitiveContentWarning')
  assert.equal(v.downloads.InterruptReason.USER_CANCELED, 'USER_CANCELED')
  assert.equal(v.windows.WindowType.CUSTOM_TAB, 'custom-tab')
  assert.equal(v.contextMenus.ContextType.LINK, 'link')
  assert.equal(v.history.TransitionType.AUTO_TOPLEVEL, 'auto_toplevel')
  assert.equal(v.history.TransitionType.START_PAGE, undefined)
  assert.equal(v.webNavigation.TransitionType.START_PAGE, 'start_page')
  assert.equal(v.webNavigation.TransitionType.AUTO_TOPLEVEL, undefined)
  assert.equal(v.webNavigation.TransitionQualifier.FORWARD_BACK, 'forward_back')
  assert.equal(v.cookies.SameSiteStatus.NO_RESTRICTION, 'no_restriction')
  assert.equal(v.tts.EventType.CANCELLED, 'cancelled')
  assert.deepEqual(v.declarativeContent.ShowActionInstanceType, {
    'DECLARATIVE_CONTENT.SHOW_ACTION': 'declarativeContent.ShowAction',
  })
  assert.equal(v.declarativeContent.SetIconInstanceType, undefined)
})
