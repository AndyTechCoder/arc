// The four Arc tutorial clips have the same timing in 1.177 and 1.178.2.
// Draw in points in a 960 × 600 stage so the same art works on Retina.
export const frameCount = 510
export const duration = (frameCount / 60) * 1000
export type Lesson = 'pin' | 'spaces' | 'split' | 'newTab'
export const lessons: Lesson[] = ['pin', 'spaces', 'split', 'newTab']

export function progress(frame: number, from: number, to: number) {
  const t = Math.max(0, Math.min(1, (frame - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

type Stop = [number, number, number]
// Track the tip, not the center. The black triangle in the 2× lessons
// begins just inside a white rim and is ~18 × 32.5 points at rest.
const motion: Record<Lesson, Stop[]> = {
  pin: [
    [0, 144, 466.5],
    [46, 144, 466.5],
    [60, 144.5, 463],
    [70, 145, 450],
    [80, 144.5, 429],
    [90, 144, 414],
    [104, 143.5, 406.5],
    [130, 143.5, 406.5],
    [138, 147, 399],
    [145, 152, 372],
    [155, 152, 339],
    [160, 150, 324],
    [165, 150, 316],
    [175, 150, 295],
    [184, 150, 286],
    [199, 151, 284],
    [211, 151.5, 280],
    [228, 151.5, 280],
    [237, 152.5, 280.5],
    [285, 152.5, 280.5],
    [298, 152, 288],
    [304, 152, 304],
    [314, 152, 350],
    [324, 151, 382],
    [340, 147.5, 396.5],
    [350, 146.5, 395.5],
    [358, 146.5, 395.5],
    [365, 147, 386],
    [375, 149, 344],
    [379, 150.5, 331.5],
    [383, 151, 326],
    [393, 154, 305],
    [399, 154.5, 302],
    [409, 154.5, 302],
    [423, 155, 301.5],
  ],
  spaces: [
    [0, 102.5, 516],
    [40, 102.5, 516],
    [50, 105, 524.5],
    [60, 114, 548],
    [70, 122.5, 568.5],
    [86, 127, 577],
    [188, 127, 577],
    [200, 122, 577.5],
    [215, 106, 578],
    [225, 99, 579],
    [238, 96, 579.5],
    [324, 96, 579.5],
    [332, 98, 577],
    [338, 106, 572],
    [347, 136, 565],
    [355, 166, 566],
    [366, 187, 576.5],
    [384, 194, 583.5],
    [392, 194, 583.5],
    [400, 203, 575],
    [408, 231, 540],
    [416, 251, 478],
    [422, 258, 436],
    [432, 251, 379],
    [438, 239, 353],
    [449, 213.5, 316.5],
    [460, 201, 305.5],
    [470, 198, 303.5],
  ],
  split: [
    [0, 85.5, 444],
    [36, 85.5, 444],
    [50, 86.5, 431.5],
    [60, 87.5, 416.5],
    [70, 86, 406.5],
    [85, 85.5, 403],
    [114, 85.5, 403],
    [120, 98.5, 409],
    [128, 162, 419],
    [135, 222, 422],
    [142, 258, 422],
    [150, 306, 417],
    [155, 324, 410],
    [163, 329, 407.5],
    [176, 330, 407.5],
    [191, 330, 407.5],
    [203, 330.5, 408.5],
    [246, 330.5, 408.5],
    [254, 334.5, 409],
    [263, 361, 410.5],
    [268, 378, 410],
    [276, 423, 408],
    [284, 478, 395],
    [294, 532, 365],
    [304, 562, 336],
    [314, 577, 320],
    [329, 583.5, 312.5],
    [352, 584.5, 310],
    [383, 584.5, 310],
    [390, 578, 313],
    [394, 571.5, 316.5],
    [396, 563, 322],
    [402, 521, 330],
    [409, 492, 334],
    [420, 441, 337],
    [428, 420, 336.5],
    [434, 417, 336],
    [475, 417, 336],
    [485, 417, 337.5],
  ],
  newTab: [
    [0, 128, 381],
    [30, 128, 381],
    [35, 127.5, 379],
    [40, 126.5, 373.5],
    [50, 121, 348.5],
    [60, 113.5, 324],
    [70, 109.5, 312],
    [81, 108, 308],
    [92, 108, 308],
    [100, 108, 309],
    [269, 108, 309],
    [281, 114.5, 305.5],
    [290, 128, 294],
    [301, 146, 276],
    [311, 156, 261],
    [316, 159, 256.5],
    [325, 161, 254],
    [338, 161.5, 252.5],
    [354, 162, 253],
  ],
}
// Cubic Hermite with slopes limited at reversals. In particular the
// pointer must not drift through a menu or wander during a long hold.
function slope(a: Stop, b: Stop, c: Stop, axis: 1 | 2) {
  const left = (b[axis] - a[axis]) / (b[0] - a[0])
  const right = (c[axis] - b[axis]) / (c[0] - b[0])
  return left * right > 0 ? (2 * left * right) / (left + right) : 0
}
export function pointer(lesson: Lesson, frame: number) {
  const stops = motion[lesson]
  const next = stops.findIndex(([t]) => t > frame)
  const a = stops[next < 0 ? stops.length - 1 : Math.max(0, next - 1)]
  if (next <= 0) return { x: a[1], y: a[2] }
  const b = stops[next]
  const length = b[0] - a[0],
    t = (frame - a[0]) / length
  function coordinate(axis: 1 | 2) {
    if (a[axis] === b[axis]) return a[axis]
    const before = stops[next - 2],
      after = stops[next + 1]
    const m = before ? slope(before, a, b, axis) : 0
    const n = after ? slope(a, b, after, axis) : 0
    return (
      a[axis] + (b[axis] - a[axis]) * t * t * (3 - 2 * t) + length * t * (1 - t) * ((1 - t) * m - t * n)
    )
  }
  return { x: coordinate(1), y: coordinate(2) }
}

export function tourState(lesson: Lesson, frame: number) {
  const f = Math.min(frameCount - 1, Math.max(0, Math.floor(frame)))
  const point = pointer(lesson, f)
  const pressed = (start: number, end: number) =>
    progress(f, start, start + 10) - progress(f, end, end + 11)
  const down =
    lesson === 'pin'
      ? pressed(94, 226) + pressed(340, 408)
      : lesson === 'split'
        ? pressed(64, 190) + pressed(334, 474)
        : lesson === 'newTab'
          ? pressed(73, 90) + pressed(329, 344)
          : pressed(120, 136) + pressed(269, 286) + pressed(358, 372)
  const opacity =
    lesson === 'newTab' && f >= 140
      ? progress(f, 257, 263)
      : lesson === 'pin'
        ? 1 - progress(f, 483, 491)
        : lesson === 'split'
          ? 1 - progress(f, 499, 507)
          : 1
  const scale = (lesson === 'spaces' ? 0.58 : 1) * (1 - down * 0.21)
  return { f, ...point, scale, opacity }
}

// Reuse pixels on still shots while the lesson indicator keeps time.
// A hover, menu highlight, caret or page paint ends a hold as well.
const holds: Record<Lesson, [number, number][]> = {
  pin: [
    [0, 46],
    [105, 130],
    [211, 225],
    [242, 285],
    [350, 358],
    [424, 483],
    [493, 509],
  ],
  spaces: [
    [0, 40],
    [86, 94],
    [105, 119],
    [160, 169],
    [170, 185],
    [239, 251],
    [254, 260],
    [261, 268],
    [306, 324],
    [470, 509],
  ],
  split: [
    [0, 36],
    [85, 114],
    [176, 189],
    [204, 229],
    [240, 245],
    [352, 381],
    [434, 474],
    [485, 499],
  ],
  newTab: [
    [0, 30],
    [140, 155],
    [158, 180],
    [183, 210],
    [211, 234],
    [236, 257],
    [265, 269],
    [355, 373],
    [396, 417],
    [422, 509],
  ],
}
export function pictureFrame(lesson: Lesson, frame: number) {
  return holds[lesson].find(([start, end]) => frame >= start && frame <= end)?.[0] ?? frame
}

// In the Space lesson the outbound list holds for a frame immediately
// after launch. Only the list moves. The return starts one frame earlier.
const spaceTravel = [0, 60, 60, 132, 158, 176, 189, 197.5, 203.5, 207, 209.5, 211.5, 212.5, 213.5, 214]
export function spaceOffset(f: number) {
  const offset = f < 290 ? f - 140 : f - 289
  const pixels = f === 291 ? 105 : spaceTravel[Math.max(0, Math.min(offset, spaceTravel.length - 1))]
  return f < 290 ? pixels : 214 - pixels
}

// The last caret is extinguished before the list starts to slide back.
export function noteCaret(f: number) {
  return (f >= 140 && f < 170) || (f >= 200 && f < 231) || (f >= 261 && f < 278)
}

// The right pane initially slides at its old width. Its destination
// and the empty left outline have separate springs. Both panes reflow
// on frame 197, then follow the divider with a short layout delay.
const incoming = [319, 376.5, 423, 463, 496, 523, 545.5, 562, 574, 582, 586.5]
const outline = [286, 330, 371, 409.5, 445, 477.5, 507, 531.5, 551.5, 566.5, 574.5]
const resize = [
  587, 586.5, 583.5, 580, 574.5, 574.5, 566, 547, 535, 524, 514, 506, 498.5, 492.5, 480, 471.5, 461,
  451.5, 447, 436, 430, 429.5,
]
export function splitFrame(f: number) {
  const index = Math.max(0, Math.min(resize.length - 1, (f - 381) / 2))
  const lower = Math.floor(index)
  const right =
    incoming[f - 140] ?? resize[lower] + (resize[Math.ceil(index)] - resize[lower]) * (index - lower)
  return { right, leftEdge: outline[f - 140] ?? right - 10.5, ready: f >= 197 }
}

export function searchFrame(f: number) {
  // The key appears in the edit field one or two frames before its
  // suggestions. The insertion point blinks only after a typing pause.
  const text = f < 138 ? '' : f < 156 ? 'g' : f < 181 ? 'ge' : f < 235 ? 'get' : 'gett'
  const results = f < 140 ? '' : f < 158 ? 'g' : f < 183 ? 'ge' : f < 236 ? 'get' : 'gett'
  const caret = (f >= 124 && f < 211) || (f >= 235 && f < 265) || (f >= 295 && f < 325)
  return { text, results, caret, hover: f >= 302 }
}
