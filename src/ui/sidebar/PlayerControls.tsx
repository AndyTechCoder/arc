import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { get, update } from '../store'

// A webview promoted to HTML full screen makes the rest of the window
// inert. A dialog above it participates in hit testing too, so the controls
// remain operable without moving or replacing the live page.
export function PlayerControls({ shown, children }: { shown: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (shown) {
      if (!el.open) {
        el.showModal()
        el.focus({ preventScroll: true })
      }
      return
    }
    if (!el.open) return
    const animated =
      get().data.settings.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => el.close(), animated ? 102 : 0)
    return () => clearTimeout(timer)
  }, [shown])
  function hide() {
    update((s) => {
      s.edge = false
    })
  }
  return (
    <dialog
      ref={ref}
      className="player-controls"
      aria-label="Browser controls"
      onPointerDown={(e) => {
        if (e.currentTarget === e.target) hide()
      }}
      onCancel={(e) => {
        e.preventDefault()
        hide()
      }}
    >
      {children}
    </dialog>
  )
}
