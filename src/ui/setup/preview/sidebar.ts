import type { Canvas } from './pictures'

const spaces = {
  photos: {
    address: 'photogallery.camera',
    title: 'Mood Boarding',
    color: '#4335c8',
    pins: ['Art', 'Places', 'Inspo'],
    tabs: ['Photo Gallery'],
    favorites: ['pinterest', 'chat', 'music', 'sound'],
  },
  home: {
    address: 'mmmhome.io',
    title: 'Home',
    color: '#883d2c',
    pins: ['Read Later', 'Shopping', 'Trip Planning!', '   Itinerary', '   Travel Docs'],
    tabs: ['MMMHome', 'New York Magazine', 'Aisle One'],
    favorites: ['mail', 'video', 'paper', 'spotify'],
  },
  work: {
    address: 'onetwothreeconf.co',
    title: 'Work',
    color: '#4b4673',
    pins: [
      'Year End Planning',
      'Brainstorms',
      '   Research 7.25',
      '   Q2 Planning',
      'Workflows',
      'onetwothree',
    ],
    tabs: [],
    favorites: ['mail', 'notion', 'calendar', 'slack'],
  },
  life: {
    address: 'mfzine.com',
    title: '◷  Life',
    color: '#8b3450',
    pins: ['Ward…     │   mf zine', 'Inspo', '   Bauhaus'],
    tabs: ['Met Museum'],
    favorites: ['mail', 'magazine', 'calendar', 'spotify'],
  },
} as const

export type Space = keyof typeof spaces
const tint = '#15111c99'

function favicon(s: Canvas, id: string, x: number, y: number) {
  const c = s.ctx
  c.save()
  c.translate(x, y)
  const disk = (color: string) => s.box(-5.3, -5.3, 10.6, 10.6, 5.3, color)
  switch (id) {
    case 'mail':
      s.box(-5, -3, 10, 7, 1, '#eee')
      s.path('M-4.5 3V-3.2L0 .2L4.5-3.2V3', '#ad373f', 1.7)
      break
    case 'video':
      s.box(-6, -4.1, 12, 8.2, 2, '#eb1e26')
      s.path('M-1.6-2L2 0L-1.6 2Z', '', 0, 'white')
      break
    case 'calendar':
      s.box(-5, -4.5, 10, 9, 1, '#4388e3')
      s.box(-4, -3, 7, 6, 0, '#d4edff')
      s.text('31', -0.6, 0.2, 5, 700, '#346fd5', 'center')
      s.box(3, 1, 2, 3, 0, '#e7c74d')
      break
    case 'slack':
      ;['#37c7ee', '#2ab781', '#ffc449', '#e93966'].forEach((color) => {
        s.box(-0.5, -4, 2, 4, 1, color)
        s.box(-0.5, -6, 2, 2, 1, color)
        c.rotate(Math.PI / 2)
      })
      break
    case 'pinterest':
      disk('#b91932')
      s.path('M-1.8 5L-.2-2M-.6 1C1 4 5-2 1-3S-4-.4-3 .9', '#fff', 1.1)
      break
    case 'spotify':
    case 'chat':
      disk('#6ed776')
      s.path(
        id === 'chat'
          ? 'M-2-2Q-2 2 2 2M-4-1a4 4 0 1 1 2 4l-2 1Z'
          : 'M-3-1Q0-3 3-1M-2.4 .5Q0-1 2.4 .5M-2 2Q0 1 2 2',
        '#fff8',
        0.85,
      )
      break
    case 'sound':
      disk('#f3532a')
      s.box(-3.5, -0.5, 7, 3, 1.5, 'white')
      s.box(-1.5, -2.5, 4, 4, 2, 'white')
      break
    case 'music':
      s.path('M1 1a1.6 1.6 0 1 1-1-1M1 1V-4Q1-2 3-2', '#171717', 1.7)
      break
    case 'paper':
    case 'magazine':
    case 'notion':
      if (id !== 'magazine') s.box(-5, -5, 10, 10, 2, '#fffe')
      s.text(id === 'notion' ? 'N' : '𝕿', 0, 0.2, 10, 700, 'black', 'center', 'serif')
      break
    case 'Photo Gallery':
      s.box(-6, -5, 12, 10, 1, '#28253e')
      s.path('M-6-3l12 1', '#489d64', 2)
      s.path('M-6 4L6 3', '#5756cc', 2)
      break
    case 'Itinerary':
      disk('#fefeff')
      s.box(-3, -3, 6, 6, 3, '#4751c6')
      break
    case 'onetwothree':
      s.box(-5.4, -5.4, 10.8, 10.8, 3, '#3929cd')
      s.text('123', 0, 0, 5, 700, '#aaa8f9', 'center')
      break
    default:
      s.box(
        -5,
        -5,
        10,
        10,
        1.6,
        id === 'MMMHome' ? '#727272' : id === 'New York Magazine' ? '#251b28' : '#fff',
      )
      s.text(
        id[0],
        0,
        0,
        7,
        700,
        id === 'MMMHome' || id === 'New York Magazine' ? 'white' : '#bb4c62',
        'center',
      )
  }
  c.restore()
}

