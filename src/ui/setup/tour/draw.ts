import type { Stage } from './stage'
import { progress, tourState, spaceOffset, splitFrame, type Lesson } from './timeline'
import { header, footer, folders, icon, newRow, pinnedRows, pins, row, spaceFooter } from './sidebar'
import { article, note } from './sites'
import { calculator, recipe } from './cooking'
import { playlist } from './playlist'
import { search } from './command'

type Snapshot = ReturnType<typeof tourState>

const paper = '#fcfcfc'
function page(s: Stage, left: number, right: number, background: string, draw: () => void) {
  const w = right - left
  s.shadow(6, 1, () => s.box(left, 9.5, w, 581, 5.5, background), 0.18)
  s.within(left, 9.5, w, 581, draw, 5.5)
}

function combined(s: Stage, f: number) {
  const y = 358
  s.layer(0.7 + 0.3 * progress(f, 195, 198), () => {
    s.shadow(2, 1, () => s.box(8, y - 17, 198, 34, 10, '#f5f5f6'), 0.23)
    for (const [x, w, type, name] of [
      [11, 94, 'scale', 'Recipe…'],
      [108, 95, 'food', 'Blackb…'],
    ] as const) {
      s.box(x, y - 13.5, w, 27, 6, '#e4e4e5')
      icon(s, type, x + 13, y)
      s.text(name, x + 30, y + 0.5, 13, 500, '#27242a')
    }
  })
}

function liftedTab(s: Stage, { x, y, f }: Snapshot) {
  const t = 1 - (1 - progress(f, 139, 161)) ** 2
  const w = 198 - 52 * t,
    h = 34 + 202 * t
  const cx = x + 58 - 45 * t,
    cy = y - 7 - 2 * t
  s.ctx.save()
  s.ctx.translate(cx, cy)
  s.shadow(15, 4, () => s.box(-w / 2, -h / 2, w, h, 10 + 10 * t, '#fbfbfbf2'), 0.25)
  s.within(
    -w / 2,
    -h / 2,
    w,
    h,
    () => {
      const reveal = progress(f, 141, 152)
      s.layer(1 - reveal, () => {
        s.ctx.translate(w / 2, h / 2)
        s.ctx.scale(w / 198, 1 - 0.28 * t)
        icon(s, 'scale', -82, 0)
        s.text('Recipe Scale Conve…', -66, 0, 13, 530, '#191330')
        s.path('M80-4L88 4 M80 4L88-4', '#6c6b6d', 1.8)
      })
      s.layer(reveal, () => {
        s.ctx.translate(w / 2, h / 2)
        s.ctx.scale(1, h / 236)
        icon(s, 'scale', 0, -51)
        ;[
          'Recipe Scale',
          'Conversion',
          'Calculator – Recipe',
          'Multiplier – Inch',
          'Calculator',
        ].forEach((line, i) => s.text(line, 0, -12 + i * 15, 12, 720, '#49474b', 'center'))
      })
    },
    10 + 10 * t,
  )
  s.ctx.restore()
}

