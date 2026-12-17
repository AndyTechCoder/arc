// The four Arc 1.177 tutorial clips each run for 510 frames at 60 Hz.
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
// Knots taken at changes of direction and points of contact. The cursor
// contracts while the button is down, using its tip as the fixed point.
const motion: Record<Lesson, Stop[]> = {
  pin: [
    [0, 144, 468],
    [48, 144, 468],
    [60, 144, 464],
    [72, 144, 446],
    [83, 144, 424],
    [96, 144, 410],
    [119, 144, 408],
    [130, 146, 408],
    [144, 152, 376],
    [158, 150, 328],
    [168, 150, 310],
    [186, 152, 288],
    [206, 152, 282],
    [293, 152, 282],
    [302, 154, 298],
    [312, 152, 340],
    [324, 150, 384],
    [340, 148, 398],
    [360, 148, 396],
    [366, 148, 378],
    [384, 152, 324],
    [402, 156, 306],
    [422, 156, 302],
    [486, 156, 302],
    [509, 156, 306],
  ],
  spaces: [
    [0, 102, 518],
    [44, 102, 518],
    [57, 108, 538],
    [72, 122, 570],
    [88, 126, 578],
    [192, 126, 578],
    [202, 120, 578],
    [216, 104, 578],
    [233, 96, 580],
    [319, 94, 580],
    [336, 102, 574],
    [347, 136, 570],
    [360, 178, 572],
    [370, 194, 584],
    [396, 194, 584],
    [411, 202, 554],
    [424, 217, 478],
    [439, 219, 368],
    [452, 208, 324],
    [467, 198, 304],
    [509, 198, 304],
  ],
  split: [
    [0, 86, 446],
    [36, 86, 446],
    [51, 86, 430],
    [70, 86, 404],
    [112, 86, 404],
    [120, 98, 408],
    [132, 176, 414],
    [144, 268, 418],
    [157, 314, 414],
    [173, 330, 408],
    [239, 330, 408],
    [252, 334, 410],
    [264, 364, 410],
    [276, 432, 398],
    [288, 500, 380],
    [301, 550, 348],
    [312, 576, 322],
    [330, 584, 314],
    [362, 586, 312],
    [384, 586, 312],
    [396, 552, 320],
    [408, 496, 332],
    [420, 432, 336],
    [434, 418, 338],
    [509, 418, 340],
  ],
  newTab: [
    [0, 128, 382],
    [36, 128, 382],
    [48, 122, 354],
    [60, 114, 324],
    [77, 108, 310],
    [103, 108, 310],
    [146, 108, 310],
    [269, 108, 310],
    [277, 110, 308],
    [288, 124, 298],
    [301, 146, 276],
    [312, 156, 260],
    [326, 162, 254],
    [509, 162, 254],
  ],
}
export function pointer(lesson: Lesson, frame: number) {
  const stops = motion[lesson]
  const next = stops.findIndex(([t]) => t > frame)
  const [t, x, y] = stops[next < 0 ? stops.length - 1 : Math.max(0, next - 1)]
  if (next <= 0) return { x, y }
  const [end, a, b] = stops[next]
  const p = (frame - t) / (end - t)
  return { x: x + (a - x) * p, y: y + (b - y) * p }
}
export function tourState(lesson: Lesson, frame: number) {
  const f = Math.min(frameCount - 1, Math.max(0, Math.floor(frame)))
  const point = pointer(lesson, f)
  const pressed = (start: number, end: number) =>
    progress(f, start, start + 5) - progress(f, end, end + 6)
  const down =
    lesson === 'pin'
      ? pressed(103, 226) + pressed(346, 430)
      : lesson === 'split'
        ? pressed(72, 190) + pressed(380, 431)
        : lesson === 'newTab'
          ? pressed(90, 100) + pressed(335, 343)
          : 0
  return { f, ...point, scale: lesson === 'spaces' ? 0.62 : 1 - down * 0.24 }
}

// Let the ring keep time while still shots hold their previous pixels.
// The note's caret, hover hints, text being typed and the drop/resize
// transitions each end a hold, even if the cursor itself stays put.
const holds: Record<Lesson, [number, number][]> = {
  pin: [
    [0, 48],
    [206, 225],
    [239, 293],
    [436, 486],
  ],
  spaces: [
    [0, 44],
    [88, 104],
    [105, 139],
    [155, 185],
    [371, 396],
    [467, 509],
  ],
  split: [
    [0, 36],
    [81, 112],
    [173, 189],
    [197, 239],
    [362, 380],
  ],
  newTab: [
    [0, 36],
    [146, 157],
    [158, 182],
    [183, 235],
    [236, 269],
    [349, 373],
    [374, 393],
    [394, 509],
  ],
}
export function pictureFrame(lesson: Lesson, frame: number) {
  return holds[lesson].find(([start, end]) => frame >= start && frame <= end)?.[0] ?? frame
}
