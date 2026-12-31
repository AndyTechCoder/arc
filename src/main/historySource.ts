import { constants, DatabaseSync } from 'node:sqlite'
import { lstatSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { webURL } from '../shared/urls'
import {
  visitKind,
  type HistoryPreview,
  type ImportedVisit,
  type SiteScore,
} from '../shared/historyImport'
import { scoreLifetime } from './visitScores'
import { HistoryReferrals } from './historyReferrals'

const maxFile = 1024 ** 3
const maxVisits = 1_000_000
const maxText = 64 * 1024 ** 2
const maxScanned = 2_000_000

// Never return a SQL message or an absolute path through the bridge.
export class HistoryFileError extends Error {}
const wrongFile = 'Choose the History database inside an Arc or Chromium Profile.'

function permits(
  action: number,
  table: string | null,
  column: string | null,
  db: string | null,
  source: string | null,
) {
  const { SQLITE_SELECT, SQLITE_READ, SQLITE_FUNCTION, SQLITE_OK, SQLITE_DENY } = constants
  if (source) return SQLITE_DENY
  if (action === SQLITE_SELECT) return SQLITE_OK
  if (action === SQLITE_FUNCTION && (column === 'substr' || column === 'typeof')) return SQLITE_OK
  if (
    action === SQLITE_READ &&
    db === 'main' &&
    column &&
    ((table === 'urls' && ['id', 'url', 'title', 'hidden'].includes(column)) ||
      (table === 'visits' &&
        [
          'id',
          'url',
          'visit_time',
          'transition',
          'incremented_omnibox_typed_score',
          'originator_cache_guid',
          'from_visit',
        ].includes(column)) ||
      (table === 'context_annotations' && ['visit_id', 'response_code'].includes(column)))
  )
    return SQLITE_OK
  return SQLITE_DENY
}

// Chromium writes visit_time as microseconds from 1601. Convert to
// milliseconds *in SQLite*, before the value reaches a JS number.
// Skip subframes and intermediate redirects, retaining CHAIN_END, Back,
// Forward, reloads and legacy rows without any redirect-chain qualifiers.
const query = (responses: boolean, credit: boolean, locality: boolean, referrals: boolean) => `
  SELECT substr(u.url,1,16385) AS address, substr(u.title,1,1024) AS title,
         v.visit_time/1000 - 11644473600000 AS stamp, (v.transition & 4294967295) AS flags,
         ${
           credit
             ? `CASE WHEN typeof(v.incremented_omnibox_typed_score)='integer'
              AND v.incremented_omnibox_typed_score IN (0,1)
              THEN v.incremented_omnibox_typed_score END`
             : 'NULL'
         } AS credit,
         ${
           referrals
             ? `CASE WHEN v.id BETWEEN 1 AND 9007199254740991 THEN v.id END AS entry,
            CASE WHEN typeof(v.from_visit)='integer' AND v.from_visit BETWEEN 1 AND 9007199254740991
              THEN v.from_visit END AS previous,`
             : ''
         }
         ${responses ? 'a.response_code BETWEEN 400 AND 599' : '0'} AS failed,
         ${locality ? "typeof(v.originator_cache_guid)='text' AND v.originator_cache_guid COLLATE BINARY <> ''" : '0'} AS remote
  FROM main.visits AS v NOT INDEXED CROSS JOIN main.urls AS u NOT INDEXED
  ${responses ? 'LEFT JOIN main.context_annotations AS a NOT INDEXED ON a.visit_id=v.id' : ''}
  WHERE u.id=v.url AND u.hidden=0 AND typeof(u.url)='text' AND typeof(v.visit_time)='integer'
    ${responses ? 'AND a.response_code IS NOT 404' : ''}
    AND (v.transition & 255) NOT IN (3,4)
    AND ((v.transition & 536870912)!=0 OR (v.transition & 4026531840)=0)
  ${referrals ? 'ORDER BY v.id' : ''}
  LIMIT ${maxScanned + 1}
`

// Chromium can keep a TYPED transition on the last page of a redirect,
// yet credit the first address or the HTTPS upgrade for completion. Keep
// both facts in one small number per visit while the preview is open.
const typedBit = 1 << 8
const indirectBit = 1 << 9
const remoteBit = 1 << 10
function sourceKind(flags: unknown, credit: unknown) {
  const transition = typeof flags === 'number' ? flags : 0
  const core = transition & 255
  const forwardBack = transition & 0x01000000
  const redirect = transition & 0xc0000000
  // Older databases lack the per-visit flag. Follow IsTypedIncrement
  // without guessing which redirects were same-address HTTPS upgrades.
  const counted =
    credit === 0 || credit === 1
      ? credit === 1
      : !forwardBack && ((core === 1 && !redirect) || core === 10)
  const indirect = redirect || ((core === 1 || core === 2) && forwardBack)
  return core | (counted ? typedBit : 0) | (indirect ? indirectBit : 0)
}

type Page = {
  url: string
  title: string
  times: number | Map<number, number>
  initial: number
  failed?: Set<number>
}

// INTEGER PRIMARY KEY must be the row identifier, not one column of
// a composite or descending key. NOT INDEXED still uses the row ID.
function rowKey(db: DatabaseSync, table: 'urls' | 'visits' | 'context_annotations') {
  return !db
    .prepare('PRAGMA main.index_list(' + table + ')')
    .all()
    .some((i) => i.origin === 'pk')
}

// Older History files have no status information. Use the optional
// annotation only when a single integer key gives a bounded lookup.
// Avoid other columns containing site-specific activity or user data.
function hasResponses(db: DatabaseSync) {
  const table = db
    .prepare("SELECT sql FROM main.sqlite_schema WHERE name='context_annotations' AND type='table'")
    .get()
  if (typeof table?.sql !== 'string' || !/^CREATE TABLE\s/i.test(table.sql)) return false
  const fields = db.prepare('PRAGMA main.table_xinfo(context_annotations)').all()
  return (
    fields.every((c) => c.hidden === 0) &&
    fields.some((c) => c.name === 'response_code' && c.type === 'INTEGER') &&
    fields.some((c) => c.name === 'visit_id' && c.type === 'INTEGER' && c.pk === 1) &&
    rowKey(db, 'context_annotations')
  )
}

// The picker and the confirmation can be minutes apart. Retain only web
// visits in memory. Close the source before sending the preview, so later
// writes to the original cannot silently change what the user accepts.
export function readHistorySource(
  path: string,
  now = Date.now(),
  scores?: ReadonlyMap<string, SiteScore>,
) {
  const info = lstatSync(path)
  if (!info.isFile()) throw new HistoryFileError(wrongFile)
  if (info.size > maxFile) throw new HistoryFileError('Choose a History file smaller than 1 GB.')
  if (lstatSync(path + '-wal', { throwIfNoEntry: false })?.size)
    throw new HistoryFileError('Quit the source browser before choosing its History file.')
  const db = new DatabaseSync(pathToFileURL(path).href + '?mode=ro&immutable=1', {
    readOnly: true,
    allowExtension: false,
    enableDoubleQuotedStringLiterals: false,
  })
  const pages = new Map<string, Page>()
  const referrals = new HistoryReferrals()
  const latest = new Map<string, { url: string; time: number; score: SiteScore }>()
  let bytes = 0,
    visits = 0,
    scanned = 0,
    first = Infinity,
    last = 0
  try {
    db.enableDefensive(true)
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY')
    const tables = db
      .prepare(
        "SELECT name,sql FROM main.sqlite_schema WHERE type='table' AND name IN ('urls','visits')",
      )
      .all()
    if (
      tables.length !== 2 ||
      tables.some((t) => typeof t.sql !== 'string' || !/^CREATE TABLE\s/i.test(t.sql))
    )
      throw new HistoryFileError(wrongFile)
    // Chromium's INTEGER PRIMARY KEY makes this a single lookup per
    // visit. Do not allow a fabricated table to turn it into a cartesian scan.
    let identified = false
    let hasCredit = false
    let hasLocality = false
    let hasReferrals = false
    for (const table of ['urls', 'visits']) {
      const columns = db.prepare('PRAGMA main.table_xinfo(' + table + ')').all()
      if (table === 'visits') {
        identified = columns.some((c) => c.name === 'id' && c.type === 'INTEGER')
        // Chromium reports isLocal by testing whether this column is
        // empty. Let SQLite return a bit. Never read a device identifier.
        hasLocality = columns.some((c) => c.name === 'originator_cache_guid' && c.type === 'TEXT')
        hasReferrals =
          columns.some((c) => c.name === 'id' && c.type === 'INTEGER' && c.pk === 1) &&
          columns.some((c) => c.name === 'from_visit' && c.type === 'INTEGER') &&
          rowKey(db, table)
        hasCredit = columns.some(
          (c) =>
            c.name === 'incremented_omnibox_typed_score' &&
            (c.type === 'BOOLEAN' || c.type === 'INTEGER'),
        )
      }
      if (
        columns.some((c) => c.hidden !== 0) ||
        (table === 'urls' &&
          (!columns.some((c) => c.name === 'id' && c.type === 'INTEGER' && c.pk === 1) ||
            !rowKey(db, table)))
      )
        throw new HistoryFileError(wrongFile)
    }
    const sql = query(identified && hasResponses(db), hasCredit, hasLocality, hasReferrals)
    db.setAuthorizer(permits)
    for (const { address, title, stamp, flags, credit, failed, remote, entry, previous } of db
      .prepare(sql)
      .iterate()) {
      if (++scanned > maxScanned)
        throw new HistoryFileError('This file has more than two million entries.')
      if (
        typeof address !== 'string' ||
        !address ||
        address.length > 16384 ||
        /[\x00-\x1f\x7f]/.test(address) ||
        typeof stamp !== 'number' ||
        !Number.isSafeInteger(stamp) ||
        stamp <= 0 ||
        stamp > now
      )
        continue
      const site = webURL(address)
      if (!site || site.href.length > 16384) continue
      const url = site.href
      const existing = pages.get(url)
      const kind = sourceKind(flags, credit) | (remote === 1 ? remoteBit : 0)
      if (!existing) {
        const clean = typeof title === 'string' ? title.replace(/[\x00-\x1f\x7f]/g, ' ').trim() : ''
        bytes += (url.length + clean.length) * 2
        pages.set(url, { url, title: clean || site.hostname, times: stamp, initial: kind })
      } else if (typeof existing.times === 'number') {
        if (existing.times === stamp) continue
        existing.times = new Map([
          [existing.times, existing.initial],
          [stamp, kind],
        ])
      } else {
        if (existing.times.has(stamp)) continue
        existing.times.set(stamp, kind)
      }
      if (hasReferrals) referrals.add(entry, previous, existing?.url ?? url, stamp)
      if (failed === 1) (pages.get(url)!.failed ??= new Set()).add(stamp)
      else if (scores?.size && stamp >= now - scoreLifetime) {
        const score = scores.get(site.origin)
        if (score && stamp <= score.asOf && (latest.get(site.origin)?.time ?? 0) < stamp)
          latest.set(site.origin, { url, time: stamp, score })
      }
      visits++
      if (visits > maxVisits || bytes > maxText)
        throw new HistoryFileError(
          'This Profile exceeds the limit of one million visits or 64 MB of titles and addresses.',
        )
      first = Math.min(first, stamp)
      last = Math.max(last, stamp)
    }
  } finally {
    db.close()
  }
  referrals.finish()
  const preview: HistoryPreview = { visits, pages: pages.size, first: visits ? first : 0, last }
  // Bind an aggregate only to its newest successful visit. No matching
  // visit means there is no record to transfer, even for an open tab.
  const signals = new Map([...latest.values()].map(({ url, time, score }) => [url, { time, score }]))
  latest.clear()
  function* rows(icons?: ReadonlyMap<string, string>): Generator<ImportedVisit> {
    for (const [url, { title, times, initial, failed }] of pages) {
      // Only the first row for a URL needs to carry the local icon.
      // Avoid repeating a large image for every visit to a busy page.
      const signal = signals.get(url)
      let favicon = icons?.get(url)
      function row(time: number, kind: number): ImportedVisit {
        const transition = visitKind(kind & 255)
        const credited = !!(kind & typedBit)
        const input: ImportedVisit = { url, title, time }
        if (signal?.time === time) input.siteScore = signal.score
        if (credited !== (transition === 'typed')) input.typedCredit = credited
        if (kind & indirectBit) input.indirect = true
        if (kind & remoteBit) input.remote = true
        if (failed?.has(time)) input.failed = true
        if (favicon) input.favicon = favicon
        if (transition && transition !== 'link') input.transition = transition
        return input
      }
      if (typeof times === 'number') yield row(times, initial)
      else
        for (const [time, kind] of times) {
          yield row(time, kind)
          favicon = undefined
        }
    }
  }
  function visitTitle(url: string, time: number) {
    const page = pages.get(url)
    if (!page) return
    const { times, title } = page
    return (typeof times === 'number' ? times === time : times.has(time)) ? title : undefined
  }
  return {
    preview,
    rows,
    referrals: () => referrals.batches(),
    hasPage: (url: string) => pages.has(url),
    visitTitle,
  }
}

export function historyFailure(error: unknown) {
  return error instanceof HistoryFileError ? error.message : wrongFile
}
