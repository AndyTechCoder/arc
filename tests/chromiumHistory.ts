import { DatabaseSync } from 'node:sqlite'

export const garden = 'https://gardens.example/botanica'
export const base = Date.UTC(2025, 1, 1, 12)
export const last = base + 3 * 86_400_000
export const chromiumTime = (time: number) => (BigInt(time) + 11644473600000n) * 1000n

// The schema and transition bits are taken from a fresh Chrome 159 Profile
// visiting local pages, including a 302, a second click and one trip Back.
export function createHistoryFile(path: string, extra = 0) {
  const file = new DatabaseSync(path)
  try {
    file.exec(`
      CREATE TABLE urls(id INTEGER PRIMARY KEY AUTOINCREMENT,url LONGVARCHAR,title LONGVARCHAR,hidden INTEGER DEFAULT 0 NOT NULL);
      CREATE TABLE visits(id INTEGER PRIMARY KEY AUTOINCREMENT,url INTEGER NOT NULL,visit_time INTEGER NOT NULL,transition INTEGER DEFAULT 0 NOT NULL);
      BEGIN;
    `)
    const page = file.prepare('INSERT INTO urls(id,url,title,hidden) VALUES(?,?,?,?)')
    const visit = file.prepare('INSERT INTO visits(url,visit_time,transition) VALUES(?,?,?)')
    page.run(1, garden, 'Orto Botanico', 0)
    page.run(2, 'https://journals.example/rome', 'A Roman Holiday', 0)
    page.run(3, 'https://redirect.example/', 'Redirect', 0)
    page.run(4, 'https://hidden.example/', 'Hidden', 1)
    page.run(5, 'file:///folder/private', 'Local file', 0)
    page.run(6, 'https://user:password@invalid.example/', 'Credentials', 0)
    visit.run(1, chromiumTime(base) + 73n, 939524097)
    visit.run(1, chromiumTime(base) + 89n, 939524097)
    visit.run(1, chromiumTime(last), 822083584)
    visit.run(3, chromiumTime(base + 20), 402653185)
    visit.run(2, chromiumTime(base + 20), -1476395007)
    visit.run(2, chromiumTime(base + 40), 0)
    for (const id of [4, 5, 6]) visit.run(id, chromiumTime(base), 805306368)
    for (const flag of [3, 4]) visit.run(1, chromiumTime(base + 30), flag)
    visit.run(2, 0n, 0)
    visit.run(2, chromiumTime(Date.now() + 1e7), 0)
    for (let i = 0; i < extra; i++) visit.run(1, chromiumTime(base + 5000 + i), 805306368)
    file.exec('COMMIT')
  } finally {
    file.close()
  }
}
