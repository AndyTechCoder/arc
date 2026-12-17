import { Link } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { Page } from '../../shared/types'
import { IconButton } from '../common/Controls'
import { get } from '../store'
import { copyPages } from './actions'

function confirmCopy(root: HTMLElement, sidebar: boolean) {
  const link = root.querySelector('svg')!
  const check = root.querySelector('path.check-stroke')!
  for (const animation of root.getAnimations({ subtree: true })) animation.cancel()
  if (!get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    link.animate([{ opacity: 0 }, { opacity: 0 }], 1100)
    check.animate(
      [
        { opacity: 1, strokeDashoffset: 0 },
        { opacity: 1, strokeDashoffset: 0 },
      ],
      1100,
    )
    return
  }
  const duration = 1710
  const at = (ms: number) => ms / duration
  link.animate(
    [
      { offset: 0, transform: 'scale(1)', opacity: 1, easing: 'ease-in' },
      { offset: at(100), transform: 'scale(.55)', opacity: 0 },
      { offset: at(1260), transform: 'scale(.55)', opacity: 0, easing: 'cubic-bezier(.17,.42,.4,1)' },
      {
        offset: at(1390),
        transform: sidebar ? 'scale(1.14)' : 'scale(1.17)',
        opacity: 1,
        easing: 'ease-in-out',
      },
      { offset: at(1510), transform: 'scale(.974)', opacity: 1, easing: 'ease-in-out' },
      { offset: at(1625), transform: 'scale(1.005)', opacity: 1 },
      { offset: 1, transform: 'scale(1)', opacity: 1 },
    ],
    duration,
  )
  check.animate(
    [
      { offset: 0, strokeDashoffset: 1, opacity: 0 },
      { offset: at(170), strokeDashoffset: 1, opacity: 0 },
      { offset: at(310), strokeDashoffset: 0, opacity: 0.78 },
      { offset: at(380), strokeDashoffset: 0, opacity: 1 },
      { offset: at(1100), strokeDashoffset: 0, opacity: 1, easing: 'ease-in' },
      { offset: at(1260), strokeDashoffset: 1, opacity: 0 },
      { offset: 1, strokeDashoffset: 1, opacity: 0 },
    ],
    duration,
  )
}

export function CopyButton({ page, sidebar = false }: { page: Page; sidebar?: boolean }) {
  const root = useRef<HTMLSpanElement>(null)
  const size = sidebar ? 14 : 12
  useEffect(() => {
    const el = root.current
    return () => {
      for (const animation of el?.getAnimations({ subtree: true }) ?? []) animation.cancel()
    }
  }, [page.id, page.url])
  return (
    <IconButton
      label={sidebar ? 'Copy URL' : 'Copy Current URL'}
      className="confirm-url"
      action="copy"
      onClick={async () => {
        const el = root.current
        if ((await copyPages([page])) && el && el === root.current) confirmCopy(el, sidebar)
      }}
    >
      <span ref={root} className="copy-feedback" aria-hidden>
        <Link size={size} strokeWidth={sidebar ? 2.25 : 2.55} />
        <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor">
          <path
            className="check-stroke"
            d="M1.85 6.55 4.65 10.15 10.15 1.85"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            pathLength={1}
            strokeDasharray={1}
            strokeDashoffset={1}
            opacity={0}
          />
        </svg>
      </span>
    </IconButton>
  )
}
