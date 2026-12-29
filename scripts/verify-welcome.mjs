// Validate the native window, including the last Chromium-to-WindowServer
// paint. An optional, matching reference PNG allows a pixel comparison.
// The reference is never bundled with the app or downloaded by this script.
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { PNG } from 'pngjs'

const [capture, other, pointWidth, pointHeight] = process.argv.slice(2)
if (!capture) throw Error('Pass a settled welcome window PNG and optionally a reference PNG.')
const read = (path) => PNG.sync.read(readFileSync(path))
const image = read(capture)
const width = Number(pointWidth) || image.width
const height = Number(pointHeight) || image.height
const scale = image.width / width
assert.ok([1, 2].includes(scale) && image.height === height * scale, 'Unexpected backing scale')
assert.ok(width >= 590 && height >= 360, 'Welcome window too small')
const reference = other ? read(other) : null
if (reference) {
  assert.equal(image.width, reference.width)
  assert.equal(image.height, reference.height)
}

function samples([x, y, w, h], fn) {
  const right = Math.min(image.width, Math.round((x + w) * scale))
  const bottom = Math.min(image.height, Math.round((y + h) * scale))
  for (let j = Math.max(0, Math.round(y * scale)); j < bottom; j++) {
    for (let i = Math.max(0, Math.round(x * scale)); i < right; i++)
      fn((j * image.width + i) * 4, i / scale, j / scale)
  }
}
function mask(label, box, expected, area) {
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity
  let n = 0,
    union = 0,
    both = 0
  samples(box, (i, x, y) => {
    const on = image.data[i] > 160 && image.data[i + 3] > 128
    if (on) {
      l = Math.min(l, x)
      t = Math.min(t, y)
      r = Math.max(r, x)
      b = Math.max(b, y)
      n++
    }
    if (reference) {
      const ref = reference.data[i] > 160 && reference.data[i + 3] > 128
      if (on || ref) union++
      if (on && ref) both++
    }
  })
  const edges = [l, t, r + 1 / scale, b + 1 / scale]
  const points = n / scale ** 2
  console.log(label, {
    edges,
    points,
    overlap: reference ? Math.round((10000 * both) / union) / 10000 : undefined,
  })
  assert.ok(Math.abs(points - area) < area * 0.11, label + ' is missing or has the wrong weight')
  assert.ok(
    edges.every((v, i) => Math.abs(v - expected[i]) <= 2),
    label + ' bounds are off',
  )
}
const cx = width / 2,
  cy = height / 2
const wordmarkScale = Math.min(1, (0.91 * width) / 545)
const nextY = cy - 60 + wordmarkScale * 60 + 25
mask(
  'Title',
  [cx - 290, cy - 74, 580, 84],
  [cx - 271 * wordmarkScale, cy - 60, cx + 272 * wordmarkScale, cy - 60 + 60 * wordmarkScale],
  11546 * wordmarkScale ** 2,
)
mask('Continue', [cx - 55, nextY - 12, 110, 67], [cx - 34, nextY, cx + 34, nextY + 40], 2590)

for (const [x, y, expected] of [
  [135, 130, [74, 152, 248]],
  [885, 130, [51, 70, 237]],
  [135, 575, [59, 60, 227]],
  [885, 575, [54, 55, 223]],
]) {
  const rgb = [0, 0, 0]
  let count = 0
  samples([(width * x) / 952 - 8, (height * y) / 696 - 8, 16, 16], (i) => {
    for (let c = 0; c < 3; c++) rgb[c] += image.data[i + c]
    count++
  })
  const mean = rgb.map((v) => Math.round(v / count))
  console.log('Background swatch', x, y, mean)
  assert.ok(
    mean.every((v, c) => Math.abs(v - expected[c]) < 18),
    'Unexpected welcome background',
  )
}
if (reference) {
  let total = 0
  samples([0, 0, width, height], (i) => {
    for (let c = 0; c < 3; c++) total += Math.abs(image.data[i + c] - reference.data[i + c])
  })
  console.log(
    'Mean absolute RGB difference per channel',
    Number((total / (3 * image.width * image.height)).toFixed(2)),
  )
}

// Separate the blue sweep from the positions of individual grain specks.
// Compare captures on the same display profile. PNG reads raw channel values.
if (reference) {
  const differences = []
  for (let y = 0; y + 24 <= height - 16; y += 24) {
    for (let x = 0; x + 24 <= width - 16; x += 24) {
      if (x < 16 || y < 16) continue
      if ((y < 84 && x < 196) || (y < 80 && x + 24 > width - 85)) continue
      if (x < cx + 285 && x + 24 > cx - 285 && y < cy + 81 && y + 24 > cy - 81) continue
      const delta = [0, 0, 0]
      let n = 0
      samples([x, y, 24, 24], (i) => {
        for (let c = 0; c < 3; c++) delta[c] += image.data[i + c] - reference.data[i + c]
        n++
      })
      for (const diff of delta) differences.push(Math.abs(diff / n))
    }
  }
  differences.sort((a, b) => a - b)
  const n = differences.length
  if (n)
    console.log('Background absolute error per channel on 24 pt squares', {
      mean: Number((differences.reduce((sum, v) => sum + v, 0) / n).toFixed(2)),
      p95: Number(differences[Math.floor(n * 0.95)].toFixed(2)),
      peak: Number(differences[n - 1].toFixed(2)),
    })
}
