import { PNG } from 'pngjs'

// Original, periodic cloth patterns. Generate both pixel densities at build
// time so the compositor doesn't rescale a very fine weave while scrolling.
function weave(fabric, scale) {
  const size = 100 * scale
  const pixels = new Float64Array(size * size)
  let seed = fabric === 'denim' ? 47141 : 1973
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const fibers = Float64Array.from(pixels, () => 2 * (noise() + noise() + noise() - 1.5))
  const thread = (x, y) => fibers[((y + size) % size) * size + ((x + size) % size)]
  const retina = scale === 2
  const denim = fabric === 'denim'
  const mean = denim ? 214.55 : 179.95
  const contrast = denim ? (retina ? 12.58 : 8.56) : retina ? 11.74 : 9.16
  let sum = 0,
    squares = 0
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) * 2 * Math.PI) / size
      const v = ((y + 0.5) * 2 * Math.PI) / size
      const n = thread(x, y)
      let value
      if (denim) {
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
  const center = sum / pixels.length
  const spread = Math.sqrt(squares / pixels.length - center * center)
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
    builder.onResolve({ filter: /^\.\/texture-(denim|tweed)(@2x)?\.png$/ }, ({ path }) => ({
      path: path.slice(2),
      namespace: 'space-texture',
    }))
    builder.onLoad({ filter: /.*/, namespace: 'space-texture' }, ({ path }) => ({
      loader: 'file',
      contents: weave(path.includes('denim') ? 'denim' : 'tweed', path.includes('@2x') ? 2 : 1),
    }))
  },
}
