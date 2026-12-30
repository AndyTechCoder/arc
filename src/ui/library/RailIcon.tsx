import { useId, useLayoutEffect, useRef } from 'react'
import { railEnd, railMotion, railPose, type LibraryPage } from '../../shared/libraryMotion'

const paper = 'var(--rail-paper)'
const ink = 'currentColor'

// The corner eases into each side. Both photographs use the same
// outline, positioned at their separate centers of rotation.
const printShape =
  'M-33.45-32.62H33.45C39.57-32.62 42.45-29.74 42.45-23.62V23.62C42.45 29.74 39.57 32.62 33.45 32.62H-33.45C-39.57 32.62-42.45 29.74-42.45 23.62V-23.62C-42.45-29.74-39.57-32.62-33.45-32.62Z'

function Photographs({ id, selected }: { id: string; selected: boolean }) {
  const front = 'translate(78.83 77.74)'
  return (
    <g strokeWidth="7.65">
      <defs>
        <mask id={id}>
          <rect width="128" height="128" fill="white" stroke="none" />
          <path d={printShape} transform={front} stroke="black" fill="black" />
        </mask>
      </defs>
      <g data-piece="print" mask={selected ? undefined : 'url(#' + id + ')'}>
        <path d={printShape} transform="translate(54.8 57.74) rotate(-7)" fill={paper} />
      </g>
      <g data-piece="landscape">
        <path d={printShape} transform={front} fill={paper} />
        <path
          d="M37 98 50 86.8Q56 81 62 86.8L69 92.9 86.8 77Q94 70.7 101.2 77L120.8 95.7V102Q120.8 111 111 111H47Q37 111 37 102Z"
          stroke="none"
          fill={ink}
        />
      </g>
      <g data-piece="sun">
        <ellipse cx="64.76" cy="67.89" rx="9.91" ry="9.98" stroke="none" fill={ink} />
      </g>
    </g>
  )
}
function shaft(bend: number) {
  return `M63.86 ${43.45 + 12.03 * bend}V81`
}
function chevron(bend: number) {
  const inset = 1.25 * bend
  return `M${48.05 + inset} 68 L63.86 83.75 ${79.67 - inset} 68`
}
function Download() {
  return (
    <>
      <g data-piece="circle">
        <circle cx="63.81" cy="63.81" r="43.81" strokeWidth="8" fill={paper} />
      </g>
      <g data-piece="arrow" strokeWidth="7">
        <path data-piece="shaft" d={shaft(0)} />
        <path data-piece="tip" d={chevron(0)} />
      </g>
    </>
  )
}
function Canvas() {
  return (
    <g data-piece="board">
      <path fill={paper} stroke="none" d="M24.88 44.48H103.1V102H24.88Z" />
      <path
        fillRule="evenodd"
        stroke="none"
        fill={ink}
        d="M33 23.08H95C106 23.08 110.69 27 110.69 38.8V93.7C110.69 105.5 106 109.38 95 109.38H33C22 109.38 17.27 105.5 17.27 93.7V38.8C17.27 27 22 23.08 33 23.08Z
        M33 44.48H95C101 44.48 103.1 46.7 103.1 52.6V93.7C103.1 99.7 101 101.9 95 101.9H33C27 101.9 24.88 99.7 24.88 93.7V52.6C24.88 46.7 27 44.48 33 44.48Z"
      />
      <g data-piece="mark" strokeWidth="5.1">
        <path d="M67 91.25C60 85 39 68 46.2 65.7C51 62.9 69.5 82.4 75.5 80.6C82.9 78.1 55 59.3 66 58.8C69.8 58.7 84.4 69.7 75 56.75" />
      </g>
    </g>
  )
}
function Cards({ id, selected }: { id: string; selected: boolean }) {
  const outline =
    'M-20.8-42.93H20.8C29.5-42.93 32.83-39.6 32.83-30.9V30.9C32.83 39.6 29.5 42.93 20.8 42.93H-20.8C-29.5 42.93-32.83 39.6-32.83 30.9V-30.9C-32.83-39.6-29.5-42.93-20.8-42.93Z'
  const front = 'translate(76.91 75.98)'
  return (
    <g strokeWidth="7.6">
      <defs>
        <mask id={id}>
          <rect width="128" height="128" fill="white" stroke="none" />
          <path d={outline} transform={front} fill="black" stroke="black" />
        </mask>
      </defs>
      <g data-piece="rear" mask={selected ? undefined : 'url(#' + id + ')'}>
        <path d={outline} transform="translate(51.59 61.39) rotate(-18.9)" fill={paper} />
      </g>
      <g data-piece="front">
        <path d={outline} transform={front} fill={paper} />
      </g>
    </g>
  )
}

