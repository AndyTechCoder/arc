import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankSplit, blankSnapshot, business, littleSnapshot, original, url } from '../arcSwitch'
import { dict, type Dict } from '../../src/shared/arcFormat'
import { readBlankWindows } from '../../src/main/arcSwitch/blankWindows'
import { readLittlePages } from '../../src/main/arcSwitch/littlePages'
import { readLayout } from '../../src/main/arcSwitch/layout'

const global = [{ global: {} }, { items: {}, spaces: { desk: { id: 'desk' } } }]
const blank = blankSnapshot('proof', url + 'draft', business)
const { key, window, container } = blank
function read(windows: unknown = [window], containers: unknown[] = [...global, key, container]) {
  return readBlankWindows({ containers }, { windows })
}

test('standalone windows keep local tab order and use their own Profile, focus and sidebar settings', () => {
  const snapshot = blankSnapshot('Desk', url + 'desk', business)
  const next = snapshot.add('review', url + 'review')
  Object.assign(next, { title: 'Review at noon' })
  snapshot.window.contents.windowContentSidebarItemMap.keysToValues[1] = 'review'
  const sidebar = { containers: [...global, snapshot.key, snapshot.container] }
  const saved = { windows: [snapshot.window] }
  const [restored] = readBlankWindows(sidebar, saved).get('Profile 2')!
  const pages = restored.tabs.flatMap((t) => t.pages)
  assert.equal(restored.active, 'review')
  assert.deepEqual(
    pages.map((p) => p.url),
    [url + 'desk', url + 'review'],
  )
  assert.deepEqual(
    pages.map((p) => p.name),
    [undefined, 'Review at noon'],
  )
  assert.equal(pages[1].muted, true)
  assert.deepEqual(restored.layout, { sidebarWidth: 276, sidebarHidden: false, toolbar: false })
  assert.equal(readLittlePages(sidebar, saved).size, 0)
  assert.equal(readLayout(saved).count, 0)
  for (const sidebarContext of ['standalone', { standalone: snapshot.window.id }, snapshot.key]) {
    const row = { ...snapshot.window, style: { standard: { sidebarContext, profile: business } } }
    assert.equal(read([row], sidebar.containers).size, 1)
    assert.equal(read({ Desk: row }, sidebar.containers).size, 1)
    assert.equal(read(['Desk', row], sidebar.containers).size, 1)
  }
  snapshot.window.contents.windowContentSidebarItemMap.keysToValues.push('one', 'Desk-tab')
  assert.equal(readBlankWindows(sidebar, saved).get('Profile 2')![0].active, '')
})

test('temporary windows need distinct matching records in the two current files', () => {
  const little = littleSnapshot('proof', url)
  assert.equal(read().size, 1)
  for (const other of [
    { id: 'proof', isPrivate: true },
    { id: 'elsewhere', windowID: 'proof' },
    { id: 'proof', windowID: 'elsewhere' },
    little.window,
    window,
  ]) {
    assert.equal(read([window, other]).size, 0)
    assert.equal(read([other, window]).size, 0)
  }
  for (const windows of [
    [],
    [little.window],
    [{ ...window, id: 'another' }],
    ['x', window],
    { x: window },
  ])
    assert.equal(read(windows).size, 0)
  for (const pair of [
    [],
    [key, container],
    [...global, ...global, key, container],
    [...global, little.key, container],
    [...global, key, container, key, container],
    [...global, key, container, little.key, little.container],
    [...global, { ...key, incognito: 'elsewhere' }, container],
    [...global, key, container, 'orphan'],
  ])
    assert.equal(read([window], pair).size, 0)
})

