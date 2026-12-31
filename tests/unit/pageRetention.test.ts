import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createWorkspace,
  HOUR,
  newProfile,
  makeFolder,
  openTab,
  pageFor,
  autoArchive,
} from '../../src/shared/workspace'
import { batteryState, savingPower } from '../../src/shared/battery'
import {
  departingPages,
  keepAlive,
  livePages,
  pagesToSleep,
  tabsForPages,
} from '../../src/shared/pageRetention'

test('the keepalive families distinguish product paths, host names and explicit Notion variants', () => {
  const cases = [
    'twitter.com/a',
    'app.slack.com/client/T/C',
    'mail.google.com/mail/u/1',
    'calendar.google.co.uk/calendar/u/1',
    'notion.so/work',
    'app.notion.com/',
    'www.dropbox.com',
    'aws.amazon.com/',
    'open.spotify.com/track/a',
    'linear.app/org',
    'instagram.com',
    'www.messenger.com',
    'facebook.com',
    'web.whatsapp.com',
    'sentry.io',
    'figma.com/file/a',
    'docs.google.com/document/d/1',
    'docs.google.com/presentation/d/1',
    'docs.google.com/spreadsheets/d/1',
    'outlook.live.com/mail',
    'outlook.live.com/calendar',
    'stg.notion.so/',
    'dev.notion.so/',
    'www.notion.so/',
  ]
  for (const test of cases) assert.equal(keepAlive('https://' + test), true, test)
  const other = [
    'mail.google.com/info',
    'mail.google.com/mailroom',
    'app.slack.com',
    'notion.so.example.com',
    'other.notion.so',
    'example.com/docs.google.com/document',
    'figma.com/files',
    'docs.google.com/forms',
    'open.spotify.com@other.test/',
    'calendar.google.com.something.net/calendar',
  ]
  for (const test of other) assert.equal(keepAlive('https://' + test), false, test)
  assert.equal(keepAlive('arc://newtab'), false)
})
test('a document still belongs to its Profile through a collapsed folder, a split or shared Favorites', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const pin = { spaceId: space.id, zone: 'pinned' } as const
  const folder = makeFolder(data, pin, 'Testing')!
  const tab = openTab(data, 'https://example.org', { ...pin, folderId: folder })
  tab.pages.push(pageFor('https://www.notion.so/document'))
  const favorite = openTab(data, 'https://linear.app/team', { ...pin, zone: 'favorites' })
  const pages = [...tab.pages, ...favorite.pages].map((p) => p.id)
  const awake = Object.fromEntries(pages.map((id) => [id, { lastUsed: 0, profileId: space.profileId }]))
  assert.deepEqual(livePages(data, awake), new Set(pages))
  assert.deepEqual(tabsForPages(data, new Set(pages)).sort(), [tab.id, favorite.id].sort())
  const different = newProfile('Another')
  data.profiles.push(different)
  space.profileId = different.id
  assert.deepEqual(livePages(data, awake), new Set([favorite.pages[0].id]))
  data.spaces[1].profileId = different.id
  assert.deepEqual(livePages(data, awake), new Set())
})
test('an inactive marker survives reparenting but not a reset, a closed pin or a Profile change', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const tab = openTab(data, 'https://example.test/one', { spaceId: space.id, zone: 'pinned' })
  const page = tab.pages[0]
  const inactive = { [page.id]: { profileId: space.profileId, discardedURL: page.url } }
  const same = new Set([page.id])
  assert.deepEqual(livePages(data, inactive), same)
  space.pinned = space.pinned.filter((id) => id !== tab.id)
  data.profiles[0].favorites.push(tab.id)
  assert.deepEqual(livePages(data, inactive), same)
  tab.sleeping = true
  assert.deepEqual(livePages(data, inactive), new Set())
  tab.sleeping = false
  page.url = 'https://example.test/two'
  assert.deepEqual(livePages(data, inactive), new Set())
  page.url = inactive[page.id].discardedURL
  const another = newProfile('Other')
  data.profiles.push(another)
  data.spaces[1].profileId = another.id
  data.profiles[0].favorites = data.profiles[0].favorites.filter((id) => id !== tab.id)
  another.favorites.push(tab.id)
  assert.deepEqual(livePages(data, inactive), new Set())
})
test('Memory Saver uses both page and tab recency and leaves older Today items eligible for Auto-Archive', () => {
  const data = createWorkspace()
  const pos = { spaceId: data.lastSpaceId, zone: 'today' } as const
  const today = [
    'https://example.org/a',
    'https://example.org/b',
    'https://example.org/c',
    'https://app.notion.com/',
    'https://example.org/active',
  ].map((url) => openTab(data, url, pos))
  const now = Date.now()
  const protectedIds = new Set([today[1].id, today[4].id])
  const awake = Object.fromEntries(
    today.map((tab, i) => {
      tab.lastActive = now - HOUR
      return [tab.pages[0].id, { lastUsed: i === 2 ? now : now - HOUR, profileId: data.profiles[0].id }]
    }),
  )
  assert.deepEqual(pagesToSleep(data, awake, protectedIds, now), [today[0].pages[0].id])
  const keep = today[0].pages[0].id
  const runtime = { ...awake[keep], autoDiscardable: false }
  const retained = { ...awake, [keep]: runtime }
  assert.deepEqual(pagesToSleep(data, retained, protectedIds, now), [])
  assert.deepEqual(pagesToSleep(data, retained, protectedIds, now, true), [])
  runtime.autoDiscardable = true
  assert.deepEqual(pagesToSleep(data, retained, protectedIds, now), [keep])
  data.settings.sleepMinutes = 0
  assert.deepEqual(pagesToSleep(data, awake, protectedIds, now), [])
  assert.deepEqual(
    new Set(autoArchive(data, now + 12 * HOUR, protectedIds)),
    new Set([today[0].id, today[2].id, today[3].id]),
  )
})

