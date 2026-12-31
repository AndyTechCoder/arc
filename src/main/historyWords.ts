import type { DatabaseSync } from 'node:sqlite'
import { internationalHost, searchText } from '../shared/searchTerms'

export function historyTerms(title: string, url: string) {
  const text = searchText(title + ' ' + url)
  const host = internationalHost(url)
  return host ? text + ' ' + host : text
}

export const visitWeight = 0.2
export const dayMs = 86400000
export const rank = (row: string, count = row + 'visits') =>
  count + ' * ' + visitWeight + ' + ' + row + 'lastVisit / ' + dayMs + '.0'
export const historyRank = rank('')

// Only a non-ASCII title or address (including IDN labels) can match a
// non-ASCII word. Fold once when writing, never per row on each keystroke.
function needsKey(row: string) {
  return `length(CAST(${row}title AS BLOB))<>length(${row}title) OR
    length(CAST(${row}url AS BLOB))<>length(${row}url) OR instr(lower(${row}url),'xn--')`
}

// Keep the six-column history table and its ASCII index usable by older
// versions. The extra index belongs to the same transaction as the visit.
// Temporary triggers keep application functions out of the on-disk schema.
export function prepareWords(db: DatabaseSync) {
  db.function('history_terms', { deterministic: true }, (title, url) =>
    historyTerms(String(title ?? ''), String(url)),
  )
  db.exec(`
    CREATE TABLE IF NOT EXISTS historyWords(
      profile TEXT NOT NULL, url TEXT NOT NULL, score REAL NOT NULL, terms TEXT NOT NULL,
      PRIMARY KEY(profile, score DESC, url),
      UNIQUE(profile, url),
      FOREIGN KEY(profile, url) REFERENCES history(profile, url) ON DELETE CASCADE
    ) WITHOUT ROWID;
    CREATE TEMP TRIGGER IF NOT EXISTS words_insert AFTER INSERT ON main.history
    WHEN ${needsKey('new.')}
    BEGIN
      INSERT INTO historyWords VALUES(new.profile, new.url, ${rank('new.')}, history_terms(new.title,new.url));
    END;
    CREATE TEMP TRIGGER IF NOT EXISTS words_update AFTER UPDATE OF title,visits,lastVisit ON main.history
    WHEN ${needsKey('old.')} OR ${needsKey('new.')}
    BEGIN
      DELETE FROM historyWords WHERE profile=old.profile AND url=old.url;
      INSERT INTO historyWords SELECT new.profile,new.url,${rank('new.')},history_terms(new.title,new.url)
        WHERE ${needsKey('new.')};
    END;
  `)
}

// Initial migration or a return from a build predating these search keys.
export function rebuildWords(db: DatabaseSync) {
  db.exec(`
    DELETE FROM historyWords;
    INSERT INTO historyWords SELECT profile,url,${historyRank},history_terms(title,url)
      FROM history WHERE ${needsKey('')};
  `)
}
