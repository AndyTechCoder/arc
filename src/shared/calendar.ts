import { calendarDate, calendarReply, calendarWords } from './calendarLabels'
import type { PreviewSource } from './appPreview'
import { webURL } from './urls'

export interface CalendarRow {
  language?: string
  start?: string
  end?: string
  day?: string
  allDay?: boolean
  title?: string
  label?: string
  status?: string
  response?: string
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
function parseDay(value: string, now: number, language?: string) {
  const iso = value.match(/\b(20\d{2})-?([01]\d)-?([0-3]\d)\b/)
  if (iso) return dayNumber(+iso[1], +iso[2] - 1, +iso[3])
  if (/^\d{7}$/.test(value)) {
    // Google Calendar's datekey has the local year, zero-based month and day.
    const n = Number(value)
    return dayNumber(n >> 9, (n >> 5) & 15, n & 31)
  }
  const words = calendarWords(language)
  if (words) {
    const local = calendarDate(value, words)
    if (local === 'today') return new Date(now).setHours(0, 0, 0, 0)
    if (local) return dayNumber(local.year ?? new Date(now).getFullYear(), local.month, local.day)
  }
  const date = value.match(
    /(?:\b(\d{1,2})(?:st|nd|rd|th)?\s+)?\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b\.?(?:\s+(\d{1,2})(?:st|nd|rd|th)?\b)?(?:,?\s+(20\d\d))?/i,
  )
  if (date && (date[1] || date[3])) {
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
    ].indexOf(date[2].slice(0, 3).toLowerCase())
    return dayNumber(Number(date[4]) || new Date(now).getFullYear(), m, +(date[1] || date[3]))
  }
  if (/\btoday\b/i.test(value)) return new Date(now).setHours(0, 0, 0, 0)
  return undefined
}

function clock(hour: string, minutes: string | undefined, am: string | undefined) {
  let h = Number(hour)
  if (h > 23 || (am && (h > 12 || h < 1))) return
  if (am) h = (h % 12) + (am[0].toLowerCase() === 'p' ? 12 : 0)
  return h * 60 + Number(minutes || 0)
}

function timestamp(value?: string) {
  if (!value) return
  if (/^\d{10}$/.test(value)) return Number(value) * 1000
  if (/^\d{13}$/.test(value)) return Number(value)
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) return Date.parse(value)
  return undefined
}

function clockParts(value: string) {
  if (/\d\s+\d/.test(value)) return null
  return value
    .replace(/\s+/g, '')
    .replace(/Uhr$/i, '')
    .replace(/h$/i, ':00')
    .match(/^(\d{1,2})(?:[:.h]([0-5]\d)(?::[0-5]\d)?)?([ap]\.?m\.?)?$/i)
}

function clockMinutes(value?: string) {
  const match = value && clockParts(value)
  if (!match) return
  return clock(match[1], match[2], match[3])
}

// Both the isolated preview reader and the main process look for the
// same pair of clocks. A numeric range alone could just be a line number.
const face = String.raw`\d{1,2}(?:\s*h(?:\s*\d{1,2})?|(?:[:.]\d{1,2})?(?:\s*Uhr)?)(?:\s*[ap]\.?\s*m\.?)?`
export const calendarRange = new RegExp(
  String.raw`(?<![\p{L}\d:.-])(${face})\s*(to|until|[-–—]|bis|hasta|alle|tot|até|às|à|a)\s*(${face})(?![\p{L}\d:])`,
  'iu',
)
function visibleRange(label: string, language?: string) {
  const span = calendarRange.exec(label)
  if (!span) return
  const words = calendarWords(language)
  const before = label.slice(0, span.index).trimEnd()
  const hasFrom = words?.from.test(before)
  const separator = span[2].toLowerCase()
  if (!/^(?:to|until|[-–—])$/.test(separator) && !words?.until.includes(separator)) return
  if (!/\D/.test(span[1] + span[3]) && !hasFrom) return
  const start = clockParts(span[1])
  const end = clockParts(span[3])
  if (!start || !end) return
  let a = clock(start[1], start[2], start[3] || end[3])
  let b = clock(end[1], end[2], end[3] || start[3])
  if (a === undefined || b === undefined) return
  // A single AM/PM marker may describe a range across noon or midnight.
  if (a > b) {
    if (!start[3] && end[3]) a = (a + 720) % 1440
    if (start[3] && !end[3]) b = (b + 720) % 1440
  }
  return {
    from: a,
    to: b,
    before: (words ? before.replace(words.from, '') : before).replace(/[, ]+$/, ''),
    after: label
      .slice(span.index + span[0].length)
      .replace(/^[ ,.:–—-]+/, '')
      .split(',')[0],
  }
}

function atMinute(day: number, minutes: number, start?: number) {
  // Midnight can be skipped, making the first local time 1 AM. Set both
  // clock fields, so e.g. 3 PM means 15:00 even on that day.
  const time = new Date(day).setHours(0, minutes, 0, 0)
  if (start === undefined || time >= start) return time
  const tomorrow = new Date(day).setHours(24, minutes, 0, 0)
  // setHours picks the first occurrence of a repeated hour. Before
  // rolling into tomorrow, check for a later occurrence today.
  const later = tomorrow - 24 * hour
  if (later > start) {
    const clock = new Date(later)
    if (clock.getHours() * 60 + clock.getMinutes() === minutes) return later
  }
  return tomorrow
}

