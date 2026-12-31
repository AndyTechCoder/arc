import test from 'node:test'
import assert from 'node:assert/strict'
import { commandBarActions, creationURL, documentURLs, shortcutIndex } from '../../src/shared/commands'
import { matches, resultKey, resultPreview, actionQuery } from '../../src/shared/ranking'
import { createWorkspace, newFolder, openTab } from '../../src/shared/workspace'
import { resultTravel } from '../../src/ui/command/useResultScroll'

test('keyboard travel keeps up with a held arrow and caps a long wrap', () => {
  assert.equal(resultTravel(50, -3, false), 0)
  assert.equal(resultTravel(50, 16, false), 50)
  assert.equal(resultTravel(-500, 0, false), 0)
  assert.equal(resultTravel(500, 167, false), 500)
  assert.equal(resultTravel(-13000, 167, false), -13000)
  assert.equal(resultTravel(13000, 160, true), 13000)
  assert.equal(resultTravel(-50, 45, true), -43.75)
  assert.equal(resultTravel(50, 90, true), 50)
})

test('history wraps follow the moving labels in both directions', () => {
  // Native frame numbers relative to the first matched label. The screen
  // recording repeats some frames and misses others. Allow a point for
  // subpixel text and the two independent alignments to the renderer clock.
  for (const { distance, start, samples } of [
    {
      distance: -500,
      start: 23,
      samples: [
        [0, 91.5],
        [2, 209.5],
        [4, 338],
        [5, 395.5],
        [6, 443.5],
        [8, 496.5],
      ],
    },
    {
      distance: 500,
      start: 27.6,
      samples: [
        [0, 106],
        [1, 164],
        [2, 228],
        [3, 293],
        [4, 355],
        [7, 485],
      ],
    },
  ]) {
    for (const [frame, position] of samples) {
      const travel = resultTravel(distance, start + (frame * 1000) / 60, false)
      assert.ok(Math.abs(travel - Math.sign(distance) * position) <= 1, `${frame}: ${travel}`)
    }
  }
  for (const distance of [25, 50, 51, 200, 500, 13000]) {
    let before = 0
    for (let ms = 0; ms <= 180; ms++) {
      const at = resultTravel(distance, ms, false)
      assert.ok(at >= before && at <= distance)
      before = at
    }
    assert.equal(before, distance)
  }
})

function actions() {
  const data = createWorkspace()
  const space = data.spaces[0]
  const run = (input: string, actionsOnly = true, mac = false) =>
    matches({
      data,
      space,
      currentId: space.activeId ?? undefined,
      mode: 'new',
      input,
      actionsOnly,
      mac,
      history: [],
      recent: [],
      suggestions: [],
    })
  return { data, space, run }
}
test('provider actions use only the configured destinations and leave bare web queries alone', () => {
  const { run } = actions()
  assert.equal(new Set(commandBarActions.map((c) => c.id)).size, commandBarActions.length)
  for (const [name, url] of Object.entries(documentURLs)) {
    const key = 'create:' + name
    const action = run('New ' + name, false)[0]
    assert.equal(resultKey(action), 'action:' + key)
    assert.equal(creationURL(key), url)
    assert.equal(shortcutIndex.has(key), false)
  }
  for (const query of ['google', 'figma', 'notion', 'repl', 'word']) {
    assert.ok(!resultKey(run(query, false)[0]).startsWith('action:create:'))
  }
  for (const value of ['constructor', '__proto__', 'https://example.com/', 'Google Docs']) {
    assert.equal(creationURL('create:' + value), undefined)
  }
  for (const [text, provider] of [
    ['figjam', 'FigJam File'],
    ['new replit', 'Repl'],
    ['new google sheets', 'Google Sheet'],
    ['new microsoft word', 'Word Doc'],
  ]) {
    assert.equal(resultKey(run(text)[0]), 'action:create:' + provider)
  }
})
test('searching the preferences by name leads to specific settings panes', () => {
  const { run } = actions()
  for (const [query, target] of [
    ['Account Preferences', 'Account'],
    ['General Preferences', 'General'],
    ['profile preferences', 'Profiles'],
    ['arc max preferences', 'Max'],
    ['link preferences', 'Links'],
    ['edit keyboard shortcuts', 'Shortcuts'],
    ['app icon preferences', 'Icon'],
    ['Advanced Preferences', 'Advanced'],
  ]) {
    assert.equal(resultKey(run(query)[0]), 'action:settings:' + target, query)
  }
  assert.equal(resultKey(run('air traffic controller')[0]), 'action:routes')
  assert.equal(resultKey(run('manage search')[0]), 'action:manageSearch')
  assert.equal(resultKey(run('manage passwords')[0]), 'action:managePasswords')
})
test('Slash Space and file entry resolve before navigation', () => {
  const { run } = actions()
  assert.equal(actionQuery('/ ', 'new'), '')
  assert.equal(actionQuery('/ New Google Doc', 'location'), 'New Google Doc')
  assert.equal(actionQuery('/Documents/Notes', 'new'), undefined)
  assert.equal(actionQuery('/tmp/My files', 'location'), undefined)
  assert.equal(actionQuery('/ Work', 'move'), undefined)
  assert.equal(resultKey(run('/ New Google Doc', false)[0]), 'action:create:Google Doc')
  assert.equal(resultKey(run('/tmp/My files', false)[0]), 'action:openFile')
})

