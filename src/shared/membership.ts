// A date in the calendar where the library was created. Changing time zones
// later shouldn't move the printed date back a day.
export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
}

export function membership(day: string | undefined, today = new Date()) {
  const start = new Date(day + 'T12:00:00')
  const first = localDay(start) === day ? start : today
  const year = first.getFullYear()
  const month = first.getMonth()
  // Clamp a Feb 29 or a 31st to the last day of a shorter month.
  const end = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()
  const months = Math.max(
    0,
    (today.getFullYear() - year) * 12 +
      today.getMonth() -
      month -
      Number(today.getDate() < Math.min(first.getDate(), end)),
  )
  return {
    joined: first.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
    season: (month < 4 ? 'EARLY' : month < 8 ? 'MID' : 'LATE') + ' ’' + String(year).slice(-2),
    months,
    years: Math.floor(months / 12),
  }
}
