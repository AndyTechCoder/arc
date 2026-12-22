import { writeArcFolder, addOlderDownloads } from '../arcSwitch'
import type { SwitchMessage } from '../../src/main/arcSwitch/worker'
import { Worker } from 'node:worker_threads'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { writeFileSync, mkdtempSync, readFileSync, rmSync, lstatSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomUUID, createHash } from 'node:crypto'
import { WorkspaceStore, LibraryDB } from '../../src/main/storage'
import { SwitchTransaction, readReport } from '../../src/main/arcSwitch/journal'
import { validateWorkspace } from '../../src/shared/workspace'
import { DatabaseSync } from 'node:sqlite'
// Only synthetic browser files in a private temporary directory. The test
// runs the built worker, stages acknowledged batches and reopens the store.
const scenarios = {
  standard: { visits: 150000, pins: 3500, archived: 20000, downloads: 1300, distinct: 0 },
  distinct: { visits: 500000, pins: 2000, archived: 2000, downloads: 1900, distinct: 450000 },
  limits: { visits: 1000000, pins: 29990, archived: 120000, downloads: 8800, distinct: 0 },
} as const
async function main() {
  const scenario = process.argv[2] ?? 'standard'
  if (!Object.hasOwn(scenarios, scenario)) throw Error('Choose standard, distinct or limits.')
  const {
    visits: nvis,
    pins: npins,
    archived: narc,
    downloads: ndownload,
    distinct,
  } = scenarios[scenario as keyof typeof scenarios]
  const temp = mkdtempSync(join(tmpdir(), 'bulk-arc-tests-'))
  const root = join(temp, 'Arc'),
    home = join(temp, 'Rebuilt')
  let lib: LibraryDB | undefined, thread: Worker | undefined
  const start = performance.now()
  const log = (msg: string) =>
    console.log(
      (performance.now() - start).toFixed(0) + 'ms',
      msg,
      'rss',
      Math.round(process.memoryUsage.rss() / 1048576) + 'MB',
    )
  try {
    writeArcFolder(root, nvis - 4)
    addOlderDownloads(root, ndownload)
    if (distinct) {
      const n = distinct
      const db = new DatabaseSync(join(root, 'User Data/Default/History'))
      db.exec(
        'BEGIN; WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<' +
          n +
          ") INSERT INTO urls SELECT i+6,'https://u.test/'||i,'Page '||i,0 FROM n; UPDATE visits SET url=(id % " +
          n +
          ')+7 WHERE id>16; COMMIT',
      )
      db.close()
    }
    const path = join(root, 'StorableSidebar.json'),
      a = join(root, 'StorableArchiveItems.json')
    const sidebar = JSON.parse(readFileSync(path, 'utf8'))
    const items = sidebar.sidebar.containers[1].items
    for (let i = 0; i < npins; i++) {
      const id = 'extra' + i
      items.pin.childrenIds.push(id)
      items[id] = {
        title: 'Study ' + i,
        data: { tab: { savedURL: 'https://large.test/' + i, savedTitle: 'Test ' + i } },
      }
    }
    writeFileSync(path, JSON.stringify(sidebar))
    const older = 'StorableSidebar.2026-03-11-09-10-12-858.json'
    const review = process.argv.includes('--review')
    if (review) writeFileSync(join(root, older), JSON.stringify(sidebar))
    const archived = JSON.parse(readFileSync(a, 'utf8')).items[0]
    writeFileSync(
      a,
      JSON.stringify({
        items: Array.from({ length: narc }, (_, i) => ({
          ...archived,
          archivedAt: archived.archivedAt - i,
        })),
      }),
    )
    const hash = () =>
      readdirSync(root, { recursive: true, encoding: 'utf8' }).flatMap((name) => {
        const f = join(root, name)
        const s = lstatSync(f)
        return s.isFile()
          ? [name, s.size, s.mtimeMs, createHash('sha256').update(readFileSync(f)).digest('hex')]
          : []
      })
    const before = hash()
    const store = new WorkspaceStore(home)
    lib = new LibraryDB(home)
    let ticket = randomUUID()
    const versions = review ? [older, 'StorableSidebar.json', older] : []
    let expected = 'StorableSidebar.json'
    const worker = new Worker(resolve('dist/arc-switch.cjs'), {
      workerData: { root, standard: join(temp, 'live'), preferences: '', ticket, setup: true },
      resourceLimits: { maxOldGenerationSizeMb: 1200 },
    })
    thread = worker
    let tx: SwitchTransaction | undefined,
      visitCount = 0,
      maxBlock = 0
    log('source ready')
    await new Promise<void>((done, fail) => {
      worker.once('error', fail)
      worker.once('exit', () => fail(Error('Worker exited before acknowledgement.')))
      worker.on('message', (m: SwitchMessage) => {
        try {
          if ('error' in m) throw Error(m.error)
          if ('progress' in m) return
          if ('preview' in m) {
            const { profiles, defaults } = m.preview
            log('preview ' + JSON.stringify(profiles[0].counts))
            assert.equal(profiles[0].counts.history, nvis)
            assert.equal(profiles[0].counts.downloads, ndownload + 1)
            assert.equal(profiles[0].counts.archive, narc)
            assert.equal(m.preview.ticket, ticket)
            assert.equal(m.preview.sidebarFile, expected)
            const next = versions.shift()
            if (next) {
              assert(m.preview.sidebarVersions?.some((v) => v.name === next))
              ticket = randomUUID()
              expected = next
              worker.postMessage({ sidebar: next, ticket })
              return
            }
            worker.postMessage({
              choice: {
                ticket,
                profiles: profiles.map((p) => p.id),
                categories: defaults,
                reopen: false,
              },
            })
            return
          }
          if ('bundle' in m) {
            log('bundle ' + Object.keys(m.bundle.data.items).length + ' items')
            tx = new SwitchTransaction(home, store, lib!, m.bundle)
          } else if ('rows' in m) {
            const t = performance.now()
            tx!.stage(m.profile, m.rows)
            maxBlock = Math.max(maxBlock, performance.now() - t)
            visitCount += m.rows.length
          } else if ('picture' in m) {
            tx!.picture(m.picture, m.bytes)
          } else if ('complete' in m) {
            log('staged ' + visitCount + ' visits, max batch ' + maxBlock.toFixed(1) + 'ms')
            const report = tx!.finish()
            assert.equal(report.counts.history, nvis)
            assert.equal(report.counts.archive, narc)
            log('committed')
            done()
            return
          } else throw Error('unrecognized message')
          worker.postMessage('next')
        } catch (e) {
          fail(e)
        }
      })
    })
    await thread.terminate()
    thread = undefined
    store.flush()
    lib.close()
    lib = undefined
    const next = new WorkspaceStore(home)
    validateWorkspace(next.data)
    assert.equal(next.data.archive.length, narc)
    assert.equal(next.data.spaces[0].pinned.length, npins + 2)
    assert.equal(next.data.profiles.length, 2)
    const after = new LibraryDB(home)
    lib = after
    assert.equal(readReport(after, next.data)?.id, ticket)
    after.close()
    lib = undefined
    const db = new DatabaseSync(join(home, 'Library.sqlite'), { readOnly: true })
    const result = db.prepare('SELECT count(*) n FROM visitLog').get()
    const downloaded = db.prepare('SELECT count(*) n FROM downloads').get()
    db.close()
    assert.equal(result!.n, nvis)
    assert.equal(downloaded!.n, ndownload + 1)
    assert.deepEqual(hash(), before)
    log(
      'verified restart, receipt, source identity and database. Sidebar ' +
        Math.round(lstatSync(join(home, 'Sidebar.json')).size / 1048576) +
        ' MB',
    )
  } finally {
    if (thread) await thread.terminate()
    if (lib) lib.close()
    rmSync(temp, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