test('alternate menu names reach only available actions and keep ordinary one-word searches', () => {
  const { data, space, run } = actions()
  const keys = (q: string) => run(q).map(resultKey)
  assert.ok(!keys('clear tabs').includes('action:clearToday'))
  openTab(data, 'https://actions.example/', { spaceId: space.id, zone: 'today' }, 'Test page')
  for (const [q, id] of [
    ['Clear Tabs', 'clearToday'],
    ['Close Unpinned Tabs', 'clearToday'],
    ['mood board', 'newEasel'],
    ['edit space theme', 'theme'],
    ['copy link as markdown', 'markdown'],
    ['Focus Next Space', 'nextSpace'],
    ['go to current tab', 'reveal'],
    ['duplicate window', 'newWindow'],
    ['night mode', 'dark'],
    ['memory', 'taskManager'],
    ['Mini Window', 'little'],
    ['unload', 'close'],
    ['feature request', 'contact'],
    ['Request', 'contact'],
    ['Paste Without Formatting', 'pasteMatch'],
    ['Quit App', 'quit'],
    ['Toggle Hide Show Toolbar', 'toolbar'],
    ['Back', 'back'],
    ['Forward', 'forward'],
    ['Backup', 'restoreData'],
    ['Share', 'share'],
    ["what's new", 'releaseNotes'],
  ]) {
    assert.equal(keys(q)[0], 'action:' + id, q)
  }
  for (const q of ['memory', 'unload', 'plugins', 'cpu', 'request'])
    assert.equal(run(q, false)[0].kind, 'search', q)
  for (const [q, key] of [
    ['Quit App', 'action:quit'],
    ['Paste Without Formatting', 'action:pasteMatch'],
  ])
    assert.ok(!run(q, false).map(resultKey).includes(key))
  assert.ok(!keys('close split view').includes('action:removePane'))
  const list = keys('')
  assert.ok(list.length > 70)
  for (const id of ['nextTab', 'closeWindow', 'editSpace', 'contact', 'newEasel'])
    assert.ok(list.includes('action:' + id), id)
})

test('the Actions scope describes a saved tab as closing, distinguishes Settings, and gates Hide Other Windows by platform', () => {
  const { data, space, run } = actions()
  openTab(data, 'https://docs.example/', { spaceId: space.id, zone: 'pinned' })
  const commands = (mac = false) => new Map(run('', true, mac).map((row) => [resultKey(row), row.title]))
  assert.equal(commands().get('action:close'), 'Close Tab')
  assert.equal(commands().get('action:resetSpace'), 'Reset all tabs in this Space')
  assert.equal(commands().get('action:settings'), 'Settings')
  assert.equal(resultKey(run('Preferences')[0]), 'action:settings')
  assert.equal(resultKey(run('privacy policy')[0]), 'action:privacy')
  assert.equal(commands().get('action:hideOthers'), undefined)
  assert.equal(commands(true).get('action:hideOthers'), 'Hide Other Windows')
  assert.equal(resultKey(run('Hide Other Windows', true, true)[0]), 'action:hideOthers')
  assert.equal(shortcutIndex.get('hideOthers')?.key, 'Mod+Alt+H')
  openTab(data, 'https://news.example/', { spaceId: space.id, zone: 'today' })
  assert.equal(commands().get('action:close'), 'Archive Tab')
})

