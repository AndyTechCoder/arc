import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { catalog, windowSequence } from '../../src/main/scripting/catalog'
import { EventError, handleEvent, type Item } from '../../src/main/scripting/terms'
import { createWorkspace, makeFolder, openTab, pageFor } from '../../src/shared/workspace'
import type { WindowState } from '../../src/shared/bridge'

test('AppKit ranks take priority over focus even across a Settings window', () => {
  const oldest = { lastFocus: 1 },
    newest = { lastFocus: 4 },
    waiting = { lastFocus: 3 },
    attaching = { lastFocus: 2 }
  const windows = [oldest, newest, attaching, waiting]
  assert.deepEqual(windowSequence(windows, [0, 2, -1, -1]), [oldest, newest, waiting, attaching])
  assert.deepEqual(windowSequence(windows), [newest, waiting, attaching, oldest])
  assert.deepEqual(windows, [oldest, newest, attaching, waiting])
})

const spec = (want: string, form: string, seld: unknown, from?: unknown) => ({
  $: 'obj ',
  want,
  form,
  seld,
  from,
})
const attribute = (code: string, owner: unknown) => spec('prop', 'prop', code, owner)
const first = spec('WiND', 'indx', 'firs')
const all = spec('tAbB', 'indx', 'all ', first)
const read = (root: Item, query: unknown) =>
  handleEvent(root, { token: 1, command: 'coregetd', '----': query }, async () =>
    assert.fail('A query tried to change state'),
  )

function sample() {
  const data = createWorkspace()
  const [personal, work] = data.spaces
  const fave = openTab(
    data,
    'https://shared.example/',
    { zone: 'favorites', spaceId: personal.id },
    'Shared',
  )
  const folderId = makeFolder(data, { zone: 'pinned', spaceId: work.id }, 'Folder')
  openTab(data, 'https://work.example/pin', { zone: 'pinned', spaceId: work.id, folderId }, 'Saved')
  const selected = openTab(
    data,
    'https://work.example/one',
    { zone: 'today', spaceId: work.id },
    'Working',
  )
  const other = openTab(
    data,
    'https://home.example/one',
    { zone: 'today', spaceId: personal.id },
    'Home',
  )
  const state: WindowState = {
    spaceId: work.id,
    selected: { [work.id]: selected.id },
    protectedIds: [],
    layout: { sidebarWidth: 228, sidebarHidden: false, toolbar: false, folders: {}, collapsed: {} },
  }
  const root = catalog('Arc Rebuilt', '0.1.0', true, [
    {
      id: '3',
      data,
      state,
      mode: 'browser',
      fields: {},
      pages: new Map([[selected.activePage, { loading: true, title: 'Workspace title' }]]),
    },
  ])
  return { root, personal, work, fave, selected, other }
}

