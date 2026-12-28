import { slideDivider } from '../../src/shared/splitLayout'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freeze, produce } from 'immer'
import {
  activePage,
  autoArchive,
  backToReferrer,
  changeProfile,
  closeItem,
  combine,
  createWorkspace,
  duplicate,
  findPage,
  HOUR,
  locate,
  makeFolder,
  moveItems,
  newProfile,
  nextLinkIndex,
  openTab,
  restore,
  selectTab,
  separatePage,
  splitApart,
  tabById,
  togglePin,
  validateWorkspace,
} from '../../src/shared/workspace'
import {
  asAddress,
  cleanURL,
  navigateTo,
  routeFor,
  routedSpace,
  sameSite,
  webURL,
} from '../../src/shared/urls'

test('Spaces share favorites by profile and do not share Today tabs', () => {
  const data = createWorkspace()
  const [a, b] = data.spaces
  const tab = openTab(data, 'https://example.org/', { spaceId: a.id, zone: 'today' })
  selectTab(data, tab.id, b.id)
  assert.equal(b.activeId, null)
  moveItems(data, [tab.id], { spaceId: a.id, zone: 'favorites' })
  selectTab(data, tab.id, b.id)
  assert.equal(b.activeId, tab.id)
  const profile = newProfile('Study')
  data.profiles.push(profile)
  changeProfile(data, b.id, profile.id)
  assert.equal(b.activeId, null)
  assert.equal(a.activeId, tab.id)
  validateWorkspace(data)
})

test('closing a pin unloads its page and preserves its pinned URL', () => {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const tab = openTab(data, 'https://example.com/a', { spaceId, zone: 'today' })
  togglePin(data, tab.id, spaceId)
  activePage(tab).url = 'https://example.com/b'
  closeItem(data, tab.id, spaceId)
  assert.equal(activePage(tab).url, 'https://example.com/a')
  assert.equal(tab.sleeping, true)
  assert.equal(data.archive.length, 0)
  closeItem(data, tab.id, spaceId, 'removed')
  assert.equal(data.archive.length, 1)
  assert.equal(restore(data, data.archive[0].id), tab.id)
  assert.equal(data.spaces[0].activeId, tab.id)
  validateWorkspace(data)
})

test('auto archive respects profile timer, active and protected tabs', () => {
  const data = createWorkspace()
  const pos = { spaceId: data.lastSpaceId, zone: 'today' } as const
  const now = Date.now()
  const [a, b, c] = ['a', 'b', 'c'].map((s) => openTab(data, 'https://example.org/' + s, pos))
  a.lastActive = b.lastActive = c.lastActive = now - 12 * HOUR
  assert.deepEqual(autoArchive(data, now - 1, new Set()), [])
  assert.deepEqual(autoArchive(data, now, new Set([b.id])), [a.id])
  assert.equal(data.spaces[0].activeId, c.id)
  restore(data, data.archive[0].id)
  assert.equal(data.spaces[0].activeId, a.id)
  validateWorkspace(data)
})

test('reject folder cycles, retain order when moving selected siblings under Immer', () => {
  let data = createWorkspace()
  const pos = { spaceId: data.lastSpaceId, zone: 'pinned' } as const
  const a = makeFolder(data, pos, 'Outer')!
  const b = makeFolder(data, { ...pos, folderId: a }, 'Inner')!
  const [first, second] = data.spaces[0].pinned
  data = produce(data, (draft) => {
    assert.equal(moveItems(draft, [a], { ...pos, folderId: b }), false)
    assert.equal(moveItems(draft, [first, second], { ...pos, index: 3 }), true)
    assert.deepEqual([...draft.spaces[0].pinned], [a, first, second])
    duplicate(draft, a)
  })
  assert.equal(locate(data, b)?.folderId, a)
  validateWorkspace(data)
})

