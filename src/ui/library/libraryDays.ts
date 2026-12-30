const day = 86_400_000

// Feed rows newest first. Only the first item of a local day decides
// its heading. Keep the two local boundaries separate from 24h ages
// (including when clocks jump forward or back).
export function libraryDays(now = Date.now(), locale?: string) {
  const local = new Date(now)
  const year = local.getFullYear()
  const month = local.getMonth()
  const date = local.getDate()
  const today = new Date(year, month, date).getTime()
  const yesterday = new Date(year, month, date - 1).getTime()
  let next = new Date(year, month, date + 1).getTime()
  let start = NaN
  let end = NaN
  let previous: string | Date | undefined
  let relative: Intl.RelativeTimeFormat | undefined
  let short: Intl.DateTimeFormat | undefined
  let long: Intl.DateTimeFormat | undefined

  function label(ms: number, entry: Date) {
    if (start === today) return 'Today'
    if (start === yesterday) return 'Yesterday'
    const age = Math.floor((now - ms) / day)
    if (start < yesterday && age < 30) {
      relative ??= new Intl.RelativeTimeFormat(locale, { numeric: 'always' })
      if (age >= 7) {
        const weeks = Math.floor(age / 7)
        // The last group becomes an absolute date at 30 full days.
        next = Math.min(next, ms + Math.min((weeks + 1) * 7, 30) * day)
        return relative.format(-weeks, 'week')
      }
      // A late evening just before yesterday can still be less
      // than two full days old. Update at the next full day.
      next = Math.min(next, ms + (age + 1) * day)
      return relative.format(-Math.max(1, age), 'day')
    }
    return Number.isFinite(start) ? entry : 'Unknown date'
  }

  // Older absolute dates may span thousands of days. Format only the
  // handful of headings actually mounted by the virtual list.
  function format(entry: string | Date) {
    if (typeof entry === 'string') return entry
    if (year === entry.getFullYear()) {
      short ??= new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' })
      return short.format(entry)
    }
    long ??= new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', year: 'numeric' })
    return long.format(entry)
  }

  return {
    format,
    heading(ms: number) {
      if (ms >= start && ms < end) return
      const entry = new Date(ms)
      start = entry.setHours(0, 0, 0, 0)
      end = new Date(entry.getFullYear(), entry.getMonth(), entry.getDate() + 1).getTime()
      const title = label(ms, entry)
      // Consecutive evenings and mornings can have the same age.
      if (title === previous) return
      previous = title
      return title
    },
    get next() {
      return next
    },
    now,
    offset: local.getTimezoneOffset(),
  }
}
