import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { historyFailure, readHistorySource } from '../../src/main/historySource'
import { LibraryDB } from '../../src/main/storage'
import { garden, base, last, createHistoryFile } from '../chromiumHistory'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'arc-history-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'History ? #% 🕰')
  createHistoryFile(path)
  return { dir, path }
}

test('Chromium timestamps, redirects, subframes, hidden addresses and credentialed URLs are filtered in a read-only preview', (t) => {
  const { dir, path } = fixture(t)
  const before = readFileSync(path)
  const info = readHistorySource(path)
  assert.deepEqual(info.preview, { pages: 2, visits: 4, first: base, last })
  assert.deepEqual(
    [...info.rows()].map((v) => [v.url, v.time]),
    [
      [garden, base],
      [garden, last],
      ['https://journals.example/rome', base + 20],
      ['https://journals.example/rome', base + 40],
    ],
  )
  assert.deepEqual(before, readFileSync(path))
  assert.equal(readdirSync(dir).length, 1)
})

test('merging old visits preserves a newer title and icon, same-day counts, independent Profiles and per-day removal', (t) => {
  const { path } = fixture(t)
  const db = new LibraryDB()
  t.after(() => db.close())
  const rows = [...readHistorySource(path).rows()]
  const favicon = 'data:image/png;base64,XYZ'
  db.visit('a', { title: 'Updated', url: garden, favicon }, true, last + 30)
  assert.equal(db.visits.merge('a', rows), 4)
  assert.equal(db.visits.merge('a', rows), 0)
  assert.equal(db.history('b').length, 0)
  assert.equal(db.visits.merge('b', rows), 4)
  assert.equal(db.history('b')[0].title, 'Orto Botanico')
  assert.equal(db.history('b')[0].visits, 2)
  assert.deepEqual(
    { ...db.history('a')[0] },
    {
      title: 'Updated',
      favicon,
      lastVisit: last + 30,
      visits: 3,
      url: garden,
    },
  )
  const page = db.visits.list({ profileId: 'a' })
  assert.equal(page.total, 3)
  assert.deepEqual(
    page.entries.map((x) => [x.title, x.visits]),
    [
      ['Updated', 2],
      ['A Roman Holiday', 2],
      ['Orto Botanico', 1],
    ],
  )
  db.visits.forget('a', [page.entries[0]])
  assert.equal(db.history('a', 'gardens')[0].title, 'Orto Botanico')
  assert.equal(db.history('b')[0].visits, 2)
  assert.equal(db.visits.merge('a', rows), 1)
  assert.equal(db.history('a', 'gardens')[0].visits, 2)
})

test('rejects symlinks, active write-ahead logs, views and generated columns without exposing the path', (t) => {
  const { dir, path } = fixture(t)
  const reject = (path: string) => {
    assert.throws(
      () => readHistorySource(path),
      (error) => !historyFailure(error).includes(dir),
    )
  }
  if (process.platform !== 'win32') {
    const link = join(dir, 'alias')
    symlinkSync(path, link)
    reject(link)
  }
  const file = new DatabaseSync(path)
  try {
    file.exec(`ALTER TABLE urls RENAME TO saved; CREATE VIEW urls AS SELECT * FROM saved;`)
    reject(path)
    file.exec(
      `DROP VIEW urls; CREATE TABLE urls(id INTEGER PRIMARY KEY,url TEXT,title TEXT GENERATED ALWAYS AS ('title'),hidden INTEGER)`,
    )
    reject(path)
    file.exec('DROP TABLE urls; ALTER TABLE saved RENAME TO urls;')
  } finally {
    file.close()
  }
  writeFileSync(path + '-wal', 'active')
  assert.throws(() => readHistorySource(path), /Quit the source browser/)
  const invalid = join(dir, 'invalid')
  writeFileSync(invalid, 'no database')
  reject(invalid)
})
