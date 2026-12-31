import type { ImportedVisit } from '../shared/historyImport'
import { historySite } from '../shared/historySite'

const day = 86_400_000
function localDate(time: number) {
  const date = new Date(time)
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / day
}

interface Candidate {
  url: string
  last: number
  days: number
  direct: number
  score: number
}

// A busy feed shouldn't outrank a site used every morning. Count each
// local day once, plus one bonus if the visitor typed or bookmarked it.
// The two bit masks keep memory independent of the number of visits.
export function importedSites(now = Date.now()) {
  const today = localDate(now)
  const sites = new Map<string, Candidate>()
  let previous: string | undefined
  let site: ReturnType<typeof historySite>

  function add({ url, time, transition, indirect }: ImportedVisit) {
    if (time > now || time < now - 31 * day) return
    const eligible = transition === 'typed' || transition === 'auto_bookmark'
    if (transition && !eligible && transition !== 'link') return
    const direct = eligible && !indirect
    const age = today - localDate(time)
    if (!Number.isInteger(age) || age < 0 || age >= 30) return
    // The History reader yields all visits to one page together.
    if (url !== previous) {
      previous = url
      site = historySite(url)
    }
    if (!site) return
    let row = sites.get(site.key)
    if (!row) {
      if (sites.size >= 32768) return
      row = { url: site.url, last: time, days: 0, direct: 0, score: 0 }
      sites.set(site.key, row)
    }
    const bit = 1 << age
    if (!(row.days & bit)) row.score += age < 7 ? 4 : age < 14 ? 2 : 1
    row.days |= bit
    if (direct && !(row.direct & bit)) {
      row.direct |= bit
      row.score += 1
    }
    if (time > row.last) {
      row.url = site.url
      row.last = time
    }
  }

  function suggestions() {
    return [...sites.values()]
      .filter(({ days }) => days & (days - 1))
      .sort((a, b) => b.score - a.score || b.last - a.last || a.url.localeCompare(b.url))
      .slice(0, 24)
      .map(({ url }) => url)
  }

  return { add, suggestions }
}