test('Reading List actions belong to regular and blank windows and saving needs a web page', () => {
  const { data, space } = actions()
  openTab(data, 'https://docs.example/', { spaceId: space.id, zone: 'today' })
  const entries = (windowMode: 'browser' | 'blank' | 'little' | 'incognito', active = false) =>
    matches({
      data,
      space,
      input: 'reading list',
      mode: 'new',
      windowMode,
      actionsOnly: true,
      currentId: active ? (space.activeId ?? undefined) : undefined,
      history: [],
      recent: [],
      suggestions: [],
    }).map(resultKey)
  for (const windowMode of ['browser', 'blank'] as const) {
    assert.ok(entries(windowMode).includes('action:readingList'))
    assert.ok(!entries(windowMode).includes('action:saveReading'))
    assert.ok(entries(windowMode, true).includes('action:saveReading'))
  }
  for (const windowMode of ['little', 'incognito'] as const)
    assert.ok(
      !entries(windowMode, true).some((k) => ['action:readingList', 'action:saveReading'].includes(k)),
    )
})

test('Actions uses the Command Bar titles while the old menu and editor terms stay searchable', () => {
  const { data, space, run } = actions()
  openTab(data, 'https://example.test/', { spaceId: space.id, zone: 'pinned' })
  openTab(data, 'https://actions.example/', { spaceId: space.id, zone: 'today' })
  const titles = new Map(run('').map((row) => [resultKey(row), row.title]))
  for (const [id, title, alias] of [
    ['settings:General', 'Open General Preferences', 'General Preferences'],
    ['settings:Profiles', 'Open Profile Preferences', 'Profile Preferences'],
    ['settings:Icon', 'Open App Icon', 'App Icon Preferences'],
    ['settings:Advanced', 'Open Advanced Preferences', 'Advanced Preferences'],
    ['create:Figma File', 'New Figma Document', 'New Figma File'],
    ['save', 'Save Page As', 'Save Page As…'],
    ['console', 'JavaScript Console', 'Toggle Console'],
    ['network', 'Network Inspector', 'Toggle Network Panel'],
    ['downloads', 'View Downloads…', 'View Downloads'],
    ['clearToday', 'Clear Today', 'Clear Unpinned Tabs'],
    ['collapsePins', 'Collapse Pinned Tabs', 'Collapse Pinned Section'],
    ['shareArc', 'Share Arc', 'Gift Arc to a Friend'],
    ['share', 'Share URL', 'Share…'],
  ]) {
    const key = 'action:' + id
    assert.equal(titles.get(key), title, id)
    assert.equal(resultKey(run(title)[0]), key, title)
    assert.ok(
      run(alias).some((row) => resultKey(row) === key),
      alias,
    )
  }
  assert.equal(shortcutIndex.get('clearToday')?.title, 'Clear Unpinned Tabs')
  assert.equal(shortcutIndex.get('console')?.title, 'Toggle Console')
})

test('Actions includes the window controls without changing ordinary search or custom keyboard bindings', () => {
  const { data, space, run } = actions()
  space.activeId = null
  const mac = () => run('', true, true).map(resultKey)
  assert.ok(mac().includes('action:hideArc'))
  assert.ok(!run('').map(resultKey).includes('action:hideArc'))
  assert.ok(mac().includes('action:minimize'))
  assert.ok(mac().includes('action:quit'))
  assert.ok(!mac().includes('action:revealCurrentTab'))
  openTab(data, 'https://actions.example/', { spaceId: space.id, zone: 'today' })
  assert.ok(mac().includes('action:revealCurrentTab'))
  assert.ok(mac().includes('action:toggleSidebar'))
  for (const [q, id] of [
    ['Quit Arc', 'quit'],
    ['Hide Arc', 'hideArc'],
    ['Minimize Window', 'minimize'],
    ['Toggle Sidebar', 'toggleSidebar'],
    ['Reveal Current Tab', 'revealCurrentTab'],
  ]) {
    assert.equal(resultKey(run(q, true, true)[0]), 'action:' + id, q)
    assert.ok(
      !run(q, false, true)
        .map(resultKey)
        .includes('action:' + id),
      q,
    )
  }
  assert.equal(shortcutIndex.get('minimize')?.key, 'Mod+M')
  assert.equal(shortcutIndex.get('hideArc')?.key, 'Mod+H')
  for (const id of ['quit', 'toggleSidebar', 'revealCurrentTab'])
    assert.equal(shortcutIndex.has(id), false)
})

