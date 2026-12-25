import type { Stage } from './stage'
import { progress, type Lesson } from './timeline'

const gray = '#a09fa4'
const accent = '#6947bb'
const workAccent = '#a54d37'
const ink = '#191330'

export function logo(s: Stage, x: number, y: number, width = 18) {
  const scale = width / 18
  s.ctx.save()
  s.ctx.translate(x, y)
  s.ctx.scale(scale, scale)
  s.box(-9, -6.5, 18, 13, 3.8, '#f70013')
  s.path('M-2 -2.7L3 0L-2 2.7Z', '', 0, 'white')
  s.ctx.restore()
}

// The header and the Favorites stay fixed even while both Space lists
// are in flight. A note replaces the URL field with a locked Share row.
export function header(s: Stage, lesson: Lesson, f: number) {
  const work = lesson === 'spaces' && f >= 140 && f < 290
  const fresh = lesson === 'newTab' && f < 340
  const stop = lesson === 'newTab' && f >= 340 && (f < 385 || (f >= 388 && f < 418) || f >= 422)
  const calculator = lesson === 'split' && ((f >= 75 && f < 140) || f >= 195)
  const name = work
    ? 'Share'
    : lesson === 'newTab'
      ? fresh
        ? 'Search or Enter URL...'
        : 'youtube.com'
      : lesson === 'split'
        ? calculator
          ? 'inchcalculator.com'
          : 'cooking.nytimes.com'
        : 'cntraveler.com'
  const controls =
    lesson === 'pin' ? f >= 105 : lesson === 'spaces' ? f < 371 : lesson === 'split' ? f < 246 : !fresh
  const button = work || fresh ? '#acabad' : '#666569'
  const field = work ? '#16131e0d' : '#0000000d'
  for (let i = 0; i < 3; i++) s.box(13 + i * 19, 17, 11.5, 11.5, 6, '#09051a18')
  s.box(74, 16, 16, 13, 2, 'transparent', '#5e5d61')
  s.path('M80 17V28 M77 19v.1 M77 21V21.1 M77 23V23.1', '#5e5d61', 1)
  s.path('M128 17L123 22L128 27 M123 22H136 M155 17L160 22L155 27 M147 22H160', '#adacb0', 1.45)
  if (stop) s.path('M189 17L199 27 M199 17L189 27', button, 1.5)
  else s.path('M196 18A6 6 0 1 0 199 24 M193 14L196 18L193 21', button)
  s.box(8, 43.5, 198, 33.5, 10, field, work ? '#1917202c' : undefined)
  if (work) {
    s.box(20, 59, 8, 7, 1, '#858385')
    s.path('M21.5 59V57.5a2.5 2.5 0 0 1 5 0V59', '#858385', 1)
  } else if (fresh) {
    s.path('M20 59a4.25 4.25 0 1 0 8.5 0a4.25 4.25 0 1 0-8.5 0M27.5 62.5l3 3', '#78767b', 1.15)
  }
  s.text(
    name,
    work || fresh ? 40 : 20,
    60.5,
    12,
    520,
    fresh ? '#97959a' : '#57565a',
    'left',
    undefined,
    143,
  )
  if (controls && !work) {
    s.box(182, 53.5, 13, 13.5, 3, 'transparent', '#66646a')
    s.path(
      'M185 58H192 M185 62H192 M189 57V59 M187 61V63 M161 57l2-2a3.1 3.1 0 0 1 4.4 4.4l-2 2 M163 63l-2 2a3.1 3.1 0 0 1-4.4-4.4l2-2 M160 62l4-4',
      '#66646a',
      1.2,
    )
  }
  s.box(8, 85, 95, 44, 11, field)
  s.box(111, 85, 95, 44, 11, field)
  logo(s, 55.5, 106.5)
  s.box(151.5, 99.5, 14.5, 14.5, 1.5, '#4286ec')
  s.box(154.5, 102.5, 8.5, 8.5, 0, 'white')
  s.text('31', 159, 107.5, 7, 750, '#317ce2', 'center')
  s.box(154.5, 111, 8.5, 3, 0, '#3aab68')
  s.box(163, 102.5, 3, 8.5, 0, '#f5b138')
  s.path('M163 111H166L163 114Z', '', 0, '#dd4d47')
}

