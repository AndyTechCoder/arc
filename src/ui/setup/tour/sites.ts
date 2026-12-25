import type { Stage } from './stage'
import { noteCaret } from './timeline'

const serif = '"Times New Roman", Georgia, serif'
const ink = '#301614'

// The examples never instantiate a page. Even a first run without a
// network or a signed-in profile gets the complete demonstration.
export function article(s: Stage, detail: boolean) {
  if (!detail) {
    s.box(0, 0, 736, 582, 0, '#f3efe3')
    s.image('room', 45, 0, 646, 328)
    s.text('Pixabay', 45, 347, 13, 400, ink, 'left', serif)
    s.text('READERS’  CHOICE  AWARDS', 368, 414, 10, 570, '#62372b', 'center')
    s.text('Top 10 Hotels in Rome: Readers’ Choice', 368, 456, 42, 500, ink, 'center', serif, 625)
    s.text('Awards 2022', 368, 500, 42, 500, ink, 'center', serif)
    s.text(
      'A guide to readers’ favorite stays in the Eternal City.',
      368,
      568,
      20,
      'italic',
      ink,
      'center',
      serif,
    )
    return
  }
  s.box(0, 0, 736, 582, 0, '#fff')
  s.box(0, 0, 736, 52, 0, '#f6f6f4')
  s.text('EUROPE   ›   ITALY   ›   ROME', 45, 27, 10, 560, '#0f0f0f')
  s.text('REVIEW:', 45, 111, 10, 600, '#ae7e2a')
  s.text('Hotel de Russie, A Rocco Forte Hotel', 45, 146, 41, 500, '#000', 'left', serif, 572)
  s.text(
    'Everything a beautiful hotel should be, and filled with the most glamorous guests',
    45,
    213,
    20,
    'italic',
    '#111',
    'left',
    serif,
    568,
  )
  s.text('imaginable.', 45, 239, 20, 'italic', '#111', 'left', serif)
  s.path(
    'M48 276H54V279Q51 284 48 279ZM48 277H46Q46 280 49 280M54 277H56Q56 280 53 280M51 281V284M49 284H53 M198 276L202 277L206 276V283L202 284L198 283Z M202 277V284',
    'black',
    1,
  )
  s.text('GOLD LIST 2020, 2018', 60, 280, 10, 560, '#111')
  s.text('READERS’ CHOICE AWARDS  2017, 2018, 2019, 2020, 2021, 2022', 216, 280, 10, 560, '#111')
  s.text('f', 67, 353, 28, 850, '#000', 'center')
  s.path(
    'M117 347Q122 352 127 352Q127 343 135 346L138 345L136 348L139 347L137 350Q136 364 116 360L122 357Q116 355 117 347Z',
    '',
    0,
    'black',
  )
  s.path('M175 345H200V361H175ZM176 346L187.5 356L199 346', 'black', 2.5)
  s.path('M242 354C233 339 262 338 254 353Q252 359 246 355M244 363L247 349', '#000', 2.7)
  s.box(283, 332, 42, 42, 21, '#fff', '#b58535')
  s.box(285, 334, 38, 38, 19, '#dcdcdc')
  s.path('M298 345H310V361L304 357L298 361Z', '#262626', 1)
  s.image('country', 0, 443, 736, 212)
}

export function note(s: Stage, f: number) {
  s.box(0, 0, 736, 582, 0, '#fafafa')
  const light = s.ctx.createRadialGradient(263, 190, 88, 263, 190, 179)
  light.addColorStop(0, '#fff')
  light.addColorStop(1, '#ffffff00')
  s.ctx.fillStyle = light
  s.ctx.fillRect(84, 11, 358, 358)
  s.text(
    'This Week',
    94,
    94,
    31.5,
    800,
    '#230f8a',
    'left',
    'ui-rounded, "SF Pro Rounded", Inter, sans-serif',
    160,
  )
  s.path('M71 125H78 M74.5 121.5V128.5', '#cccad2', 1.8)
  s.text('Your best ideas here...', 98, 147, 16, 410, '#939393')
  if (noteCaret(f)) s.box(98, 130, 1.8, 28, 0.9, '#230f8a')
  s.path('M707 552H705V564H718V552H716 M711.5 557V547 M708 550L711.5 547L715 550', '#9d4030', 1.5)
}
