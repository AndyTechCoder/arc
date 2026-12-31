import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previewSource } from '../../src/shared/appPreview'
import {
  calendarEvents,
  meetingURL,
  meetingTime,
  nextMeeting,
  showJoin,
  hourLabel,
  calendarHours,
  eventLanes,
  type CalendarRow,
  type CalendarEvent,
} from '../../src/shared/calendar'

const source = previewSource('https://calendar.google.com/calendar/u/2/r')!
const day = (h = 0, m = 0) => new Date(2026, 11, 17, h, m).getTime()
const call = 'https://meet.google.com/abc-defg-hij'

test('one local day of timed events survives mixed calendar markup, overnight meetings and repeated instances', () => {
  const now = day(9, 52)
  const events = calendarEvents(
    source,
    [
      { title: 'Across midnight', start: String(day(-1)), end: String(day(0, 15)) },
      { title: 'Last night', start: String(day(-2)), end: String(day()) },
      { title: 'Tomorrow', start: String(day(24)), end: String(day(25)) },
      { title: 'Date only', start: '2026-12-17', end: '2026-12-18' },
      {
        id: 'event-1',
        label: '10:00am to 10:15am, Büro, Thursday, December 17, 2026',
        color: 'rgb(98, 60, 188)',
      },
      { id: 'event-1', label: '10:00am to 10:15am, Büro, December 17, 2026', links: [call] },
      { id: 'event-1', label: '11:45 – 12:30 PM, Lunch, Calendar', day: '2026-12-17' },
      {
        id: 'event-2',
        label: '17:00 to 17:30, Hello, Calendar',
        day: String((2026 << 9) | (11 << 5) | 17),
      },
      { label: '11 – 11:30am, Declined, December 17, 2026' },
      {
        title: 'Dinner',
        start: new Date(day(18)).toISOString(),
        end: new Date(day(19)).toISOString(),
        status: 'tentative',
      },
      { label: '11:45pm to 12:15am, Late, Today' },
      { label: '11am to 11:30am, No day or date' },
      { label: '11am to 11:30am, Another day, December 18, 2026' },
    ],
    now,
  )
  assert.deepEqual(
    events.map((e) => e.title),
    ['Across midnight', 'Büro', 'Lunch', 'Hello', 'Dinner', 'Late'],
  )
  assert.equal(events[1].href, source.base + 'r/eventedit/event-1')
  assert.equal(events[1].meeting, call)
  assert.equal(events[1].color, '#623cbc')
  assert.equal(events[2].start, day(11, 45))
  assert.equal(events[2].end, day(12, 30))
  assert.equal(events[3].start, day(17))
  assert.equal(events[4].start, day(18))
  assert.equal(events.at(-1)!.end, day(24, 15))
  assert.equal(meetingTime(events[1], now), '8m')
  assert.equal(meetingTime(events[2], now), '1h 53m')
  assert.equal(meetingTime(events[1], day(10)), 'Now')
  assert.equal(hourLabel(new Date(day())), '12 AM')
  assert.equal(hourLabel(new Date(day(12))), '12 PM')
})

test('only explicit meeting links on the provider open through Join Meeting', () => {
  for (const value of [
    call,
    'https://teams.microsoft.com/l/meetup-join/19%3ameeting_hash/0?context=test',
    'https://company.zoom.us/j/1234567890?pwd=local',
    'https://company.webex.com/meet/alex',
    'https://around.co/r/abc',
    'https://teams.live.com/meet/123456?p=xyz',
  ]) {
    assert.equal(meetingURL(value), value)
  }
  for (const value of [
    'https://meet.google.com.someone.test/abc-defg-hij',
    'https://zoom.us@malicious.test/j/1234567890',
    'https://meet.google.com:9000/abc-defg-hij',
    'https://zoom.us/redirect?url=https://example.com',
    'http://company.zoom.us/j/1234567890',
    'javascript:alert(1)',
    'https://example.org/',
  ]) {
    assert.equal(meetingURL(value), undefined)
  }
})

