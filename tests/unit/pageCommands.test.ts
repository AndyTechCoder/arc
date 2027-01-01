import test from 'node:test'
import assert from 'node:assert/strict'
import { allowsPageCommand, type PageMenu } from '../../src/shared/pageCommands'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { matches } from '../../src/shared/ranking'
import type { Mode } from '../../src/shared/types'

const empty: PageMenu = {
  web: false,
  pinned: false,
  peek: false,
  loading: false,
  back: false,
  forward: false,
}
test('page commands use the same surface capabilities as the menu', () => {
  const web = { ...empty, web: true },
    file = { ...empty, file: true },
    settings = { ...empty, webUI: true },
    notices = { ...settings, notices: true },
    easel = { ...empty, easel: true }
  for (const [id, pages] of Object.entries({
    cast: [web],
    pictureInPicture: [web, file],
    print: [web, file, notices],
    findSelection: [web, file, notices],
    jumpSelection: [web, file, notices],
    findNext: [web, file, notices],
    findPrev: [web, file, notices],
    devtools: [web, file],
    reload: [web, file, settings, notices, easel],
    forceReload: [web, file, settings, notices],
    save: [web, file, easel],
    resetZoom: [web, file, easel],
    find: [web, file, settings, notices],
    clearSiteCache: [web],
  })) {
    for (const surface of [empty, web, file, settings, notices, easel])
      assert.equal(allowsPageCommand(id, surface), pages.includes(surface), id)
  }
  for (const direction of ['back', 'forward']) {
    assert.ok(!allowsPageCommand(direction, web))
    assert.ok(allowsPageCommand(direction, { ...web, [direction]: true }))
    assert.ok(!allowsPageCommand(direction, { ...empty, [direction]: true }))
  }
  assert.ok(!allowsPageCommand('back', { ...web, forward: true }))
  assert.ok(!allowsPageCommand('stop', file))
  assert.ok(allowsPageCommand('stop', { ...file, loading: true }))
})
test('unavailable commands stay out of Little Arc, empty Spaces, Peek and private window results', () => {
  const data = createWorkspace()
  const space = data.spaces[1]
  function has(input: string, id: string, windowMode: Mode = 'browser', menu = empty) {
    return matches({
      data,
      space,
      currentId: space.activeId ?? undefined,
      mode: 'actions',
      input,
      actionsOnly: true,
      history: [],
      suggestions: [],
      recent: [],
      windowMode,
      menu,
    }).some((row) => row.kind === 'command' && row.action.id === id)
  }
  for (const [input, id] of [
    ['Print', 'print'],
    ['Copy URL', 'copy'],
    ['Add Split', 'split'],
    ['Stop Loading', 'stop'],
    ['Clear Unpinned Tabs', 'clearToday'],
  ])
    assert.ok(!has(input, id))
  openTab(data, 'https://museum.example/', { zone: 'today', spaceId: space.id })
  assert.ok(has('Add Split', 'split'))
  assert.ok(has('Clear Unpinned Tabs', 'clearToday'))
  assert.ok(has('Add to Favorites', 'favorite'))
  assert.ok(!has('Favorite Tab', 'favorite', 'browser', { ...empty, peek: true }))
  assert.ok(!has('Open Extensions', 'openExtensions', 'incognito'))
  assert.ok(!has('New Space', 'newSpace', 'incognito'))
  space.activeId = null
  assert.ok(!has('Show Sidebar', 'sidebar', 'little'))
  assert.ok(!has('Add Split', 'split', 'little'))
  assert.ok(!has('Pin Tab', 'pin', 'little'))
  assert.ok(!has('Manage Passwords', 'managePasswords', 'incognito'))
  assert.ok(has('Manage Passwords', 'managePasswords'))
})

test('selection commands count links once and work without an active page', () => {
  const data = createWorkspace()
  const space = data.spaces[1]
  function title(selection: PageMenu['selection'], input: string, id: string) {
    return matches({
      data,
      space,
      mode: 'actions',
      input,
      actionsOnly: true,
      history: [],
      suggestions: [],
      recent: [],
      windowMode: 'browser',
      menu: { ...empty, selection },
    }).find((row) => row.kind === 'command' && row.action.id === id)?.title
  }
  const folder = { rows: 1, pages: 0 }
  assert.equal(title(folder, 'copy url', 'copy'), undefined)
  assert.equal(title(folder, 'new folder', 'newFolder'), 'New Folder from Selection…')
  assert.equal(title(folder, 'duplicate', 'duplicate'), 'Duplicate Selection')
  assert.equal(title({ rows: 1, pages: 2 }, 'copy url', 'copy'), 'Copy URLs')
  const rows = { rows: 2, pages: 3 }
  assert.equal(title(rows, 'copy url', 'markdown'), 'Copy URLs as Markdown')
  assert.equal(title(rows, 'copy url', 'quote'), undefined)
  assert.equal(title(rows, 'close tabs', 'close'), 'Close Tabs')
  assert.equal(title(folder, 'close', 'close'), undefined)
  assert.equal(title(rows, 'pin', 'pin'), undefined)
  assert.equal(title({ ...rows, pin: 'unpin' }, 'unpin', 'pin'), 'Unpin Tabs')
  assert.equal(title({ ...rows, pin: 'pin' }, 'pin', 'pin'), 'Pin Tabs')
})
