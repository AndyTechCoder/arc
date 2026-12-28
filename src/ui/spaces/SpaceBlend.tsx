import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { themeValues } from '../../shared/themes'

type Colors = ReturnType<typeof themeValues>
interface Paint {
  colors: Colors
  empty: boolean
}

function different(a: Colors, b: Colors) {
  const keys = [
    '--gradient',
    '--floating-gradient',
    '--floating-page',
    '--floating-opacity',
    '--window-fill',
    '--window-opacity',
    '--grain',
    '--space-texture',
    '--space-texture-filter',
  ] as const
  return keys.some((k) => a.style[k] !== b.style[k])
}

// A swipe already reaches its destination under the pointer. Only a
// discrete switch needs a second clock to carry the old material away.
export function useSpaceBlend(
  root: RefObject<HTMLElement | null>,
  id: string,
  current: Paint,
  target: Paint | undefined,
  animate: boolean,
) {
  const last = useRef({ id, current })
  const [leaving, leave] = useState<Paint>()
  useLayoutEffect(() => {
    const before = last.current
    last.current = { id, current }
    if (
      !animate ||
      target ||
      root.current?.hasAttribute('data-finished-swipe') ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      if (leaving) leave(undefined)
    } else if (before.id !== id) {
      leave(different(before.current.colors, current.colors) ? before.current : undefined)
    }
  })
  if (target) return { from: current, to: target }
  if (leaving && animate) return { from: leaving, to: current, finish: () => leave(undefined) }
  return undefined
}

function Surface({ paint }: { paint: Paint }) {
  const { colors, empty } = paint
  return (
    <div
      className={'space-surface' + (colors.lightInk ? ' pale-grain' : '')}
      style={colors.style as CSSProperties}
    >
      <div className="space-glass">{empty && <div className="empty-lift" />}</div>
    </div>
  )
}

export function SpaceBlend({ from, to, finish }: { from: Paint; to: Paint; finish?: () => void }) {
  return (
    <div
      className={'space-blend ' + (finish ? 'theme-transition' : 'interactive')}
      aria-hidden
      onAnimationEnd={(e) => {
        if (e.animationName === 'space-paint-out') finish?.()
      }}
    >
      <Surface paint={from} />
      <Surface paint={to} />
    </div>
  )
}
