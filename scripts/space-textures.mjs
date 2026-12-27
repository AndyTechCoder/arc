import { PNG } from 'pngjs'

// Original periodic textures. Generate both pixel densities at build time
// so the compositor doesn't rescale a very fine weave while scrolling.
function texture(fabric, scale) {
  const size = 100 * scale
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
    builder.onResolve({ filter: /^\.\/texture-(sand|denim|tweed)(@2x)?\.png$/ }, ({ path }) => ({
      path: path.slice(2),
      namespace: 'space-texture',
    }))
    builder.onLoad({ filter: /.*/, namespace: 'space-texture' }, ({ path }) => ({
      loader: 'file',
      contents: texture(path.split(/[-@.]/)[1], path.includes('@2x') ? 2 : 1),
    }))
  },
}
