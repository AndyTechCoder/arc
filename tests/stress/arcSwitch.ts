import { writeArcFolder, addOlderDownloads } from '../arcSwitch'
import { archiveReviewSize } from '../../src/shared/arcSwitch'
import type { SwitchInput, SwitchMessage } from '../../src/main/arcSwitch/worker'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import { historyRequest } from '../../src/main/extensionHistoryQuery'
import { chromiumTime, garden } from '../chromiumHistory'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { writeFileSync, mkdtempSync, readFileSync, rmSync, lstatSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomUUID, createHash } from 'node:crypto'
import { WorkspaceStore, LibraryDB } from '../../src/main/storage'
import { SwitchTransaction, readReport, recoverSwitch } from '../../src/main/arcSwitch/journal'
import { produce } from 'immer'
import { restoreArchivedFolder } from '../../src/shared/closedFolders'
import { archiveSize, validateWorkspace } from '../../src/shared/workspace'
import { DatabaseSync } from 'node:sqlite'
// Only synthetic browser files in a private temporary directory. The test
// runs the built worker, stages acknowledged batches and reopens the store.
const scenarios = {
  standard: { visits: 150000, pins: 3500, archived: 20000, downloads: 1300, distinct: 0 },
  distinct: { visits: 500000, pins: 2000, archived: 2000, downloads: 1900, distinct: 450000 },
  limits: { visits: 1000000, pins: 29990, archived: 120000, downloads: 8800, distinct: 0 },
  history: { visits: 2000000, pins: 3500, archived: 20000, downloads: 1300, distinct: 1200000 },
} as const
async function main() {
  const scenario = process.argv[2] ?? 'standard'
  if (!Object.hasOwn(scenarios, scenario)) throw Error('Choose standard, distinct, limits or history.')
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
  async function measureCleanup(work: () => Promise<void>) {
    const pauses: number[] = []
    let last = performance.now()
    const sample = setInterval(() => {
      const now = performance.now()
      pauses.push(now - last)
      last = now
    }, 5)
    try {
      const running = work()
      const first = performance.now() - last
      log('started cleanup in ' + first.toFixed(1) + ' ms')
      await running
      pauses.push(performance.now() - last)
    } finally {
      clearInterval(sample)
    }
    pauses.sort((a, b) => a - b)
    log(
      `cleanup timer ran ${pauses.length - 1} times, p95 gap ${pauses[Math.floor(pauses.length * 0.95)].toFixed(1)} ms, max ${pauses.at(-1)!.toFixed(1)} ms`,
    )
  }
  try {
    writeArcFolder(root, nvis - 4)
    addOlderDownloads(root, ndownload)
    // Make a fifth of the large sample typed entries and another fifth
    // reloads. Count the eligible generated ones before the read-only scan.
    const source = new DatabaseSync(join(root, 'User Data/Default/History'))
    // Keep the new visits within the rolling most-visited interval.
    source
      .prepare(
        'UPDATE visits SET visit_time=?+id*1000,transition=transition+(CASE id%5 WHEN 0 THEN 1 ELSE 8 END) WHERE id>16 AND id%5 IN (0,1)',
      )
      .run(chromiumTime(Date.now() - 172800000))
    const typed =
      Number(source.prepare('SELECT count(*) n FROM visits WHERE id>16 AND id%5=0').get()!.n) + 2
    const reloads = Number(
      source.prepare('SELECT count(*) n FROM visits WHERE id>16 AND id%5=1').get()!.n,
    )
    source.close()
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
      // A single, older document among hundreds of thousands of other
      // hosts. Keep all visit counts, transitions and download links.
      db.prepare('UPDATE urls SET url=?, title=? WHERE id=?').run(
        'https://app.notion.com/p/weekend',
        'Weekend – Notion',
        n - 19,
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
    const keyed = process.argv.includes('--keyed')
    const lists = keyed || process.argv.includes('--folders')
    const review = process.argv.includes('--review')
    const cancel = process.argv.includes('--cancel')
    const interrupt = process.argv.includes('--interrupt')
    if (interrupt && cancel) throw Error('Choose one of --interrupt or --cancel.')
    const dated = process.argv.includes('--review-archive')
    const backup = 'StorableArchiveItems.2026-03-11-09-10-12-858.json'
    if (review) writeFileSync(join(root, older), JSON.stringify(sidebar))
    const archived = JSON.parse(readFileSync(a, 'utf8')).items[0]
    writeFileSync(
      a,
      JSON.stringify({
        items: Array.from({ length: narc }, (_, i) => {
          const entry = { ...archived, archivedAt: archived.archivedAt - i }
          if (!lists) return entry
          const id = 'archived-' + i
          const sidebarItem =
            i % 10
              ? { ...archived.sidebarItem, id, parentID: 'archived-' + (i - (i % 10)) }
              : {
                  id,
                  title: 'Folder ' + i,
                  childrenIds: Array.from({ length: 9 }, (_, j) => 'archived-' + (i + j + 1)),
                  data: { list: {} },
                }
          const row = { ...entry, sidebarItem }
          return keyed ? [{ rawValue: id }, row] : row
        }).flat(),
      }),
    )
    if (dated) writeFileSync(join(root, backup), readFileSync(a))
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
    if (cancel || interrupt) assert(store.flush())
    const previous = store.data
    lib = new LibraryDB(home)
    let ticket = randomUUID()
    const versions = review ? [older, 'StorableSidebar.json', older] : []
    let selectedArchive = false
    let expected = 'StorableSidebar.json'
    const worker = new Worker(resolve('dist/arc-switch.cjs'), {
      workerData: { root, standard: join(temp, 'live'), preferences: '', ticket, setup: true },
      resourceLimits: { maxOldGenerationSizeMb: 1200 },
    })
    thread = worker
    async function readPage(group: number, offset: number, previewTicket: string) {
      const review = randomUUID()
      const next = once(worker, 'message')
      worker.postMessage({
        review,
        request: { op: 'archivePage', group, offset, ticket: previewTicket },
      } satisfies SwitchInput)
      const [m] = (await next) as [SwitchMessage]
      assert('review' in m && m.review === review && m.result.stage === 'archivePage')
      return m.result.items
    }
    let tx: SwitchTransaction | undefined,
      visitCount = 0
    const batches: number[] = []
    let checkpoints = 0
    log('source ready')
    await new Promise<void>((done, fail) => {
      worker.once('error', fail)
      worker.once('exit', () => fail(Error('Worker exited before acknowledgement.')))
      worker.on('message', async (m: SwitchMessage) => {
        try {
          if ('error' in m) throw Error(m.error)
          if ('progress' in m || 'review' in m) return
          if ('preview' in m) {
            const { profiles, defaults } = m.preview
            log('preview ' + JSON.stringify(profiles[0].counts))
            assert.equal(profiles[0].counts.history, nvis)
            assert.equal(profiles[0].counts.downloads, ndownload + 1)
            assert.equal(m.preview.counts.archive, selectedArchive ? narc : 0)
            assert.equal(profiles[0].counts.archive, selectedArchive ? undefined : narc)
            assert.equal(m.preview.archiveBackup?.name, selectedArchive ? backup : undefined)
            assert.equal(m.preview.ticket, ticket)
            assert.equal(m.preview.sidebarFile, expected)
            if (dated && !selectedArchive) {
              assert(m.preview.archiveVersions?.some((v) => v.name === backup))
              ticket = randomUUID()
              selectedArchive = true
              worker.postMessage({ archive: backup, ticket } satisfies SwitchInput)
              return
            }
            const next = versions.shift()
            if (next) {
              assert(m.preview.sidebarVersions?.some((v) => v.name === next))
              ticket = randomUUID()
              expected = next
              worker.postMessage({ sidebar: next, ticket })
              return
            }
            if (dated) {
              const { archiveGroups } = m.preview
              assert.equal(archiveGroups.length, 1)
              const [{ index: group, count, needsChoice }] = archiveGroups
              assert.equal(count, narc)
              assert(needsChoice)
              assert(!defaults.includes('archive'))
              assert.deepEqual(await readPage(group, 0, randomUUID()), [])
              const first = await readPage(group, 0, ticket)
              const last = await readPage(group, count - archiveReviewSize, ticket)
              assert.equal(first.length, archiveReviewSize)
              assert.equal(last.length, archiveReviewSize)
              assert.equal(first[0].detail, lists ? 'Folder' : 'journal.example')
              assert.equal(last.at(-1)!.detail, 'journal.example')
              assert.equal(first[0].when - last.at(-1)!.when, 1000 * (narc - 1))
              assert.deepEqual(await readPage(group, count, ticket), [])
              log('verified first and last Archive pages and expired preview')
            }
            worker.postMessage({
              choice: {
                ticket,
                profiles: profiles.map((p) => p.id),
                categories: dated ? [...defaults, 'archive'] : defaults,
                ...(dated && { archiveTargets: [profiles[0].spaces[0].id] }),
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
            const checkpoint = lib!.afterHistoryBatch()
            batches.push(performance.now() - t)
            if (checkpoint) {
              await checkpoint
              checkpoints++
            }
            visitCount += m.rows.length
          } else if ('picture' in m) {
            tx!.picture(m.picture, m.bytes)
          } else if ('complete' in m) {
            assert.equal(visitCount, nvis)
            batches.sort((a, b) => a - b)
            const percentile = (fraction: number) =>
              batches[Math.ceil(fraction * batches.length) - 1].toFixed(1)
            log(
              `staged ${visitCount} visits in ${batches.length} batches with ${checkpoints} background checkpoints (ms): p50 ${percentile(0.5)}, p95 ${percentile(0.95)}, p99 ${percentile(0.99)}, max ${percentile(1)}`,
            )
            if (interrupt) {
              // Close the database without cancelling or publishing. Reopen
              // using the same recovery entry point as the next app launch.
              assert(lib!.get('arc-switch-staging', null))
              log('leaving the staged switch unpublished')
              done()
              return
            }
            if (cancel) {
              await measureCleanup(() => tx!.cancel())
              assert.equal(store.data, previous)
              log('cancelled')
              done()
              return
            }
            const report = tx!.finish()
            assert.equal(report.counts.history, nvis)
            assert.equal(report.counts.archive, narc)
            if (dated) assert.equal(report.archiveDate, '2026-03-11 09:10:12.858')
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
    if (cancel || interrupt) {
      const after = new LibraryDB(home)
      lib = after
      if (interrupt) {
        assert(after.get('arc-switch-staging', null))
        log('starting interrupted switch recovery')
        await measureCleanup(() => recoverSwitch(home, next, after))
        log('recovered interrupted switch')
        await recoverSwitch(home, next, after)
      }
      assert.equal(readReport(after, next.data), undefined)
      assert.equal(after.get('arc-switch-staging', null), null)
      after.close()
      lib = undefined
      assert.deepEqual(next.data.profiles, previous.profiles)
      assert.deepEqual(next.data.spaces, previous.spaces)
      assert.equal(archiveSize(next.data), archiveSize(previous))
      const db = new DatabaseSync(join(home, 'Library.sqlite'), { readOnly: true })
      try {
        for (const table of [
          'history',
          'visitLog',
          'visitTypes',
          'visitDays',
          'downloads',
          'navigation',
        ]) {
          assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get()?.n, 0)
        }
        assert.equal(db.prepare('PRAGMA quick_check').get()?.quick_check, 'ok')
      } finally {
        db.close()
      }
      assert.deepEqual(hash(), before)
      log('verified staging cleanup, prior sidebar, unchanged source and database after restart')
      return
    }
    assert.equal(archiveSize(next.data), narc)
    if (lists) {
      assert.equal(next.data.archiveFolders?.length, narc / 10)
      const folder = next.data.archiveFolders!.at(-1)!
      const restored = produce(next.data, (draft) => {
        assert.equal(
          restoreArchivedFolder(draft, folder.id, folder.profileId, true),
          folder.from.spaceId,
        )
      })
      const last = restored.items[folder.id]
      assert.equal(last.kind, 'folder')
      assert.equal(last.children.length, 9)
      assert.ok(
        last.children.every((id) => restored.items[id].kind === 'tab' && restored.items[id].sleeping),
      )
      assert.equal(archiveSize(restored), narc - 10)
      validateWorkspace(restored)
      log(
        'verified ' +
          narc / 10 +
          ' archived folders and restored the oldest group in the relaunched workspace',
      )
    }
    assert.equal(next.data.spaces[0].pinned.length, npins + 2)
    assert.equal(next.data.profiles.length, 2)
    const after = new LibraryDB(home)
    lib = after
    assert.equal(readReport(after, next.data)?.id, ticket)
    if (dated) assert.equal(readReport(after, next.data)?.archiveDate, '2026-03-11 09:10:12.858')
    after.close()
    lib = undefined
    const db = new DatabaseSync(join(home, 'Library.sqlite'), { readOnly: true })
    const result = db.prepare('SELECT count(*) n FROM visitLog').get()
    const downloaded = db.prepare('SELECT count(*) n FROM downloads').get()
    const kinds = db.prepare('SELECT kind,count(*) n FROM visitTypes GROUP BY kind ORDER BY kind').all()
    assert.deepEqual(
      kinds.map((row) => [row.kind, row.n]),
      [
        [1, typed],
        [8, reloads],
      ],
    )
    const profile = String(db.prepare('SELECT profile FROM history WHERE url=?').get(garden)!.profile)
    db.close()
    const reader = new Worker(resolve('dist/history-worker.cjs'), {
      workerData: join(home, 'Library.sqlite'),
    })
    try {
      reader.postMessage({
        id: 1,
        api: true,
        args: historyRequest(profile, 'search', { text: 'gardens.example', startTime: 0 }),
      })
      const [reply] = await once(reader, 'message')
      assert.equal(reply.entries.length, 1)
      assert.equal(reply.entries[0].url, garden)
      assert.equal(reply.entries[0].typedCount, distinct ? 1 : typed - 1)
      const started = performance.now()
      reader.postMessage({ id: 2, api: true, args: { profile, op: 'topSites' } })
      const [popular] = await once(reader, 'message')
      assert.equal(popular.entries.length, distinct ? 10 : 1)
      if (distinct) {
        for (const row of popular.entries) assert.match(row.url, /^https:\/\/u\.test\/\d+$/)
      } else assert.equal(popular.entries[0].url, garden)
      log('verified most visited addresses in ' + Math.round(performance.now() - started) + ' ms')
      if (distinct) {
        const before = performance.now()
        reader.postMessage({ id: 3, args: { profileId: profile, recent: 'notion' } })
        const [preview] = await once(reader, 'message')
        assert.deepEqual(
          preview.entries.history.map((page: { url: string; title: string }) => [page.url, page.title]),
          [['https://app.notion.com/p/weekend', 'Weekend']],
        )
        log(
          'verified recent document after Switch in ' + (performance.now() - before).toFixed(1) + ' ms',
        )
      }
      log(
        'verified ' +
          typed +
          ' typed visits, ' +
          reloads +
          ' reloads and a lookup in the built history reader',
      )
    } finally {
      await reader.terminate()
    }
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