test('Copy, Select All and Paste and Match Style are scoped to web pages in Actions', () => {
  const { data, space, run } = actions()
  const labels = [
    ['Copy', 'copySelection'],
    ['Select All', 'selectAll'],
    ['Paste and Match Style', 'pasteMatch'],
  ]
  const keys = () => run('').map(resultKey)
  for (const [, id] of labels) assert.ok(!keys().includes('action:' + id), id)
  openTab(data, 'https://edit.example/', { spaceId: space.id, zone: 'pinned' })
  for (const [q, id] of labels) {
    const key = 'action:' + id
    assert.ok(keys().includes(key), id)
    assert.equal(resultKey(run(q)[0]), key, q)
    assert.ok(!run(q, false).map(resultKey).includes(key), q)
  }
  assert.equal(resultKey(run('Copy URL')[0]), 'action:copy')
  assert.equal(shortcutIndex.get('pasteMatch')?.key, 'Mod+Shift+V')
  for (const id of ['copySelection', 'selectAll']) assert.equal(shortcutIndex.has(id), false)
})

test('Actions shows other Spaces, pin targets and the current unpin shortcut without expanding every folder', () => {
  const { data, space, run } = actions()
  const work = data.spaces[1]
  space.activeId = null
  const targets = (q: string, scoped = true) =>
    run(q, scoped).filter((row) => row.kind === 'space' || row.kind === 'move')
  const rows = (q: string, scoped = true) => targets(q, scoped).map(resultPreview)
  assert.deepEqual(rows(''), ['Focus on Work'])
  openTab(data, 'https://actions.example/', { spaceId: space.id, zone: 'pinned' })
  assert.deepEqual(rows('').sort(), ['Focus on Work', 'Move to Today in Personal', 'Pin to Work'])
  assert.deepEqual(rows('', false), [])
  assert.equal(
    run('').some((row) => row.kind === 'folder'),
    false,
  )
  assert.deepEqual(rows('pin to'), [])
  assert.deepEqual(rows('pin to wo'), ['Pin to Work'])
  assert.deepEqual(rows('pin to work', false), ['Pin to Work'])
  assert.equal(resultPreview(run('pin to work')[0]), 'Pin to Work')
  assert.equal(resultPreview(run('move to today in personal')[0]), 'Move to Today in Personal')
  assert.equal(resultPreview(run('move to pinned in work')[0]), 'Move to Pinned in Work')
  const key = (query: string) => resultKey(run(query)[0])
  assert.equal(key('Focus on Work'), 'space:' + work.id)
  assert.equal(key('Move to Pinned in Work'), 'move:' + work.id)
  assert.notEqual(key('Pin to Work'), key('Move to Pinned in Work'))
  openTab(data, 'https://actions.example/new', { spaceId: space.id, zone: 'today' })
  assert.deepEqual(rows('').sort(), ['Focus on Work', 'Pin to Personal', 'Pin to Work'])
  assert.equal(resultPreview(run('Move to Today in Work')[0]), 'Move to Today in Work')
  for (const windowMode of ['incognito', 'little', 'blank'] as const) {
    const matchesInWindow = matches({
      data,
      space,
      windowMode,
      currentId: space.activeId!,
      input: '',
      mode: 'actions',
      actionsOnly: true,
      history: [],
      recent: [],
      suggestions: [],
    })
    assert.equal(
      matchesInWindow.some((row) => row.kind === 'space' || row.kind === 'move'),
      false,
      windowMode,
    )
  }
})

test('Join Meeting needs a live calendar target even if the command has been used before', () => {
  const { data, space } = actions()
  for (const actionsOnly of [false, true]) {
    const present = (canJoinMeeting: boolean, windowMode: 'incognito' | 'browser' = 'browser') =>
      matches({
        data,
        space,
        input: 'Join Meeting',
        actionsOnly,
        canJoinMeeting,
        windowMode,
        mode: 'new',
        history: [],
        suggestions: [],
        recent: [],
        memory: { choice: 'action:joinMeeting', usage: { joinMeeting: 14 } },
      })
        .map(resultKey)
        .includes('action:joinMeeting')
    assert.ok(!present(false))
    assert.ok(present(true))
    assert.ok(!present(true, 'incognito'))
  }
})

