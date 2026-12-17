import type { PreviewSource } from './appPreview'
import { webURL } from './urls'

export interface CalendarRow {
  start?: string
  end?: string
  day?: string
  title?: string
  label?: string
  status?: string
  color?: string
  id?: string
  links?: string[]
}

export type CalendarEvent = {
  start: number
  end: number
  title: string
  color: string
  status: 'accepted' | 'tentative' | 'invited'
  href: string
  meeting?: string
}

export type CalendarResult = { events?: CalendarEvent[]; error?: 'unavailable' | 'open' }
export type LinkLead = -1 | 0 | 2 | 5 | 10
export type CalendarOptions = {
  enabled?: boolean
  hover?: boolean
  countdown?: boolean
  lead?: LinkLead
}

const minute = 60000
const hour = 60 * minute
// Only direct meeting destinations can power the shortcut or Join button.
// Arbitrary links in titles and calendar invitations are never opened.
export function meetingURL(value: string) {
  const url = webURL(value)
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    value.length > 4096
  )
    return
  const { hostname: host, pathname: path } = url
  if (
    host === 'meet.google.com' &&
    /^\/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup\/[\w-]{2,128})\/?$/i.test(path)
  )
    return url.href
  if (
    ['teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft'].includes(host) &&
    /^\/(?:l\/meetup-join\/[\w%:=-]+|meet\/\d+)/i.test(path)
  )
    return url.href
  if (
    /^(?:[\w-]+\.)?zoom\.(?:us|com|gov)$/.test(host) &&
    /^\/(?:[jw]\/\d{6,16}|my\/[\w.-]+)\/?$/.test(path)
  )
    return url.href
  if (
    /^(?:[\w-]+\.)?webex\.com$/.test(host) &&
    (/^\/(?:meet|join)\/[\w.-]+\/?$/i.test(path) ||
      (/^\/[\w-]+\/j\.php$/i.test(path) && url.searchParams.has('MTID')))
  )
    return url.href
  if (
    ['around.co', 'www.around.co', 'app.around.co'].includes(host) &&
    /^\/(?:r|rooms?)\/[\w-]+\/?$/.test(path)
  )
    return url.href
  return undefined
}

function eventURL(source: PreviewSource, id?: string) {
  if (!id) return source.root
  if (source.app === 'googleCalendarPreview' && /^[\w-]{5,512}={0,2}$/.test(id))
    return source.base + 'r/eventedit/' + id
  if (source.app === 'outlookCalendarPreview' && /^[\w+=/-]{2,768}$/.test(id))
    return source.base + 'item/' + encodeURIComponent(id)
  return source.root
}

function dayNumber(year: number, month: number, day: number) {
  const d = new Date(year, month, day)
  if (d.getFullYear() === year && d.getMonth() === month && d.getDate() === day) return d.getTime()
  return undefined
}
function parseDay(value: string, now: number) {
  const iso = value.match(/\b(20\d{2})-?([01]\d)-?([0-3]\d)\b/)
  if (iso) return dayNumber(+iso[1], +iso[2] - 1, +iso[3])
  if (/^\d{7}$/.test(value)) {
    // Google Calendar's datekey has the local year, zero-based month and day.
    const n = Number(value)
    return dayNumber(n >> 9, (n >> 5) & 15, n & 31)
  }
  const us = value.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d\d))?/i,
  )
  if (us) {
    const m = [
      'jan',
      'feb',
      'mar',
      'apr',
      'may',
      'jun',
      'jul',
      'aug',
      'sep',
      'oct',
      'nov',
      'dec',
    ].indexOf(us[1].slice(0, 3).toLowerCase())
    return dayNumber(Number(us[3]) || new Date(now).getFullYear(), m, +us[2])
  }
  if (/\btoday\b/i.test(value)) return new Date(now).setHours(0, 0, 0, 0)
  return undefined
}

