import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { HistoryCheckpoint } from '../../src/main/historyCheckpoint'

// Run after build. These checks exercise the same worker as the app and
// make no assumptions about disk throughput or time spent scheduling.
function fixture(t: TestContext) {
  const temp = mkdtempSync(join(tmpdir(), 'checkpoint-test-'))
  const path = join(temp, 'destination.sqlite')
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA page_size=4096;
    PRAGMA journal_mode=WAL;
    CREATE TABLE example (name TEXT, data BLOB);
    INSERT INTO example VALUES ('prior', NULL);
  `)
  const worker = new HistoryCheckpoint(db, path)
  t.after(() => {
    worker.close()
    db.close()
    rmSync(temp, { recursive: true, force: true })
  })
  const waiting = () => {
    const row = db.prepare('PRAGMA main.wal_checkpoint(NOOP)').get()!
    return Number(row.log) - Number(row.checkpointed)
  }
  const insert = () => db.exec("INSERT INTO example VALUES ('import', zeroblob(3300000))")
  return { db, worker, path, waiting, insert }
}

test('small imports keep normal commits, large batches share one background checkpoint', async (t) => {
  const { db, worker, waiting, insert } = fixture(t)
  assert.equal(worker.afterBatch(), undefined)
  insert()
  assert(waiting() >= 720)
  const pending = worker.afterBatch()
  assert(pending)
  assert.equal(worker.afterBatch(), pending)
  await pending
  assert.equal(waiting(), 0)
  assert.equal(db.prepare('PRAGMA wal_autocheckpoint').get()?.wal_autocheckpoint, 1000)
  assert.equal(
    db.prepare('SELECT length(data) bytes FROM example WHERE name=?').get('import')?.bytes,
    3300000,
  )
})

test('an active reader keeps its snapshot and a later batch can checkpoint it', async (t) => {
  const { path, worker, waiting, insert } = fixture(t)
  const reader = new DatabaseSync(path, { readOnly: true })
  const size = () => reader.prepare('SELECT count(*) n FROM example').get()?.n
  try {
    reader.exec('BEGIN')
    assert.equal(size(), 1)
    insert()
    await worker.afterBatch()
    assert.equal(size(), 1)
    assert(waiting() >= 720)
    reader.exec('COMMIT')
    await worker.afterBatch()
    assert.equal(waiting(), 0)
    assert.equal(size(), 2)
  } finally {
    reader.close()
  }
})

test('shutdown settles callers and a cancellation stays deleted across connections', async (t) => {
  const { db, worker, path, insert } = fixture(t)
  insert()
  const pending = worker.afterBatch()
  assert(pending)
  db.exec("DELETE FROM example WHERE name='import'")
  worker.close()
  await pending
  assert.equal(worker.afterBatch(), undefined)
  const check = new DatabaseSync(path, { readOnly: true })
  try {
    assert.equal(check.prepare('PRAGMA quick_check').get()?.quick_check, 'ok')
    assert.deepEqual(
      check
        .prepare('SELECT name FROM example')
        .all()
        .map((row) => row.name),
      ['prior'],
    )
  } finally {
    check.close()
  }
})
