// Positions are in a 128-unit drawing space. A rail glyph occupies 28 pt.
// Each part moves around its own origin. The starting artwork is also the
// resting pose, so reversing a selection needs no reset animation.
export type LibraryPage = 'media' | 'downloads' | 'documents' | 'spaces' | 'boosts' | 'archive'
type Curve = [number, number, number, number]
type Stop = [number, number, Curve?]
type Track = Stop[]
type Motion = {
  origin: [number, number]
  x?: Track
  y?: Track
  angle?: Track
  size?: Track
  stretch?: Track
  opacity?: Track
}
const smooth: Curve = [0.333, 0, 0.667, 1]
const linear: Curve = [0, 0, 1, 1]

export const railMotion: Record<LibraryPage, Record<string, Motion>> = {
  media: {
    print: {
      origin: [55, 58],
      x: [
        [1, 0, [0.2, 0, 0.83, 1]],
        [11, 2.5],
        [13, 2.5, [0.32, 0, 0.83, 1]],
        [35, 0],
      ],
      y: [
        [1, 0, [0.21, 0, 0.83, 1]],
        [11, 7.5],
        [13, 7.5, [0.34, 0, 0.79, 0.8]],
        [22, -10, [0.3, -0.73, 0.7, 1.4]],
        [35, 0],
      ],
      angle: [
        [1, 0],
        [11, 10],
        [22, -11.6, [0.3, 0, 0.81, 1]],
        [28, 3.8, [0.16, 0, 0.79, 1]],
        [35, 0],
      ],
    },
    landscape: {
      origin: [79, 78],
      x: [
        [11, 0, [0.2, 0.96, 0.66, 1]],
        [20, -3, [0.43, 0, 0.64, 1]],
        [31, 0],
      ],
      y: [
        [1, 0, [0.23, 0, 0.7, 1]],
        [11, 3, [0.25, 0, 0.67, 1]],
        [20, -15],
        [22, -15, [0.28, 0, 0.72, 1]],
        [31, 0],
      ],
      angle: [
        [11, 0, [0.26, 0, 0.76, 1.43]],
        [20, 9.3, [0.29, 0.63, 0.38, 1]],
        [31, 0],
      ],
    },
    sun: {
      origin: [65, 68],
      x: [
        [13, 0, [0.14, 0.36, 0.61, 0.92]],
        [20, -3.1, [0.14, -0.06, 0.35, 1]],
        [35, 0],
      ],
      y: [
        [1, 0],
        [11, 5.7],
        [13, 5.7, [0.09, 0.35, 0.76, 0.72]],
        [20, -15.9, [0.21, -0.71, 0.45, 1]],
        [35, 0],
      ],
    },
  },
  downloads: {
    circle: {
      origin: [64, 64],
      y: [
        [1, 0, [0.33, 0, 0.71, 2.31]],
        [11, 2.5, [0.23, 0.15, 0.36, 0.96]],
        [19, -11.5, [0.48, -0.04, 0.83, 0.89]],
        [30, 0.9, [0.17, -0.7, 0.83, 0.83]],
        [35, 0],
      ],
    },
    arrow: {
      origin: [64, 64],
      y: [
        [1, 0, [0.33, 0, 0.7, 1.28]],
        [11, 10, [0.44, 0.2, 0.44, 0.97]],
        [21, -10.8, [0.45, -0.03, 0.83, 0.9]],
        [30, 0.7, [0.17, -0.98, 0.83, 0.83]],
        [35, 0],
      ],
    },
    shaft: {
      origin: [64, 81],
      stretch: [
        [1, 1],
        [11, 0.69],
        [19, 1.06],
        [27, 1],
      ],
    },
  },
  documents: {
    board: {
      origin: [64, 66],
      y: [
        [1, 0],
        [11, 5],
        [18, -6],
        [35, 0],
      ],
      angle: [
        [1, 0],
        [11, 6.07],
        [18, -3.46],
        [35, 0],
      ],
    },
    mark: {
      origin: [62, 74],
      size: [
        [1, 1, [0.37, 1.25, 0.67, 1]],
        [11, 7 / 9, [0.28, 0.27, 0.67, 1]],
        [18, 1],
      ],
    },
  },
  spaces: {
    rear: {
      origin: [51.5, 61.5],
      x: [
        [1, 0],
        [13, 5],
        [23, 0],
      ],
      y: [
        [1, 0],
        [13, 10.5],
        [23, -6.2],
        [35, 0],
      ],
      angle: [
        [1, 0],
        [13, 23.5],
        [23, -10.3],
        [35, 0],
      ],
    },
    front: {
      origin: [77, 76],
      y: [
        [1, 0],
        [11, 2.25],
        [19, -20.2],
        [35, 0],
      ],
      angle: [
        [1, 0],
        [11, -5],
        [19, 29],
        [35, 0],
      ],
    },
  },
  boosts: {
    tile: {
      origin: [62, 63],
      y: [
        [6, 0, [0.35, 0, 0.69, 1]],
        [17, 5, [0.32, 0, 0.59, 1]],
        [29.4, -8, [0.4, 0, 0.54, 1]],
        [39.4, 0],
      ],
      angle: [
        [6, 0, [0.46, 0, 0.74, 1]],
        [17, -8, [0.23, 0, 0.83, 0.96]],
        [29, 9.6, [0.17, -0.06, 0.83, 0.83]],
        [39, 0],
      ],
    },
    brush: {
      origin: [18, 109],
      y: [
        [1, 0, [0.6, 0.94, 0.83, 1.29]],
        [15, 2.5, [0.33, 0.05, 0.67, 1]],
        [22, -11.5, [0.33, 0, 0.48, 1]],
        [34, 0],
      ],
      angle: [
        [1, 0, [0.66, 0, 0.73, 1.17]],
        [14, 12, [0.29, 0.06, 0.69, 0.91]],
        [25, -16.6, [0.44, -0.27, 0.53, 1]],
        [39, 0],
      ],
    },
    hair: {
      origin: [56, 78],
      angle: [
        [22, 0, linear],
        [27, -11.5, linear],
        [43, 0],
      ],
      x: [
        [22, 0, linear],
        [27, -5.5, linear],
        [43, 0],
      ],
      y: [
        [22, 0, linear],
        [27, -1, linear],
        [43, 0],
      ],
    },
    large: {
      origin: [85, 50],
      size: [
        [15, 1, linear],
        [19, 0],
        [24, 0, linear],
        [28, 1],
      ],
      y: [
        [9, 0, [0.29, 0, 0.83, 1.11]],
        [17.2, 11, [0.17, 0.06, 0.64, 1]],
        [28, -17, [0.45, 0, 0.63, 1]],
        [40, 0],
      ],
    },
    small: {
      origin: [68, 37],
      size: [
        [25, 1, linear],
        [29, 0],
        [34, 0, linear],
        [38, 1],
      ],
      y: [
        [12, 0, [0.29, 0, 0.83, 1.16]],
        [20.2, 7.5, [0.17, 0.07, 0.64, 1]],
        [31, -17, [0.45, 0, 0.63, 1]],
        [42, 0],
      ],
    },
  },
  archive: {
    carton: {
      origin: [64, 79],
      y: [
        [11, 0, [0.15, 0.41, 0.34, 1]],
        [21, -15.8, [0.33, 0, 0.62, 0.55]],
        [27, 0],
      ],
    },
    rim: {
      origin: [64, 52],
      opacity: [
        [14, 0, linear],
        [17, 1],
        [33, 1, linear],
        [35, 0],
      ],
    },
    lid: {
      origin: [64, 37],
      y: [
        [1, 0, [0.21, 0, 0.56, 1]],
        [11, 8.3, [0.38, 0, 0.55, 1]],
        [22, -20, [0.73, 0, 0.63, 1]],
        [35, 0],
      ],
      angle: [
        [11, 0, [0.6, 0, 0.65, 1.27]],
        [22, -5.6, [0.43, 0.14, 0.38, 1]],
        [29, 3, [0.41, 0, 0.49, 1]],
        [35, 0],
      ],
    },
    slot: {
      origin: [64, 65],
      y: [
        [1, 0, [0.38, 0, 0.44, 1]],
        [11, 9, [0.43, 0, 0.73, -0.57]],
        [16, 7.4, [0.34, 0.28, 0.7, 0.79]],
        [21, -4, [0.22, -1.27, 0.34, 1.22]],
        [35, 0],
      ],
    },
    sag: {
      origin: [64, 65],
      opacity: [
        [1, 0],
        [11, 1],
        [21, 0],
      ],
    },
    straight: {
      origin: [64, 65],
      opacity: [
        [1, 1],
        [11, 0],
        [21, 1],
      ],
    },
  },
}

function bezier(t: number, a: number, b: number) {
  return 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t
}
function position(track: Track | undefined, frame: number, rest = 0) {
  if (!track) return rest
  if (frame <= track[0][0]) return track[0][1]
  for (let i = 1; i < track.length; i++) {
    const [last, v] = track[i]
    if (frame > last) continue
    if (frame === last) return v
    const [first, u, [x1, y1, x2, y2] = smooth] = track[i - 1]
    const fraction = (frame - first) / (last - first)
    let low = 0,
      high = 1
    for (let j = 0; j < 14; j++) {
      const t = (low + high) / 2
      if (bezier(t, x1, x2) < fraction) low = t
      else high = t
    }
    return u + (v - u) * bezier((low + high) / 2, y1, y2)
  }
  return track.at(-1)![1]
}

export function railPose(motion: Motion, frame: number) {
  const size = position(motion.size, frame, 1)
  return {
    x: position(motion.x, frame),
    y: position(motion.y, frame),
    angle: position(motion.angle, frame),
    scaleX: size,
    scaleY: size * position(motion.stretch, frame, 1),
    opacity: position(motion.opacity, frame, 1),
  }
}
export function railEnd(page: LibraryPage) {
  return page === 'boosts' ? 45 : 35
}