// Draw the brush along its handle in local coordinates. Each side
// trails the band by a different distance as the bristles spring back.
function bristles(b: number) {
  return {
    outline: `M40 ${-20 - 6 * b}
    C49 ${-18.7 - 13.3 * b} ${60 - 10 * b} ${-32.5 - 9.3 * b} ${68 - 11 * b} ${-33.8 - 8.5 * b}
    Q${72.5 - 11.4 * b} ${-33.8 - 8.5 * b} ${72.5 - 10.7 * b} ${-29 - 8.5 * b}
    L${72.5 - 2.8 * b} ${13.3 - 9.5 * b}
    Q${72.5 - 1.6 * b} ${20.7 - 9.3 * b} ${65 - 1.3 * b} ${20.5 - 9 * b}
    L40 ${19.5 - 3.5 * b}`,
    streak: `M${71 - 3 * b} ${-3 - 7 * b}
    Q${64 - 5 * b} ${2.5 - 7.5 * b} 53 ${2.2 - 4.5 * b}
    Q49 ${3 - 3.8 * b} 54 ${6 - 6 * b}
    Q62 ${10 - 10 * b} ${71 - 2 * b} ${9.4 - 11 * b}Z`,
  }
}

function Boost() {
  // The secondary color is fully transparent on inactive buttons.
  // Leave the opening in the silhouette, including the channel from
  // the grip into the metal band.
  const grip =
    'M22.3-10.7C14-12.5 7-15.8-.7-15.8A15.1 15.1 0 0 0-.7 14.4C6 14.4 14 11.6 22.3 9.6V20.8A7.7 7.7 0 0 0 30 28.5H36.3A7.7 7.7 0 0 0 44 20.8V-21.8A7.7 7.7 0 0 0 36.3-29.5H30A7.7 7.7 0 0 0 22.3-21.8Z'
  const opening =
    'M29-5.8Q29-2.7 25-3.5C16-5 7-8.9-.7-8.9A8.2 8.2 0 0 0-.7 7.5C7 7.5 16 3.5 25 2.4Q29 1.7 29 5V19.8Q29 21.1 30.3 21.1H35.8Q37.1 21.1 37.1 19.8V-20.9Q37.1-22.2 35.8-22.2H30.3Q29-22.2 29-20.9Z'
  const { outline, streak } = bristles(0)
  const spark =
    'M-1.1 -10 Q0 -12.7 1.1 -10 C2 -3.4 3.2 -1.9 10 -1.1 Q12.7 0 10 1.1 C3.2 1.9 2 3.4 1.1 10 Q0 12.7 -1.1 10 C-2 3.4 -3.2 1.9 -10 1.1 Q-12.7 0 -10 -1.1 C-3.2 -1.9 -2 -3.4 -1.1 -10Z'
  return (
    <g fill={ink} stroke="none">
      <g data-piece="tile">
        <g transform="translate(61.89 63.14) rotate(-15)">
          <path fill={paper} d="M-40 29V-18Q-40-40-18-40H18Q40-40 40-18V18Q40 40 18 40H-20V29Z" />
        </g>
      </g>
      <g data-piece="brush">
        <g transform="translate(18.25 109.5) rotate(-45)">
          <g data-piece="hair">
            <path d={outline} stroke={ink} strokeWidth="7.25" strokeLinecap="butt" fill={paper} />
            <path d={streak} />
          </g>
          <path d={opening} fill={paper} />
          <path d={grip + ' ' + opening} fillRule="evenodd" />
          <circle cx="-.57" cy="-.6" r="4.48" />
        </g>
      </g>
      <g data-piece="tile">
        <g transform="translate(61.89 63.14) rotate(-15)">
          <path d="M-48.4-11.4V-18C-48.4-42.1-42.1-48.4-18-48.4H18C42.1-48.4 48.4-42.1 48.4-18V18C48.4 42.1 42.1 48.4 18 48.4H-10Q-3 46-.4 39.9H18C37.1 39.9 39.9 37.1 39.9 18V-18C39.9-37.1 37.1-39.9 18-39.9H-18C-37.1-39.9-39.9-37.1-39.9-18V-16Q-44-14-48.4-11.4Z" />
        </g>
      </g>
      <g data-piece="large">
        <path d={spark} transform="translate(85 50.17) rotate(2)" />
      </g>
      <g data-piece="small">
        <path d={spark} transform="translate(68 37.07) rotate(2) scale(.667)" />
      </g>
    </g>
  )
}
function slotCurve(bend: number) {
  const lower = 64.75 + 3.416 * bend
  return `M49.25 64.75C56 ${lower} 71.5 ${lower} 78.25 64.75`
}

