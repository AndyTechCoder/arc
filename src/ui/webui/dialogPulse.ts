import type { PointerEvent } from 'react'

// Chromium gives a click on the backdrop a short 2% pulse. Canceling
// pointerdown keeps the insertion point and selection in the dialog.
export function pulseDialog(event: PointerEvent<HTMLDivElement>, panel: HTMLElement | null) {
  if (!panel || event.button !== 0 || event.target !== event.currentTarget) return
  event.preventDefault()
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  panel.animate(
    [
      { transform: 'scale(1)', offset: 0 },
      { transform: 'scale(1.02)', offset: 0.4 },
      { transform: 'scale(1.02)', offset: 0.6 },
      { transform: 'scale(1)', offset: 1 },
    ],
    { duration: 180, easing: 'ease-in-out' },
  )
}
