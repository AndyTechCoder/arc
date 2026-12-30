import { useLayoutEffect } from 'react'
import { EdgeDwell, type EdgePoint } from '../../shared/edge'
import { get, request, update, useUI } from '../store'

// Only one browser root is mounted in each window. A guest is its own
// renderer and does not bubble pointer events to this root.
let observe: ((point: EdgePoint) => void) | undefined
export function sampleGuest(view: Electron.WebviewTag, position: EdgePoint) {
  if (!observe || !view.closest('.page-frame.visible')) return
  const bounds = view.getBoundingClientRect()
  observe({ x: bounds.left + position.x * bounds.width, y: bounds.top + position.y * bounds.height })
}
export function useEdge(enabled: boolean, fullscreen: boolean) {
  const heldByKey = useUI((s) => s.edgeFromKey)
  useLayoutEffect(() => {
    if (!enabled || !heldByKey) return
    // Give the pointer time to cross the page. Entering the floating
    // sidebar hands it back to the ordinary edge tracking.
    function release(inside: boolean) {
      if (!get().edgeFromKey) return
      update((s) => {
        s.edgeFromKey = undefined
        if (!inside && !s.panel && !s.editing && !s.drag) s.edge = false
      })
    }
    const timer = window.setTimeout(() => release(!!document.querySelector('.sidebar:hover')), 3000)
    const click = (event: PointerEvent) => release(!!(event.target as Element).closest('.sidebar'))
    window.addEventListener('pointerdown', click, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', click, true)
    }
  }, [enabled, heldByKey])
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
        document.querySelector('dialog.dialog-sheet[open]') ||
        document.querySelector('.dragging-space')
      )
        return clear()
      const env = {
        width: innerWidth,
        height: innerHeight,
        fullscreen,
        sidebarWidth: Math.min(innerWidth / 2, s.layout.sidebarWidth),
      }
      if (s.edgeFromKey) {
        if (point.x < 0 || point.x > env.sidebarWidth || point.y < 0 || point.y >= env.height)
          return clear()
        update((d) => {
          d.edgeFromKey = undefined
        })
      }
      const action = intent.sample(point, env, performance.now(), s.edge)
      if (typeof action === 'number') timer = window.setTimeout(() => visit(point), Math.ceil(action))
      else if (action)
        update((d) => {
          d.edge = action === 'show'
        })
    }
    // Revealing or dismissing the rail changes which renderer sits
    // under the last in-window position. A hover synthesized there must
    // not re-arm a throw while AppKit still has the pointer outside.
    let outside = false
    const inside = (point: EdgePoint) => {
      if (!outside) visit(point)
    }
    const move = (e: PointerEvent) => {
      if (!e.buttons) inside({ x: e.clientX, y: e.clientY })
    }
    const down = () => {
      outside = false
      clear()
    }
    const leave = (e: PointerEvent) => {
      if (e.relatedTarget instanceof Element && e.relatedTarget.closest('webview')) move(e)
    }
    window.addEventListener('pointerout', leave, true)
    window.addEventListener('pointerover', move, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('blur', clear)
    observe = inside
    const off = window.arc.on('edgePoint', (point) => {
      outside = point.x < 0
      visit(point)
    })
    void request('trackEdge', true).then((point) => {
      // Arm from inside even when the first movement jumps over the strip.
      if (
        !stopped &&
        !touched &&
        point &&
        (fullscreen ? point.x > 5 : point.x >= 5) &&
        point.x < innerWidth &&
        point.y >= 0 &&
        point.y < innerHeight
      )
        intent.sample(
          point,
          {
            width: innerWidth,
            height: innerHeight,
            sidebarWidth: get().layout.sidebarWidth,
            fullscreen,
          },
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
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('blur', clear)
      off()
      void request('trackEdge', false)
    }
  }, [enabled, fullscreen])
}
