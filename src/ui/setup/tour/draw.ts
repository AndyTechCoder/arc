import { Stage } from './stage'
import { progress, tourState, type Lesson } from './timeline'
import { logo, newRow, pins, row, sidebar, spaceFooter } from './sidebar'
import { article, calculator, note, playlist, recipe } from './sites'

type Snapshot = ReturnType<typeof tourState>

function page(s: Stage, left: number, right: number, background: string, draw: () => void) {
  const w = right - left
  s.shadow(9, 1, () => s.box(left, 9, w, 582, 10, background))
  s.within(left, 9, w, 582, draw, 10)
}

function split(s: Stage, { f, x, y }: Snapshot) {
  const second = f >= 75
  const picked = f >= 119 && f < 191
  const split = f >= 140
  sidebar(s, second ? 'inchcalculator.com' : 'cooking.nytimes.com')
  newRow(s)
  if (f < 195) {
    row(s, 'Blackberry Slump Recipe', 358, !second, 0, 'food')
    row(s, 'Recipe Scale Conversi…', 396, second && !picked, 0, 'scale', f > 52 && !picked)
  } else {
    s.box(8, 341, 198, 34, 10, '#ffffff90')
    s.within(9, 341, 93, 34, () => row(s, 'Recipe…', 17, false, -7, 'scale'))
    s.within(103, 341, 99, 34, () => row(s, 'Blackb…', 17, true, -7, 'food'))
  }
  const right = second && !split
  const edge = split ? 214 + 374 * progress(f, 139, 152) - 167 * progress(f, 383, 427) : 214
  const left = split ? edge + 3 : 214
  page(s, left, 950, 'white', () => (right ? calculator(s, 950 - left) : recipe(s, 950 - left)))
  if (f >= 191) {
    page(s, 214, edge - 3, 'white', () => calculator(s, edge - 217))
    s.box(213, 8, edge - 215, 584, 10, 'transparent', '#6849a4')
    if (f >= 330 && f < 431) s.box(edge - 1, 10, 2, 580, 1, '#6e51ae')
  }
  if (picked) {
    const p = progress(f, 137, 150)
    const w = 198 - p * 52,
      h = 34 + p * 202
    const cx = x - 42 + 99 - 18 * p,
      cy = y - 9
    s.shadow(19, 5, () => s.box(cx - w / 2, cy - h / 2, w, h, 10, '#ffffffee'))
    if (p > 0.35) {
      s.text('Ⅲ', cx, cy - 50, 16, 650, '#dd8090', 'center')
      ;['Recipe Scale', 'Conversion', 'Calculator – Recipe', 'Multiplier'].forEach((title, i) =>
        s.text(title, cx, cy - 14 + i * 16, 12, 670, '#272636', 'center'),
      )
    } else {
      s.text('Ⅲ   Recipe Scale Conversion…', cx, cy, 12, 555, '#252026', 'center')
    }
  }
}

function search(s: Stage, f: number) {
  const query = f < 140 ? '' : f < 158 ? 'g' : f < 183 ? 'ge' : f < 236 ? 'get' : 'gett'
  const c = s.ctx
  c.save()
  const width = 720
  const sx = 120
  c.translate(sx, 144)
  s.shadow(68, 31, () => s.box(0, 0, width, 308, 12, '#f9f9faf7'), 0.33)
  s.box(10, 66, 700, 44, 5, '#b399df')
  s.path('M22 28a5 5 0 1 1 10 0a5 5 0 1 1-10 0M31 32l5 5', '#302c38', 2)
  s.text(query || 'Search or Enter URL…', 48, 29, 16, 510, query ? '#18141f' : '#adabb0')
  s.box(45 + query.length * 9, 19, 1.5, 22, 0, '#7442be')
  s.text('⊙', 678, 31, 16, 510, '#9a969c')
  const titles = query
    ? [
        'Arc Browser | Getting Started',
        'Getting Started',
        query,
        'Arc Browser   arc.net',
        'getting started',
      ]
    : ['YouTube', 'Hotel de Russie', 'This Week', 'Top 10 Hotels in Rome', 'Ask Question']
  for (let i = 0; i < titles.length; i++) {
    const y = 88 + i * 47
    if (i === 0) logo(s, 32, y)
    else
      s.text(
        (query ? ['', '◎', 'G', '◯', '⌕'] : ['', '◼', '⌁', '◼', '⌘'])[i],
        32,
        y,
        15,
        580,
        '#606066',
        'center',
      )
    const color = i === 0 ? 'white' : '#2c2831'
    s.text(titles[i], 48, y, 13, 535, color)
    if (!query)
      s.text(
        ['Switch to Tab', 'Switch to Tab', 'Note', 'Switch to Tab', ''][i],
        678,
        y,
        12,
        500,
        i ? '#a5a2a6' : 'white',
        'right',
      )
    else if (!i) s.text('youtube.com/playlist', 251, y, 12, 465, '#ffffffac')
  }
  c.restore()
}
function newTab(s: Stage, f: number) {
  const loaded = f >= 374
  sidebar(s, loaded ? 'youtube.com' : '')
  newRow(s, 304, false, f >= 49 && f < 94)
  if (f >= 340)
    row(s, loaded ? 'Arc Browser | Getting St…' : 'youtube.com/playlist…', 358, true, 0, 'youtube')
  page(s, 214, 950, '#f9f9f9', () => {
    if (loaded) playlist(s, f >= 394)
    else if (f >= 340) s.box(0, 0, 736, 582, 0, '#fff')
  })
  if (f >= 94 && f < 340) search(s, f)
}
function spaces(s: Stage, f: number) {
  const work = f >= 140 && f < 290
  const offset = progress(f, 139, 152) - progress(f, 289, 303)
  const side = (isWork: boolean) => {
    sidebar(s, isWork ? 'This Week' : 'cntraveler.com', isWork)
    if (isWork) row(s, 'This Week', 303, true, 14, 'note')
    else pins(s, 509, 0)
    if (isWork) newRow(s, 345, false)
  }
  if (offset > 0 && offset < 1) {
    s.within(0, 0, 214, 600, () => {
      s.ctx.translate(-214 * offset, 0)
      side(false)
      s.ctx.translate(214, 0)
      side(true)
    })
  } else side(work)
  page(s, 214, 950, 'white', () => (work ? note(s, f) : article(s, true)))
  spaceFooter(s, f)
}
export function draw(s: Stage, lesson: Lesson, frame: number) {
  const state = tourState(lesson, frame)
  const { f, y, scale } = state
  s.ctx.save()
  s.ctx.setTransform(s.ctx.canvas.width / 960, 0, 0, s.ctx.canvas.height / 600, 0, 0)
  s.box(0, 0, 960, 600, 0, '#e7e7e9')
  switch (lesson) {
    case 'pin':
      sidebar(s, 'cntraveler.com')
      page(s, 214, 950, '#f4efe4', () => article(s, f >= 349))
      pins(s, f, y)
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
  s.pointer(state, scale)
  s.ctx.restore()
}
