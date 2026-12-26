import type { CardShape, CardDesign } from '../../shared/cardDesign'

// A 208 × 192 pt window sits inside the 16 pt paper margin. The four
// paths here use our own curves. Keep the same path for the light, the
// printed card and the small Switch preview.
export const patterns: Record<CardShape, string> = {
  Squiggle:
    'M3 0 H42 C62 0 71 17 61 36 C44 65 65 88 95 74 C126 57 149 81 129 111 C113 138 144 159 168 140 C185 128 208 140 208 157 V189 Q208 192 205 192 H3 Q0 192 0 189 V3 Q0 0 3 0Z',
  Leaf: 'M0 189 V131 Q0 0 131 0 H205 Q208 0 208 3 V61 Q208 192 77 192 H3 Q0 192 0 189Z',
  Curve:
    'M3 0 H205 Q208 0 208 3 V102 Q208 107 203 105 Q104 69 5 105 Q0 107 0 102 V3 Q0 0 3 0Z M0 134 Q0 131 4 130 Q104 84 204 130 Q208 131 208 134 V189 Q208 192 205 192 H3 Q0 192 0 189Z',
  Arch: 'M0 104 A104 104 0 0 1 208 104 V189 Q208 192 205 192 H3 Q0 192 0 189Z',
}

// Center, three high colors, two low colors. These are local palette
// approximations of the eight numbered fallbacks, not stored bitmaps.
export const cutoutColors = [
  ['Harbor', '#80698b', '#5d91b7', '#759dc6', '#897196', '#365c77', '#2c3d53'],
  ['Marigold', '#f0a031', '#f3a434', '#f6ba13', '#f6ac2f', '#e87280', '#f98b85'],
  ['Firelight', '#dd614d', '#d64064', '#c53e63', '#841d76', '#df604e', '#f6b016'],
  ['Pool', '#26a28c', '#87c2b6', '#45aca9', '#3fadce', '#1b9d72', '#37aabf'],
  ['Plum', '#a32d68', '#931572', '#cb2c5e', '#7a3572', '#690b80', '#6f4373'],
  ['Pine', '#34876b', '#149a60', '#4c7873', '#933e88', '#189860', '#527e78'],
  ['Berry', '#d04585', '#e7577f', '#d287b4', '#e6d8dc', '#b050aa', '#5b1fd4'],
  ['Vermilion', '#ae4313', '#be6741', '#be2c0f', '#ce0f07', '#cb1709', '#bb502a'],
]

export function drawCutout(c: CanvasRenderingContext2D, design: CardDesign) {
  const [, base, left, top, right, low, foot] = cutoutColors[design.palette - 1] ?? cutoutColors[0]
  c.save()
  c.clip(new Path2D(patterns[design.shape] ?? patterns.Arch))
  c.fillStyle = base
  c.fillRect(0, 0, 208, 192)
  function light(x: number, y: number, r: number, color: string) {
    const glow = c.createRadialGradient(x, y, 0, x, y, r)
    glow.addColorStop(0, color)
    glow.addColorStop(0.31, color + 'ec')
    glow.addColorStop(0.71, color + '69')
    glow.addColorStop(1, color + '00')
    c.fillStyle = glow
    c.fillRect(0, 0, 208, 192)
  }
  light(106, 14, 109, top)
  light(20, 25, 97, left)
  light(191, 36, 111, right)
  light(18, 162, 128, low)
  light(160, 168, 113, foot)
  c.restore()
}
