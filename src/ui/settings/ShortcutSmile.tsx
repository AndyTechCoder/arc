import { useLayoutEffect, useRef } from 'react'
import { useUI } from '../store'

// Elapsed milliseconds, left eye and right eye (x/y offsets and height),
// then the smile (offsets and angle). The face moves inside a fixed key.
// prettier-ignore
const poses = [
  [0, 0,0,12, 0,0,12, 0,0,0],
  [915, 0,0,12, 0,0,12, 0,0,0],
  [960, 0.3,2.5,7, 0.3,2.5,7, -0.3,0.5,0],
  [1000, 0.3,4.5,3, 0.3,4.5,3, -0.4,0.9,1],
  [1040, 0,4.8,4, 0.2,5,4, -0.8,1.5,2],
  [1090, -0.3,3.4,8, 0,3.6,8, -1,1.1,2],
  [1130, -0.6,1.1,11, 0,1.3,11, -1,0.2,3],
  [1170, -0.7,-0.2,12, 0,-0.2,12, -1.1,-0.7,3],
  [1210, -0.7,-1.6,12, -0.1,-1,12, -1.4,-1.3,4],
  [1300, -0.8,-2.7,12, -0.5,-1.8,12, -2,-2.1,5],
  [1550, -0.8,-2.7,12, -0.5,-1.8,12, -2,-2.1,5],
  [1800, -0.8,-1.7,12, -0.6,-0.6,12, -1.9,-1.6,6],
  [1850, -0.8,-1.6,12, -0.5,-0.5,12, -1.5,-1.2,5],
  [1890, -0.6,0.1,8, 0,0.6,8, -1.1,-1.1,4],
  [1935, -0.2,2.5,3, 0,2.6,3, -0.6,-0.5,2],
  [1960, 0.5,2.2,4, 0.7,2.9,4, -0.2,-0.3,2],
  [2000, 1,1.5,7, 1,1.9,7, 0.5,0,0],
  [2060, 1.5,0,10, 1.8,-0.1,10, 1.4,-0.5,-2],
  [2110, 2.5,-1.1,12, 2.3,-1.3,12, 2.4,-0.8,-3],
  [2240, 2.5,-1.6,12, 2.5,-1.9,12, 3.2,-1.4,-4],
  [2440, 2,-1.9,12, 2.2,-2.6,12, 3.3,-2.2,-5],
  [2770, 1.8,-2.2,12, 2.1,-2.7,12, 3.2,-2.5,-4],
  [2860, 2.5,-1.6,12, 2.4,-1.9,12, 3.2,-1.9,-3],
  [2900, 2.6,-1,12, 2.8,0.1,8, 3,-1.3,0],
  [2950, 4,-0.6,12, 4.1,3.3,4, 2.8,-0.6,6],
  [2980, 5,-1.4,12, 4.3,3.6,3, 2.6,-0.4,9],
  [3020, 5,-1.5,12, 4.4,3.5,5, 2,-0.1,9],
  [3060, 4.4,-1,12, 4.2,2.5,8, 1.3,0,9],
  [3100, 3.5,-0.9,12, 3.3,2,10, 0.8,0,8],
  [3140, 2.5,-0.8,12, 2.6,0.7,12, 0.6,0.1,6],
  [3200, 1,-0.1,12, 1.2,0.5,12, 0.2,0.1,3],
  [3300, 0,0,12, 0,0,12, 0,0,0],
]

// Settings has its own renderer. Closing it resets the two entrances.
let visits = 0
export function ShortcutSmile() {
  const face = useRef<SVGSVGElement>(null)
  const enabled = useUI((s) => s.data.settings.animations)
  useLayoutEffect(() => {
    const node = face.current
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    if (!node || !enabled || reduced.matches || visits >= 2) return
    visits++
    const duration = poses.at(-1)![0]
    const motions = Array.from(node.children, (path, i) => {
      const index = 1 + i * 3
      const frames = poses.map((pose) => {
        const [x, y, amount] = pose.slice(index)
        const change = i === 2 ? 'rotate(' + amount + 'deg)' : 'scaleY(' + amount / 12 + ')'
        return { offset: pose[0] / duration, transform: 'translate(' + x + 'px,' + y + 'px) ' + change }
      })
      const motion = path.animate(frames, duration)
      motion.id = 'shortcut-smile-' + i
      return motion
    })
    const stop = () => motions.forEach((animation) => animation.cancel())
    reduced.addEventListener('change', stop)
    return () => {
      reduced.removeEventListener('change', stop)
      stop()
    }
  }, [enabled])
  return (
    <svg
      className="shortcut-smile"
      ref={face}
      width="32"
      height="32"
      viewBox="0 0 32 32"
      stroke="currentColor"
      strokeWidth="4"
      fill="none"
      strokeLinecap="round"
    >
      <path d="M10.75 7.25v8.5" />
      <path d="M21.25 7.25v8.5" />
      <path d="M6 25.5 Q16 30 26 25.5" />
    </svg>
  )
}