test('a call is eligible at its exact threshold, never after ending or before accepting', () => {
  const rows: CalendarRow[] = ['needsAction', 'accepted', 'accepted'].map((status, i) => ({
    status,
    title: 'Meeting ' + i,
    links: [call],
    start: String(day(9 + i) / 1000),
    end: String(day(10 + i) / 1000),
  }))
  const events = calendarEvents(source, rows, day(9, 30))
  const callOne = nextMeeting(events, day(9, 30), true)!
  assert.equal(callOne.title, 'Meeting 1')
  assert.equal(nextMeeting(events, day(11), true)?.title, 'Meeting 2')
  assert.equal(nextMeeting(events, day(12), true), undefined)
  assert.equal(showJoin(events[0], 10, day(9)), false)
  assert.equal(showJoin(callOne, -1, day(10)), false)
  assert.equal(showJoin(callOne, 0, day(9, 59)), false)
  assert.equal(showJoin(callOne, 0, day(10)), true)
  assert.equal(showJoin(callOne, 2, day(9, 58) - 1), false)
  assert.equal(showJoin(callOne, 2, day(9, 58)), true)
  assert.equal(showJoin(callOne, 10, day(9, 50)), true)
  assert.equal(showJoin(callOne, 2, day(11)), false)
})

test('calendar columns reserve space for short meetings and merge back after a group', () => {
  const events = calendarEvents(
    source,
    [
      [0, 60],
      [10, 25],
      [40, 70],
      [70, 90],
    ].map(([a, b]) => ({ start: String(day(15, a)), end: String(day(15, b)) })),
    day(9),
  )
  const layout = eventLanes(events)
  assert.deepEqual(
    layout.map((e) => [e.lane, e.columns]),
    [
      [0, 2],
      [1, 2],
      [1, 2],
      [0, 1],
    ],
  )
  assert.equal(layout[0].height, 41)
  assert.equal(layout[1].height, 17)
})

test('visible clocks use local calendar days, including date-first labels and abbreviated ranges', () => {
  const events = calendarEvents(
    source,
    [
      { label: '2026-12-17, 09:00 – 09:30, First' },
      { label: '10:00 – 10:30, Second, 17 December 2026' },
      { label: '11 a.m. to 1, Lunch, Today' },
      { label: '2 – 3.15 pm, Visit, 17 Dec 2026' },
      { label: '15h45 – 16h15, Réunion', day: '20261217' },
      { label: '11 – 1 AM, Night shift, Today' },
      { title: 'Late', start: '23:55', end: '00:05', day: '2026-12-17' },
      { title: 'After hours', start: '2026-12-17T23:57:00', end: '00:07' },
      { label: '2026-12-16, 09:00 – 09:30, Yesterday' },
      { label: '1 PM to 3 PM, Holiday, 17 December 2025' },
      { label: '12:00 – 12:00, No duration, Today' },
      { label: '2026-12-17, Chapter 1-2, Today' },
      { title: 'Reversed timestamp', start: String(day(18)), end: String(day(17)) },
      { title: 'Invite', status: 'declined', label: '10:00–12:30, Today' },
    ],
    day(9),
  )
  assert.deepEqual(
    events.map(({ title, start, end }) => [title, start, end]),
    [
      ['First', day(9), day(9, 30)],
      ['Second', day(10), day(10, 30)],
      ['Lunch', day(11), day(13)],
      ['Visit', day(14), day(15, 15)],
      ['Réunion', day(15, 45), day(16, 15)],
      ['Night shift', day(23), day(25)],
      ['Late', day(23, 55), day(24, 5)],
      ['After hours', day(23, 57), day(24, 7)],
    ],
  )
})

