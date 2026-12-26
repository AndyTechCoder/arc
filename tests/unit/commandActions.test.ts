import test from 'node:test'
import assert from 'node:assert/strict'
import { commandBarActions, creationURL, documentURLs, shortcutIndex } from '../../src/shared/commands'
import { matches, resultKey, actionQuery } from '../../src/shared/ranking'
import { createWorkspace, openTab } from '../../src/shared/workspace'

function actions() {
  const data = createWorkspace()
  const space = data.spaces[0]
  const run = (input: string, actionsOnly = true) =>
    matches({
      data,
      space,
      currentId: space.activeId ?? undefined,
      mode: 'new',
      input,
      actionsOnly,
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
    ["what's new", 'releaseNotes'],
  ]) {
    assert.equal(keys(q)[0], 'action:' + id, q)
  }
  for (const q of ['memory', 'unload', 'plugins', 'cpu'])
    assert.equal(run(q, false)[0].kind, 'search', q)
  assert.ok(!keys('close split view').includes('action:removePane'))
  const list = keys('')
  assert.ok(list.length > 70)
  for (const id of ['nextTab', 'closeWindow', 'editSpace', 'contact', 'newEasel'])
    assert.ok(list.includes('action:' + id), id)
})