test('reject private, conflicting, popup and malformed Blank Window records', () => {
  const standard = window.style.standard._0
  for (const change of [
    { style: {} },
    { style: { ...window.style, incognito: {} } },
    { isPrivate: true },
    { style: { _0: window.style, isIncognito: true } },
    { contextType: 'incognito' },
    { windowContents: { isPrivate: true } },
    { contents: { _0: { incognito: {} } } },
    { focusedSpaceID: 'wrong' },
    { windowKind: 'incognito' },
    { profile: original },
    { style: { standard: { ...standard, profile: original } } },
    { style: { standard: { ...standard, isIncognito: true } } },
    { style: { standard: { ...standard, modalState: {} } } },
    { style: { standard: { ...standard, session: { entryPoint: { browserPopup: {} } } } } },
  ])
    assert.equal(read([{ ...window, ...change }]).size, 0)
  for (const sidebarContext of [
    undefined,
    'global',
    { global: {} },
    { standalone: 'other' },
    { standalone: { isPrivate: true } },
    { standalone: {}, private: {} },
    { standalone: false },
  ])
    assert.equal(read([{ ...window, style: { standard: { sidebarContext } } }]).size, 0)
  const check = (edit: (copy: typeof container, space: Dict, group: Dict, tab: Dict) => void) => {
    const copy = structuredClone(container)
    edit(copy, dict(copy.spaces[1]), dict(copy.items[1]), dict(copy.items[3]))
    assert.equal(read([window], [...global, key, copy]).size, 0)
  }
  check((copy) => {
    Object.assign(copy, { isPrivate: true })
  })
  check((copy) => {
    copy.items.push('proof-tab', copy.items[3])
  })
  check((copy) => {
    copy.items.push('odd')
  })
  check((_, space) => {
    space.isIncognito = true
  })
  check((_, space) => {
    space.profile = { default: false }
  })
  check((_, space) => {
    space.newContainerIDs = ['unpinned', 'mismatch']
  })
  for (const tag of [
    { unpinned: {}, incognito: true },
    { unpinned: { _0: { private: {} } } },
    { unpinned: { desktop: { windowID: 'other' } } },
    { unpinned: { shared: { isPrivate: true } } },
  ])
    check((_, space) => {
      space.newContainerIDs = [tag, 'proof-today']
    })
  check((_, __, group) => {
    group.childrenIds = ['proof-tab', 'proof-tab']
  })
  check((_, __, group) => {
    group.data = { itemContainer: { containerType: { spaceItems: 'elsewhere' } } }
  })
  check((_, __, ___, item) => {
    item.profileID = original
  })
  check((_, __, ___, item) => {
    item.parentID = 'elsewhere'
  })
  check((_, __, ___, item) => {
    item.data = { tab: { isIncognito: true, savedURL: url } }
  })
})

test('an ineligible tab never supplies its URL or focus to another page in that window', () => {
  const bad = blankSnapshot('Desk', 'https://name:password@journal.example/')
  for (const [i, address] of [
    'file:///tmp/one',
    'javascript:void(0)',
    'arc://settings',
    url + '\u202edraft',
  ].entries())
    bad.add(String(i), address)
  bad.add('essay', url + 'essay')
  const [w] = read([bad.window], [...global, bad.key, bad.container]).get('Default')!
  assert.deepEqual(
    w.tabs.flatMap((t) => t.pages.map((p) => p.item)),
    ['essay'],
  )
  assert.ok(w.tabs.every((t) => !t.sourceIds.includes(w.active)))
  assert.doesNotMatch(JSON.stringify(w), /password|settings|draft/)
})