function tab(s: Canvas, id: string, y: number, selected: boolean, color: string, folder: boolean) {
  const x = id.startsWith(' ') ? 30 : 20
  id = id.trim()
  if (selected) s.shadow(1, 1, () => s.box(7, y - 13.5, 140, 27, 6, '#ffffffe8'), 0.06)
  if (folder) {
    s.ctx.save()
    s.ctx.translate(x, y)
    s.path('M-5.3 4.5V-4.5H-1L1-3H5.3V4.5ZM-5-1.4H5', color, 1, '#fff')
    s.ctx.restore()
  } else favicon(s, id, x, y)
  s.text(id, x + 13, y + 0.5, 9.5, folder ? 675 : 526, '#100e12', 'left', undefined, 138 - x - 13)
}

function collection(s: Canvas, name: Space, offset: number) {
  const space = spaces[name]
  s.ctx.save()
  s.ctx.translate(offset, 0)
  s.box(7.5, 38, 139, 23, 5, '#1100330b')
  s.text(space.address, 15.7, 49.7, 9, 540, '#141219b0', 'left', undefined, 89)
  s.box(130, 45, 9, 9.8, 2, 'transparent', tint)
  s.path(
    'M132 48h5M132 51h5M135 47v2M134 50v2M114 50l-1-1a2 2 0 0 1 1-2l2-2a2.4 2.4 0 0 1 3 4l-1 1M117 50l-3 3a2.4 2.4 0 0 1-3-4l1-1M113 51l4-4',
    tint,
    0.9,
  )
  space.favorites.forEach((id, i) => {
    s.box(8 + 36.5 * i, 72.5, 30, 30, 6, '#08001a09')
    favicon(s, id, 23 + 36.5 * i, 88)
  })
  s.text(space.title, 15, 118, 8.4, 525, tint)
  space.pins.forEach((id, i) => {
    const active = (name === 'work' && i === 5) || (name === 'life' && !i)
    const folder = !active && !id.includes('Itinerary') && !id.includes('Q2')
    tab(s, id, 140 + 30.5 * i, active, space.color, folder)
  })
  const divider = 131 + 30.5 * space.pins.length
  s.box(9, divider, 138, 0.75, 0, '#00000014')
  s.path('M16 ' + (divider + 22) + 'h9m-4.5-4.5v9', tint, 1.3)
  s.text('New Tab', 33.5, divider + 22, 9.5, 475, tint)
  space.tabs.forEach((title, i) =>
    tab(s, title, divider + 52 + 30.5 * i, !i && name !== 'life', space.color, false),
  )
  s.ctx.restore()
}

export function chrome(s: Canvas, name: Space, position = 1, swipe = 0) {
  if (position <= 0) return
  s.ctx.save()
  s.ctx.translate(149.5 * (position - 1), 0)
  ;['#f4605c', '#fcbe50', '#5ec855'].forEach((color, i) => s.box(11 + 13.5 * i, 18, 8.5, 8.5, 5, color))
  s.box(54, 18, 11.5, 8.7, 0.85, 'transparent', tint)
  s.path('M58 18v8M92 18l-4 4 4 4M88 22H98M140 19a4 4 0 1 0 2 4M137 17l3 2-3 2', tint, 1)
  s.path('M116 18l4 4-4 4M110 22h10', '#0002', 1)
  s.within(0, 32, 156, 390, () => {
    s.ctx.translate(0, -32)
    if (swipe < 1) collection(s, name, -156 * swipe)
    if (swipe > 0) collection(s, 'work', 156 * (1 - swipe))
  })
  s.box(14, 443, 8, 8, 2, tint)
  s.path('M13 443h10M18 440v2M15 441v1M21 441v1M133 446h8M137 442v8', tint, 1.1)
  s.path('M17 446h2', 'white', 1)
  const count = name === 'life' ? 3 : name === 'home' ? 2 : 0
  for (let i = 0; i < count; i++)
    s.box(
      64 + i * 22 - (count - 2) * 11,
      443.5,
      5,
      5,
      3,
      i === Math.round(swipe) + (count === 3 ? 2 : 0) ? '#0006' : '#0002',
    )
  s.ctx.restore()
}
