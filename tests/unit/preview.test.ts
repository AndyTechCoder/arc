import test from 'node:test'
import assert from 'node:assert/strict'
import { combine, createWorkspace, makeFolder, openTab } from '../../src/shared/workspace'
import {
  folderTabs,
  previewFrame,
  previewAge,
  recentItems,
  recentService,
  recentTarget,
} from '../../src/shared/preview'

test('all descendants of a folder sort by time and match a combination of title and URL', () => {
  const data = createWorkspace('blank')
  const spaceId = data.spaces[0].id
  const folderId = makeFolder(data, { spaceId, zone: 'pinned' }, 'Design')!
  const nested = makeFolder(data, { spaceId, folderId, zone: 'pinned' }, 'Files')!
  const a = openTab(
    data,
    'https://example.test/roadmap',
    { spaceId, folderId, zone: 'pinned' },
    'Studio',
  )
  const b = openTab(
    data,
    'https://example.test/summer',
    { spaceId, folderId: nested, zone: 'pinned' },
    'Café',
  )
  a.lastActive = 100
  b.lastActive = 300
  assert.deepEqual(
    folderTabs(data, folderId).map((r) => r.title),
    ['Café', 'Studio'],
  )
  assert.equal(folderTabs(data, folderId, '  CAFE TEST/su  ')[0].tab.id, b.id)
  assert.equal(folderTabs(data, folderId, 'studio summer').length, 0)
})
test('a named split in folder search still matches the label and site of each child', () => {
  const data = createWorkspace('blank')
  const spaceId = data.spaces[0].id
  const folderId = makeFolder(data, { spaceId, zone: 'pinned' }, 'Travel')!
  const pos = { spaceId, folderId, zone: 'pinned' as const }
  const a = openTab(data, 'https://arrival.test/', pos, 'Check in')
  const b = openTab(data, 'https://departure.test/', pos, 'Train')
  b.name = 'Homeward'
  combine(data, a.id, b.id, 'horizontal', false, spaceId, { surface: 'row', kind: 'insert', index: 1 })
  a.name = 'Itinerary'
  assert.equal(folderTabs(data, folderId, 'homeward departure')[0]?.title, 'Itinerary')
  assert.equal(folderTabs(data, folderId, 'train itinerary')[0]?.tab.id, a.id)
})

test('folder placement and age intervals use the unfiltered count and whole units', () => {
  assert.deepEqual(previewFrame(300, 34, 8, 1100, 700), { left: 304, top: 18, width: 240, height: 320 })
  assert.deepEqual(previewFrame(228, 670, 1, 1024, 700), { left: 232, top: 584, width: 240, height: 98 })
  assert.equal(previewFrame(228, 200, 5, 1024, 700).height, 278)
  assert.equal(previewAge(10000, 10001), 'Just now')
  assert.equal(previewAge(1, 60001), '1 minute ago')
  assert.equal(previewAge(1, 31 * 60000 + 1), '31 minutes ago')
  assert.equal(previewAge(1, 15 * 3600000 + 1), '15 hours ago')
  assert.equal(previewAge(1, 8 * 86400000 + 1), '1 week ago')
  assert.equal(previewAge(1, 31 * 86400000 + 1), '1 month ago')
})
test('recent pages match the original service, ignore login redirects and collapse repeated visits', () => {
  assert.equal(recentService('https://team.atlassian.net/wiki/spaces/A'), 'confluence')
  assert.equal(recentService('https://team.atlassian.net/projects/A'), undefined)
  assert.equal(recentService('https://calendar.notion.so/'), undefined)
  assert.equal(recentService('https://www.figma.com/design'), 'figma')
  assert.equal(recentService('https://linear.app/abc/issue/1234'), 'linear')
  assert.equal(recentService('https://linear.app.example.com/'), undefined)
  const items = [
    'https://notion.so/oauth2callback?code=gone',
    'https://notion.so/externalintegrationauthcallback',
    'https://notion.so/samlauthcallback',
    'https://notion.so/login',
    'https://notion.so/design#intro',
    'https://notion.so/design?x=1',
    'https://figma.com/files/recent',
    'https://example.test/?next=https://notion.so/doc',
  ].map((url, index) => ({ title: 'Office – Notion', url, visits: 1, lastVisit: 100 - index }))
  assert.deepEqual(recentItems('notion', items), [{ ...items[4], title: 'Office' }])
  assert.deepEqual(recentItems('figma', items), [])
})