test('all-day entries stay out of timed previews even when local midnight is only 23 hours away', () => {
  const original = process.env.TZ
  try {
    process.env.TZ = 'America/Los_Angeles'
    const local = (hour: number, minute = 0) => new Date(2026, 2, 8, hour, minute).getTime()
    assert.equal(local(24) - local(0), 23 * 3600000)
    const events = calendarEvents(
      source,
      [
        { title: 'Spring forward', start: '2026-03-08T00:00', end: '2026-03-09T00:00', links: [call] },
        { title: 'In another time zone', start: String(local(2)), end: String(local(24)), allDay: true },
        { title: 'Timed', start: '2026-03-08T01:30', end: '2026-03-08T03:15' },
        { title: 'Day began', start: String(local(0)), end: String(local(0, 30)) },
        { title: 'Short night', start: '23:55', end: '00:15', day: '2026-03-08' },
        { title: 'Yesterday', start: String(local(-1)), end: String(local(0)) },
      ],
      local(9),
    )
    assert.deepEqual(
      events.map(({ title, start, end }) => [title, start, end]),
      [
        ['Day began', local(0), local(0, 30)],
        ['Timed', local(1, 30), local(3, 15)],
        ['Short night', local(23, 55), local(24, 15)],
      ],
    )
    assert.equal(nextMeeting(events, local(9), true), undefined)
  } finally {
    if (original === undefined) delete process.env.TZ
    else process.env.TZ = original
  }
})

test('a short overnight event keeps its minimum tappable height without covering the next event', () => {
  const events = calendarEvents(
    source,
    [
      { title: 'Overnight', start: String(day(-1)), end: String(day(0, 2)) },
      { title: 'Next', start: String(day(0, 5)), end: String(day(0, 30)) },
      { title: 'Later', start: String(day(1)), end: String(day(1, 15)) },
    ],
    day(0),
  )
  const layout = eventLanes(events, day(0))
  assert.deepEqual(
    layout.map(({ height, lane, columns }) => [height, lane, columns]),
    [
      [17, 0, 2],
      [17, 1, 2],
      [17, 0, 1],
    ],
  )
  assert.equal(layout[0].event.start, day(-1))
})

test('provider RSVP states do not promote unanswered, tentative or delegated invitations to calls', () => {
  const outlook = previewSource('https://outlook.office.com/calendar/0/view/day')!
  const replies: [string, CalendarEvent['status'] | undefined][] = [
    ['none', 'invited'],
    ['notResponded', 'invited'],
    ['tentativelyAccepted', 'tentative'],
    ['tentative', 'tentative'],
    ['needsAction', 'invited'],
    ['NEEDS-ACTION', 'invited'],
    ['no_response', 'invited'],
    ['not attending', undefined],
    ['declined', undefined],
    ['DELEGATED', undefined],
    ['canceled', undefined],
    ['organizer', 'accepted'],
    ['accepted', 'accepted'],
  ]
  for (const [status, expected] of replies) {
    const row = { title: 'Bureau', status, start: String(day(8)), end: String(day(9)), links: [call] }
    const [event] = calendarEvents(outlook, [row], day(8))
    assert.equal(event?.status, expected, status)
    assert.equal(!!(event && showJoin(event, 2, day(8))), expected === 'accepted', status)
    assert.equal(
      event && nextMeeting([event], day(8), true)?.title,
      expected === 'accepted' ? 'Bureau' : undefined,
      status,
    )
  }
})

test('repeated calendar blocks cannot add a meeting back after a decline or change an unanswered invitation into a live call', () => {
  const base = {
    title: 'Office hours',
    id: 'example0',
    start: String(day(9)),
    end: String(day(10)),
    links: [call],
  }
  const later = { ...base, start: String(day(11)), end: String(day(12)), status: 'accepted' }
  for (const reversed of [false, true]) {
    for (const status of ['declined', 'cancelled', 'notResponded', 'tentativelyAccepted']) {
      const rows: CalendarRow[] = [base, { ...base, status }]
      const all = calendarEvents(source, [...(reversed ? rows.reverse() : rows), later], day(9))
      assert.equal(all.length, status === 'declined' || status === 'cancelled' ? 1 : 2)
      assert.equal(nextMeeting(all, day(9), true)?.start, day(11))
      assert.equal(nextMeeting(all, day(9))?.start, day(11))
      assert.equal(
        all.some((e) => showJoin(e, 10, day(9))),
        false,
      )
    }
  }
})

