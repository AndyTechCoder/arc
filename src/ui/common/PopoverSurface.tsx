interface Props {
  className: string
  width: number
  height: number
  tip?: number
  above?: boolean
  radius?: number
}

// One clipped backdrop covers both body and pointer. Layered triangles
// leave a diamond visible through the translucent popover. Compress only
// the end toward an anchor close to a corner, keeping the tip over it.
export function PopoverSurface({ className, width: w, height, tip: t, above, radius: r = 20 }: Props) {
  const h = height + 11
  const side = r * 0.225
  const left = t === undefined ? r : Math.min(r, t - 10)
  const right = t === undefined ? r : Math.min(r, w - t - 10)
  const arrow =
    t === undefined
      ? ''
      : `H${Math.max(left, t - 16)} C${t - 9} 11 ${t - 6} .5 ${t} .5 S${t + 9} 11 ${Math.min(w - right, t + 16)} 11`
  const path = `M${left} 11 ${arrow}
    H${w - right} Q${w - right * 0.45} 11 ${w - right * 0.225} ${11 + side} Q${w} ${11 + 2 * side} ${w} ${11 + r}
    V${h - r} Q${w} ${h - 2 * side} ${w - side} ${h - side} Q${w - 2 * side} ${h} ${w - r} ${h}
    H${r} Q${2 * side} ${h} ${side} ${h - side} Q0 ${h - 2 * side} 0 ${h - r}
    V${11 + r} Q0 ${11 + 2 * side} ${left * 0.225} ${11 + side} Q${left * 0.45} 11 ${left} 11Z`.replaceAll(
    '\n',
    ' ',
  )
  return (
    <div
      className={'popover-surface ' + className}
      aria-hidden
      data-tip-x={t}
      data-above={above || undefined}
    >
      <div style={{ clipPath: 'path("' + path + '")' }} />
      <svg width={w} height={h} fill="none">
        <path d={path} stroke="var(--surface-rim)" strokeWidth="1.5" />
        <path
          d={path}
          stroke="var(--surface-sheen)"
          transform={above ? 'translate(0 -.5)' : 'translate(0 .5)'}
          strokeWidth=".75"
        />
      </svg>
    </div>
  )
}
