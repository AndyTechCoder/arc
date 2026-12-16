import test from 'node:test'
import assert from 'node:assert/strict'
import { sidebarDrag, musicSite } from '../../src/shared/sidebar'

test('sidebar movement respects speed, the default notch and the hide threshold', () => {
  const drag = (width: number, velocity = 22) => sidebarDrag(260, width - 260, velocity, 1600)
  assert.deepEqual(drag(242), { hidden: false, width: 242 })
  assert.equal(drag(240).width, 228)
  assert.equal(drag(216).width, 228)
  assert.equal(drag(214).width, 214)
  assert.equal(drag(220, 500).width, 220)
  assert.equal(drag(163).width, 164)
  assert.equal(drag(600).width, 500)
  assert.deepEqual(drag(81), { hidden: true, width: 260 })
  assert.deepEqual(drag(82), { hidden: false, width: 164 })
  assert.equal(sidebarDrag(200, 20, 4, 1000, false).width, 220)
})

test('music playback decorations are limited to music sites', () => {
  assert.equal(musicSite('open.spotify.com'), true)
  assert.equal(musicSite('music.youtube.com'), true)
  assert.equal(musicSite('youtube.com'), false)
  assert.equal(musicSite('notspotify.com'), false)
})