test('Split View restores its own panes only, including width, order and the front page', () => {
  function prepare(edit?: (pair: ReturnType<typeof blankSplit>) => void) {
    const pair = blankSplit('Desk', url)
    edit?.(pair)
    return read([pair.window], [...global, pair.key, pair.container]).get('Default')?.[0]
  }
  const { tabs } = prepare()!
  assert.equal(tabs.length, 2)
  assert.equal(tabs[0].unread, true)
  assert.equal(tabs[1].name, 'Both gardens')
  assert.deepEqual(tabs[1].sourceIds, ['Desk-pair', 'Desk-left', 'Desk-right'])
  assert.deepEqual(tabs[1].weights, [0.4, 0.6])
  assert.equal(tabs[1].vertical, true)
  assert.equal(tabs[1].focused, 1)
  assert.equal(tabs[1].pages[0].pane?.name, 'Left panel')
  const fallback = prepare(({ window }) => {
    window.contents.windowContentSidebarItemMap.keysToValues[1] = 'Desk-pair'
  })
  assert.equal(fallback!.tabs[1].focused, 0)
  assert.equal(
    prepare(({ section }) => section.childrenIds.push('Desk-left')),
    undefined,
  )
  assert.equal(
    prepare(({ left }) => {
      left.parentID = 'another'
    }),
    undefined,
  )
  assert.equal(
    prepare(({ split }) => {
      split.childrenIds.push('Desk-left')
    }),
    undefined,
  )
  for (const edit of [
    (s: ReturnType<typeof blankSplit>) => Object.assign(s.split, { isPrivate: true }),
    (s: ReturnType<typeof blankSplit>) =>
      Object.assign(s.split.data.splitView._0, { profile: business }),
    (s: ReturnType<typeof blankSplit>) => Object.assign(s.left.data.tab._0, { isIncognito: true }),
    (s: ReturnType<typeof blankSplit>) =>
      Object.assign(s.right.data.tab._0, { savedURL: 'file:///local' }),
  ]) {
    const remaining = prepare(edit)
    assert.equal(remaining!.tabs.length, 1)
    assert.equal(remaining!.tabs[0].pages[0].url, url + 'idle')
  }
})

test('temporary windows require consistent context on the page, its saved info and every Swift wrapper', () => {
  for (const kind of ['little', 'blank']) {
    function recover(change: (item: Dict, record: Dict, win: Dict) => void) {
      const fixture = (kind === 'blank' ? blankSnapshot : littleSnapshot)('proof', url, business)
      const { key, container, window } = fixture
      const item = dict(container.items[3])
      change(item, dict(item.data), window)
      const sidebar = { containers: [...global, key, container] }
      const saved = { windows: [window] }
      return kind === 'blank'
        ? readBlankWindows(sidebar, saved).get('Profile 2')?.[0].tabs[0].pages[0]
        : readLittlePages(sidebar, saved).get('Profile 2')?.[0]
    }
    const legacy = { _0: { url, title: 'Field reports' } }
    assert.equal(
      recover((_, row) => {
        row.tab = { _0: { pageInfoWhenSaved: legacy } }
      })?.title,
      'Field reports',
    )
    const foreign = { custom: { _0: { directoryBasename: 'Profile 2', machineID: 'elsewhere' } } }
    for (const tab of [
      { _0: { savedURL: url }, isPrivate: true },
      { _0: { savedURL: url }, profile: original },
      { savedURL: url, pageInfoWhenSaved: { ...legacy, isIncognito: true } },
      { pageInfoWhenSaved: { _0: { url, profileID: original } } },
      { pageInfoWhenSaved: { _0: { url, profile: foreign } } },
      { savedURL: url, profile: { profile: foreign } },
    ]) {
      assert.equal(
        recover((_, row) => {
          row.tab = tab
        }),
        undefined,
        kind + ' ' + JSON.stringify(tab),
      )
    }
    for (const edit of [
      (win: Dict) => {
        win.style = { _0: win.style, isPrivate: true }
      },
      (win: Dict) => {
        win.contents = { _0: win.contents, isIncognito: true }
      },
      (win: Dict) => {
        win.modalState = {}
      },
    ])
      assert.equal(
        recover((_, __, win) => edit(win)),
        undefined,
      )
    for (const session of [
      { profileID: foreign },
      { entryPoint: { rawValue: 'browserPopup' } },
      { _0: { startTime: 123 }, isPrivate: true },
      { entryPoint: { _0: {}, isIncognito: true } },
    ])
      assert.equal(
        recover((_, __, win) => {
          const field = kind === 'blank' ? 'standard' : 'little'
          dict(dict(dict(win.style)[field])._0).session = session
        }),
        undefined,
      )
  }
})
