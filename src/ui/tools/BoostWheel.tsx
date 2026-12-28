import { useRef, type PointerEvent } from 'react'
import { restingStrength } from '../../shared/boost'
import { clamp } from '../../shared/colors'
import type { Boost } from '../../shared/types'

// The floating editor accepts a half-turn either side of the main
// handle. Keyboard nudges and pointer drags must use the same orbit.
const relativeHue = (degrees: number) => ((degrees + 540) % 360) - 180

const toPoint = (hue: number, r: number) => ({
  x: 73.5 + Math.cos((hue * Math.PI) / 180) * r,
  y: 73.5 + Math.sin((hue * Math.PI) / 180) * r,
})

export function BoostWheel({
  boost: b,
  edit,
  record,
}: {
  boost: Boost
  edit: (attrs: Partial<Boost>, remember?: boolean) => void
  record: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const holding = useRef<string | undefined>(undefined)
  const strength = b.strength
  const has = strength !== undefined
  const r = 56 * (strength ?? restingStrength)
  const hue = has ? b.hue : 0
  const offset = has ? (b.darkOffset ?? 45) : 45
  const a = toPoint(hue, r),
    c = toPoint(hue + offset, r)
  function change(e: PointerEvent) {
    const rect = root.current!.getBoundingClientRect()
    const x = ((e.clientX - rect.left) * 147) / rect.width - 73.5
    const y = ((e.clientY - rect.top) * 147) / rect.height - 73.5
    const angle = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
    if (holding.current === 'dark') {
      const delta = relativeHue(angle - hue)
      edit({ darkOffset: delta, strength: strength ?? restingStrength }, false)
    } else edit({ hue: angle, strength: clamp(Math.hypot(x, y) / 56) }, false)
  }
  function begin(e: PointerEvent) {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    record()
    holding.current = (e.target as HTMLElement).closest('.boost-dark') ? 'dark' : 'light'
    e.currentTarget.setPointerCapture(e.pointerId)
    if (!(e.target as HTMLElement).closest('button')) change(e)
  }
  const tint = (h: number, s: number, l: number) => 'hsl(' + h + ' ' + s + '% ' + l + '%)'
  const color = has ? tint(hue, 47.4, 96.7 - 43 * Math.pow(strength, 1.3)) : '#828282'
  const shadow = has ? tint(hue + offset, 31.4, 26.3) : '#444'
  return (
    <div
      className={'boost-wheel' + (has ? ' tinted' : '')}
      ref={root}
      aria-label="Boost color wheel"
      onPointerDown={begin}
      onPointerMove={(e) => {
        if (holding.current) change(e)
      }}
      onPointerUp={() => {
        holding.current = undefined
      }}
      onPointerCancel={() => {
        holding.current = undefined
      }}
    >
      <div className="boost-dots" />
      <svg width={147} height={147} viewBox="0 0 147 147">
        {has && (
          <>
            <circle cx={73.5} cy={73.5} r={r} stroke="#22212c25" fill="none" strokeWidth={1} />
            <line x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke="#23212b63" strokeWidth={2} />
          </>
        )}
      </svg>
      <button
        className="boost-light"
        aria-label="Highlight color"
        style={{
          left: a.x,
          top: a.y,
          color,
          background: has ? color : 'linear-gradient(#616161,#7c7c7c)',
        }}
        onKeyDown={(e) => {
          const n = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
          if (n) edit({ hue: (hue + n * 5 + 360) % 360, strength: strength ?? restingStrength })
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
            edit({
              strength: clamp((strength ?? restingStrength) + (e.key === 'ArrowUp' ? 0.05 : -0.05)),
            })
        }}
      />
      <button
        className="boost-dark"
        aria-label="Shadow color"
        style={{
          left: c.x,
          top: c.y,
          color: shadow,
          background: has ? shadow : 'linear-gradient(#232323,#464646)',
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
            edit({
              darkOffset: relativeHue(offset + (e.key === 'ArrowLeft' ? -5 : 5)),
              strength: strength ?? restingStrength,
            })
        }}
      />
    </div>
  )
}
