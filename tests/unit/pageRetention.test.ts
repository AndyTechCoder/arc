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
import { keepAlive, livePages, pagesToSleep, tabsForPages } from '../../src/shared/pageRetention'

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
  data.settings.sleepMinutes = 0
  assert.deepEqual(pagesToSleep(data, awake, protectedIds, now), [])
  assert.deepEqual(
    new Set(autoArchive(data, now + 12 * HOUR, protectedIds)),
    new Set([today[0].id, today[2].id, today[3].id]),
  )
})
