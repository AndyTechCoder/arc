import type { MouseEvent } from 'react'
import type { ID } from '../../shared/types'
import { selectTab } from '../../shared/workspace'
import { current, get, selectInWindow, update } from '../store'

// The same 200 ms response, damping ratio 0.5, on both sides of the
// press. Start a reversal at the presented scale and velocity.
const duration = 450
const frequency = (2 * Math.PI) / 0.2
const decay = frequency * 0.5
const damped = Math.sqrt(frequency * frequency - decay * decay)
type Spring = { animation: Animation; at: (ms: number) => [number, number] }
const running = new Map<HTMLElement, Spring>()
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
function stop(node: HTMLElement) {
  running.get(node)?.animation.cancel()
  running.delete(node)
}
export function stopSprings() {
  for (const node of running.keys()) stop(node)
}
reduced.addEventListener('change', () => {
  if (reduced.matches) stopSprings()
})
function spring(node: HTMLElement, target: number) {
  const previous = running.get(node)
  const [scale, velocity] = previous ? previous.at(Number(previous.animation.currentTime)) : [1, 0]
  previous?.animation.cancel()
  const a = scale - target
  const b = (velocity + decay * a) / damped
  function at(ms: number): [number, number] {
    if (ms >= duration) return [target, 0]
    const t = ms / 1000
    const cos = Math.cos(damped * t)
    const sin = Math.sin(damped * t)
    const envelope = Math.exp(-decay * t)
    const offset = (a * cos + b * sin) * envelope
    return [target + offset, damped * (b * cos - a * sin) * envelope - decay * offset]
  }
  const frames = Array.from({ length: 55 }, (_, i) => ({ scale: String(at((duration * i) / 54)[0]) }))
  const animation = node.animate(frames, { duration, fill: target === 1 ? 'none' : 'forwards' })
  animation.id = 'sidebar-press'
  running.set(node, { animation, at })
  if (target === 1)
    animation.onfinish = () => {
      if (running.get(node)?.animation === animation) running.delete(node)
    }
}
// An actual click follows mouse-down. Consume it once to avoid writing
// the same selection twice or disturbing a new pane's navigation state.
const opened = new WeakSet<HTMLElement>()
export function openedOnPress(event: MouseEvent) {
  const row = event.currentTarget.closest<HTMLElement>('.side-row')
  return !!event.detail && !!row && opened.delete(row)
}

let release: (() => void) | undefined
export function releasePress() {
  release?.()
}
export function pressingRow() {
  return !!release
}

export function press(event: MouseEvent<HTMLElement>, id?: ID) {
  if (event.button !== 0) return
  const row = event.currentTarget
  opened.delete(row)
  const child = event.target as Element
  const state = get()
  const favorite = row.classList.contains('favorite')
  const fresh = row.classList.contains('new-tab')
  if (
    state.editing ||
    row.classList.contains('folder') ||
    (!fresh && !favorite && event.detail > 1) ||
    child.closest('.row-close,.return-pin,.row-action,.tab-speaker,input')
  )
    return
  releasePress()
  const animate = state.data.settings.animations && !reduced.matches
  if (animate) spring(row, favorite ? 0.99 : 0.992)
  else stop(row)
  const up = () => {
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', up, true)
    window.removeEventListener('blur', up)
    if (row.isConnected && running.has(row)) spring(row, 1)
    else stop(row)
    release = undefined
  }
  release = up
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', up, true)
  window.addEventListener('blur', up)
  // A held press on a row already shows the page. A tile, a set of
  // selected rows, or a modified press can still turn into another action.
  if (
    !id ||
    favorite ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    (state.multi.length > 1 && state.multi.includes(id))
  )
    return
  const active = current(state).tab
  const pane = child.closest<HTMLElement>('.pane-chip')?.dataset.page
  if (active?.id === id && (!pane || pane === active.activePage)) return
  // Preserve an Easel as the drop surface until we know it is a click.
  if (active?.pages.some((p) => p.url.startsWith('arc://easel/'))) return
  opened.add(row)
  update((s) => {
    selectTab(s.data, id, s.spaceId, pane)
    selectInWindow(s, id)
  })
}
