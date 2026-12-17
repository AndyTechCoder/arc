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
  eventLanes,
  type CalendarRow,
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
