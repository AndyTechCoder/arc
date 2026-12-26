import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LibraryDB } from '../../src/main/storage'
import { cardImageSize, cardPrint, validCardDate } from '../../src/shared/cardDesign'
import { localDay, membership } from '../../src/shared/membership'

test('membership is local to the library and never written by a private window', () => {
  const folder = mkdtempSync(join(tmpdir(), 'membership-'))
  try {
    const first = new LibraryDB(folder)
    assert.equal(first.firstDay, localDay())
    first.put('firstDay', '2023-07-01')
    first.close()
    const next = new LibraryDB(folder)
    assert.equal(next.firstDay, '2023-07-01')
    next.close()
    const privateDB = new LibraryDB()
    assert.equal(privateDB.firstDay, undefined)
    assert.equal(privateDB.get('firstDay', null), null)
    privateDB.close()
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('card stamps use completed calendar months and the local anniversary', () => {
  assert.equal(localDay(new Date(2025, 0, 1, 0, 1)), '2025-01-01')
  assert.deepEqual(membership('2024-02-29', new Date(2025, 1, 27, 23, 59)), {
    joined: 'February 29, 2024',
    season: 'EARLY ’24',
    months: 11,
    years: 0,
  })
  assert.equal(membership('2024-02-29', new Date(2025, 1, 28)).years, 1)
  assert.equal(membership('2024-02-29', new Date(2028, 1, 28)).years, 3)
  assert.equal(membership('2024-02-29', new Date(2028, 1, 29)).years, 4)
  assert.equal(membership('2026-01-31', new Date(2026, 3, 30)).months, 3)
  assert.equal(membership('2026-12-01', new Date(2026, 11, 1)).season, 'LATE ’26')
  assert.equal(membership('2026-07-01', new Date(2026, 3, 3)).months, 0)
  assert.equal(membership('bad', new Date(2026, 6, 8)).joined, 'July 8, 2026')
})

test('saved prints accept a bounded portrait IHDR and edited dates must be real and no later than today', () => {
  const header = (w: number, h: number) => {
    const data = Buffer.alloc(120)
    data.write('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR', 0, 'binary')
    data.writeUInt32BE(w, 16)
    data.writeUInt32BE(h, 20)
    return data
  }
  assert.deepEqual(cardImageSize(header(2160, 3240)), { width: 2160, height: 3240 })
  assert.equal(cardImageSize(Buffer.alloc(12)), undefined)
  for (const [w, h] of [
    [0, 0],
    [720, 0],
    [1200, 480],
    [96, 144],
    [720, 2048],
    [2161, 3241],
    [0xffffffff, 0xffff],
  ]) {
    const data = header(w, h)
    assert.equal(cardImageSize(data), undefined)
    assert.equal(cardPrint('data:image/png;base64,' + data.toString('base64')), false)
  }
  assert.equal(cardPrint('https://example.test/card.png'), false)
  assert.equal(cardPrint('data:image/svg+xml;base64,' + header(720, 1080).toString('base64')), false)
  assert.ok(validCardDate('2024-02-29', '2024-02-29'))
  for (const day of ['x', '2023-02-29', '2024-05-04', '2024-02-30', '0000-02-03', '2/2/24'])
    assert.equal(validCardDate(day, '2024-02-29'), false)
})