test('a split stays a single sidebar item and separates without losing page identities', () => {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const items = Array.from({ length: 5 }, (_, i) =>
    openTab(data, 'https://example.org/' + i, { spaceId, zone: 'today' }),
  )
  const ids = items.map((tab) => activePage(tab).id)
  for (let i = 1; i < 5; i++)
    assert.equal(combine(data, items[0].id, items[i].id, 'horizontal', false, spaceId), i < 4)
  const tab = items[0]
  tab.weights = slideDivider(tab.weights, 'horizontal', 2230, 1, -5000, false).weights
  assert.deepEqual(tab.weights, [0.1, 0.4, 0.25, 0.25])
  validateWorkspace(data)
  splitApart(data, tab.id, spaceId)
  assert.deepEqual(
    data.spaces[0].today.map((id) => activePage(tabById(data, id)!).id),
    [ids[4], ...ids.slice(0, 4)],
  )
  validateWorkspace(data)
})

test('address parsing, site ownership and clean copy', () => {
  assert.equal(asAddress('localhost:3000/hi there'), 'http://localhost:3000/hi%20there')
  assert.equal(asAddress('[::1]:8080'), 'http://[::1]:8080/')
  assert.equal(asAddress('example.com'), 'https://example.com/')
  assert.equal(asAddress('例え。テスト'), 'https://xn--r8jz45g.xn--zckzah/')
  assert.equal(asAddress('टेस्ट.भारत'), 'https://xn--c2ba8etc5a.xn--h2brj9c/')
  assert.equal(asAddress('ＷＷＷ．ＢÜＣＨＥＲ．ＤＥ/Été'), 'https://www.xn--bcher-kva.de/%C3%89t%C3%A9')
  assert.equal(asAddress('docs｡example/旅。'), 'https://docs.example/%E6%97%85%E3%80%82')
  assert.equal(asAddress('例え。'), null)
  assert.equal(asAddress('a@例え。テスト'), null)
  assert.equal(asAddress('index.html file'), null)
  assert.equal(sameSite('https://a.example.co.uk', 'https://b.example.co.uk'), true)
  assert.equal(sameSite('https://a.github.io', 'https://b.github.io'), false)
  assert.equal(webURL('https://me:password@something.org/'), null)
  assert.equal(navigateTo('javascript:alert(1)', createWorkspace().profiles[0]), null)
  assert.equal(
    cleanURL('https://a.com/p?q=a%20b&utm_medium=social&a=2&a=3#test'),
    'https://a.com/p?q=a%20b&a=2&a=3#test',
  )
  assert.equal(
    routeFor('https://notexample.com', [
      { id: '1', match: 'host', pattern: 'example.com', target: 'little' },
    ]),
    undefined,
  )
})
test('Air Traffic Control compares normalized addresses in rule order', () => {
  const rules = [
    { id: 'a', pattern: 'example.com/Travel', match: 'equals' as const, target: 'work' },
    { id: 'b', pattern: 'sport', match: 'contains' as const, target: 'little' },
  ]
  assert.equal(routeFor('https://www.EXAMPLE.com/travel/?sport=atlanta#sport', rules), 'work')
  assert.equal(routeFor('http://example.com/travel/more', rules), undefined)
  assert.equal(routeFor('https://example.com/?id=sport', rules), 'little')
  assert.equal(routeFor('https://example.com/#Sport', rules), 'little')
  assert.equal(routeFor('https://example.com/travel?foo=sport', rules.reverse()), 'little')
})

test('Back never closes a pin, a split, a duplicate, or a tab separated from its opener', () => {
  const data = createWorkspace()
  const [a, b] = data.spaces
  const pos = { spaceId: a.id, zone: 'today' } as const
  const parent = openTab(data, 'https://example.org/', pos)
  const child = openTab(data, 'https://example.org/link', pos)
  child.referrerId = parent.id
  const back = () => backToReferrer(data, child.activePage, a.id)?.id
  assert.equal(back(), parent.id)
  togglePin(data, child.id, a.id)
  assert.equal(back(), undefined)
  togglePin(data, child.id, a.id)
  assert.equal(back(), parent.id)
  moveItems(data, [parent.id], { spaceId: b.id, zone: 'pinned' })
  assert.equal(back(), undefined)
  moveItems(data, [parent.id], { spaceId: a.id, zone: 'favorites' })
  assert.equal(back(), parent.id)
  const copy = duplicate(data, child.id)!
  assert.equal(tabById(data, copy)?.referrerId, undefined)
  combine(data, child.id, copy, 'horizontal', false, a.id)
  assert.equal(back(), undefined)
  splitApart(data, child.id, a.id)
  assert.equal(back(), parent.id)
  closeItem(data, parent.id, a.id, 'removed')
  assert.equal(back(), undefined)
  validateWorkspace(data)
})

