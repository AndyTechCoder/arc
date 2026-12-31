import type { DatabaseSync } from 'node:sqlite'
import { webURL } from '../shared/webURL'

export type TopSitesRequest = { profile: string; op: 'topSites' }
export type TopSitesAnswer = chrome.topSites.MostVisitedURL[]

// Like Chromium's visit segments, collapse common mobile/desktop host
// aliases, ports, schemes, queries and fragments. The path distinguishes
// separate destinations. Only an actual visit can supply the returned URL.
function segment(text: unknown) {
  const page = typeof text === 'string' && text.length <= 16384 && webURL(text)
  if (!page) return null
  return page.hostname.replace(/^(?:www|m|mobile|touch)\.(?=.)/i, '') + page.pathname
}

function firstVisitDay(now: number) {
  const first = new Date(now)
  first.setHours(0, 0, 0, 0)
  return first.setDate(first.getDate() - 89)
}

// Opening the Command Bar in a Profile with no recent typed or bookmark
// visits should not start a dedicated worker. Use the same calendar days.
export function hasSiteVisits(db: DatabaseSync, profile: string, now = Date.now()) {
  return !!db
    .prepare(
      'SELECT 1 FROM visitTypes WHERE profile=? AND kind IN (1,2) AND visited BETWEEN ? AND ? LIMIT 1',
    )
    .get(profile, firstVisitDay(now), now)
}

const prepared = new WeakSet<DatabaseSync>()

export function topSites(db: DatabaseSync, profile: string, now = Date.now()): TopSitesAnswer {
  if (!prepared.has(db)) {
    db.function('arc_site_segment', { deterministic: true }, segment)
    prepared.add(db)
  }
  // Only typed addresses and bookmarks originate a segment. We don't
  // have Chromium's full referring-visit chains, so never guess them
  // from nearby link clicks. Local dates avoid 23- and 25-hour DST days.
  // With a single max() SQLite takes the ungrouped URL from that row.
  const rows = db
    .prepare(
      `
    WITH daily AS (
      SELECT arc_site_segment(url) AS site,
             julianday(date(visited/1000,'unixepoch','localtime')) AS day,
             count(*) AS hits, max(visited) AS latest, url
        FROM visitTypes t
       WHERE profile=? AND kind IN (1,2) AND visited BETWEEN ? AND ?
         AND NOT EXISTS (SELECT 1 FROM visitAdjustments a
           WHERE a.profile=t.profile AND a.url=t.url AND a.visited=t.visited AND a.indirect=1)
         AND NOT EXISTS (SELECT 1 FROM visitFailures f
           WHERE f.profile=t.profile AND f.url=t.url AND f.visited=t.visited)
       GROUP BY site, day
    ), ranked AS (
      SELECT max(latest) AS recent, url,
             sum((1.0+ln(hits)) * (1.0 + 14.0 / (7.0 + julianday(date(?/1000,'unixepoch','localtime')) - day))) AS score
        FROM daily WHERE site IS NOT NULL GROUP BY site
       ORDER BY score DESC, recent DESC, url LIMIT 10
    )
    SELECT ranked.url AS url, h.title AS title
      FROM ranked JOIN history h ON h.profile=? AND h.url=ranked.url
     ORDER BY ranked.score DESC, ranked.recent DESC, ranked.url
  `,
    )
    .all(profile, firstVisitDay(now), now, now, profile)
  return rows.map(({ url, title }) => ({
    url: String(url),
    title: typeof title === 'string' && title ? title.slice(0, 4096) : String(url),
  }))
}
