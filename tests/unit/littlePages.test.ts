import { test } from 'node:test'
import assert from 'node:assert/strict'
import { business, original, littleSnapshot, url } from '../arcSwitch'
import { readLittlePages } from '../../src/main/arcSwitch/littlePages'
import { dict, type Dict } from '../../src/shared/arcFormat'

const fixture = littleSnapshot('one', url + 'first', business)
const global = [{ global: {} }, { items: {}, spaces: { desk: { id: 'desk' } } }]
const little = [fixture.key, fixture.container]
function read(windows: unknown[] = [fixture.window], containers: unknown[] = [...global, ...little]) {
  return readLittlePages({ containers }, { windows })
}

test('open panels require one unambiguous owner in both files', () => {
  const { window, key, container } = fixture
  assert.equal(read().get('Profile 2')?.[0].url, url + 'first')
  assert.equal(read([window], [...little, ...global]).size, 1)
  for (const scope of ['incognito', 'standalone', 'private', 'peek']) {
    const other = { [scope]: key.littleBrowser }
    assert.equal(read([window], [...global, other, container]).size, 0)
    assert.equal(read([window], [...global, { ...key, ...other }, container]).size, 0)
    assert.equal(read([window], [...global, ...little, other, {}]).size, 0)
    assert.equal(read([window, { ...window, style: other }]).size, 0)
    assert.equal(read([{ ...window, style: { ...window.style, ...other } }]).size, 0)
  }
  for (const raw of [
    little,
    [...global, ...little, ...little],
    [...global, ...little, ...global],
    [...global, {}, ...little],
    [...global, { littleBrowser: 'two' }, container],
  ])
    assert.equal(read([window], raw).size, 0)
  assert.equal(read([window, window]).size, 0)
  assert.equal(read([]).size, 0)
  assert.equal(read([{ ...window, style: { standard: { sidebarContext: { global: {} } } } }]).size, 0)
  assert.equal(read([{ ...window, windowID: 'two' }]).size, 0)
  assert.equal(read([{ ...window, focusedSpaceID: 'other' }]).size, 0)
  assert.equal(read([{ ...window, isPrivate: true }]).size, 0)
  assert.equal(read([{ ...window, contents: { incognito: {} } }]).size, 0)
  assert.equal(read([{ ...window, windowContentsState: { standalone: {} } }]).size, 0)
})

test('conflicting Profiles, popups and modal previews never populate the Little Arc archive', () => {
  const { window } = fixture
  const state = window.style.little._0
  const readState = (value: object) => read([{ ...window, style: { little: { _0: value } } }])
  for (const profile of [
    original,
    { default: false },
    { ...business, ...original },
    {},
    null,
    { custom: { directoryBasename: 'Profile 2', machineID: 'other' } },
  ])
    assert.equal(readState({ ...state, profile }).size, 0)
  assert.equal(readState({ ...state, modalState: {} }).size, 0)
  assert.equal(readState({ ...state, isIncognito: true }).size, 0)
  assert.equal(readState({ ...state, session: { entryPoint: { browserPopup: {} } } }).size, 0)
  assert.equal(readState({ ...state, profile: { custom: business.custom._0 } }).size, 1)
})

test('an active tab must belong to the unpinned section of this temporary Space', () => {
  const { window } = fixture
  const { contents, ...earlier } = window
  assert.equal(read([earlier]).size, 1)
  assert.equal(read([{ ...earlier, windowContentsState: contents }]).size, 1)
  for (const map of [['one', 'elsewhere'], ['one', 'one-tab', 'one', 'one-tab'], ['one']]) {
    assert.equal(
      read([
        { ...window, contents: { ...contents, windowContentSidebarItemMap: { keysToValues: map } } },
      ]).size,
      0,
    )
  }
  const check = (change: (space: Dict, group: Dict, tab: Dict, items: unknown[]) => void) => {
    const container = structuredClone(fixture.container)
    change(
      dict(container.spaces[1]),
      dict(container.items[1]),
      dict(container.items[3]),
      container.items,
    )
    assert.equal(read([window], [...global, fixture.key, container]).size, 0)
  }
  check((space) => {
    space.profile = original
  })
  check((space) => {
    space.id = 'other'
  })
  check((space) => {
    space.containerIDs = ['unpinned', 'other']
  })
  check((_, group) => {
    group.childrenIds = []
  })
  check((_, group) => {
    group.childrenIds = ['one-tab', 'one-tab']
  })
  check((_, group) => {
    group.data = { itemContainer: { containerType: { spaceItems: { _0: 'other' } } } }
  })
  check((_, group) => {
    group.data = { itemContainer: { containerType: { topApps: {} } } }
  })
  check((_, group) => {
    group.isIncognito = true
  })
  check((_, __, item) => {
    item.parentID = 'other'
  })
  check((_, __, item) => {
    item.data = { tab: { savedURL: url, isPrivate: true } }
  })
  check((_, __, item, items) => {
    items.push('one-tab', item)
  })
  check((_, __, ___, items) => {
    items.push('dangling')
  })
  check((_, __, item) => {
    item.data = { tab: { savedURL: 'javascript:void(0)' } }
  })
})