function Archive() {
  return (
    <>
      <g data-piece="carton" strokeWidth="7.35">
        <path
          d="M27.88 48.8V92C27.88 103 30.6 105.75 41.5 105.75H86.5C97.4 105.75 100.1 103 100.1 92V48.8"
          strokeLinecap="butt"
          fill={paper}
        />
        <g data-piece="rim" opacity="0">
          <path
            d="M27.88 60.5C27.88 49.5 30.6 46.75 41.5 46.75H86.5C97.4 46.75 100.1 49.5 100.1 60.5"
            fill={paper}
          />
        </g>
      </g>
      <g data-piece="lid" strokeWidth="7.1">
        <rect x="20.67" y="27.88" width="86.6" height="18.54" rx="4.85" fill={paper} />
      </g>
      <path data-piece="slot" d={slotCurve(0)} strokeWidth="8" />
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
    if (!icon.current || !selected || before || !animate) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    if (reduced.matches) return
    const end = railEnd(page)
    // Animating CSS transforms on 28 pt layers lets the compositor stretch
    // cached bitmaps. Keep one timeline and paint the vectors at each pose.
    const track = icon.current.animate([{}, {}], { duration: ((end - 1) * 1000) / 60 })
    const parts = [...icon.current.querySelectorAll<SVGGraphicsElement>('[data-piece]')].map((el) => {
      const motion = railMotion[page][el.dataset.piece!]
      const [x, y] = motion.origin
      const opacity = el.getAttribute('opacity')
      let previous = 0
      function flex(bend: number) {
        if (previous === bend) return
        previous = bend
        switch (el.dataset.piece) {
          case 'tip':
            el.setAttribute('d', chevron(bend))
            break
          case 'shaft':
            el.setAttribute('d', shaft(bend))
            break
          case 'slot':
            el.setAttribute('d', slotCurve(bend))
            break
          case 'hair': {
            const paths = bristles(bend)
            el.firstElementChild!.setAttribute('d', paths.outline)
            el.lastElementChild!.setAttribute('d', paths.streak)
          }
        }
      }
      return {
        draw(frame: number) {
          const p = railPose(motion, frame)
          if (motion.bend) flex(p.bend)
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
          if (motion.bend) flex(0)
          el.removeAttribute('transform')
          if (opacity === null) el.removeAttribute('opacity')
          else el.setAttribute('opacity', opacity)
        },
      }
    })
    let next = 0
    const reset = () => {
      reduced.removeEventListener('change', reset)
      track.cancel()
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
    reduced.addEventListener('change', reset)
    next = requestAnimationFrame(tick)
    return reset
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