function split(s: Stage, state: Snapshot) {
  const { f } = state
  const second = f >= 75 && f < 140
  const hovering = f >= 54 && f < 195
  const drag = f >= 119 && f < 191
  newRow(s, 319.5, f >= 195 ? 'arrow' : 'clear')
  if (f < 195) {
    row(s, 'Blackberry Slump Recipe', 358, { selected: !second, site: 'food' })
    row(s, hovering ? 'Recipe Scale Conve…' : 'Recipe Scale Conversio…', 396, {
      selected: second || f >= 140,
      site: 'scale',
      action: hovering ? 'close' : undefined,
    })
  } else {
    combined(s, f)
    if (f < 202)
      s.layer(0.38 * (1 - progress(f, 195, 202)), () =>
        row(s, 'Recipe Scale Conversio…', 396, { site: 'scale', selected: true }),
      )
  }
  if (f < 140) page(s, 214, 950, paper, () => (second ? calculator(s, 736) : recipe(s, 736)))
  else {
    const { right, leftEdge, ready } = splitFrame(f)
    if (f >= 195) {
      const w = leftEdge - 214
      page(s, 214, leftEdge, paper, () => {
        if (ready) calculator(s, w)
      })
    } else {
      const light = s.ctx.createRadialGradient(458, 197, 18, 458, 197, 146)
      light.addColorStop(0, '#fbf9fc')
      light.addColorStop(0.58, '#fcfbfdd7')
      light.addColorStop(1, '#fcfbfd00')
      s.ctx.fillStyle = light
      s.ctx.fillRect(214, 10, leftEdge - 214, 580)
    }
    const resizing = f >= 311 && f < 478
    s.box(214, 9.5, leftEdge - 214, 581, 5.5, 'transparent', resizing ? '#6342af' : '#a48ad6')
    if (f >= 146) s.box((leftEdge + right) / 2 - 1, 289, 1.5, 22, 0.75, resizing ? '#6342af' : '#b2afb8')
    // As in the recording the recipe slides in at its old layout
    // width, reflowing only once the resize reaches the web content.
    s.within(0, 0, 960, 600, () => {
      const viewport = ready ? 950 - right : 736
      page(s, right, right + viewport, paper, () => recipe(s, viewport))
    })
  }
  if (drag) liftedTab(s, state)
}

function newTab(s: Stage, f: number) {
  const loaded = f >= 374
  if (f < 340) newRow(s, 303, undefined, f >= 94 ? 'active' : f >= 55 ? 'over' : undefined)
  else {
    const slide = progress(f, 339, 346)
    newRow(s, 303 + 16.5 * slide, slide > 0.5 ? 'arrow' : undefined)
    s.layer(0.15 + 0.85 * progress(f, 340, 344), () => {
      row(s, f >= 379 ? 'Arc Browser | Getting St…' : 'youtube.com/playlist?lis…', 358, {
        site: f >= 354 ? 'youtube' : 'empty',
        selected: true,
      })
    })
  }
  page(s, 214, 950, f < 340 ? '#f5f5f5' : paper, () => {
    if (loaded) playlist(s, f >= 377)
  })
  if (f >= 94 && f < 340) search(s, f)
}

function spaces(s: Stage, f: number) {
  const work = f >= 140 && f < 290
  const offset = spaceOffset(f)
  s.within(0, 132, 214, 425, () => {
    s.ctx.translate(-offset, -132)
    if (offset < 214) {
      folders(s, true)
      pinnedRows(s, !work)
    }
    if (offset > 0) {
      s.ctx.translate(214, 0)
      folders(s, true, true)
      row(s, 'This Week', 303, { selected: work, site: 'note', indent: 14.5, tint: '#301714' })
      newRow(s, 341.5)
    }
  })
  page(s, 214, 950, paper, () => (work ? note(s, f) : article(s, true)))
  spaceFooter(s, f)
}
export function draw(s: Stage, lesson: Lesson, frame: number) {
  const state = tourState(lesson, frame)
  const { f, x, y, scale } = state
  s.ctx.save()
  s.ctx.setTransform(s.ctx.canvas.width / 960, 0, 0, s.ctx.canvas.height / 600, 0, 0)
  s.box(0, 0, 960, 600, 0, lesson === 'spaces' && f >= 140 && f < 290 ? '#dddadb' : '#e5e5e7')
  header(s, lesson, f)
  footer(s, lesson, f)
  if (lesson !== 'spaces') folders(s, lesson === 'pin')
  switch (lesson) {
    case 'pin':
      page(s, 214, 950, '#f4efe4', () => article(s, f >= 349))
      pins(s, f, x, y)
      break
    case 'spaces':
      spaces(s, f)
      break
    case 'split':
      split(s, state)
      break
    case 'newTab':
      newTab(s, f)
      break
  }
  s.pointer(state, scale, state.opacity)
  s.ctx.restore()
}
