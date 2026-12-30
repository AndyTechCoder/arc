import test from 'node:test'
import assert from 'node:assert/strict'
import { favoriteImageTint, favoriteMark } from '../../src/shared/favoriteColor'

function artwork(rgb: (x: number, y: number) => number[]) {
  const image = new Uint8ClampedArray(32 * 32 * 4)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) image.set(rgb(x, y), (y * 32 + x) * 4)
  return image
}

test('Favorites follow the tray mark only for the corresponding service', () => {
  assert.equal(favoriteMark('github.com'), null)
  assert.equal(favoriteMark('github.com.invalid'), undefined)
  assert.equal(favoriteMark('mail.google.com.evil.example'), undefined)
  assert.equal(favoriteMark('notslack.com'), undefined)
  assert.equal(favoriteMark('team.slack.com'), favoriteMark('slack.com'))
  assert.equal(favoriteMark('open.spotify.com')?.lightRim, 'rgb(27 222 72 / 46%)')
  assert.match(favoriteMark('mail.google.com')!.darkRim, /^conic-gradient/)
  assert.match(favoriteMark('mail.google.com')!.darkFill, /^linear-gradient/)
})
test('transparent padding, neutral type and a few bright pixels do not tint the tile', () => {
  const gray = artwork((x, y) =>
    x === 0 ? [255, 0, 0, 20] : y === 3 && x < 8 ? [10, 150, 60, 255] : [238, 242, 235, 255],
  )
  assert.equal(favoriteImageTint(gray), undefined)
  assert.equal(favoriteImageTint(gray.subarray(0, 200)), undefined)
  const single = artwork((x, y) =>
    x < 2 || y > 28 ? [255, 0, 0, 0] : x < 22 ? [255, 255, 255, 255] : [211, 34, 26, 255],
  )
  assert.equal(favoriteImageTint(single)?.lightRim, 'rgb(211 34 26 / 0.5)')
})
test('two colors on opposite sides of a favicon run across the selection in the same direction', () => {
  const x = artwork((x) => (x < 16 ? [10, 65, 215, 255] : [223, 28, 21, 255]))
  const y = artwork((_, y) => (y < 16 ? [10, 65, 215, 255] : [223, 28, 21, 255]))
  assert.equal(
    favoriteImageTint(x)?.darkRim,
    'linear-gradient(90deg, rgb(10 65 215 / 0.5), rgb(223 28 21 / 0.5))',
  )
  assert.match(favoriteImageTint(y)!.darkFill, /^linear-gradient\(180deg/)
})
