import { useLayoutEffect, useRef } from 'react'
import './pinTitle.css'

const dots = Array.from({ length: 28 }, (_, i) => {
  const size = 1.5 + 1.5 * (((i * 13) % 29) / 28)
  return {
    width: size,
    height: size,
    left: ((i * 17) % 31) - 15 + '%',
    top: ((i * 23) % 59) - 11 + 'px',
    animationDelay: -((i * 97) % 521) + 'ms',
    animationDuration: 360 + i * 11 + 'ms',
  }
})

export function PinTitle({ was, name }: { was: string; name: string }) {
  const field = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const node = field.current
    if (!node) return
    const t = (node.clientWidth + 72) / 1180
    node.style.setProperty('--wipe-time', t + 's')
  }, [])
  return (
    <>
      <span ref={field} className="row-title rename-pinned">
        <span aria-hidden className="rename-was">
          {was}
        </span>
        <span className="rename-to">
          <span dir="auto" className="truncate">
            {name}
          </span>
          <small>Double-click to rename</small>
        </span>
      </span>
      <span className="rename-sparks" aria-hidden>
        {dots.map((style, i) => (
          <i key={i} style={style} />
        ))}
      </span>
    </>
  )
}
