import test from 'node:test'
import assert from 'node:assert/strict'
import { recentEntries, sessionLimit, sessionPreview } from '../../src/shared/extensionSessions'
import { pageFor, tabFor } from '../../src/shared/workspace'
import type { ArchiveEntry } from '../../src/shared/types'

function row(i: number, url = 'https://news.example/' + i): ArchiveEntry {
  return {
    id: 'closed-' + i,
    when: 1700345012789 - i * 1000,
    profileId: 'work',
    tab: tabFor(pageFor(url, 'Article ' + i)),
    from: { spaceId: 'news', zone: 'today', index: i },
    reason: 'closed',
  }
}

test('recently closed lists allow zero to 25 and reject coercion', () => {
  assert.equal(sessionLimit(undefined), 25)
  assert.equal(sessionLimit({}), 25)
  for (const maxResults of [0, 1, 24, 25]) assert.equal(sessionLimit({ maxResults }), maxResults)
  for (const maxResults of [-1, 0.5, 26, NaN, '2', null])
    assert.throws(() => sessionLimit({ maxResults }))
  for (const input of ['25', null, []]) assert.throws(() => sessionLimit(input))
})

test('the 25 entries are taken after isolating Profiles, transient views and non-web pages', () => {
  const valid = Array.from({ length: 35 }, (_, i) => row(i))
  const mixed = row(0)
  mixed.tab.pages.push(pageFor('arc://note/private'))
  const archive: ArchiveEntry[] = [
    { ...row(40), profileId: 'personal' },
    { ...row(41), reason: 'peek' },
    { ...row(42), reason: 'little' },
    { ...row(43), reason: 'removed' },
    row(44, 'file:///Documents/story'),
    row(45, 'https://name@example.com/'),
    row(46, 'arc://history'),
    row(47, 'chrome-extension://sample/setup.html'),
    mixed,
    ...valid,
  ]
  assert.deepEqual(recentEntries(archive, 'work'), valid.slice(0, 25))
  assert.deepEqual(recentEntries(archive, 'personal'), [archive[0]])
  assert.deepEqual(recentEntries(archive, 'absent'), [])
})

test('a split exposes only its selected web page with site access and no private metadata', () => {
  const split = row(7)
  const page = pageFor('https://docs.example/plan', 'Team plan', 'data:image/png;base64,private')
  split.tab.pages.push(page)
  split.tab.activePage = page.id
  split.from.zone = 'pinned'
  const visible = (url: string) => url.startsWith('https://docs.example/')
  const flags = { sessionId: 'handle', active: false, index: 7, pinned: true }
  assert.deepEqual(
    sessionPreview(split, 'handle', () => false),
    { lastModified: 1700345005, tab: flags },
  )
  const allowed = { ...flags, url: page.url, title: page.title }
  assert.deepEqual(sessionPreview(split, 'handle', visible).tab, allowed)
  page.favicon = 'https://other.example/secret'
  assert.deepEqual(sessionPreview(split, 'handle', visible).tab, allowed)
  page.favicon = 'https://docs.example/favicon.ico'
  assert.deepEqual(sessionPreview(split, 'handle', visible).tab, {
    ...allowed,
    favIconUrl: page.favicon,
  })
})