export function folders(s: Stage, opened: boolean, work = false) {
  s.text(work ? '🚀' : '🤠', 24.5, 154, 14, 500, ink, 'center')
  s.text(work ? 'Work' : 'Personal', 41.5, 155, 12.2, 650, work ? '#979294' : gray)
  const names = work
    ? ['Milestone Planning', 'Active Projects', 'To-do']
    : ['Interesting Finds', 'Dinner Ideas', 'Family Trip']
  names.forEach((name, i) => {
    const y = 188 + 38 * i
    const color = work ? workAccent : accent
    const open = opened && i === 2
    s.ctx.save()
    s.ctx.translate(24.5, y + 0.5)
    s.path(
      open ? 'M-8 -4q-.6-2 1.5-2h3l2 2H4q2 0 2 2V4H-5Z' : 'M-7.5 5V-6q0-2 2-2h4l2 2h5q2 0 2 2V5Z',
      color,
      1.48,
      work ? '#c89380' : '#beb1e6',
    )
    s.path(
      open ? 'M-5 7L-3 -1q.3-1 2-1H9L6.5 6q-.2 1-2 1Z' : 'M-7.5 -3H7.5V5q0 2-2 2h-11q-2 0-2-2Z',
      color,
      1.48,
      '#fffffff2',
    )
    s.ctx.restore()
    s.text(name, 41.25, 188.75 + 38.5 * i, 13.25, 675, work ? '#2b1410' : ink)
  })
}

export function footer(s: Stage, lesson: Lesson, f: number) {
  const changing = lesson === 'spaces'
  const work = changing && f >= 140 && f < 290
  const add = changing && f >= 371
  const ink = '#6d6c70'
  s.path(
    'M17 574H28V582Q28 584 26 584H19Q17 584 17 582Z M16 572H29V573H16Z M20 571L21 568L24 569L23 571Z M26 569L28 571H25Z M18 569L19 571H17Z',
    '',
    0,
    ink,
  )
  s.box(21, 576, 3.5, 1.5, 0.75, '#e7e7e9')
  if (changing) {
    for (const [x, opacity] of [
      [123, progress(f, 55, 64) - progress(f, 200, 210)],
      [91, progress(f, 200, 210) - progress(f, 327, 342)],
      [191, progress(f, 352, 360) - progress(f, 372, 384)],
    ])
      s.layer(opacity, () => s.box(x - 15.5, 562, 31, 29, 6, '#18172517'))
  }
  for (const [x, icon, muted] of [
    [91, '🤠', work],
    [123, '🚀', !work],
  ] as const) {
    const hovered = changing && (x === 91 ? f >= 204 && f < 340 : f >= 61 && f < 204)
    s.layer(!muted || hovered ? 1 : 0.67, () => {
      if (muted && !hovered) s.ctx.filter = 'grayscale(1)'
      s.text(icon, x, 577.5, 12, 500, '#050216', 'center')
    })
  }
  if (add) s.path('M187 573L195 581 M187 581L195 573', ink, 1.7)
  else s.path('M185 577H197M191 571V583', '#58575b', 1.7)
}
export function newRow(
  s: Stage,
  y: number,
  clear?: 'line' | 'clear' | 'arrow',
  hover?: 'over' | 'active',
) {
  if (clear) {
    const right = clear === 'line' ? 197 : clear === 'clear' ? 166 : 156
    s.box(17, y - 28, right - 17, 0.7, 0, '#0000001c')
    if (clear !== 'line') s.text('Clear', 201, y - 27.5, 10, 660, gray, 'right')
    if (clear === 'arrow') s.path('M167 ' + (y - 31) + 'v7m-3 -3l3 3l3 -3', gray, 1.15)
  }
  if (hover === 'over') s.box(8, y - 17, 198, 33.5, 10, '#0000000f')
  if (hover === 'active') surface(s, 8, y)
  s.path('M18.8 ' + (y - 0.6) + 'h10.5m-5.25-5.25v10.5', '#78777b', 1.7)
  s.text('New Tab', 41.5, y + 0.75, 12.85, 495, gray)
  if (hover === 'over') s.text('⌘T', 194, y, 12, 550, gray, 'right')
}

function surface(s: Stage, x: number, y: number, width = 198, floating = false) {
  s.shadow(
    floating ? 14 : 2,
    floating ? 4 : 1.1,
    () => s.box(x, y - 16.75, width, 33.5, 10, floating ? '#fcfcfccc' : '#f3f3f3'),
    floating ? 0.29 : 0.18,
  )
}

