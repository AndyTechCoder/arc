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
  assert.equal(railPose(railMotion.downloads.shaft, 11).scaleY, 0.69)
  assert.equal(railPose(railMotion.documents.mark, 11).scaleX, 7 / 9)
  assert.equal(railPose(railMotion.spaces.front, 19).angle, 29)
  assert.equal(railPose(railMotion.boosts.hair, 27).x, -5.5)
  assert.equal(railPose(railMotion.boosts.large, 21).scaleX, 0)
  assert.equal(railPose(railMotion.boosts.small, 21).scaleX, 1)
  assert.equal(railPose(railMotion.archive.lid, 22).y, -20)
  assert.equal(railPose(railMotion.archive.rim, 22).opacity, 1)
})
