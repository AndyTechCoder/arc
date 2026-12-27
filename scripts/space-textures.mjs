import { PNG } from 'pngjs'

function noiseField(seed) {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  return () => (random() + random() + random() + random() - 2) * Math.sqrt(3)
}

// The little sample on the dial is a lit, monochrome disc. Its noise is
// independent of the colored tile behind the sidebar.
function grainDial(scale) {
  const size = 56 * scale
  const rgba = Buffer.alloc(size * size * 4, 128)
  const noise = noiseField(43041)
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / scale - 28
    const y = (Math.floor(i / size) + 0.5) / scale - 28
    const shade = 48.5 - 0.71 * y - 0.017 * x * y - 0.012 * y * y
    const value = shade + (scale === 2 ? 10 : 6.4) * noise()
    const gray = Math.max(0, Math.min(255, Math.round((255 * value) / 128)))
    rgba.fill(gray, 4 * i, 4 * i + 3)
  }
  return PNG.sync.write({ width: size, height: size, data: rgba })
}

// Space grain has constant coverage. A translucent grayscale wash or
// varying alpha would lose the tiny color differences on a neutral Space.
function grain(size) {
  const retina = size === 200
  const area = size * size
  const rgba = Buffer.alloc(area * 4, 66)
  const noise = noiseField(95865)
  const shared = Float64Array.from({ length: area }, noise)
  const mean = retina ? [48.32, 48.48, 48.7] : [48.28, 48.47, 48.68]
  const contrast = retina ? [14.08, 13.82, 13.77] : [9.91, 9.71, 9.61]
  const samples = new Float64Array(area)
  for (let c = 0; c < 3; c++) {
    const field = shared.map((n) => noise() + (retina ? 0.125 : 0.151) * n)
    // Neighbors are more closely related at double density. Wrap both
    // axes so no line appears at the edge of a repeated tile.
    const at = (x, y) => field[((y + size) % size) * size + ((x + size) % size)]
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const h = at(x - 1, y) + at(x + 1, y)
        const v = at(x, y - 1) + at(x, y + 1)
        const far = at(x - 2, y) + at(x + 2, y)
        let value = at(x, y)
        if (retina) {
          const diagonal = at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)
          value +=
            0.244 * h +
            0.236 * v +
            0.042 * diagonal -
            0.052 * far -
            0.022 * (at(x, y - 2) + at(x, y + 2))
        } else value += 0.051 * h + 0.082 * v - 0.015 * far
        samples[y * size + x] = retina
          ? Math.tanh(0.52 * value + 0.48)
          : Math.tanh(0.113 * value + 0.927)
      }
    }
    // Fit in premultiplied units. Account for the bright tail clipping
    // to the coverage before converting to straight alpha for PNG.
    for (let step = 0; step < 3; step++) {
      const center = samples.reduce((a, x) => a + x, 0) / area
      const spread = Math.sqrt(samples.reduce((a, x) => a + (x - center) ** 2, 0) / area)
      for (let i = 0; i < area; i++)
        samples[i] = Math.max(0, Math.min(66, mean[c] + ((samples[i] - center) * contrast[c]) / spread))
    }
    for (let i = 0; i < area; i++) rgba[i * 4 + c] = Math.round((samples[i] * 255) / 66)
  }
  return PNG.sync.write({ width: size, height: size, data: rgba })
}