test('link placement keeps nested branches in order and starts over when the head of Today changes', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  function link(title: string, from?: string) {
    const tab = openTab(
      data,
      'https://example.test/' + title,
      { spaceId: space.id, zone: 'today', index: from ? nextLinkIndex(data, space, from) : 0 },
      title,
      false,
    )
    if (from) tab.referrerId = from
    return tab.id
  }
  const order = () => space.today.map((id) => tabById(data, id)!.pages[0].title).join(' ')
  link('B')
  const root = link('A')
  const a = link('1', root)
  link('2', root)
  link('1a', a)
  link('1b', a)
  link('3', root)
  assert.equal(order(), 'A 1 1a 1b 2 3 B')
  closeItem(data, a, space.id, 'closed')
  link('4', root)
  assert.equal(order(), 'A 4 1a 1b 2 3 B')
  togglePin(data, root, space.id)
  link('5', root)
  assert.equal(order(), '4 5 1a 1b 2 3 B')
  link('X')
  link('Y')
  link('Z')
  moveItems(data, [root], { spaceId: space.id, zone: 'favorites' })
  link('6', root)
  link('7', root)
  assert.equal(order(), '6 7 Z Y X 4 5 1a 1b 2 3 B')
  validateWorkspace(data)
})

test('internal links can select only a named Space from the first matching rule', () => {
  const data = createWorkspace()
  const [, work] = data.spaces
  const url = 'https://example.org/path'
  data.settings.littleArc = false
  data.settings.defaultSpace = work.id
  assert.equal(routedSpace(data, url), undefined)
  data.settings.routes = [{ id: 'work', pattern: 'example.org/path', match: 'equals', target: work.id }]
  assert.equal(routedSpace(data, url), work)
  for (const target of ['little', 'current', 'removed']) {
    data.settings.routes.unshift({ id: 'override', pattern: 'example.org', match: 'contains', target })
    assert.equal(routedSpace(data, url), undefined)
    data.settings.routes.shift()
  }
  assert.equal(routedSpace(data, 'arc://settings/content'), undefined)
})

test('a background Library restore gets a new archive interval without displacing the active page', () => {
  const data = createWorkspace()
  const [personal, work] = data.spaces
  const old = openTab(
    data,
    'https://museum.example/',
    { spaceId: work.id, zone: 'today' },
    'Museum',
    false,
  )
  old.lastActive = Date.now() - 24 * HOUR
  const id = personal.activeId
  const current = openTab(
    data,
    'https://travel.example/',
    { spaceId: work.id, zone: 'today' },
    'Travel',
    false,
  )
  assert.deepEqual(autoArchive(data, Date.now(), new Set()), [old.id])
  const ticket = data.archive[0].id
  const before = Date.now()
  assert.equal(restore(data, ticket, undefined, 'library'), old.id)
  assert.equal(data.lastSpaceId, personal.id)
  assert.equal(personal.activeId, id)
  assert.equal(work.activeId, null)
  assert.deepEqual(work.today, [old.id, current.id])
  const restored = tabById(data, old.id)!
  assert.equal(restored.restoredFrom, ticket)
  assert.ok(restored.receivedAt! >= before)
  assert.deepEqual(autoArchive(data, restored.receivedAt! + 12 * HOUR - 1, new Set([current.id])), [])
  assert.deepEqual(autoArchive(data, restored.receivedAt! + 12 * HOUR, new Set([current.id])), [old.id])
  validateWorkspace(data)
})

test('a live page hint survives an unrelated edit without enumerating the sidebar', () => {
  const data = createWorkspace()
  const destination = { spaceId: data.lastSpaceId, zone: 'today' } as const
  const left = openTab(data, 'https://left.test/', destination)
  const right = openTab(data, 'https://right.test/', destination)
  const page = right.activePage
  const start = freeze(data, true)
  assert.equal(findPage(start, page)?.tab, right)
  const changed = produce(start, (d) => {
    const tab = d.items[left.id]
    if (tab.kind === 'tab') tab.name = 'Edited'
  })
  let scans = 0
  const items = new Proxy(changed.items, {
    ownKeys(target) {
      scans++
      return Reflect.ownKeys(target)
    },
  })
  const next = { ...changed, items }
  for (let i = 0; i < 6; i++) assert.equal(findPage(next, page)?.tab, right)
  assert.equal(scans, 0)
  // Never trust a hint for an item that has changed or disappeared.
  const edited = { ...changed, items: { ...changed.items } }
  delete edited.items[right.id]
  assert.equal(findPage(edited, page), undefined)
  edited.items[right.id] = right
  assert.equal(findPage(edited, page)?.tab, right)
})

