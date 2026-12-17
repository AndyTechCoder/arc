import { useLayoutEffect } from 'react'
import { EdgeDwell, type EdgePoint } from '../../shared/edge'
import { get, request, update } from '../store'

// Only one browser root is mounted in each window. A guest is its own
// renderer and does not bubble pointer events to this root.
let observe: ((point: EdgePoint) => void) | undefined
export function sampleGuest(view: Electron.WebviewTag, position: EdgePoint) {
  if (!observe || !view.closest('.page-frame.visible')) return
  const bounds = view.getBoundingClientRect()
  observe({ x: bounds.left + position.x * bounds.width, y: bounds.top + position.y * bounds.height })
}
export function useEdge(enabled: boolean) {
  // The first move can land as soon as a player covers the window.
  // Observe the strip in the same commit that puts it on screen.
  useLayoutEffect(() => {
    if (!enabled) return
    const intent = new EdgeDwell()
    let timer: number | undefined
    let touched = false
    let stopped = false
    function clear() {
      clearTimeout(timer)
      intent.reset()
    }
    const visit = (point: EdgePoint) => {
      if (stopped) return
      touched = true
      clearTimeout(timer)
      const s = get()
      if (
        !s.focused ||
        s.intro ||
        s.panel ||
        s.drag ||
        s.editing ||
        document.body.classList.contains('resizing-sidebar') ||
        document.querySelector('.dragging-space')
      )
        return clear()
      const env = {
        width: innerWidth,
        height: innerHeight,
        sidebarWidth: Math.min(innerWidth / 2, s.layout.sidebarWidth),
      }
      const action = intent.sample(point, env, performance.now(), s.edge)
      if (typeof action === 'number') timer = window.setTimeout(() => visit(point), Math.ceil(action))
      else if (action)
        update((d) => {
          d.edge = action === 'show'
        })
    }
    const move = (e: PointerEvent) => {
      if (!e.buttons) visit({ x: e.clientX, y: e.clientY })
    }
    const leave = (e: PointerEvent) => {
      if (e.relatedTarget instanceof Element && e.relatedTarget.closest('webview')) move(e)
    }
    window.addEventListener('pointerout', leave, true)
    window.addEventListener('pointerover', move, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerdown', clear, true)
    window.addEventListener('blur', clear)
    observe = visit
    const off = window.arc.on('edgePoint', visit)
    void request('trackEdge', true).then((point) => {
      // Arm from inside even when the first movement jumps over the strip.
      if (
        !stopped &&
        !touched &&
        point &&
        point.x >= 5 &&
        point.x < innerWidth &&
        point.y >= 0 &&
        point.y < innerHeight
      )
        intent.sample(
          point,
          { width: innerWidth, height: innerHeight, sidebarWidth: get().layout.sidebarWidth },
          performance.now(),
          false,
        )
    })
    return () => {
      observe = undefined
      stopped = true
      clear()
      window.removeEventListener('pointerout', leave, true)
      window.removeEventListener('pointerover', move, true)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerdown', clear, true)
      window.removeEventListener('blur', clear)
      off()
      void request('trackEdge', false)
    }
  }, [enabled])
}