test('event status and attendee response are independent, including a cancellation after accepting', () => {
  const base = { title: 'Review', start: String(day(8)), end: String(day(9)), links: [call] }
  function read(status: string, response?: string, label?: string) {
    return calendarEvents(source, [{ ...base, status, response, label }], day(8))[0]
  }
  assert.equal(read('confirmed', 'accepted').status, 'accepted')
  assert.equal(read('confirmed', 'organizer').status, 'accepted')
  assert.equal(read('cancelled', 'accepted'), undefined)
  assert.equal(read('confirmed', 'declined'), undefined)
  assert.equal(read('confirmed', 'notResponded').status, 'invited')
  assert.equal(read('confirmed', 'tentativelyAccepted').status, 'tentative')
  assert.equal(read('confirmed', 'needsAction').status, 'invited')
  assert.equal(read('confirmed', 'unrecognized').status, 'invited')
  assert.equal(read('confirmed', undefined, 'Review, Not responded').status, 'invited')
  assert.equal(read('confirmed', undefined, 'Review, Maybe').status, 'tentative')
  assert.equal(read('confirmed', 'accepted', 'Maybe next week').status, 'accepted')
})

test('calendar labels keep their local day, 24-hour ranges and shared meridiem', () => {
  const cases: [string, string, string, number, number][] = [
    ['de-DE', '17. Dezember 2026, 9 bis 10 Uhr, Entwurf', 'Entwurf', day(9), day(10)],
    ['de', '10:15 bis 11:00 Uhr, Einkauf, Heute', 'Einkauf', day(10, 15), day(11)],
    ['fr-CA', 'Aujourd’hui, 10 h 00 – 11 h 30, Accueil', 'Accueil', day(10), day(11, 30)],
    ['fr', "11 h à 13 h, Repas, Aujourd'hui", 'Repas', day(11), day(13)],
    ['es-ES', '17 de diciembre de 2026, de 10 a 11, Revisión', 'Revisión', day(10), day(11)],
    ['es-MX', '11:45 a 1:15 p. m., Prueba, hoy', 'Prueba', day(11, 45), day(13, 15)],
    ['pt-BR', '17 de dezembro de 2026, 10h às 11h30, Entrevista', 'Entrevista', day(10), day(11, 30)],
    ['it', 'Oggi, 09:00 alle 12:30, Colloquio', 'Colloquio', day(9), day(12, 30)],
    ['nl', '18.00 tot 21.00, Vergadering, 17 december 2026', 'Vergadering', day(18), day(21)],
    ['fr', '17 décembre 2026, 23 h 30 à 00 h 15, Vol', 'Vol', day(23, 30), day(24, 15)],
  ]
  for (const [language, label, title, start, end] of cases) {
    const rows = calendarEvents(source, [{ language, label }], day(8))
    assert.deepEqual(
      rows.map((r) => [r.title, r.start, r.end]),
      [[title, start, end]],
      label,
    )
  }
  assert.deepEqual(
    calendarEvents(
      source,
      [
        { language: 'es', label: '17 de diciembre de 2025, 09:00 a 10:00, Anterior' },
        { language: 'es', label: '18 de diciembre, 09:00 a 10:00, Siguiente' },
        { language: 'es', label: 'Capítulos 10 a 11, hoy' },
        { language: 'nl', label: 'Delen 10–11, vandaag' },
        { language: 'fr', label: 'Aujourd’hui, 10 h 77 à 11 h, Invalide' },
        { language: 'fr', label: 'Aujourd’hui, 10 h à 11 h 77, Invalide' },
        { language: 'fr', day: "Aujourd'hui", start: '1 1', end: '12 h', title: 'Invalide' },
        { language: 'de', label: 'Heute, 24:10 bis 25:00 Uhr, Ungültig' },
        { language: 'invalid tag', label: 'Heute, 09:00–10:00, Unbekannt' },
      ],
      day(8),
    ),
    [],
  )
})

test('localized date headers accept the month names used by the running browser', () => {
  for (const language of ['fr', 'es', 'de', 'nl', 'it', 'pt']) {
    for (const month of ['short', 'long'] as const) {
      const format = new Intl.DateTimeFormat(language, { day: 'numeric', month, year: 'numeric' })
      for (let i = 0; i < 12; i++) {
        const now = new Date(2026, i, 8, 9).getTime()
        const today = format.format(now)
        const row = { language, day: today, title: 'Meeting', start: '11:00', end: '11:30' }
        assert.equal(calendarEvents(source, [row], now).length, 1, today)
        assert.equal(calendarEvents(source, [row], new Date(2026, i, 9, 9).getTime()).length, 0, today)
        assert.equal(calendarEvents(source, [row], new Date(2025, i, 8, 9).getTime()).length, 0, today)
      }
    }
  }
})

