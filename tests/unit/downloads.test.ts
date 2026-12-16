import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flightGeometry, trayClock } from '../../src/shared/downloads'

function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 0.01, a + ' ≠ ' + b)
}
test('download flight uses constant horizontal speed, a 90-point apex and the Library bin', () => {
  const flight = flightGeometry({ x: 1394, y: 207 }, 1728, 1084)
  const { frame, apex, duration } = flight
  close(frame(0).x, 1394)
  close(frame(0).y, 207)
  close(frame(0).opacity, 0)
  close(frame(0).angle, -45)
  close(frame(0).diameter, 32)
  close(frame(apex).y, 117)
  close(frame(apex).diameter, 48)
  close(frame(apex).opacity, 1)
  close(frame(duration / 2).x, (1394 + 33) / 2)
  close(frame(duration / 2).angle, 0)
  close(frame(duration).x, 33)
  close(frame(duration).y, 1084 - 37)
  close(((1394 - 33) / duration) * 1000, 1361 / (Math.sqrt(180 / 2630) + Math.sqrt(1860 / 2630)))
})
test('off-window origins are constrained and hidden sidebars use a floating bin', () => {
  const flight = flightGeometry({ x: -350, y: 2000 }, 800, 500, true)
  assert.deepEqual(flight.start, { x: 0, y: 500 })
  close(flight.frame(flight.duration).x, 18)
  close(flight.frame(flight.duration).y, 463)
  assert.deepEqual(flightGeometry({ x: 2500, y: -200 }, 800, 500).start, { x: 800, y: 0 })
})
test('the tray uses full units, floors elapsed time and tolerates a backward clock change', () => {
  for (const [sec, label] of [
    [-60, 'Just now'],
    [0, 'Just now'],
    [54.5, '54 seconds ago'],
    [60, '1 minute ago'],
    [3720, '1 hour ago'],
    [175000, '2 days ago'],
  ] as const) {
    assert.equal(trayClock(0, sec * 1000, 'en-US'), label)
  }
})
