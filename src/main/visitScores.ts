import type { DatabaseSync, StatementSync } from 'node:sqlite'
import type { SiteScore } from '../shared/historyImport'
import type { HistoryEntry } from '../shared/types'
import { webURL } from '../shared/webURL'
import { localDay } from '../shared/membership'

const period = 2 * 60 * 60 * 1000
// Even a full score falls below Chromium's cleanup threshold after
// 28 days. Keep only the aggregate, without an interaction log.
export const scoreLifetime = 28 * 24 * 60 * 60 * 1000

export function decayedScore(value: number, updated: number, now: number) {
  const age = Math.max(0, now - updated)
  const score = value * 0.984 ** Math.floor(age / period)
  return score >= 0.5 ? score : 0
}

export function sameScoreDay(a: number, b: number) {
  return localDay(new Date(a)) === localDay(new Date(b))
}

export function validScore(score: SiteScore) {
  return (
    Number.isSafeInteger(score.asOf) &&
    score.asOf > 0 &&
    score.asOf <= 8640000000000000 &&
    Number.isFinite(score.points) &&
    score.points >= 0.5 &&
    score.points <= 100 &&
    Number.isFinite(score.today) &&
    score.today >= 0 &&
    score.today <= 15
  )
}

// One aggregate per origin, tied to a successful History visit in that
// Profile. The same foreign key handles Undo, recovery and Profile removal.
export class VisitScores {
  private select: StatementSync
  private save: StatementSync
  private forget: StatementSync
  constructor(db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS visitScores(
        profile TEXT NOT NULL,origin TEXT NOT NULL,url TEXT NOT NULL,visited INTEGER NOT NULL,
        points REAL NOT NULL CHECK(points BETWEEN 0.5 AND 100),
        today REAL NOT NULL CHECK(today BETWEEN 0 AND 15),asOf INTEGER NOT NULL,
        PRIMARY KEY(profile,origin),
        FOREIGN KEY(profile,url,visited) REFERENCES visitLog(profile,url,visited) ON DELETE CASCADE
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS visit_scores_source ON visitScores(profile,url,visited);
    `)
    db.prepare('DELETE FROM visitScores WHERE asOf<?').run(Date.now() - scoreLifetime)
    this.select = db.prepare('SELECT points,today,asOf FROM visitScores WHERE profile=? AND origin=?')
    this.save =
      db.prepare(`INSERT INTO visitScores(profile,origin,url,visited,points,today,asOf) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(profile,origin) DO UPDATE SET url=excluded.url,visited=excluded.visited,
      points=excluded.points,today=excluded.today,asOf=excluded.asOf WHERE asOf<=excluded.asOf`)
    this.forget = db.prepare('DELETE FROM visitScores WHERE profile=? AND origin=?')
  }
  restore(profile: string, url: string, time: number, score: SiteScore) {
    if (!validScore(score) || time > score.asOf || time < score.asOf - scoreLifetime) return
    const site = webURL(url)
    if (site) this.save.run(profile, site.origin, url, time, score.points, score.today, score.asOf)
  }
  navigate(profile: string, url: string, time: number, kind: number) {
    // Typed, bookmark, generated, automatic top level and generated
    // keyword navigations. Plain links, forms and reloads earn no points.
    if (kind !== 1 && kind !== 2 && kind !== 5 && kind !== 6 && kind !== 10) return
    const site = webURL(url)
    if (!site) return
    const old = this.select.get(profile, site.origin) as unknown as SiteScore | undefined
    if (old && time < old.asOf) return
    const base = old ? decayedScore(old.points, old.asOf, time) : 0
    const today = old && sameScoreDay(old.asOf, time) ? old.today : 0
    const earned = Math.min(today > 0 ? 1.5 : 3, 15 - today, 100 - base)
    // An inconsistent imported daily cap can outlive a tiny, decaying
    // total. It must never prevent a successful visit from being saved.
    if (base + earned < 0.5) {
      this.forget.run(profile, site.origin)
      return
    }
    this.save.run(profile, site.origin, url, time, base + earned, today + earned, time)
  }
  remove(profile: string, url: string) {
    const site = webURL(url)
    if (site) this.forget.run(profile, site.origin)
  }
}

// Enrich only the matching addresses for a ranked query. No per-origin
// browsing data is sent to web pages, extensions or search providers.
export function addVisitScores(
  db: DatabaseSync,
  profile: string,
  items: HistoryEntry[],
  now = Date.now(),
) {
  if (items.length < 2) return
  const get = db.prepare('SELECT points,asOf FROM visitScores WHERE profile=? AND origin=?')
  const seen = new Map<string, number>()
  for (const entry of items) {
    const site = webURL(entry.url)
    if (!site) continue
    let score = seen.get(site.origin)
    if (score === undefined) {
      const row = get.get(profile, site.origin)
      score = row ? decayedScore(Number(row.points), Number(row.asOf), now) : 0
      seen.set(site.origin, score)
    }
    if (score) entry.siteEngagement = score
  }
}
