import { test } from 'node:test'
import assert from 'node:assert/strict'
import { railEnd, railMotion, railPose, type LibraryPage } from '../../src/shared/libraryMotion'

test('every rail glyph returns to its resting pose after the selection marker', () => {
  for (const name of Object.keys(railMotion) as LibraryPage[]) {
    const end = railEnd(name)
    assert.equal(end, name === 'boosts' ? 45 : 35)
    for (const track of Object.values(railMotion[name])) {
      assert.deepEqual(railPose(track, 1), railPose(track, end))
      for (let frame = 1; frame <= end; frame += 0.25) {
        const p = railPose(track, frame)
        assert.ok(Object.values(p).every(Number.isFinite))
        assert.ok(p.scaleX >= 0 && p.scaleY >= 0 && p.opacity >= 0 && p.opacity <= 1)
      }
    }
  }
})
test('the print, arrow, lid, bristles and paper have independent peaks', () => {
  assert.equal(railPose(railMotion.media.landscape, 20).y, -15)
  assert.equal(railPose(railMotion.media.print, 22).angle, -11.6)
  assert.equal(railPose(railMotion.downloads.arrow, 21).y, -10.8)
  assert.equal(railPose(railMotion.downloads.shaft, 11).bend, 1)
  assert.equal(railPose(railMotion.documents.mark, 11).scaleX, 7 / 9)
  assert.equal(railPose(railMotion.spaces.front, 19).angle, 29)
  assert.equal(railPose(railMotion.boosts.hair, 27).bend, 1)
  assert.equal(railPose(railMotion.boosts.large, 21).scaleX, 0)
  assert.equal(railPose(railMotion.boosts.small, 21).scaleX, 1)
  assert.equal(railPose(railMotion.archive.lid, 22).y, -20.07)
  assert.equal(railPose(railMotion.archive.rim, 22).opacity, 1)
})
test('the Boost bristles bend on the return while the handle swings around its hanging hole', () => {
  const { brush, hair, tile } = railMotion.boosts
  assert.deepEqual(brush.origin, [18.25, 109.5])
  assert.deepEqual(tile.origin, [61.89, 63.14])
  for (const [frame, expected] of [
    [21, 0],
    [22, 0],
    [23, 0.2],
    [25, 0.6],
    [27, 1],
    [28, 15 / 16],
    [35, 0.5],
    [43, 0],
    [45, 0],
  ]) {
    assert.ok(Math.abs(railPose(hair, frame).bend - expected) < 0.001, 'frame ' + frame)
  }
  for (const [frame, angle, y] of [
    [11, 9.74, 112.03],
    [24, -15.29, 98.97],
    [27, -17.16, 103.49],
  ]) {
    const pose = railPose(brush, frame)
    assert.ok(Math.abs(pose.angle - angle) < 0.14)
    assert.ok(Math.abs(brush.origin[1] + pose.y - y) < 0.08)
  }
})
test('the Archive slot curves under load and settles before the box lands', () => {
  const { slot, lid } = railMotion.archive
  for (const [frame, drop] of [
    [1, 0],
    [4, 0.554],
    [6, 1.281],
    [11, 2.562],
    [14, 2.008],
    [20, 0.072],
    [21, 0],
    [35, 0],
  ]) {
    const pose = railPose(slot, frame)
    assert.ok(Math.abs(2.562 * pose.bend - drop) < 0.003, 'frame ' + frame)
    assert.equal(pose.opacity, 1)
  }
  for (const [frame, angle, y] of [
    [1, 0, 37.15],
    [11, 0, 45.44],
    [21, -5.78, 17.47],
    [28, 2.85, 21.3],
  ]) {
    const pose = railPose(lid, frame)
    assert.ok(Math.abs(lid.origin[1] + pose.y - y) < 0.065)
    assert.ok(Math.abs(pose.angle - angle) < 0.05)
  }
})
test('the Downloads arrow narrows and then continues lengthening after the tip returns', () => {
  const { shaft, tip } = railMotion.downloads
  for (const [frame, top, half] of [
    [1, 39.95, 19.31],
    [5, 44.76, 18.81],
    [11, 51.98, 18.06],
    [16, 46.91, 18.69],
    [21, 41.84, 19.31],
    [25, 41.3, 19.31],
    [30, 40.63, 19.31],
    [35, 39.95, 19.31],
  ]) {
    assert.ok(
      Math.abs(39.95 + 12.03 * railPose(shaft, frame).bend - top) < 0.012,
      'top on frame ' + frame,
    )
    assert.ok(
      Math.abs(19.31 - 1.25 * railPose(tip, frame).bend - half) < 0.012,
      'width on frame ' + frame,
    )
  }
})