function clock(hour: string, minutes: string | undefined, am: string | undefined) {
  let h = Number(hour)
  if (h > 23 || (am && (h > 12 || h < 1))) return
  if (am) h = (h % 12) + (am.toLowerCase() === 'pm' ? 12 : 0)
  return h * 60 + Number(minutes || 0)
}
function time(value: string | undefined, day: number | undefined) {
  if (!value) return
  if (/^\d{10}$/.test(value)) return Number(value) * 1000
  if (/^\d{13}$/.test(value)) return Number(value)
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) return Date.parse(value)
  const match = value.match(/^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?$/i)
  if (day === undefined || !match) return
  const mins = clock(match[1], match[2], match[3])
  return mins === undefined ? undefined : new Date(day).setMinutes(mins)
}
function times(row: CalendarRow, label: string, now: number) {
  const day = parseDay(row.day ?? '', now) ?? parseDay(label, now)
  let start = time(row.start, day)
  let end = time(row.end, day)
  let title = row.title
  const span = label.match(
    /\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\s*(?:to|until|[-–—])\s*(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\b/i,
  )
  if (span && day !== undefined && (span[2] || span[3] || span[5] || span[6])) {
    let from = clock(span[1], span[2], span[3] || span[6])
    const to = clock(span[4], span[5], span[6] || span[3])
    if (from !== undefined && to !== undefined) {
      if (!span[3] && span[6] && from > to) from = (from + 720) % 1440
      start ??= new Date(day).setMinutes(from)
      end ??= new Date(day).setMinutes(to < from ? to + 1440 : to)
    }
    const after = label
      .slice(span.index! + span[0].length)
      .replace(/^[ ,.:–—-]+/, '')
      .split(',')[0]
    const before = label.slice(0, span.index).replace(/[, ]+$/, '')
    title ||= after && !parseDay(after, now) ? after : before
  }
  if (
    start === undefined ||
    end === undefined ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    end - start >= 24 * hour
  )
    return
  return { start, end, title }
}

function clean(value: string) {
  return value
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
function eventColor(value?: string) {
  if (value && /^#[0-9a-f]{6}$/i.test(value)) return value
  const rgb = value?.match(/^rgb\((\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\)$/)
  if (rgb && rgb.slice(1).every((n) => +n <= 255))
    return (
      '#' +
      rgb
        .slice(1)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')
    )
  return '#6aabff'
}

export function calendarEvents(
  source: PreviewSource,
  rows: CalendarRow[],
  now = Date.now(),
): CalendarEvent[] {
  if (source.kind !== 'calendar') return []
  const today = new Date(now).setHours(0, 0, 0, 0)
  const tomorrow = new Date(now).setHours(24, 0, 0, 0)
  const known = new Map<string, CalendarEvent>()
  for (const row of rows.slice(0, 600)) {
    const label = clean((row.label || '').slice(0, 1200))
    const status = row.status || label
    if (/\b(?:declined|cancelled|canceled|not attending|all[- ]day)\b/i.test(status + ' ' + label))
      continue
    const parsed = times(row, label, now)
    if (!parsed || parsed.start >= tomorrow || parsed.end <= today) continue
    const title = clean((parsed.title || '').slice(0, 200)) || '(No title)'
    const key = JSON.stringify([row.id || title, parsed.start, parsed.end])
    const meeting = row.links?.slice(0, 12).map(meetingURL).find(Boolean)
    const existing = known.get(key)
    if (existing) {
      existing.meeting ??= meeting
      continue
    }
    known.set(key, {
      start: parsed.start,
      end: parsed.end,
      title,
      status: /\b(?:tentative|maybe)\b/i.test(status)
        ? 'tentative'
        : /\b(?:invited|needsaction|not responded|awaiting response|no response)\b/i.test(status)
          ? 'invited'
          : 'accepted',
      color: eventColor(row.color),
      meeting,
      href: eventURL(source, row.id),
    })
  }
  return [...known.values()].sort((a, b) => a.start - b.start || b.end - a.end).slice(0, 150)
}

export function nextMeeting(events: CalendarEvent[], now: number, call = false) {
  const eligible = events.filter((e) => e.end > now && e.status === 'accepted' && (!call || e.meeting))
  return (
    eligible.filter((e) => e.start <= now).sort((a, b) => b.start - a.start)[0] ??
    eligible.sort((a, b) => a.start - b.start)[0]
  )
}

export function meetingTime(event: CalendarEvent, now: number) {
  const minutes = Math.ceil((event.start - now) / minute)
  if (minutes <= 0) return 'Now'
  if (minutes < 60) return minutes + 'm'
  return Math.floor(minutes / 60) + 'h' + (minutes % 60 ? ' ' + (minutes % 60) + 'm' : '')
}

export function showJoin(event: CalendarEvent, lead: LinkLead = 2, now = Date.now()) {
  return (
    !!event.meeting &&
    event.status === 'accepted' &&
    lead >= 0 &&
    event.start - lead * minute <= now &&
    event.end > now
  )
}

export function hourLabel(date: Date) {
  return (date.getHours() % 12 || 12) + (date.getHours() >= 12 ? ' PM' : ' AM')
}

export function eventLanes(events: CalendarEvent[]) {
  // An overlap chain keeps a stable column width until every event in that
  // chain has ended. A short meeting still gets a readable, clickable row.
  const groups: { event: CalendarEvent; lane: number; columns: number; height: number }[][] = []
  let edge = 0
  let ends: number[] = []
  for (const event of [...events].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const height = Math.max(17, ((event.end - event.start) * 42) / hour - 1)
    const until = event.start + ((height + 1) * hour) / 42
    if (event.start >= edge) {
      groups.push([])
      ends = []
    }
    const lane = ends.findIndex((until) => until <= event.start)
    const col = lane === -1 ? ends.length : lane
    ends[col] = until
    groups.at(-1)!.push({ event, lane: col, columns: 0, height })
    edge = Math.max(edge, until)
  }
  return groups.flatMap((group) => {
    const columns = 1 + Math.max(...group.map((item) => item.lane))
    return group.map((item) => ({ ...item, columns }))
  })
}
