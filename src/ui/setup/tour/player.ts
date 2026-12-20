import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { savingPower } from '../../../shared/battery'
import { useUI } from '../../store'
import { pictures, Stage, type Photos } from './stage'
import { draw } from './draw'
import { lessons, duration, frameCount, pictureFrame } from './timeline'

function motionAllowed() {
  return !matchMedia('(prefers-reduced-motion: reduce)').matches
}
export function useSystemMotion() {
  const [allowed, set] = useState(motionAllowed)
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)')
    const changed = () => set(!query.matches)
    query.addEventListener('change', changed)
    return () => query.removeEventListener('change', changed)
  }, [])
  return allowed
}

// Keep time outside React. Sleep when the tab or window isn't visible,
// and don't charge hidden time to the next lesson on resume.
type Checkpoint = { index: number; paused: boolean; ended: boolean; time: number }
const checkpoints = new Map<string, Checkpoint>()
export function usePlayer(pageId: string, visible: boolean) {
  const [saved] = useState(() => checkpoints.get(pageId))
  const system = useSystemMotion()
  const auto = useUI((s) => s.data.settings.animations && !savingPower(s)) && system
  const focused = useUI((s) => s.focused && !s.panel && !s.library && !s.peek)
  const [shown, show] = useState(!document.hidden)
  const [paused, pause] = useState(!auto || !!saved?.paused)
  const [ended, end] = useState(!!saved?.ended)
  const [{ index, turn }, select] = useState({ index: saved?.index ?? 0, turn: 0 })
  const canvas = useRef<HTMLCanvasElement>(null)
  const arc = useRef<SVGCircleElement>(null)
  const [stage, mount] = useState<Stage>()
  const time = useRef(saved?.time ?? 0)
  const initial = useRef(!saved)
  // Internal pages unmount on tab switches. Preserve just the position,
  // and release the canvas, decoded photos and event listeners immediately.
  useLayoutEffect(
    () => () => {
      checkpoints.delete(pageId)
      checkpoints.set(pageId, { index, paused, ended, time: time.current })
      if (checkpoints.size > 12) checkpoints.delete(checkpoints.keys().next().value!)
    },
    [pageId, index, paused, ended],
  )
  const running = visible && shown && focused && !paused && !ended
  const choose = (which: number) => {
    select((prev) => ({ index: which, turn: prev.turn + 1 }))
    initial.current = false
    pause(!auto)
    end(false)
  }
  function toggle() {
    if (ended) {
      choose(0)
      pause(false)
    } else pause((p) => !p)
  }
  useEffect(() => {
    const onVisibility = () => show(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])
  useEffect(() => {
    if (!auto) pause(true)
  }, [auto])
  useLayoutEffect(() => {
    const c = canvas.current?.getContext('2d', { alpha: false })
    if (!c) return
    const photos = {} as Photos
    const loaders = Object.entries(pictures).map(([key, src]) => {
      const img = new Image()
      photos[key as keyof Photos] = img
      img.src = src
      return img.decode()
    })
    const scene = new Stage(c, photos)
    let live = true
    draw(scene, lessons[saved?.index ?? 0], (time.current * frameCount) / duration)
    void Promise.allSettled([...loaders, document.fonts.ready]).then(() => {
      if (live) mount(scene)
    })
    return () => {
      live = false
    }
  }, [])
  useLayoutEffect(() => {
    if (turn) time.current = 0
  }, [turn])
  useLayoutEffect(() => {
    if (!stage) return
    let last: number | undefined
    let previous = -1
    let id = 0
    const paint = () => {
      const p = time.current / duration
      const frame = Math.min(frameCount - 1, Math.floor(p * frameCount))
      if (arc.current) arc.current.style.strokeDashoffset = String(1 - p)
      const picture = pictureFrame(lessons[index], frame)
      if (previous === picture) return
      previous = picture
      draw(stage, lessons[index], picture)
    }
    const tick = (stamp: number) => {
      if (last !== undefined) time.current = Math.min(duration, time.current + Math.max(0, stamp - last))
      last = stamp
      paint()
      if (time.current >= duration) {
        if (index === lessons.length - 1) end(true)
        else if (auto) choose(index + 1)
        else {
          // Reduced motion only plays the lesson explicitly requested.
          pause(true)
          time.current = 0
        }
        return
      }
      id = requestAnimationFrame(tick)
    }
    paint()
    if (running) {
      const delay = initial.current ? 550 : 0
      initial.current = false
      const startAt = performance.now() + delay
      const start = (stamp: number) => {
        if (stamp >= startAt) tick(stamp)
        else id = requestAnimationFrame(start)
      }
      id = requestAnimationFrame(start)
    }
    return () => cancelAnimationFrame(id)
  }, [stage, index, turn, running, auto])
  return { ended, paused, choose, toggle, canvas, arc, index, resumed: !!saved }
}