test('Reset in Actions follows real pins, folded folders and Favorites shared by Profile', () => {
  const { data } = actions()
  const space = data.spaces[1]
  function offersReset() {
    return matches({
      data,
      space,
      currentId: space.activeId ?? undefined,
      mode: 'new',
      input: 'reset all tabs',
      history: [],
      recent: [],
      suggestions: [],
      actionsOnly: true,
    })
      .map(resultKey)
      .includes('action:resetSpace')
  }
  assert.ok(!offersReset())
  openTab(data, 'https://now.example/', { spaceId: space.id, zone: 'today' })
  const folder = newFolder('Closed')
  folder.open = false
  data.items[folder.id] = folder
  space.pinned.push(folder.id)
  assert.ok(!offersReset())
  openTab(data, 'https://work.example/', { spaceId: space.id, zone: 'pinned', folderId: folder.id })
  assert.ok(offersReset())
  space.pinned = []
  assert.ok(!offersReset())
  openTab(data, 'https://team.example/', { spaceId: data.spaces[0].id, zone: 'favorites' })
  assert.ok(offersReset())
})

test('Cut and Paste apply only to the active editor in Actions', () => {
  const { data, space } = actions()
  const run = (input: string, editor?: 'selection' | 'writable', actionsOnly = true) =>
    matches({
      data,
      space,
      currentId: space.activeId ?? undefined,
      mode: 'new',
      input,
      editor,
      actionsOnly,
      history: [],
      recent: [],
      suggestions: [],
    }).map(resultKey)
  const cut = 'action:cutSelection',
    paste = 'action:pasteSelection'
  assert.ok(!run('', 'selection').some((key) => key === cut || key === paste))
  openTab(data, 'https://edit.example/', { spaceId: space.id, zone: 'pinned' })
  assert.ok(!run('').some((key) => key === cut || key === paste))
  assert.ok(!run('Cut', 'writable').includes(cut))
  assert.equal(run('Cut', 'selection')[0], cut)
  assert.equal(run('Paste', 'writable')[0], paste)
  assert.equal(run('Paste', 'selection')[0], paste)
  assert.equal(run('Paste URL as New Tab', 'selection')[0], 'action:paste')
  assert.equal(run('Paste and Match Style', 'selection')[0], 'action:pasteMatch')
  assert.ok(!run('Cut', 'selection', false).includes(cut))
  assert.ok(!run('Paste', 'selection', false).includes(paste))
  for (const id of ['cutSelection', 'pasteSelection']) assert.equal(shortcutIndex.has(id), false)
})

test('exact menu phrases and title coverage keep close action names distinct without changing a previous pick', () => {
  const { data, space, run } = actions()
  const tab = openTab(data, 'https://actions.test/', { zone: 'today', spaceId: space.id })
  for (const [text, id] of [
    ['note', 'newNote'],
    ['notes', 'documents'],
    ['new note', 'newNote'],
    ['note split', 'noteSplit'],
    ['split view', 'split'],
    ['keyboard', 'shortcuts'],
    ['edit keyboard shortcuts', 'settings:Shortcuts'],
    ['export', 'export'],
    ['export data', 'export'],
    ['export notes', 'exportNotes'],
    ['download', 'checkUpdates'],
    ['show tab in sidebar', 'reveal'],
    ['current tab', 'revealCurrentTab'],
    ['reveal arc data', 'revealData'],
    ['copy arc info', 'copyInfo'],
    ['share arc', 'shareArc'],
    ['share', 'share'],
  ])
    assert.equal(resultKey(run(text, true, true)[0]), 'action:' + id, text)
  for (const [q, id] of [
    ['copy', 'copy'],
    ['reveal', 'reveal'],
    ['export', 'export'],
    ['share', 'share'],
  ])
    assert.equal(resultKey(run(q, false, true)[0]), 'action:' + id, q)
  assert.equal(run('download', false, true)[0].kind, 'search')
  const prior = matches({
    data,
    space,
    currentId: tab.id,
    mode: 'new',
    input: 'note',
    actionsOnly: true,
    mac: true,
    history: [],
    recent: [],
    suggestions: [],
    memory: { choice: 'action:noteSplit', usage: {} },
  })
  assert.equal(resultKey(prior[0]), 'action:noteSplit')
})
