import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { historyPriorities } from '../../src/shared/historyPriority'
import { sitePosition } from '../../src/shared/siteRanks'
import type { HistoryEntry } from '../../src/shared/types'

test('site position follows the exact web host, including known subdomains and the www alias', () => {
  assert.equal(sitePosition('https://google.com/'), 1)
  assert.equal(sitePosition('http://www.Google.com:80/sheet/a'), 1)
  assert.equal(sitePosition('https://docs.google.com/a#b'), 9)
  assert.equal(sitePosition('https://wikipedia.org/wiki/1'), 11)
  assert.equal(sitePosition('https://github.com/x/y?q=z'), 24)
  for (const url of [
    'https://google.com.attacker.test/',
    'https://www.www.google.com/',
    'https://hosted.google.com/',
    'https://google.com:8090/',
    'https://user@google.com/',
    'https://unknown.test/google.com',
    'ftp://google.com/',
    'file:///google.com',
    'arc://history',
    'google.com',
  ])
    assert.equal(sitePosition(url), undefined, url)
})

test('global site rank breaks a History tie but personal interest, typing, frequency and recency can outweigh it', () => {
  const now = Date.now()
  const guide = { title: 'Planning guide', visits: 2, lastVisit: now - 6000 }
  const popular = { ...guide, url: 'https://www.google.com/a' }
  const other = { ...guide, url: 'https://notes.test/a', lastVisit: now - 5000 }
  const pick = (a: HistoryEntry, b: HistoryEntry, rank?: ReadonlyMap<string, number>) =>
    historyPriorities([b, a], now, rank)[0].row.url
  assert.equal(pick(popular, other), popular.url)
  assert.equal(pick(popular, { ...other, url: 'https://github.com/garden' }), popular.url)
  assert.equal(pick(popular, { ...other, typedCount: 1 }), other.url)
  assert.equal(pick(popular, { ...other, visits: 3 }), other.url)
  assert.equal(pick(popular, { ...other, siteEngagement: 2 }), other.url)
  assert.equal(pick(popular, other, new Map([[other.url, 1]])), other.url)
  assert.equal(pick({ ...popular, lastVisit: now - 12 * 86400000 }, other), other.url)
  assert.equal(pick({ ...popular, url: other.url + '1' }, other), other.url)
  assert.equal(pick(popular, { ...other, url: 'http://google.com/b' }), 'http://google.com/b')
})
