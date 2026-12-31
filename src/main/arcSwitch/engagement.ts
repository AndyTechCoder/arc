import { dict, type Dict } from '../../shared/arcFormat'
import type { SiteScore } from '../../shared/historyImport'
import { contentPattern } from '../../shared/sitePatterns'
import { decayedScore, sameScoreDay, validScore } from '../visitScores'

// Chrome saves a double in microseconds since 1601. Convert only locally.
// Carry a decayed score as of this switch, never the source timestamp,
// installed-app launch times or any site's permission decisions.
export function engagementScores(prefs: Dict, now = Date.now()) {
  const exceptions = dict(dict(dict(prefs.profile).content_settings).exceptions)
  const records = dict(exceptions.site_engagement)
  const scores = new Map<string, SiteScore>()
  for (const [key, entry] of Object.entries(records)) {
    if (!key.endsWith(',*') || key.length > 300) continue
    const raw = key.slice(0, -2)
    const scope = contentPattern(raw)
    if (!scope || !('origin' in scope)) continue
    const site = new URL(scope.origin)
    const port = site.port || (site.protocol === 'https:' ? '443' : '80')
    if (raw !== site.protocol + '//' + site.hostname + ':' + port) continue
    const { rawScore, pointsAddedToday = 0, lastEngagementTime } = dict(dict(entry).setting)
    if (
      typeof rawScore !== 'number' ||
      typeof lastEngagementTime !== 'number' ||
      typeof pointsAddedToday !== 'number'
    )
      continue
    const asOf = Math.floor(lastEngagementTime / 1000) - 11644473600000
    if (asOf > now || !validScore({ points: rawScore, today: pointsAddedToday, asOf })) continue
    const points = decayedScore(rawScore, asOf, now)
    if (points)
      scores.set(site.origin, {
        points,
        asOf: now,
        today: sameScoreDay(asOf, now) ? pointsAddedToday : 0,
      })
  }
  return scores
}