export type SiteIcon = 'travel' | 'note' | 'food' | 'scale' | 'youtube' | 'empty'
export function icon(s: Stage, style: SiteIcon, x: number, y: number, size = 15, tint = workAccent) {
  s.ctx.save()
  s.ctx.translate(x, y)
  s.ctx.scale(size / 15, size / 15)
  if (style === 'youtube') logo(s, 0, 0, 15)
  else if (style === 'note') {
    s.box(-7.5, -7.5, 15, 15, 3, '#fff')
    s.path('M4.6 -5V5 M-4 -1L-2 2L1 -2 M-4 2L-2 -2L1 2', tint, 1.5)
  } else if (style === 'scale') {
    s.box(-7.5, -7.5, 15, 15, 2, '#fff')
    s.box(-4.75, -5.75, 9.5, 11.5, 0.4, 'transparent', '#f53d34')
    s.path('M-4.5 -2.5H4.5 M-4.5 1.5H4.5 M0 -2.5V6', '#f53d34', 1.05)
  } else if (style === 'food') {
    s.box(-7.5, -7.5, 15, 15, 3.8, '#ed2328')
    s.text('T', 0, 1.5, 12, 800, 'white', 'center', 'Georgia,serif')
    s.path('M-5 -3Q-4 -5 0 -4T5 -5 M-4 -1Q-5 5 1 5Q4 5 5 2', 'white', 0.9)
  } else if (style === 'empty') s.box(-6.5, -6.5, 13, 13, 3, '#d0d0d0')
  else {
    s.box(-7.5, -7.5, 15, 15, 3.2, '#070707')
    s.text('CNT', 0, 0.6, 7, 450, 'white', 'center', 'Georgia,serif', 14)
  }
  s.ctx.restore()
}

type RowStyle = {
  site?: SiteIcon
  selected?: boolean
  action?: 'close' | 'reset'
  indent?: number
  floating?: boolean
  tint?: string
}
export function row(
  s: Stage,
  name: string,
  y: number,
  { site = 'travel', selected, action, indent = 0, floating, tint }: RowStyle = {},
) {
  const x = 8 + indent
  const w = floating ? 198 : 198 - indent
  if (selected || floating) surface(s, x, y, w, floating)
  else if (action) s.box(x, y - 16.75, w, 33.5, 10, '#0000000d')
  icon(s, site, x + 16.5, y - 0.5)
  s.text(name, x + 33.5, y + 0.5, 13, 500, tint ?? ink, 'left', undefined, w - (action ? 71 : 42))
  if (action) {
    const x0 = x + w - 15
    s.ctx.save()
    s.ctx.translate(x0, y)
    s.path(action === 'reset' ? 'M-5 0H5' : 'M-4 -4L4 4 M-4 4L4 -4', '#69686c', 1.7)
    s.ctx.restore()
  }
}
const hotels = 'Top 10 Hotels in Rome'
const hotel = 'Hotel de Russie'
export function pinnedRows(s: Stage, selected: boolean) {
  row(s, hotel, 303, { selected, indent: 14.5 })
  row(s, hotels, 341.5, { indent: 14.5 })
  newRow(s, 380)
}

