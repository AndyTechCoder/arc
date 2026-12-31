// Compare matching browser-corners.png and reference-corners.png captures.
// Keep the circular controls separate. Their ink checks registration and
// antialiasing differences independently of the continuous shape fit.
import { readFileSync, writeFileSync } from 'node:fs'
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

// Export the alpha coverage of our plain white CALayers. The sidebar
// stretches only the flat center when the destination size changes.
function exportMask(read, { name, left, top, width, scale, invert = false }) {
  const size = width * scale
  const image = new PNG({ width: size, height: size })
  image.data.fill(255)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const alpha = Math.round(read(left + x, top + y))
      image.data[4 * (y * size + x) + 3] = invert ? 255 - alpha : alpha
    }
  const path = new URL(`../src/ui/sidebar/${name}-mask-${scale}x.png`, import.meta.url)
  writeFileSync(path, PNG.sync.write(image))
}

const [browser, reference, option] = process.argv.slice(2)
const masks = []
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
      if (kind === 'continuous' && w === h && s <= 2) {
        const name = w === 47 ? 'favorite' : w === 28 ? 'control' : undefined
        if (
          name &&
          (option === '--export-masks' || (name === 'favorite' && option === '--export-favorites'))
        )
          masks.push({ name, left, top, width: w, scale: s })
      }
      let difference = 0
      for (let y = top; y < top + h * s; y++)
        for (let x = left; x < left + w * s; x++) difference += Math.abs(a(x, y) - b(x, y))
      scores.push(difference / (255 * 4 * r * s * s))
      left += (w + 4) * s
    }
    if (kind === 'continuous' && s <= 2 && option === '--export-masks') {
      // The outside of this rim gets its shape from the tile underneath.
      const middle = left + 23 * s
      assert.equal(b(middle, top + 2 * s - 1), 0, 'Expected a clear 2 pt inset')
      assert.equal(b(middle, top + 2 * s), 255, 'Missing the inner Favorite sample')
      masks.push({ name: 'favorite-rim', left, top, width: 47, scale: s, invert: true })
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
for (const mask of masks) exportMask(b, mask)
