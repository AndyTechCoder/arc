// Run separately from the unit tests. These fixtures need up to 200 MB
// of temporary storage and use the standalone importer's 512 MB JS heap.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { readHistorySource } from '../../src/main/historySource'
import { base, chromiumTime } from '../chromiumHistory'

const scenario = process.argv[2] || 'repeated'
const visits = 2_000_000
const pages = scenario === 'repeated' ? 2 : scenario === 'distinct' ? visits : 0
if (!pages) throw Error('Choose repeated or distinct.')
const root = mkdtempSync(join(tmpdir(), 'arc-large-history-'))
const path = join(root, 'History')
const address = (i: number) => 'https://e.test/' + (1 + ((i - 1) % pages))
const report = (stage: string) => {
  const mb = (n: number) => Math.round(n / 1024 ** 2)
  const { heapUsed, rss } = process.memoryUsage()
  console.log(
    stage,
    Math.round(performance.now() - start) + ' ms',
    mb(heapUsed) + ' MiB heap',
    mb(rss) + ' MiB resident',
  )
}
const start = performance.now()
try {
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      CREATE TABLE urls(id INTEGER PRIMARY KEY, url TEXT, title TEXT, hidden INTEGER);
      CREATE TABLE visits(id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER, transition INTEGER, from_visit INTEGER);
      BEGIN;
      WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<${pages})
      INSERT INTO urls SELECT i,'https://e.test/'||i,'T'||i,0 FROM seq;
      WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<${visits})
      INSERT INTO visits SELECT i,1+((i-1)%${pages}),${chromiumTime(base)}+i*1000,i%2,i-1 FROM seq;
      COMMIT;`)
  } finally {
    db.close()
  }
  const original = statSync(path)
  report(scenario)
  const data = readHistorySource(path)
  report('scanned')
  assert.deepEqual(data.preview, {
    pages,
    visits,
    links: visits - 1,
    first: base + 1,
    last: base + visits,
  })
  assert.equal(data.visitTitle(address(visits), base + visits), 'T' + pages)
  let count = 0
  for (const row of data.rows()) {
    const n = row.time - base
    assert.equal(row.url, address(n))
    assert.equal(row.transition, n % 2 ? 'typed' : undefined)
    count++
  }
  assert.equal(count, visits)
  report('visits')
  let previous = base + 1
  for (const batch of data.referrals()) {
    for (const link of batch) {
      assert.equal(link.fromTime, previous)
      assert.equal(link.time, previous + 1)
      assert.equal(link.fromURL, address(previous - base))
      assert.equal(link.url, address(previous - base + 1))
      previous = link.time
    }
  }
  assert.equal(previous, base + visits)
  assert.deepEqual(readdirSync(root), ['History'])
  assert.equal(statSync(path).size, original.size)
  assert.equal(statSync(path).mtimeMs, original.mtimeMs)
  report('links')
} finally {
  rmSync(root, { recursive: true, force: true })
}
