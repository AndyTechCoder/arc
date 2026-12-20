// Compare only the geometry shared by the sign-up notice and local setup.
// The text beneath the heading, artwork, and actions differ by design.
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { PNG } from 'pngjs'

const [actual, other] = process.argv.slice(2)
if (!actual) throw Error('Pass a setup-gallery.png window capture and optionally a reference capture.')
function read(path) {
  const image = PNG.sync.read(readFileSync(path))
  const scale = image.width / 1280
  assert.ok(
    [1, 2].includes(scale) && image.height === 800 * scale,
    'Expected a 1280 × 800 point setup window.',
  )
  const red = (x, y) => image.data[(y * image.width + x) * 4]
  assert.ok(
    red(100 * scale, 180 * scale) > 249 && red(650 * scale, 180 * scale) < 160,
    'Wait for the white panel to finish moving.',
  )
  return { red, scale }
}
const frame = read(actual)
const ref = other ? read(other) : undefined
const scale = frame.scale
if (ref) assert.equal(scale, ref.scale, 'Use matching backing scales.')
function compare(name, [l, t, r, b], threshold, expected) {
  let count = 0,
    intersection = 0,
    union = 0,
    left = Infinity,
    top = Infinity,
    right = 0,
    bottom = 0
  for (let y = t * scale; y < b * scale; y++)
    for (let x = l * scale; x < r * scale; x++) {
      const on = frame.red(x, y) < threshold
      if (on) {
        count++
        left = Math.min(x, left)
        top = Math.min(y, top)
        right = Math.max(x + 1, right)
        bottom = Math.max(y + 1, bottom)
      }
      if (ref) {
        const target = ref.red(x, y) < threshold
        if (on && target) intersection++
        if (on || target) union++
      }
    }
  const bounds = [left, top, right, bottom].map((n) => n / scale)
  const area = count / scale ** 2
  const overlap = ref ? Number((intersection / union).toFixed(4)) : undefined
  console.log(name, { bounds, area, overlap })
  assert.ok(
    bounds.every((v, i) => Math.abs(expected[i] - v) <= 1.5),
    name + ' bounds have moved',
  )
  assert.ok(Math.abs(area - expected[4]) < 0.1 * expected[4], name + ' weight has changed')
}
compare('Small mark', [290, 100, 360, 155], 160, [301, 110, 337, 140, 300])
compare('Heading', [130, 156, 520, 233], 140, [138, 166, 500, 228, 6525])
compare('Scallops', [634, 0, 644, 800], 153, [637, 0, 644, 800, 3962])
compare('Primary action', [224, 330, 415, 390], 249, [244, 339, 395, 379, 5821])
