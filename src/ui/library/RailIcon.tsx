import { useId, useLayoutEffect, useRef } from 'react'
import { railEnd, railMotion, railPose, type LibraryPage } from '../../shared/libraryMotion'

const paper = 'var(--rail-paper)'
const ink = 'currentColor'

function Photographs({ id, selected }: { id: string; selected: boolean }) {
  return (
    <>
      <defs>
        <mask id={id}>
          <rect width="128" height="128" fill="white" stroke="none" />
          <rect x="35" y="44" width="87" height="67" rx="9" fill="black" stroke="none" />
        </mask>
      </defs>
      <g data-piece="print" mask={selected ? undefined : 'url(#' + id + ')'}>
        <rect
          x="12.5"
          y="25"
          width="84.5"
          height="65.2"
          rx="7.5"
          transform="rotate(-7 55 58)"
          fill={paper}
        />
      </g>
      <g data-piece="landscape">
        <rect x="36.5" y="45.2" width="84.5" height="65" rx="7" fill={paper} />
        <path
          d="M35 100 51 86Q56 82 61 86L69 93 88 77Q94 71 100 77L122 97V104Q122 111 115 111H42Q35 111 35 104Z"
          stroke="none"
          fill={ink}
        />
      </g>
      <g data-piece="sun">
        <circle cx="64.8" cy="67.9" r="9.8" stroke="none" fill={ink} />
      </g>
    </>
  )
}
function Download() {
  return (
    <>
      <g data-piece="circle">
        <circle cx="63.8" cy="63.8" r="43.7" fill={paper} />
      </g>
      <g data-piece="arrow" strokeWidth="7.1">
        <g data-piece="shaft">
          <path d="M64 43.5V80.8" />
        </g>
        <path d="M48.2 68 64 83.5 79.6 68" />
      </g>
    </>
  )
}
function Canvas() {
  return (
    <g data-piece="board">
      <rect x="21.3" y="27" width="85.4" height="78.4" rx="10" fill={paper} />
      <path
        d="M21.4 51V36Q21.4 26 32 26H96Q107 26 107 37V52Q105 44.5 97 44.5H31Q23 44.5 21.4 51"
        fill={ink}
        stroke="none"
      />
      <g data-piece="mark" strokeWidth="5.4">
        <path d="M66 91Q37 69 46 65C53 62 74 86 77 80 79 75 59 63 63 59 65 56 75 65 78.5 63Q81 61 75 57" />
      </g>
    </g>
  )
}
function Cards({ id, selected }: { id: string; selected: boolean }) {
  return (
    <>
      <defs>
        <mask id={id}>
          <rect width="128" height="128" fill="white" stroke="none" />
          <rect x="43" y="32" width="68" height="88" rx="9" fill="black" stroke="none" />
        </mask>
      </defs>
      <g data-piece="rear" mask={selected ? undefined : 'url(#' + id + ')'}>
        <rect
          x="19.3"
          y="18.5"
          width="64.5"
          height="86"
          rx="9"
          transform="rotate(-17.5 51.5 61.5)"
          fill={paper}
        />
      </g>
      <g data-piece="front">
        <rect x="44.2" y="33.3" width="65.3" height="85.5" rx="9" fill={paper} />
      </g>
    </>
  )
}
function Boost({ id }: { id: string }) {
  const handle =
    'M20 72 28 64Q31 61 34 64L65 95Q68 98 65 101L58 108Q55 111 52 108L41 96C34 105 29 123 17 121Q5 120 5.5 107C6 99 22 92 30 87L20 77Q17 74 20 72Z'
  const spark = 'M0-12C1.8-2.5 2.2-2 12 0 2.4 1.6 1.8 2.5 0 12-1.6 2.7-2.4 1.7-12 0-2-1.9-1.7-2.4 0-12Z'
  return (
    <>
      <defs>
        <mask id={id}>
          <rect width="128" height="128" fill="white" stroke="none" />
          <g data-piece="brush">
            <path d={handle} fill="black" stroke="black" strokeWidth="19.5" />
          </g>
        </mask>
      </defs>
      <g mask={'url(#' + id + ')'}>
        <g data-piece="tile">
          <g transform="rotate(-15 62 63)">
            <rect x="18" y="19" width="88" height="88" rx="17" stroke="none" fill={paper} />
            <path
              strokeWidth="8.7"
              strokeLinecap="butt"
              d="M18 52V39Q18 19 38 19H86Q106 19 106 39V87Q106 107 86 107H62"
            />
          </g>
        </g>
      </g>
      <g fill={ink} strokeWidth="1.5">
        <g data-piece="large">
          <path d={spark} transform="translate(85 50) scale(.9)" />
        </g>
        <g data-piece="small">
          <path d={spark} transform="translate(68 37) scale(.6)" />
        </g>
      </g>
      <g data-piece="brush" strokeWidth="7.3">
        <g data-piece="hair">
          <path d="M32 66C40 58 39 51 43 39Q45 33 50 38L79 67Q85.5 73 79 78L61 96Z" fill={paper} />
          <path d="M57 76Q67 67 66 56L76 65Q65 76 57 76" stroke="none" fill={ink} />
        </g>
        <path d={handle} fill={paper} />
        <circle cx="17.8" cy="109" r="4" stroke="none" fill={ink} />
      </g>
    </>
  )
}
function Archive() {
  return (
    <>
      <g data-piece="carton" strokeWidth="7.5">
        <path d="M28 47V97Q28 106 37 106H91Q100 106 100 97V47" fill={paper} />
        <g data-piece="rim" opacity="0">
          <path d="M28 54Q28 46.7 37 46.7H91Q100 46.7 100 54" fill={paper} />
        </g>
      </g>
      <g data-piece="lid" strokeWidth="7.4">
        <rect x="20.8" y="27.9" width="86.4" height="18.5" rx="4.6" fill={paper} />
      </g>
      <g data-piece="slot" strokeWidth="7.8">
        <path data-piece="straight" d="M49.5 65H78.5" />
        <path data-piece="sag" d="M49.5 65Q64 70 78.5 65" opacity="0" />
      </g>
    </>
  )
}

