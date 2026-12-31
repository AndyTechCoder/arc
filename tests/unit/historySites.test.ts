import test from 'node:test'
import assert from 'node:assert/strict'
import { importedSites } from '../../src/main/importedSites'
import { historySite } from '../../src/shared/historySite'
import { addSuggestedTabs, suggestedTabs } from '../../src/shared/suggestedTabs'
import {
  createWorkspace,
  MAX_FAVORITES,
  newProfile,
  newSpace,
  openTab,
  tabById,
  validateWorkspace,
} from '../../src/shared/workspace'

const github = 'https://github.com/'
const mail = 'https://mail.google.com/'
const calendar = 'https://calendar.google.com/'
const yt = 'https://www.youtube.com/'
const sites = [mail, github, calendar, yt]
const date = (age: number) => new Date(2026, 2, 10 - age, 12).getTime()
const visit = (url: string, age: number) => ({ url, time: date(age), title: 'Private page' })

test('rank recently recurring sites by local calendar day, including on both sides of daylight saving', () => {
  const candidates = importedSites(date(0))
  for (let n = 0; n < 800; n++) candidates.add({ ...visit(mail, 0), time: date(0) - n })
  for (const age of [2, 1, 0]) candidates.add(visit(calendar + '?q=test#draft', age))
  for (const age of [0, 1]) {
    candidates.add(visit(yt + 'watch?v=test', age))
    candidates.add({ ...visit(github + 'sample/repo', age), transition: 'typed' })
  }
  for (const age of [0, 30, 31, -1]) candidates.add(visit('https://unused.org/', age))
  for (const age of [1, 29]) candidates.add(visit('https://www.example.org/private', age))
  candidates.add(visit('https://example.org/account', 0))
  assert.deepEqual(candidates.suggestions(), [calendar, github, 'https://example.org/', yt])
})

test('suggestions contain no page paths, titles, query strings, local addresses, sign-in or form destinations', () => {
  const candidates = importedSites(date(0))
  for (const url of [
    'http://example.org/',
    'file:///home/visitor',
    'https://localhost/',
    'https://intrAnet/',
    'https://[::1]/',
    'https://10.2.3.4/',
    'https://www.example.test/',
    'https://user:pass@github.com/',
    'https://example.org:8080/',
    'https://accounts.google.com/',
    'https://sso.example.com/',
    'https://local.github.io/',
    'https://com/',
    'https://example.org./',
  ]) {
    assert.equal(historySite(url), undefined, url)
  }
  for (const age of [0, 1]) {
    for (const transition of [
      'generated',
      'form_submit',
      'auto_toplevel',
      'reload',
      'keyword',
      'keyword_generated',
    ] as const) {
      candidates.add({ ...visit(github, age), transition })
    }
    candidates.add({ ...visit(mail + 'u/0/#inbox', age), transition: 'auto_bookmark' })
    candidates.add(visit(calendar + 'events?code=test', age))
  }
  assert.deepEqual(candidates.suggestions(), [mail, calendar])
})

test('bound results for large imports and exclude already open, hidden and navigated pins in the same Profile', () => {
  const candidates = importedSites(date(0))
  for (let i = 0; i < 80; i++) {
    for (const age of [1, 0]) candidates.add(visit('https://site-' + i + '.example.org/', age))
  }
  assert.equal(candidates.suggestions().length, 24)
  const data = createWorkspace()
  const [personal, work] = data.spaces
  const p = data.profiles[0].id
  const pinned = openTab(
    data,
    github + 'sample',
    { spaceId: personal.id, folderId: personal.pinned[1], zone: 'pinned' },
    '',
    false,
  )
  pinned.pages[0].url = calendar + 'day'
  openTab(data, 'https://youtube.com/watch', { spaceId: work.id, zone: 'today' })
  const other = newProfile('Other')
  data.profiles.push(other)
  const extra = newSpace('Private', other.id)
  data.spaces.push(extra)
  openTab(data, mail, { spaceId: extra.id, zone: 'favorites' })
  const result = suggestedTabs(data, p, [
    ...sites,
    mail,
    'https://www.mail.google.com/',
    'https://example.com/temporary',
  ])
  assert.deepEqual(result?.offered, [{ url: mail, name: 'Gmail', host: 'mail.google.com' }])
  assert.deepEqual(
    result?.spaces.map((s) => s.id),
    [personal.id, work.id],
  )
  assert.equal(suggestedTabs(data, 'unknown', sites), undefined)
  assert.equal(suggestedTabs(data, other.id, [mail]), undefined)
  assert.equal(suggestedTabs(data, other.id, candidates.suggestions())?.offered.length, 12)
})

test('apply a reviewed choice as sleeping tabs in the intended Profile and Space without changing focus', () => {
  const data = createWorkspace()
  const [personal, work] = data.spaces
  const [p] = data.profiles
  const before = [data.lastSpaceId, personal.activeId, work.activeId]
  assert.equal(
    addSuggestedTabs(
      data,
      p.id,
      work.id,
      sites,
      new Map([
        [mail, 'favorites'],
        [calendar, 'pinned'],
      ]),
    ),
    true,
  )
  assert.deepEqual([data.lastSpaceId, personal.activeId, work.activeId], before)
  const fav = tabById(data, p.favorites[0])!
  const pin = tabById(data, work.pinned[0])!
  assert.equal(fav.sleeping, true)
  assert.equal(pin.sleeping, true)
  assert.equal(fav.pages[0].home?.url, mail)
  assert.equal(pin.pages[0].home?.url, calendar)
  assert.equal(pin.pages[0].title, 'Google Calendar')
  validateWorkspace(data)
})

test('decline the entire change when another window takes a slot, adds a site, or moves a Space', () => {
  const data = createWorkspace()
  const [personal, work] = data.spaces
  const [p] = data.profiles
  const other = newProfile('Other')
  data.profiles.push(other)
  work.profileId = other.id
  openTab(data, mail, { spaceId: personal.id, zone: 'pinned' })
  for (let i = 0; i < MAX_FAVORITES; i++) {
    openTab(data, 'https://site-' + i + '.example.org/', { spaceId: personal.id, zone: 'favorites' })
  }
  const before = structuredClone(data)
  assert.equal(addSuggestedTabs(data, p.id, work.id, sites, new Map([[calendar, 'pinned']])), false)
  for (const invalid of [mail, 'https://example.org/', github + 'user']) {
    assert.equal(
      addSuggestedTabs(
        data,
        p.id,
        personal.id,
        sites,
        new Map([
          [calendar, 'pinned'],
          [invalid, 'pinned'],
        ]),
      ),
      false,
    )
  }
  assert.equal(
    addSuggestedTabs(
      data,
      p.id,
      personal.id,
      sites,
      new Map([
        [calendar, 'pinned'],
        [github, 'favorites'],
      ]),
    ),
    false,
  )
  assert.deepEqual(data, before)
  assert.equal(addSuggestedTabs(data, p.id, personal.id, sites, new Map([[calendar, 'pinned']])), true)
  assert.deepEqual(personal.today, [])
})

test('a redirect can count as a day of use without taking the bonus of a direct visit', () => {
  const candidates = importedSites(date(0))
  for (const age of [1, 2]) {
    candidates.add({ ...visit(mail, age), transition: 'typed', indirect: true })
    candidates.add({ ...visit(github, age), transition: 'auto_bookmark', indirect: true })
    candidates.add({ ...visit(yt, age), transition: 'typed' })
  }
  assert.deepEqual(candidates.suggestions(), [yt, github, mail])
})