test('localized declines, all-day labels and unanswered replies never become meeting shortcuts', () => {
  const timed = { title: 'Review', day: '20261217', start: '11:00', end: '11:30', links: [call] }
  for (const [language, label] of [
    ['de', 'Abgelehnt'],
    ['es', 'Rechazada'],
    ['pt', 'Cancelado'],
    ['fr', 'Refusé'],
    ['nl', 'Hele dag'],
    ['it', 'Tutto il giorno'],
  ]) {
    const blocked = calendarEvents(source, [{ ...timed, language, label: 'Review, ' + label }], day(9))
    assert.deepEqual(blocked, [], label)
  }
  const events = calendarEvents(
    source,
    [
      { ...timed, language: 'de', label: 'Review, Vielleicht' },
      { ...timed, language: 'fr', title: 'Salon', response: 'Sans réponse' },
      { ...timed, language: 'es', title: 'Invitación', status: 'Sin responder' },
    ],
    day(9),
  )
  assert.deepEqual(
    events.map((e) => e.status),
    ['tentative', 'invited', 'invited'],
  )
  assert.equal(nextMeeting(events, day(9), true), undefined)
  const [yes] = calendarEvents(source, [{ ...timed, language: 'fr', response: 'Accepté' }], day(9))
  assert.equal(yes.status, 'accepted')
  // An unrelated event title is not an attendee response.
  const [budget] = calendarEvents(
    source,
    [{ ...timed, language: 'de', label: 'Budget vielleicht ändern' }],
    day(9),
  )
  assert.equal(budget.status, 'accepted')
})

test('clock labels survive midnight gaps, repeated hours and split-hour changes', () => {
  const prior = process.env.TZ
  const hour = 3600000
  try {
    process.env.TZ = 'America/Santiago'
    const local = (h: number, m = 0) => new Date(2026, 8, 6, h, m).getTime()
    assert.equal(new Date(local(0)).getHours(), 1)
    const result = calendarEvents(
      source,
      [
        { title: 'Launch', day: 'Today', start: '15:00', end: '15:30' },
        { title: 'Late shift', day: '2026-09-06', start: '23:55', end: '00:15' },
      ],
      local(10),
    )
    assert.deepEqual(
      result.map((e) => [e.start, e.end]),
      [
        [local(15), local(15, 30)],
        [local(23, 55), local(24, 15)],
      ],
    )

    process.env.TZ = 'America/Los_Angeles'
    const first = new Date(2026, 10, 1).getTime()
    const rows = calendarHours(first, first + 25 * hour)
    assert.equal(rows.length, 25)
    assert.deepEqual(rows.slice(1, 4).map(hourLabel), ['1 AM', '1 AM', '2 AM'])
    const again = calendarEvents(
      source,
      [
        { title: 'After the change', start: '2026-11-01T01:10:00-08:00', end: '01:40' },
        { title: 'Spans the change', start: '2026-11-01T01:45:00-07:00', end: '01:15' },
        { title: 'Following night', start: '2026-11-01T23:30:00-08:00', end: '01:15' },
      ],
      first,
    )
    assert.deepEqual(
      again.map((e) => [e.title, (e.end - e.start) / 60000]),
      [
        ['Spans the change', 30],
        ['After the change', 30],
        ['Following night', 105],
      ],
    )

    process.env.TZ = 'Australia/Lord_Howe'
    for (const [month, day, duration] of [
      [9, 4, 23.5],
      [3, 5, 24.5],
    ]) {
      const start = new Date(2026, month, day).getTime()
      const ticks = calendarHours(start, start + duration * hour)
      assert.ok(ticks.every((time) => time.getMinutes() === 0))
      assert.equal(
        ticks.find((time) => hourLabel(time) === '3 PM')?.getTime(),
        new Date(2026, month, day, 15).getTime(),
      )
      assert.equal(ticks.at(-1)?.getHours(), 23)
    }
  } finally {
    if (prior === undefined) delete process.env.TZ
    else process.env.TZ = prior
  }
})