function times(row: CalendarRow, label: string, now: number) {
  let start = timestamp(row.start)
  let end = timestamp(row.end)
  const day =
    start !== undefined
      ? new Date(start).setHours(0, 0, 0, 0)
      : (parseDay(row.day ?? '', now, row.language) ?? parseDay(label, now, row.language))
  if (day === undefined) return
  let from = clockMinutes(row.start)
  let to = clockMinutes(row.end)
  let title = row.title
  const span = visibleRange(label, row.language)
  if (span) {
    from ??= span.from
    to ??= span.to
    title ||=
      span.after && parseDay(span.after, now, row.language) === undefined ? span.after : span.before
  }
  if (from !== undefined) start ??= atMinute(day, from)
  if (to !== undefined) end ??= atMinute(day, to, start)
  if (
    start === undefined ||
    end === undefined ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    end - start >= 24 * hour ||
    (start === day && end === new Date(day).setHours(24))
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

type Reply = CalendarEvent['status']

// A provider may expose both the event's state and the attendee's reply.
// A confirmed event does not imply acceptance by this attendee, and a
// canceled event can still carry their earlier "accepted" reply.
function attendance(row: CalendarRow, label: string): Reply | undefined {
  const reply = clean(row.response || '')
  const status = clean(row.status || '')
  const words = calendarWords(row.language)
  // Read only complete status fields from an accessible label. A word
  // inside a meeting name does not indicate the attendee's response.
  const parts = words ? label.split(/[,;|•]/).map((part) => calendarReply(words, part)) : []
  if ([calendarReply(words, reply), calendarReply(words, status), ...parts].includes('excluded')) return
  if (
    /\b(?:declined|cancelled|canceled|delegated|not[ _-]?attending|all[- ]day)\b/i.test(
      [reply, status, label].join(' '),
    )
  )
    return
  const value = reply || status
  const local = calendarReply(words, value)
  if (local && local !== 'excluded') return local
  if (/^none$/i.test(value)) return 'invited'
  if (/\b(?:tentative(?:ly[ _-]?accepted)?|maybe)\b/i.test(value)) return 'tentative'
  if (
    /\b(?:invited|needs[ _-]?action|not[ _-]?responded|awaiting[ _-]?response|no[ _-]?response)\b/i.test(
      value,
    )
  )
    return 'invited'
  if (/^(?:accepted|organizer)$/i.test(value)) return 'accepted'
  // Preserve the label fallback when the block describes the event but
  // has no attendee field. An unknown explicit RSVP is never a prompt.
  if (reply) return 'invited'
  if (parts.includes('invited')) return 'invited'
  if (parts.includes('tentative')) return 'tentative'
  if (/\b(?:tentative|maybe)\b/i.test(label)) return 'tentative'
  if (/\b(?:invited|needs[ -]?action|not responded|awaiting response|no response)\b/i.test(label))
    return 'invited'
  return 'accepted'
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
  const excluded = new Set<string>()
  for (const row of rows.slice(0, 600)) {
    if (row.allDay) continue
    const label = clean((row.label || '').slice(0, 1200))
    const parsed = times(row, label, now)
    if (!parsed || parsed.start >= tomorrow || parsed.end <= today) continue
    const title = clean((parsed.title || '').slice(0, 200)) || '(No title)'
    const key = JSON.stringify([row.id || title, parsed.start, parsed.end])
    if (excluded.has(key)) continue
    const status = attendance(row, label)
    if (!status) {
      // A day view and an agenda can both render this occurrence. A
      // second copy without the response must not restore a declined call.
      excluded.add(key)
      known.delete(key)
      continue
    }
    const meeting = row.links?.slice(0, 12).map(meetingURL).find(Boolean)
    const existing = known.get(key)
    if (existing) {
      if (status === 'invited' || existing.status === 'accepted') existing.status = status
      existing.meeting ??= meeting
      continue
    }
    known.set(key, {
      start: parsed.start,
      end: parsed.end,
      title,
      status,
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

// The grid uses elapsed time for durations and local time for its lines.
// Some zones advance by 30 minutes. Re-align to the next whole hour at
// each step, keeping both distinct instants when an hour repeats.
export function calendarHours(first: number, until: number) {
  const ticks: Date[] = []
  for (let stamp = first; stamp < until;) {
    const date = new Date(stamp)
    const mins = date.getMinutes()
    if (!mins) ticks.push(date)
    stamp += (60 - mins) * minute
  }
  return ticks
}

export function hourLabel(date: Date) {
  return (date.getHours() % 12 || 12) + (date.getHours() >= 12 ? ' PM' : ' AM')
}

export function eventLanes(events: CalendarEvent[], first = -Infinity) {
  // An overlap chain keeps a stable column width until every event in that
  // chain has ended. A short meeting still gets a readable, clickable row.
  const groups: { event: CalendarEvent; lane: number; columns: number; height: number }[][] = []
  let edge = -Infinity
  let ends: number[] = []
  for (const event of [...events].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (event.end <= first) continue
    // An event clipped by midnight still needs its full hit area in the day.
    const start = Math.max(first, event.start)
    const height = Math.max(17, ((event.end - start) * 42) / hour - 1)
    const until = start + ((height + 1) * hour) / 42
    if (start >= edge) {
      groups.push([])
      ends = []
    }
    const lane = ends.findIndex((until) => until <= start)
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