const drawings = {
  media: Photographs,
  downloads: Download,
  documents: Canvas,
  spaces: Cards,
  boosts: Boost,
  archive: Archive,
}

export function RailIcon({
  page,
  selected,
  animate,
}: {
  page: LibraryPage
  selected: boolean
  animate: boolean
}) {
  const id = useId()
  const icon = useRef<SVGSVGElement>(null)
  const active = useRef(selected)
  useLayoutEffect(() => {
    const before = active.current
    active.current = selected
    if (
      !icon.current ||
      !selected ||
      before ||
      !animate ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const end = railEnd(page)
    // Animating CSS transforms on 28 pt layers lets the compositor stretch
    // cached bitmaps. Keep one timeline and paint the vectors at each pose.
    const track = icon.current.animate([{}, {}], { duration: ((end - 1) * 1000) / 60 })
    const parts = [...icon.current.querySelectorAll<SVGGraphicsElement>('[data-piece]')].map((el) => {
      const motion = railMotion[page][el.dataset.piece!]
      const [x, y] = motion.origin
      const opacity = el.getAttribute('opacity')
      return {
        draw(frame: number) {
          const p = railPose(motion, frame)
          el.setAttribute(
            'transform',
            'translate(' +
              (x + p.x) +
              ' ' +
              (y + p.y) +
              ') rotate(' +
              p.angle +
              ') scale(' +
              p.scaleX +
              ' ' +
              p.scaleY +
              ') translate(' +
              -x +
              ' ' +
              -y +
              ')',
          )
          if (motion.opacity) el.setAttribute('opacity', String(p.opacity))
        },
        reset() {
          el.removeAttribute('transform')
          if (opacity === null) el.removeAttribute('opacity')
          else el.setAttribute('opacity', opacity)
        },
      }
    })
    let next = 0
    const reset = () => {
      cancelAnimationFrame(next)
      for (const part of parts) part.reset()
    }
    function tick() {
      const frame = 1 + Number(track.currentTime ?? 0) * 0.06
      if (frame >= end || track.playState === 'finished' || track.playState === 'idle') {
        reset()
        return
      }
      for (const part of parts) part.draw(frame)
      next = requestAnimationFrame(tick)
    }
    next = requestAnimationFrame(tick)
    return () => {
      track.cancel()
      reset()
    }
  }, [page, selected, animate])
  const Draw = drawings[page]
  return (
    <svg
      ref={icon}
      className="rail-icon"
      viewBox="0 0 128 128"
      width="28"
      height="28"
      stroke={ink}
      strokeWidth={7.8}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <Draw id={id} selected={selected} />
    </svg>
  )
}
