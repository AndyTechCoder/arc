import type { DatabaseSync } from 'node:sqlite'
import { localHistoryDay } from '../shared/historyImport'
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
  // A local clock can jump from 23:59 straight to 01:00 today. Set the
  // date before midnight so that missing hour stays on the correct day.
  first.setDate(first.getDate() - 89)
  return first.setHours(0, 0, 0, 0)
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
    // Avoid formatting and parsing a local date string for every visit.
    db.function('arc_site_day', { deterministic: true }, (time) =>
      typeof time === 'number' ? localHistoryDay(time) : null,
    )
    prepared.add(db)
  }
  // A typed address or bookmark starts a segment. Follow only recorded
  // links to later successful visits in this Profile. Each visit has at
  // most one parent, and a new direct visit starts its own segment.
  // Local calendar days account for daylight saving time. The single
  // max(started) selects the newest direct URL even if a link from an
  // older visit is the most recent activity.
  //
  // CROSS JOIN fixes the path on the outer side. Otherwise SQLite can
  // scan every reference in the Profile once for each visit.
  const rows = db
    .prepare(
      `
    WITH RECURSIVE paths(url, visited, entry, started, site) AS (
      SELECT t.url, t.visited, t.url, t.visited, arc_site_segment(t.url)
        FROM visitTypes t
       WHERE t.profile=$profile AND t.kind IN (1,2) AND t.visited BETWEEN $start AND $now
         AND NOT EXISTS (SELECT 1 FROM visitAdjustments a
           WHERE a.profile=t.profile AND a.url=t.url AND a.visited=t.visited AND a.indirect=1)
         AND NOT EXISTS (SELECT 1 FROM visitFailures f
           WHERE f.profile=t.profile AND f.url=t.url AND f.visited=t.visited)
         AND NOT EXISTS (SELECT 1 FROM remoteVisits r
           WHERE r.profile=t.profile AND r.url=t.url AND r.visited=t.visited)
      UNION ALL
      SELECT v.url, v.visited, p.entry, p.started, p.site
        FROM paths p CROSS JOIN visitReferrals v INDEXED BY visit_referral_source
          ON v.profile=$profile AND v.fromURL=p.url AND v.fromTime=p.visited
       WHERE v.visited>p.visited AND v.visited<=$now
         AND NOT EXISTS (SELECT 1 FROM visitTypes t
           WHERE t.profile=v.profile AND t.url=v.url AND t.visited=v.visited AND t.kind IN (1,2))
         AND NOT EXISTS (SELECT 1 FROM visitAdjustments a
           WHERE a.profile=v.profile AND a.url=v.url AND a.visited=v.visited AND a.indirect=1)
         AND NOT EXISTS (SELECT 1 FROM visitFailures f
           WHERE f.profile=v.profile AND f.url=v.url AND f.visited=v.visited)
         AND NOT EXISTS (SELECT 1 FROM remoteVisits r
           WHERE r.profile=v.profile AND r.url=v.url AND r.visited=v.visited)
    ), daily AS (
      SELECT site, arc_site_day(visited) AS day,
             count(*) AS hits, max(started) AS latest, entry AS url
        FROM paths GROUP BY site, day
    ), ranked AS (
      SELECT max(latest) AS recent, url,
             sum((1.0+ln(hits)) * (1.0 + 14.0 / (7.0 + $today - day))) AS score
        FROM daily WHERE site IS NOT NULL GROUP BY site
       ORDER BY score DESC, recent DESC, url LIMIT 10
    )
    SELECT ranked.url AS url, h.title AS title
      FROM ranked JOIN history h ON h.profile=$profile AND h.url=ranked.url
     ORDER BY ranked.score DESC, ranked.recent DESC, ranked.url
  `,
    )
    .all({ $profile: profile, $start: firstVisitDay(now), $now: now, $today: localHistoryDay(now) })
  return rows.map(({ url, title }) => ({
    url: String(url),
    title: typeof title === 'string' && title ? title.slice(0, 4096) : String(url),
  }))
}
