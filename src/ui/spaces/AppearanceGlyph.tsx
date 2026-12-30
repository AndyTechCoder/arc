import type { Appearance } from '../../shared/types'

// Coordinates are centered on the buttons, in pixels at 2×. Keep each
// star's position outside its animated scale so it shrinks in place.
function Star({ x, y, radius }: { x: number; y: number; radius: number }) {
  // The small stars have proportionally heavier arms.
  const s = radius > 8 ? 2.2 : 2.65
  const side = (x: number, y: number) => `C${x} ${y} ${x} ${y}`
  return (
    <g transform={`translate(${x} ${y}) scale(${radius / 10})`}>
      <path
        className="appearance-star"
        d={`M-1 -9 Q0 -11 1 -9 ${side(s, -s)} 9 -1 Q11 0 9 1 ${side(s, s)} 1 9 Q0 11 -1 9 ${side(-s, s)} -9 1 Q-11 0 -9 -1 ${side(-s, -s)} -1 -9Z`}
      />
    </g>
  )
}

export function AppearanceGlyph({ mode }: { mode: Appearance }) {
  return (
    <svg
      className="appearance-glyph"
      data-mode={mode}
      viewBox="-20 -20 40 40"
      width={20}
      height={20}
      fill="currentColor"
      aria-hidden
    >
      {mode === 'auto' ? (
        <>
          <Star x={-5.2} y={7.4} radius={10.8} />
          <Star x={7.6} y={-5} radius={7.1} />
          <Star x={-3.0} y={-13.4} radius={4.7} />
        </>
      ) : mode === 'dark' ? (
        <>
          <path d="M-8.1 -9.9C-6.55 -10.6 -5.23 -9.26 -5.95 -7.52A11.26 11.26 0 0 0 9.16 6.75C10.97 5.94 11.7 7.71 10.71 9.23A14.25 14.25 0 1 1 -8.1 -9.9Z" />
          <Star x={10.3} y={-5} radius={5.9} />
          <Star x={2.8} y={-13.4} radius={3.8} />
        </>
      ) : (
        <>
          <circle r={8.1} />
          <g transform="rotate(-20)">
            <g className="appearance-rays">
              {Array.from({ length: 8 }, (_, i) => (
                <rect
                  key={i}
                  x={10.85}
                  y={-1.8}
                  width={6.2}
                  height={3.6}
                  rx={1.8}
                  transform={`rotate(${i * 45})`}
                />
              ))}
            </g>
          </g>
        </>
      )}
    </svg>
  )
}