test('Energy Saver respects charging, thresholds, disabled sleep and the current protected set', () => {
  const data = createWorkspace()
  const saving = (charge: number, charging = false) =>
    savingPower({ data, battery: batteryState(charging, charge) })
  for (const level of [-1, 0.201, 0.75, 1, 1.1, NaN, Infinity]) assert.equal(saving(level), false)
  for (const level of [0, 0.085, 0.199, 0.2]) {
    assert.equal(saving(level), true)
    assert.equal(saving(level, true), false)
  }
  data.settings.saveWhenUnplugged = true
  assert.equal(saving(0.95), true)
  assert.equal(saving(0.95, true), false)
  data.settings.energySaver = false
  assert.equal(saving(0.05), false)
  data.settings.energySaver = true
  const pos = { spaceId: data.lastSpaceId, zone: 'today' } as const
  const background = openTab(data, 'https://example.org/idle', pos)
  const active = openTab(data, 'https://example.org/background', pos)
  const chat = openTab(data, 'https://app.slack.com/client/T', pos)
  const now = Date.now()
  const awake = Object.fromEntries(
    [background, active, chat].map((tab) => {
      tab.lastActive = now - 6 * 60000
      return [tab.pages[0].id, { lastUsed: tab.lastActive, profileId: data.profiles[0].id }]
    }),
  )
  const check = (power: boolean) => pagesToSleep(data, awake, new Set([active.id]), now, power)
  assert.deepEqual(check(false), [])
  assert.deepEqual(check(true), [background.pages[0].id])
  data.settings.sleepMinutes = 0
  assert.deepEqual(check(true), [])
})
test('editing history keeps guests through same-Profile moves and asks about every removed pane and Peek', () => {
  const data = createWorkspace()
  const [first, other] = data.spaces
  const tab = openTab(data, 'https://docs.example/', { spaceId: first.id, zone: 'today' })
  const b = pageFor('https://mail.example/')
  tab.pages.push(b)
  const previews = new Map([[tab.id, 'preview']])
  const next = structuredClone(data)
  next.spaces[0].today = []
  next.spaces[1].today = [tab.id]
  assert.deepEqual(departingPages(data, next, previews), { pages: [], tabs: [] })
  const moved = next.items[tab.id]
  if (moved.kind !== 'tab') assert.fail('expected a tab')
  moved.pages.pop()
  assert.deepEqual(departingPages(data, next, previews), { pages: [b.id], tabs: [] })
  const fresh = newProfile('Other')
  next.profiles.push(fresh)
  next.spaces[1].profileId = fresh.id
  const all = ['preview', tab.activePage, b.id]
  assert.deepEqual(departingPages(data, next, previews), { pages: all, tabs: [tab.id] })
  next.spaces[1].profileId = other.profileId
  moved.sleeping = true
  assert.deepEqual(departingPages(data, next, previews), { pages: all, tabs: [tab.id] })
  moved.sleeping = false
  moved.pages[0].url = 'https://docs.example/elsewhere'
  assert.deepEqual(departingPages(data, next, previews), { pages: all.slice(1), tabs: [] })
  next.spaces[1].today = []
  assert.deepEqual(departingPages(data, next, previews), { pages: all, tabs: [tab.id] })
})
test('Memory Saver levels have separate inactivity and revisit thresholds and respect Energy Saver', () => {
  const data = createWorkspace()
  const tab = openTab(data, 'https://study.example/page', { spaceId: data.lastSpaceId, zone: 'today' })
  const start = Date.now()
  tab.lastActive = start
  const page = tab.pages[0].id
  const live = { profileId: data.profiles[0].id, lastUsed: start, revisits: 0 }
  const at = (age: number, power = false) =>
    pagesToSleep(data, { [page]: live }, new Set(), start + age, power)
  for (const [level, hours, returns] of [
    [0, 6, 5],
    [1, 4, 15],
    [2, 2, 15],
  ] as const) {
    data.settings.memorySaver = { level, enabled: true }
    live.revisits = returns
    assert.deepEqual(at(hours * HOUR - 1), [])
    assert.deepEqual(at(hours * HOUR), [page])
    assert.deepEqual(at(5 * 60000, true), [page])
    live.revisits++
    assert.deepEqual(at(7 * HOUR), [])
    assert.deepEqual(at(7 * HOUR, true), [])
    live.revisits = 0
    data.settings.memorySaver.enabled = false
    assert.deepEqual(at(7 * HOUR), [])
    assert.deepEqual(at(7 * HOUR, true), [])
  }
  data.settings.memorySaver = { level: 'timer', enabled: true }
  live.revisits = 16
  assert.deepEqual(at(30 * 60000), [page])
})