export function pins(s: Stage, f: number, x: number, y: number) {
  // The target opens two different gaps. The first is between Today
  // rows. Passing the divider closes it, then opens the folder gap.
  const folderGap = progress(f, 165, 179)
  const todayGap = f <= 151 ? progress(f, 137, 151) : Math.max(0, (162 - f) / 11) ** 1.85
  const secondGap = progress(f, 377, 390)
  const slide = progress(f, 409, 424)
  const today = 319.5 + 38.5 * (folderGap + secondGap)
  if (f >= 205 && f < 229) s.box(0, 245.5, 214, 38.5, 0, '#7351bc88')
  else if (f >= 229 && f < 295) s.box(8, 247.5, 198, 34, 10, '#100d220e')
  if (f >= 230)
    s.layer(progress(f, 229, 232), () => {
      row(s, hotels, 303 + 38.5 * secondGap, { selected: f < 349, indent: 14.5 })
    })
  if (f >= 409) row(s, hotel, 303, { selected: true, indent: 14.5, action: 'reset' })
  const closing = progress(f, 409, 422)
  if (closing < 1)
    s.layer(1 - closing, () => {
      newRow(s, today, f >= 229 ? 'arrow' : f >= 105 ? 'clear' : 'line')
    })
  if (closing) s.layer(closing, () => newRow(s, 380))
  if (f < 363)
    row(s, hotel, 358 + 38.5 * (folderGap + todayGap), {
      selected: f >= 349,
      action: f >= 313 ? 'close' : undefined,
    })
  if (f < 138) row(s, hotels, 396, { selected: true })
  // The previously occupied slot fades away behind its replacement.
  if (f >= 229 && f < 235)
    s.layer(0.68 * (1 - progress(f, 229, 235)), () => row(s, hotels, 396, { selected: true }))
  if (f >= 410 && f < 418)
    s.layer(0.57 * (1 - progress(f, 409, 418)), () => row(s, hotel, 396, { selected: true }))
  if (f >= 138 && f < 227) {
    row(s, hotels, y - 13, { floating: true, indent: x - 144 })
  } else if (f >= 363 && f < 424) {
    const lift = progress(f, 383, 399)
    s.layer(1 - slide, () =>
      row(s, hotel, y - 5.5 + 4 * lift, {
        floating: true,
        indent: x - 147 + 6 * slide,
        action: 'close',
      }),
    )
  }
}

export function spaceFooter(s: Stage, f: number) {
  if (f >= 371) {
    // The creation menu grows from its arrow, leaving the dock anchored.
    const open = progress(f, 369, 375)
    s.ctx.save()
    s.ctx.translate(182, 553)
    s.ctx.scale(0.94 + 0.06 * open, 0.94 + 0.06 * open)
    s.ctx.translate(-182, -553)
    s.shadow(8, 2, () => s.box(10, 275, 197, 272, 11, '#fdfdfd'), 0.26)
    s.path('M175 546L182 552L189 546Z', '', 0, '#fdfdfd')
    for (const y of [365, 493]) s.box(21, y, 174, 0.75, 0, '#d9d4e5')
    const entries = [
      ['New Space', 'M-6 4L-8-7L3-9L4-5 M-3-5H7V8H-3Z M-1 1.5H5M2 -1.5V4.5', ''],
      ['New Folder', 'M-8 6V-6H-3L-1-4H8V6Z M-7-1H8', ''],
      ['New Easel', 'M-8 1L0 -7Q7-10 2-4L-2 2Q-5 7 0 5L6 1Q10-1 7 4Q5 9 9 6', '⌃⇧E'],
      ['New Note', 'M-6-8H1L7-2V8H-6Z M1-7V-2H6 M-3 1H3 M-3 4H3', '⌃N'],
      ['New Boost', 'M0-9L2-5L7-7L5-2L9 0L5 2L7 7L2 5L0 9L-2 5L-7 7L-5 2L-9 0L-5-2L-7-7L-2-5Z', ''],
      ['New Tab', 'M-7-6H7V6H-7Z M-3 0H3 M0-3V3', '⌘T'],
    ]
    entries.forEach(([name, path, shortcut], i) => {
      const y = [302, 340, 392, 430, 468, 521][i]
      if ((i === 5 && f < 441) || (i === 0 && f >= 441)) s.box(18, y - 18.5, 181, 37, 6, '#e2daf2')
      s.ctx.save()
      s.ctx.translate(36, y)
      s.path(path, '#171519', 1.65)
      s.ctx.restore()
      s.text(name, 57, y + 0.6, 12, 620, '#111016')
      s.text(shortcut, 188, y + 0.5, 12, 600, '#b3a5cf', 'right')
    })
    s.ctx.restore()
  } else if ((f >= 95 && f < 131) || (f >= 252 && f < 281)) {
    const work = f < 140
    const x = work ? 78 : 35,
      width = work ? 91 : 111
    const key = x + width - 47
    const color = work ? accent : workAccent
    s.shadow(12, 2, () => s.box(x, 531, width, 27, 13.5, work ? '#f1edf8' : '#faf2ee'), 0.25)
    s.text(work ? 'Work' : 'Personal', x + 10, 545, 11, 620, '#26212a')
    for (const dx of [0, 21]) s.box(key + dx, 536, 17, 17, 3, color + '18', color + '88')
    s.path('M' + (key + 5) + ' 545l3.5 -3.5l3.5 3.5', color, 1.3)
    s.text(work ? '2' : '1', key + 29.5, 545, 10, 700, color, 'center')
  }
}