test('the scripting dictionary stays synchronized with the supported public commands', () => {
  const text = readFileSync('src/mac/ArcRebuilt.sdef', 'utf8')
  const codes = Array.from(text.matchAll(/<command name="[^"]+" code="([^"]+)"/g), (m) => m[1])
  assert.deepEqual(codes, [
    'corecrel',
    'corecnte',
    'coreclos',
    'CrSelect',
    'CrSuBack',
    'CrSuFwd ',
    'CrSuRlod',
    'CrSustop',
    'CrSuExJa',
    'SpaFocus',
  ])
  for (const match of text.matchAll(/<(?:class|property|parameter) name="[^"]+" code="([^"]+)"/g))
    assert.equal(match[1].length, 4)
})

test('numbered tabs start in the active Space and include shared Favorites once and closed folders', async () => {
  const { root, personal, work, fave, selected, other } = sample()
  assert.deepEqual(await read(root, attribute('pnam', spec('sPaC', 'indx', 'all ', first))), [
    'Personal',
    'Work',
  ])
  assert.deepEqual(await read(root, attribute('pnam', attribute('acSp', first))), 'Work')
  assert.deepEqual(await read(root, attribute('ldng', attribute('acTa', first))), true)
  assert.deepEqual(await read(root, attribute('pnam', attribute('acTa', first))), 'Workspace title')
  assert.deepEqual(
    await read(
      root,
      attribute('loca', spec('tAbB', 'indx', 'all ', spec('sPaC', 'name', 'Work', first))),
    ),
    ['topApp', 'pinned', 'unpinned'],
  )
  const ids = (await read(root, attribute('ID  ', all))) as string[]
  assert.equal(ids.filter((id) => id === fave.id).length, 1)
  assert.equal(ids[0], fave.id)
  assert.equal(ids[2], selected.id)
  assert.equal(ids.at(-1), other.id)
  assert.equal(await read(root, attribute('pnam', spec('tAbB', 'indx', -1, first))), 'Home')
  assert.equal(await read(root, attribute('ID  ', spec('sPaC', 'name', 'personal', first))), personal.id)
  assert.deepEqual(await read(root, attribute('acTa', first)), {
    ref: 'tAbB',
    id: selected.id,
    parent: { ref: 'sPaC', id: work.id, parent: { ref: 'WiND', id: '3' } },
  })
  assert.equal(
    await handleEvent(
      root,
      { command: 'corecnte', token: 1, kocl: 'tAbB', '----': first },
      async () => {},
    ),
    ids.length,
  )
})

test('a split keeps its window and Space selection without following stale references into other tabs', async () => {
  const data = createWorkspace()
  const [a, b] = data.spaces
  const shared = openTab(data, 'https://west.example/', { zone: 'favorites', spaceId: a.id }, 'West')
  const west = shared.pages[0]
  const east = pageFor('https://east.example/', 'East')
  shared.pages.push(east)
  shared.weights = [0.5, 0.5]
  const unrelated = openTab(data, 'https://other.example/', { zone: 'today', spaceId: a.id }, 'Other')
  b.activeId = shared.id
  function picture(id: string, selected: string | null, pane: string) {
    const state: WindowState = {
      spaceId: a.id,
      selected: { [a.id]: selected },
      selectedPanes: { [a.id]: pane, [b.id]: east.id },
      layout: { sidebarWidth: 230, sidebarHidden: false, toolbar: false, folders: {}, collapsed: {} },
      protectedIds: [],
    }
    return {
      id,
      data,
      state,
      mode: 'browser' as const,
      fields: {},
      pages: new Map([[east.id, { loading: true, title: 'East title' }]]),
    }
  }
  const root = catalog('Arc Rebuilt', '0.72.0', false, [
    picture('1', shared.id, east.id),
    picture('2', shared.id, west.id),
    picture('3', shared.id, unrelated.activePage),
    picture('4', null, east.id),
    picture('5', unrelated.id, east.id),
  ])
  const second = spec('WiND', 'indx', 2)
  assert.equal(await read(root, attribute('URL ', attribute('acTa', first))), east.url)
  assert.equal(await read(root, attribute('URL ', attribute('acTa', second))), west.url)
  assert.equal(await read(root, attribute('pnam', first)), 'East title')
  assert.equal(await read(root, attribute('ldng', attribute('acTa', first))), true)
  assert.equal(await read(root, attribute('ldng', attribute('acTa', second))), false)
  const otherSpace = spec('sPaC', 'name', b.name, second)
  assert.equal(await read(root, attribute('URL ', spec('tAbB', 'indx', 1, otherSpace))), east.url)
  for (const index of [3, 4, 5]) {
    const fave = spec('tAbB', 'indx', 1, spec('WiND', 'indx', index))
    assert.equal(await read(root, attribute('URL ', fave)), west.url)
  }
  assert.equal(shared.activePage, west.id)
})

test('whose filters apply only to scriptable properties and reject arbitrary object traversal', async () => {
  const { root } = sample()
  const exam = { $: 'exmn' }
  const query = spec(
    'tAbB',
    'test',
    { $: 'cmpd', obj1: attribute('URL ', exam), obj2: 'WORK.EXAMPLE', relo: 'cont' },
    first,
  )
  assert.deepEqual(await read(root, attribute('pnam', query)), ['Saved', 'Workspace title'])
  for (const target of [
    attribute('__proto__', first),
    attribute('cookies', first),
    spec('tAbB', 'indx', 0, first),
    spec('tAbB', 'ID  ', 'unknown', first),
    spec(
      'tAbB',
      'test',
      { $: 'cmpd', obj1: attribute('body', exam), obj2: 'test', relo: '=   ' },
      first,
    ),
  ]) {
    await assert.rejects(read(root, target), (e) => e instanceof EventError && e.code === -1728)
  }
  await assert.rejects(read(root, { $: 'file', name: 'unknown' }), EventError)
})

test('properties of tabs keep separate lists for each window and Space', async () => {
  const { root, fave, selected, other } = sample()
  const windows = spec('WiND', 'indx', 'all ')
  const spaces = spec('sPaC', 'indx', 'all ', windows)
  const tabs = spec('tAbB', 'indx', 'all ', spaces)
  const workspace = await read(
    root,
    attribute('ID  ', spec('tAbB', 'indx', 'all ', spec('sPaC', 'name', 'Work', first))),
  )
  const personal = await read(
    root,
    attribute('ID  ', spec('tAbB', 'indx', 'all ', spec('sPaC', 'name', 'Personal', first))),
  )
  const ids = await read(root, attribute('ID  ', tabs))
  assert.deepEqual(ids, [[personal, workspace]])
  assert.equal((personal as string[])[0], fave.id)
  assert.equal((personal as string[]).at(-1), other.id)
  assert.equal((workspace as string[]).at(-1), selected.id)
  assert.deepEqual(await read(root, attribute('pnam', spec('tAbB', 'indx', 'all ', windows))), [
    await read(root, attribute('pnam', all)),
  ])
})

test('relative objects stay within their owner, reject out-of-range neighbors and retain IDs', async () => {
  const { root, fave, selected } = sample()
  const current = attribute('acTa', first)
  const pin = spec('tAbB', 'rele', 'prev', current)
  assert.equal(await read(root, attribute('loca', pin)), 'pinned')
  assert.equal(await read(root, attribute('ID  ', spec('tAbB', 'rele', 'prev', pin))), fave.id)
  assert.equal(await read(root, attribute('ID  ', spec('tAbB', 'rele', 'next', pin))), selected.id)
  for (const entry of [
    spec('tAbB', 'rele', 'next', current),
    spec('WiND', 'rele', 'prev', current),
    spec('tAbB', 'rele', 'prev', spec('tAbB', 'indx', 1, first)),
  ]) {
    await assert.rejects(read(root, entry), (e) => e instanceof EventError && e.code === -1728)
  }
})

test('insertion resolves an owner or a stable neighbor without silently replacing objects', async () => {
  const { root, work, selected } = sample()
  const target = spec('sPaC', 'name', 'Work', first)
  const collection = spec('tAbB', 'indx', 'all ', target)
  const anchor = attribute('acTa', first)
  const dispatch = (kpos: string, kobj: unknown) =>
    handleEvent(
      root,
      {
        command: 'corecrel',
        token: 1,
        kocl: 'tAbB',
        insh: { $: 'insl', kobj, kpos },
      },
      async (owner, action) => [owner.id, action.placement ?? null],
    )
  assert.deepEqual(await dispatch('bgng', collection), [work.id, 'first'])
  assert.deepEqual(await dispatch('end ', target), [work.id, 'last'])
  assert.deepEqual(await dispatch('befo', anchor), [selected.id, 'before'])
  assert.deepEqual(await dispatch('afte', anchor), [selected.id, 'after'])
  for (const [key, object] of [
    ['rplc', anchor],
    ['befo', first],
    ['afte', collection],
    ['end ', anchor],
  ] as const) {
    await assert.rejects(dispatch(key, object), (e) => e instanceof EventError && e.code === -1700)
  }
})