test('first-run folder preserves its reading order until one of its pages is visited', () => {
  const data = createWorkspace('browser')
  const folder = data.spaces[0].pinned[1]
  const rows = folderTabs(data, folder)
  assert.deepEqual(
    rows.map((row) => row.title),
    ['Learn Arc in Minutes', 'Essential Shortcuts'],
  )
  assert.equal(rows[0].tab.lastActive, rows[1].tab.lastActive)
  rows[1].tab.lastActive++
  assert.equal(folderTabs(data, folder)[0].title, 'Essential Shortcuts')
})

test('Notion pages follow the app domain move without surfacing Calendars, auth or vendor lookalikes', () => {
  const page = '038699c4bfca4b51bee4117bc8d3f040'
  const first = 'https://app.notion.com/p/Project-' + page
  assert.equal(recentService(first), 'notion')
  assert.equal(recentService('https://www.notion.so/work'), 'notion')
  assert.equal(recentService('https://studio.notion.so/projects'), 'notion')
  for (const host of [
    'calendar.notion.com',
    'calendar.notion.so',
    'app.notion.com.evil.example',
    'fakeapp.notion.com',
    'notion.com',
  ]) {
    assert.equal(recentService('https://' + host + '/pages'), undefined)
  }
  for (const url of [
    'http://app.notion.com/x',
    'https://someone@app.notion.com/p/demo',
    'https://app.notion.com:8443/work',
  ]) {
    assert.equal(recentService(url), undefined)
  }
  const items = [
    first + '#block',
    'https://www.notion.so/Project-' + page + '?pvs=2',
    'https://app.notion.com/googlepopupcallback',
    'https://app.notion.com/oauth2callback',
    'https://app.notion.com/login',
    'https://app.notion.com/new',
    'https://calendar.notion.com/today',
    'https://notion.so/design',
    'https://studio.notion.so/design',
    'https://app.notion.com/p/Trip',
  ].map((url, i) => ({ url, title: 'Page ' + i + ' – Notion', visits: 2, lastVisit: 200 - i }))
  assert.deepEqual(
    recentItems('notion', items).map((p) => p.title),
    ['Page 0', 'Page 7', 'Page 8', 'Page 9'],
  )
  assert.equal(recentItems('notion', items)[0].url, first + '#block')
})

test('a document preview must still belong to the same pinned home, Space and Profile', () => {
  const data = createWorkspace('blank')
  const spaceId = data.spaces[0].id
  data.settings.recentPreview = true
  const url = 'https://app.notion.com/p/work'
  const pin = openTab(data, url, { spaceId, zone: 'pinned' })
  const today = openTab(data, url, { spaceId, zone: 'today' })
  const query = { id: pin.id, profileId: data.profiles[0].id, service: 'notion' as const }
  assert.equal(recentTarget(data, spaceId, query), url)
  assert.equal(recentTarget(data, spaceId, { ...query, id: today.id }), undefined)
  assert.equal(recentTarget(data, spaceId, { ...query, profileId: 'other' }), undefined)
  assert.equal(recentTarget(data, spaceId, { ...query, service: 'linear' }), undefined)
  assert.equal(recentTarget(data, 'other', query), undefined)
  const other = openTab(data, 'https://example.test/', { spaceId, zone: 'pinned' })
  assert.equal(
    recentTarget(data, spaceId, { ...query, id: other.id, service: undefined as never }),
    undefined,
  )
  data.settings.recentPreview = false
  assert.equal(recentTarget(data, spaceId, query), undefined)
})
