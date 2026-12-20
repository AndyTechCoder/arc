import { useLayoutEffect, useRef } from 'react'
import type { BadgeApp } from '../../shared/favoriteBadge'

// Keep the colored layer while it fades away. A reversal gets its own
// 300 ms from the currently presented opacity, including mid-transition.
export function UnreadDot({ app, animate }: { app?: BadgeApp; animate: boolean }) {
  const node = useRef<HTMLSpanElement>(null)
  const prior = useRef(!!app)
  const color = useRef(app)
  useLayoutEffect(() => {
    if (app) color.current = app
    const before = prior.current
    const after = !!app
    prior.current = after
    const el = node.current
    if (!el) return
    const current = el.getAnimations().find((a) => a.id === 'favorite-unread')
    const motion = animate && !matchMedia('(prefers-reduced-motion: reduce)').matches
    if (before === after && motion) return
    const from = current ? Number(getComputedStyle(el).opacity) : Number(before)
    current?.cancel()
    if (!motion || from === Number(after)) return
    el.animate([{ opacity: from }, { opacity: Number(after) }], {
      id: 'favorite-unread',
      duration: 300,
      easing: 'ease-out',
    })
  }, [app, animate])
  return (
    <span
      ref={node}
      className="favorite-unread"
      aria-hidden
      data-app={app ?? color.current}
      data-visible={app ? true : undefined}
    />
  )
}
