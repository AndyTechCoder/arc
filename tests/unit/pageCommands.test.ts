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
    easel = { ...empty, easel: true }
  for (const [id, pages] of Object.entries({
    cast: [web],
    pictureInPicture: [web, file],
    print: [web, file],
    devtools: [web, file],
    reload: [web, file, settings, easel],
    forceReload: [web, file, settings],
    save: [web, file, easel],
    resetZoom: [web, file, easel],
    find: [web, file, settings],
    clearSiteCache: [web],
  })) {
    for (const surface of [empty, web, file, settings, easel])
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
