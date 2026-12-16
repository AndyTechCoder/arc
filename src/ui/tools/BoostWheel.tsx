import { useRef, type PointerEvent } from 'react'
import { clamp } from '../../shared/colors'
import type { Boost } from '../../shared/types'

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
  const r = has ? 56 * strength : 40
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
      const delta = ((angle - hue + 540) % 360) - 180
      edit({ darkOffset: delta, strength: strength ?? 40 / 56 }, false)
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
  const color = has ? tint(hue, 41 * strength, 95 - 41 * strength) : '#767676'
  const shadow = has ? tint(hue + offset, 32 * strength, 21 + 7 * strength) : '#373737'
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
          background: 'linear-gradient(195deg,color-mix(in srgb,' + color + ' 86%,black),' + color + ')',
        }}
        onKeyDown={(e) => {
          const n = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
          if (n) edit({ hue: (hue + n * 5 + 360) % 360, strength: strength ?? 0.6 })
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
            edit({ strength: clamp((strength ?? 0.6) + (e.key === 'ArrowUp' ? 0.05 : -0.05)) })
        }}
      />
      <button
        className="boost-dark"
        aria-label="Shadow color"
        style={{
          left: c.x,
          top: c.y,
          background:
            'linear-gradient(195deg,color-mix(in srgb,' +
            shadow +
            ' 70%,black),color-mix(in srgb,' +
            shadow +
            ' 88%,white))',
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
            edit({ darkOffset: offset + (e.key === 'ArrowLeft' ? -5 : 5), strength: strength ?? 0.6 })
        }}
      />
    </div>
  )
}
