import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { measuredSites, siteGroups, type SiteInventory } from '../../src/shared/siteInventory'
import { LibraryDB } from '../../src/main/storage'

test('All sites ranks actual origins in the right Profile without projecting browsing history into Settings', () => {
  const db = new LibraryDB()
  try {
    const origin = 'http://trip.test:8008'
    for (const path of ['/hello?private=sensitive', '/onward#part', '/onward#part']) {
      db.visit('work', { url: origin + path, title: 'A private page' })
    }
    db.visit('work', { url: 'https://history-only.test/note', title: 'History only' })
    db.visit('private', { url: 'https://shop.test/login', title: 'Hidden' })
    const counts = db.siteActivity('work')
    assert.equal(counts.get(origin), 3)
    assert.equal(counts.size, 2)
    const inventory = measuredSites(
      counts,
      [],
      [{ domain: 'trip.test', count: 3 }],
      new Map([[origin, 0]]),
      true,
    )
    assert.deepEqual(inventory.sites, [{ origin, bytes: 0, visits: 3 }])
    const groups = siteGroups(inventory, [], 'visits', '')
    assert.deepEqual(
      groups.map((g) => [g.name, g.entries.length, g.cookies]),
      [['trip.test', 1, 3]],
    )
    assert.equal(groups[0].entries[0].origin, origin)
    assert.doesNotMatch(
      JSON.stringify(inventory),
      /history-only|shop|hello|private|onward|Hidden|sensitive/,
    )
  } finally {
    db.close()
  }
})

test('All sites groups related hosts and ports, keeps private registries separate and never counts a cookie twice', () => {
  const saved = [
    'https://app.example.co.uk',
    'http://app.example.co.uk:9812',
    'https://mail.example.co.uk',
    'https://one.github.io',
    'https://two.github.io',
    'http://[::1]:8000',
    'file:///tmp/hidden',
    'https://other.invalid/private',
  ]
  const inventory = measuredSites(
    new Map(),
    saved,
    [
      { domain: 'app.example.co.uk', count: 5 },
      { domain: 'example.co.uk', count: 1 },
      { domain: 'no-address.test', count: 4 },
    ],
    new Map([
      ['https://app.example.co.uk', 150],
      ['http://app.example.co.uk:9812', 70],
      ['https://mail.example.co.uk', 2],
    ]),
    false,
  )
  const groups = siteGroups(inventory, saved, 'name', '')
  assert.deepEqual(
    new Set(groups.map((g) => g.name)),
    new Set(['example.co.uk', 'one.github.io', 'two.github.io', '[::1]', 'no-address.test']),
  )
  const group = groups.find((g) => g.name === 'example.co.uk')!
  assert.equal(group.bytes, 222)
  assert.equal(group.cookies, 6)
  assert.equal(group.entries.length, 5)
  assert.equal(group.entries.filter((row) => row.cookies && !row.origin).length, 2)
  assert.equal(groups.find((g) => g.name === 'no-address.test')!.entries[0].origin, undefined)
  const filtered = siteGroups(inventory, saved, 'storage', '  APP.EXAMPLE.CO.UK:9812 ')
  assert.deepEqual(
    filtered.map((g) => [g.name, g.cookies, g.bytes]),
    [['example.co.uk', 0, 70]],
  )
  assert.deepEqual(
    filtered[0].entries.map((row) => row.origin),
    ['http://app.example.co.uk:9812'],
  )
  assert.deepEqual(siteGroups(inventory, saved, 'name', 'missing'), [])
})

test('All sites sorts independently by visits, size and site name and observes a settings reset', () => {
  const inventory: SiteInventory = {
    sites: [
      { origin: 'https://a.test', visits: 2 },
      { origin: 'https://b.test', visits: 100, bytes: 9 },
      { origin: 'https://c.test', visits: 3, bytes: 3005 },
      { origin: 'https://d.test', visits: 5, bytes: 0 },
    ],
    cookies: [{ domain: 'd.test', count: 2 }],
    partial: true,
  }
  const saved = ['https://a.test']
  const order = (sort: 'storage' | 'visits' | 'name') =>
    siteGroups(inventory, saved, sort, '').map((g) => g.name)
  assert.deepEqual(order('name'), ['a.test', 'b.test', 'c.test', 'd.test'])
  assert.deepEqual(order('visits'), ['b.test', 'd.test', 'c.test', 'a.test'])
  assert.deepEqual(order('storage'), ['c.test', 'b.test', 'd.test', 'a.test'])
  assert.deepEqual(siteGroups(inventory, [], 'name', 'a.test'), [])
  assert.deepEqual(
    siteGroups(inventory, [], 'name', 'b.test')[0].entries.map((e) => e.bytes),
    [9],
  )
})
