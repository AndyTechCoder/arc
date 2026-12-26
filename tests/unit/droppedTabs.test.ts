import test from 'node:test'
import { droppedLink } from '../../src/shared/dropLinks'
import assert from 'node:assert/strict'
import {
  droppedText,
  insertDroppedTabs,
  maxDroppedTabs,
  pastedLinks,
} from '../../src/shared/droppedTabs'
import {
  createWorkspace,
  MAX_FAVORITES,
  newFolder,
  newProfile,
  newSpace,
  openTab,
  validateWorkspace,
} from '../../src/shared/workspace'

test('drop uses a single representation and canonical web links in drag order', () => {
  const profile = newProfile()
  const urls = [{ url: 'https://abc.test/two?b=1&a=2#q' }, { url: 'http://localhost:3000/' }]
  assert.deepEqual(
    droppedText(
      'text/uri-list',
      '# Downloads\r\nhttps://ABC.test/two?b=1&a=2#q\r\nhttp://localhost:3000\r\n',
      profile,
    ),
    urls,
  )
  assert.deepEqual(
    droppedText(
      'text/x-moz-url',
      'https://ABC.test/two?b=1&a=2#q\nFake Title\nhttp://localhost:3000\nCaption',
      profile,
    ),
    urls,
  )
  assert.deepEqual(droppedText('text/plain', 'ABC.test/two?b=1&a=2#q\nlocalhost:3000', profile), urls)
  assert.deepEqual(
    droppedText('text/plain', '  hello \n  São   Paulo & café   ', { ...profile, engine: 'DuckDuckGo' }),
    [
      {
        title: 'hello São Paulo & café',
        url: 'https://duckduckgo.com/?q=hello%20S%C3%A3o%20Paulo%20%26%20caf%C3%A9',
      },
    ],
  )
})

test('drag never interprets a file, private address, rejected link, or control string as a search', () => {
  const profile = newProfile()
  for (const input of [
    '',
    ' ',
    '/no',
    '~/secret',
    'C:\\Users\\Me',
    '\\\\server\\share',
    '//server',
    'example.com\nfile:///path',
    'ftp://remote.test/docs',
    'javascript:1',
    'jaVaScRipt : alert(1)',
    'data:text/html,test',
    'blob:https://example.com/1',
    'about:blank',
    'chrome://history',
    'arc://downloads',
    'arc-file://private/document.txt',
    'https://user:pass@example.com',
    'user:pass@example.com',
    'Hello\u0000world',
    '\ud800',
    'text\nhttps://site.test/path',
    'https://ok.test/\n'.repeat(maxDroppedTabs + 1),
    'z'.repeat(4097),
  ])
    assert.deepEqual(droppedText('text/plain', input, profile), [], input)
  for (const input of [
    '# only',
    'http://name:pass@a.com',
    'https://safe.test\nfile:///a',
    'site.test',
    'caption',
    'https://a.com\n'.repeat(maxDroppedTabs + 1),
  ])
    assert.deepEqual(droppedText('text/uri-list', input, profile), [], input)
})

test('a batch keeps the insertion gap, pin URLs, folder disclosure and selection', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'pinned' as const }
  const folder = newFolder('Archive')
  data.items[folder.id] = folder
  space.pinned.push(folder.id)
  folder.open = false
  const into = { ...pos, folderId: folder.id }
  const first = openTab(data, 'https://before.test/', into)
  const last = openTab(data, 'https://after.test/', into)
  const entries = [{ url: 'https://one.test/' }, { url: 'https://two.test/' }]
  const tabs = insertDroppedTabs(data, { ...into, index: 1 }, space.profileId, entries)!
  assert.deepEqual(folder.children, [first.id, tabs[0].id, tabs[1].id, last.id])
  assert.deepEqual(
    tabs.map((t) => t.pages[0].home?.url),
    entries.map((e) => e.url),
  )
  assert.equal(space.activeId, last.id)
  assert.equal(folder.open, false)
  validateWorkspace(data)
})

test('a stale destination or too many Favorites leaves the entire batch uncommitted', () => {
  const data = createWorkspace()
  const parent = data.spaces[0]
  const other = newSpace('Work', parent.profileId)
  data.spaces.push(other)
  const folder = newFolder('Somewhere')
  data.items[folder.id] = folder
  other.pinned.push(folder.id)
  const entries = [{ url: 'https://one.test/' }, { url: 'https://two.test/' }]
  const pos = { spaceId: parent.id, zone: 'favorites' as const }
  const favorites = data.profiles[0].favorites
  while (favorites.length < MAX_FAVORITES - 1) openTab(data, 'https://before.test/', pos)
  const before = structuredClone(data)
  assert.equal(insertDroppedTabs(data, pos, parent.profileId, entries), undefined)
  assert.equal(
    insertDroppedTabs(data, { ...pos, zone: 'pinned', folderId: folder.id }, parent.profileId, entries),
    undefined,
  )
  assert.equal(insertDroppedTabs(data, { ...pos, zone: 'today' }, 'wrong', entries), undefined)
  assert.equal(
    insertDroppedTabs(data, { ...pos, zone: 'today' }, parent.profileId, [
      ...entries,
      { url: 'file:///x' },
    ]),
    undefined,
  )
  assert.deepEqual(data, before)
  validateWorkspace(data)
})

test('Paste as New Tab is all or nothing and never falls back to searching clipboard contents', () => {
  assert.deepEqual(pastedLinks('DOCS.example/project\n\nhttp://localhost:5000/a?b=c#123\r\n'), [
    { url: 'https://docs.example/project' },
    { url: 'http://localhost:5000/a?b=c#123' },
  ])
  for (const text of [
    'a few words',
    'docs.example\nsome words',
    'arc://settings',
    'file:///Users/Shared/a.html',
    'user:password@docs.example',
    'https://user:pass@work.test/',
    'javascript:void(0)',
    '//work.test',
    'https://ok.example\nfile:///private.txt',
    'https://docs.example\n'.repeat(maxDroppedTabs + 1),
  ])
    assert.deepEqual(pastedLinks(text), [])
})

test('a document accepts one explicit dropped address and never searches captions or consults a weaker type', () => {
  const url = 'https://link.test/a#b'
  const read = (map: Record<string, string>) =>
    droppedLink({ types: Object.keys(map), getData: (key) => map[key] })
  assert.equal(read({ 'text/uri-list': '# A comment\r\n' + url }), url)
  assert.equal(read({ 'text/x-moz-url': url + '\r\nCaption' }), url)
  assert.equal(read({ 'text/plain': url }), url)
  assert.equal(read({ 'text/plain': 'unrelated text' }), undefined)
  assert.equal(read({ Files: '', 'text/uri-list': url }), undefined)
  for (const bad of [
    url + '\n' + url,
    'https://name@link.test/',
    'file:///local',
    'javascript:void 0',
    'arc://history',
    'data:text/plain,value',
  ])
    assert.equal(read({ 'text/plain': url, 'text/uri-list': bad }), undefined)
})
