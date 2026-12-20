// Compare matching browser-corners.png and reference-corners.png captures.
// Keep the circular controls separate. Their ink checks registration and
// antialiasing differences independently of the continuous shape fit.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { PNG } from 'pngjs'

function read(path) {
  const { width, height, data } = PNG.sync.read(readFileSync(path))
  const scale = width / 663
  assert.ok((scale === 1 || scale === 2) && height === 612 * scale, 'Expected 663 × 612 points')
  return (x, y) => {
    let gray = 0
    for (let i = 0; i < scale; i++)
      for (let j = 0; j < scale; j++) gray += data[4 * ((scale * y + j) * width + scale * x + i)]
    return gray / (scale * scale)
  }
}
const [browser, reference] = process.argv.slice(2)
if (!reference) throw Error('Pass browser-corners.png and reference-corners.png')
const a = read(browser),
  b = read(reference)
const samples = [
  [62, 36, 12],
  [47, 47, 12],
  [28, 28, 6],
  [36, 36, 12],
  [24, 24, 6],
]
let offset = 0
const results = { continuous: [], circular: [] }
for (const s of [1, 2, 3]) {
  for (const [kind, measures] of Object.entries(results)) {
    const scores = []
    let left = 4 * s
    const top = offset + 2 * s
    for (const [w, h, r] of samples) {
      assert.ok(a(left, top) < 25 && b(left, top) < 25, 'Missing outside corner')
      assert.ok(a(left + 8 * s, top + 8 * s) > 240 && b(left + 8 * s, top + 8 * s) > 240, 'Missing tile')
      let difference = 0
      for (let y = top; y < top + h * s; y++)
        for (let x = left; x < left + w * s; x++) difference += Math.abs(a(x, y) - b(x, y))
      scores.push(difference / (255 * 4 * r * s * s))
      left += (w + 4) * s
    }
    console.log(s + '×', kind, scores.map((v) => v.toFixed(4)).join(' '))
    measures.push(...scores)
    offset += 51 * s
  }
}
for (const [kind, measures] of Object.entries(results)) {
  const mean = measures.reduce((a, b) => a + b, 0) / measures.length
  console.log('Mean normalized mask error', kind, mean.toFixed(4))
  assert.ok(mean < 0.25, kind + ' corner masks have drifted')
}
