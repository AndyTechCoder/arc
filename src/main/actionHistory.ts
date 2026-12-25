import type { DatabaseSync } from 'node:sqlite'
import { commandsById } from '../shared/commands'

// Keep the existing actionUsage table readable by older versions. A
// cascading child of each counter holds only its most recent 15 times.
export function prepareActions(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS actionTimes(
      profile TEXT NOT NULL, id TEXT NOT NULL, times TEXT NOT NULL,
      PRIMARY KEY(profile,id),
      FOREIGN KEY(profile,id) REFERENCES actionUsage(profile,id) ON DELETE CASCADE
    ) WITHOUT ROWID;
  `)
}

function times(value: unknown) {
  if (typeof value !== 'string' || value.length > 512) return []
  try {
    const list: unknown = JSON.parse(value)
    if (Array.isArray(list)) return list.slice(-15).filter(Number.isSafeInteger) as number[]
  } catch {
    // Older counters are still usable without their recent times.
  }
  return []
}

export function recordAction(db: DatabaseSync, profile: string, choice: string, now: number) {
  let id = choice
  if (choice.startsWith('action:') && commandsById.has(choice.slice(7))) id = choice.slice(7)
  else if (!/^extension:[a-p]{32}$/.test(choice)) return
  const last = db
    .prepare(
      `
    SELECT touched,times FROM actionUsage LEFT JOIN actionTimes USING(profile,id)
    WHERE profile=? AND id=?
  `,
    )
    .get(profile, id)
  const list = times(last?.times)
  if (last && list.at(-1) !== last.touched) list.push(Number(last.touched))
  list.push(now)
  db.prepare(
    `INSERT INTO actionUsage(profile,id,uses,touched) VALUES(?,?,1,?)
    ON CONFLICT(profile,id) DO UPDATE SET uses=uses+1,touched=excluded.touched`,
  ).run(profile, id, now)
  db.prepare('INSERT OR REPLACE INTO actionTimes VALUES(?,?,?)').run(
    profile,
    id,
    JSON.stringify(list.slice(-15)),
  )
}

// The last few hours matter more than an old burst of activity. Keep a
// smaller contribution over several days. Arc's exact weights are unknown.
function recentActivity(latest: number, stored: unknown, now: number) {
  const age = (time: number) => Math.max(0, now - time) / 3_600_000
  const list = times(stored)
  if (list.at(-1) !== latest) list.push(latest)
  const weight = list.slice(-15).reduce((sum, time) => sum + 2 ** (-age(time) / 168), 0)
  return 3 * 2 ** (-age(latest) / 4) + Math.log2(1 + weight)
}

export function actionHistory(db: DatabaseSync, profile: string, now: number) {
  const rows = db
    .prepare(
      `
    SELECT id,uses,touched,times FROM actionUsage LEFT JOIN actionTimes USING(profile,id)
    WHERE profile=?
  `,
    )
    .all(profile)
  return {
    usage: Object.fromEntries(rows.map((row) => [String(row.id), Number(row.uses)])),
    activity: Object.fromEntries(
      rows.map((row) => [String(row.id), recentActivity(Number(row.touched), row.times, now)]),
    ),
  }
}