test('page ownership is valid both in a frozen workspace and during edits which move a live pane', () => {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const destination = { spaceId, zone: 'today' } as const
  const left = openTab(data, 'https://left.test/', destination)
  const right = openTab(data, 'https://right.test/', destination)
  const page = right.activePage
  const start = freeze(data, true)
  assert.equal(findPage(start, page)?.tab, right)
  const split = produce(start, (d) => {
    assert.equal(findPage(d, page)?.tab.id, right.id)
    assert.equal(combine(d, left.id, right.id, 'horizontal', false, spaceId), true)
    const p = findPage(d, page)!
    assert.equal(p.tab.id, left.id)
    p.page.title = 'Edited in place'
    const extra = openTab(d, 'https://other.test/', destination)
    assert.equal(findPage(d, extra.activePage)?.tab.id, extra.id)
  })
  assert.equal(findPage(start, page)?.tab.id, right.id)
  assert.equal(findPage(split, page)?.tab.id, left.id)
  const apart = produce(split, (d) => {
    const moved = separatePage(d, left.id, page, spaceId)!
    assert.equal(findPage(d, page)?.tab.id, moved)
    findPage(d, page)!.page.muted = true
    closeItem(d, moved, spaceId)
    assert.equal(findPage(d, page), undefined)
  })
  assert.equal(findPage(split, page)?.page.title, 'Edited in place')
  assert.equal(findPage(apart, page), undefined)
  validateWorkspace(apart)
})

test('Archive falls back to the source Space when a routing destination has gone away', () => {
  const data = createWorkspace()
  const work = data.spaces[1]
  const tab = openTab(data, 'https://museum.example/', { spaceId: work.id, zone: 'today' })
  closeItem(data, tab.id, work.id)
  assert.equal(restore(data, data.archive[0].id, 'deleted', 'library'), tab.id)
  assert.equal(work.today[0], tab.id)
  validateWorkspace(data)
})

test('cross-Profile Archive Restore requires matching approval and carries only URLs and pane layout', () => {
  const data = createWorkspace()
  const [home, work] = data.spaces
  const office = newProfile('Office')
  data.profiles.push(office)
  work.profileId = office.id
  const tab = openTab(
    data,
    'https://museum.example/',
    { spaceId: home.id, zone: 'today' },
    'Private name',
  )
  const second = openTab(data, 'https://garden.example/', { spaceId: home.id, zone: 'today' })
  const savedPage = second.pages[0]
  assert.ok(combine(data, tab.id, second.id, 'vertical', false, home.id))
  tab.weights = [0.4, 0.6]
  tab.axis = 'vertical'
  tab.activePage = savedPage.id
  tab.name = 'Research'
  savedPage.zoom = 1.5
  savedPage.favicon = 'https://garden.example/private.png'
  closeItem(data, tab.id, home.id)
  const ticket = data.archive[0].id
  for (const approval of [undefined, home.profileId]) {
    assert.equal(restore(data, ticket, work.id, 'library', approval), undefined)
    assert.equal(data.archive[0].id, ticket)
  }
  const id = restore(data, ticket, work.id, 'library', office.id)!
  const fresh = tabById(data, id)!
  assert.notEqual(fresh.id, tab.id)
  assert.equal(fresh.name, undefined)
  assert.equal(fresh.axis, 'vertical')
  assert.deepEqual(fresh.weights, [0.4, 0.6])
  assert.equal(activePage(fresh).url, savedPage.url)
  assert.notEqual(activePage(fresh).id, savedPage.id)
  assert.equal(activePage(fresh).zoom, undefined)
  assert.equal(activePage(fresh).favicon, undefined)
  assert.equal(work.today[0], id)
  assert.equal(data.archive.length, 0)
  validateWorkspace(data)
})
