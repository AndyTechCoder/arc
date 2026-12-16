import type { Theme } from './types'

export const paints = [
  ['#f2eae4', '#f29bbb', '#a6729d', '#f25e6b', '#ff8558', '#f8d558', '#34e895', '#6cbad9', '#666789'],
  ['#f2eae4', '#f29bbb', '#a6729d', '#f25e6b', '#ff8558', '#f8d558', '#34e895', '#6cbad9', '#666789'],
  ['#fefbfa', '#ffe9f3', '#f1d1ec', '#ffcbd1', '#ffe0d3', '#fff9e5', '#defdeb', '#dcf3fc', '#c5c6e5'],
  ['#4e3a5a', '#693558', '#8f4042', '#b16d40', '#d7b35d', '#cdcca4', '#7aa982', '#226149', '#26456b'],
  ['#ffffff', '#e6e6e6', '#cccccc', '#b2b2b2', '#808080', '#666666', '#333333', '#1a1a1a', '#000000'],
]

export const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value))
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
export type HSB = { h: number; s: number; b: number }

// The picker turns the colour in Display P3. Doing those rotations directly
// in sRGB makes even familiar pairs (red/teal) visibly drift.
export function fromHex(color: string): HSB {
  const [x, y, z] = [1, 3, 5].map((i) => linear(parseInt(color.slice(i, i + 2), 16) / 255))
  const [r, g, b] = [
    0.82246197 * x + 0.17753803 * y,
    0.0331942 * x + 0.9668058 * y,
    0.0170826 * x + 0.0723974 * y + 0.91052 * z,
  ].map(gamma)
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b)
  const d = hi - lo
  const h = d < 1e-6 ? 0 : hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return { h: (h * 60 + 360) % 360, s: hi ? d / hi : 0, b: hi }
}

export function toHex({ h, s, b }: HSB) {
  const channel = (i: number) => {
    const k = (i + (h % 360) / 60 + 6) % 6
    return linear(b * (1 - s * clamp(Math.min(k, 4 - k))))
  }
  const [x, y, z] = [5, 3, 1].map(channel)
  return (
    '#' +
    [
      1.2249402 * x - 0.2249402 * y,
      -0.04205695 * x + 1.04205695 * y,
      -0.01963755 * x - 0.07863605 * y + 1.0982736 * z,
    ]
      .map((v) =>
        Math.round(clamp(gamma(v)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

export function angles(count: number, wheel: Theme['wheel']) {
  if (count <= 1) return [0]
  if (wheel === 'opposite') return count === 2 ? [0, 180] : [0, 150, 210]
  return count === 2 ? [0, 40] : [0, 40, -40]
}

export function arrange(base: string, count: number, wheel: Theme['wheel'] = 'analogous') {
  if (!count) return []
  const c = fromHex(base)
  return angles(count, wheel).map((rotation, i) => (i === 0 ? base : toHex({ ...c, h: c.h + rotation })))
}
export function padPoint(color: string) {
  const c = fromHex(color)
  const rad = (c.h * Math.PI) / 180
  const radius = c.b < 0.01 ? 0 : Math.min(160.2, (1 - c.s) * 178)
  return { x: 170 + Math.sin(rad) * radius, y: 170 - Math.cos(rad) * radius }
}
export function padColor(x: number, y: number, original: string, offset: number) {
  const h = ((Math.atan2(x - 170, 170 - y) * 180) / Math.PI + 360 - offset) % 360
  const c = fromHex(original)
  return toHex({ h, s: clamp(1 - Math.hypot(x - 170, y - 170) / 178, 0.1), b: c.s < 0.001 ? 0.95 : c.b })
}
export function paletteAccent(color: string) {
  const c = fromHex(color)
  return c.s < 0.1
    ? '#1c25ff'
    : toHex({ ...c, s: Math.max(0.77, c.s), b: clamp(c.b * 0.76, 0.48, 0.88) })
}