// Render a fractional circle once at each density, then repeat the
// coverage across the pad. Keeping the slightly different axis lengths
// avoids accumulated rounding over the eighty rows of dots.
function pickerGrid(scale) {
  const pitch = 5 * scale
  const width = pitch * 80 - (scale - 1)
  const height = pitch * 80 + 1
  const radius = scale === 2 ? 1.006 : 0.51
  const tile = Buffer.alloc(pitch * pitch)
  const data = Buffer.alloc(width * height * 4)
  for (let i = 0; i < tile.length; i++) {
    const x = (i % pitch) - 2.12 * scale
    const y = Math.floor(i / pitch) - 1.5 * scale
    let covered = 0
    for (let sy = 0.5; sy < 24; sy++)
      for (let sx = 0.5; sx < 24; sx++)
        if ((x + sx / 24) ** 2 + (y + sy / 24) ** 2 <= radius ** 2) covered++
    tile[i] = Math.round((255 * covered) / (24 * 24))
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data[(y * width + x) * 4 + 3] = tile[(y % pitch) * pitch + (x % pitch)]
  return PNG.sync.write({ width, height, data }, { colorType: 4 })
}

// Original periodic textures. Generate both pixel densities at build time
// so the compositor doesn't rescale a very fine weave while scrolling.
function texture(fabric, scale) {
  const size = 100 * scale
  if (fabric === 'grain') return grain(size)
  if (fabric === 'dial') return grainDial(scale)
  if (fabric === 'pad') return pickerGrid(scale)
  const pixels = new Float64Array(size * size)
  const sand = fabric === 'sand'
  let seed = sand ? 62936 : fabric === 'denim' ? 47141 : 1973
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const fibers = Float64Array.from(pixels, () => 2 * (noise() + noise() + noise() - 1.5))
  const thread = (x, y) => fibers[((y + size) % size) * size + ((x + size) % size)]
  const retina = scale === 2
  const denim = fabric === 'denim'
  const mean = sand ? 167.25 : denim ? 214.55 : 179.95
  const contrast = sand
    ? retina
      ? 52.89
      : 41.33
    : denim
      ? retina
        ? 12.58
        : 8.56
      : retina
        ? 11.74
        : 9.16
  let sum = 0,
    squares = 0
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) * 2 * Math.PI) / size
      const v = ((y + 0.5) * 2 * Math.PI) / size
      const n = thread(x, y)
      let value
      if (sand) {
        // Isotropic speckles. A one-pixel step in the 2× tile
        // samples the same grain more often than in the 1× tile.
        const cross = thread(x - 1, y) + thread(x + 1, y)
        const near = cross + thread(x, y - 1) + thread(x, y + 1)
        const diagonal =
          thread(x - 1, y - 1) + thread(x - 1, y + 1) + thread(x + 1, y - 1) + thread(x + 1, y + 1)
        const far = thread(x - 2, y) + thread(x + 2, y) + thread(x, y - 2) + thread(x, y + 2)
        value = retina
          ? n + 0.35 * near + 0.12 * diagonal - 0.01 * far
          : n + 0.112 * near + 0.011 * cross - 0.012 * diagonal - 0.023 * far
      } else if (denim) {
        // A diagonal twill, with a second thread showing through the ridges.
        const diagonal = 40 * u - 44 * v
        const adjacent = thread(x, y - 1) + thread(x, y + 1)
        const warp = n + 0.52 * adjacent + (retina ? 0.07 : 0.2) * (thread(x - 1, y) + thread(x + 1, y))
        value =
          (retina ? 1.22 : 1.15) * Math.sin(diagonal) +
          (retina ? 0.22 : 0.07) * Math.cos(2 * diagonal) +
          (retina ? 0.14 : 0.43) * Math.sin((retina ? 81 : 40) * u) +
          0.13 * Math.sin(19 * u + 0.6 * Math.sin(v)) +
          0.13 * Math.cos(60 * u + 44 * v) +
          (retina ? 0.32 : 0.35) * warp
      } else {
        // Crossed bundles of yarn with longer fibers running vertically.
        const warp = Math.cos(37 * u) + Math.cos(38 * u + 0.45)
        const ridge = 0.46 * warp * Math.sin(25 * v) + 0.23 * Math.cos(75 * u)
        const vertical = thread(x, y - 1) + thread(x, y + 1)
        const horizontal = thread(x - 1, y) + thread(x + 1, y)
        value =
          ridge +
          n +
          (retina ? 0.34 : 0.18) * vertical +
          (retina ? 0.3 : 0.125) * horizontal +
          0.15 * Math.sin(3 * u + v) +
          0.1 * Math.cos(2 * u - v)
      }
      pixels[y * size + x] = value
      sum += value
      squares += value * value
    }
  let center = sum / pixels.length
  let spread = Math.sqrt(squares / pixels.length - center * center)
  if (sand) {
    // Roll the highlights into the white end of the range without
    // flattening all the brighter grains to an identical value.
    sum = 0
    squares = 0
    for (let i = 0; i < pixels.length; i++) {
      const z = (pixels[i] - center) / spread
      const peak = retina ? 1.54 : 1.9
      const soft = z > 0 ? peak * Math.tanh(z / peak) : z
      pixels[i] = soft
      sum += soft
      squares += soft * soft
    }
    center = sum / pixels.length
    spread = Math.sqrt(squares / pixels.length - center * center)
  }
  const data = Buffer.from(
    pixels.map((value) =>
      Math.max(0, Math.min(255, Math.round(mean + ((value - center) * contrast) / spread))),
    ),
  )
  return PNG.sync.write(
    { width: size, height: size, data },
    { colorType: 0, inputColorType: 0, inputHasAlpha: false },
  )
}

export const spaceTextures = {
  name: 'space-textures',
  setup(builder) {
    builder.onResolve(
      { filter: /^\.\/texture-(pad|dial|grain|sand|denim|tweed)(@2x)?\.png$/ },
      ({ path }) => ({
        path: path.slice(2),
        namespace: 'space-texture',
      }),
    )
    builder.onLoad({ filter: /.*/, namespace: 'space-texture' }, ({ path }) => ({
      loader: 'file',
      contents: texture(path.split(/[-@.]/)[1], path.includes('@2x') ? 2 : 1),
    }))
  },
}
