import type { Canvas } from './pictures'

const pageWidth = 610
function banner(s: Canvas) {
  s.within(
    24,
    -63,
    552,
    198,
    () => {
      s.box(0, 0, 552, 198, 0, '#190e12')
      const kitchen = s.photos.kitchen
      if (kitchen.naturalWidth) s.ctx.drawImage(kitchen, 15, 214, 414, 302, 0, 0, 218, 198)
      s.text('Escape Collection', 237, 73, 26, 500, '#fff', 'left', 'serif')
      ;[
        'Discover our latest work with the makers from',
        'a small collective inspired by warm textures, bringing',
        'a sense of tranquility and adventure to even modest',
        'surroundings.',
      ].forEach((line, i) => s.text(line, 237, 99 + i * 11, 8.4, 460, '#ded7d9'))
    },
    6,
  )
}

function product(s: Canvas, index: number) {
  const x = 76 + 156 * index
  s.within(
    x,
    196,
    135,
    142,
    () => {
      s.box(0, 0, 135, 142, 0, '#fafafa')
      const c = s.ctx
      const photo = s.photos.bowls
      if (index === 0 && photo.naturalWidth) {
        c.save()
        c.filter = 'grayscale(.95) brightness(1.07)'
        c.drawImage(photo, 94, 0, 273, 295, 0, 34, 135, 145)
        c.restore()
        const shadow = c.createLinearGradient(0, 34, 0, 142)
        shadow.addColorStop(0.1, '#fff5')
        shadow.addColorStop(0.63, '#1b100e2f')
        shadow.addColorStop(1, '#110b10aa')
        c.fillStyle = shadow
        c.fillRect(0, 34, 135, 108)
      } else if (index === 1) s.image('plates', 0, 0, 135, 142)
      else s.image('bowls', 0, 0, 135, 142)
    },
    6,
  )
  s.text(
    ['Modern Classic Ceramic', 'Two-Tone Stoneware', 'Speckled Clay Organic'][index],
    x,
    354,
    11,
    475,
    '#191417',
    'left',
    'serif',
  )
  s.text(index === 1 ? '' : 'Dinnerware', x, 367, 11, 475, '#191417', 'left', 'serif')
  s.text(
    ['$336', '$405', '$120'][index],
    x + (index === 1 ? 108 : 61),
    index === 1 ? 354 : 367,
    11,
    475,
    '#957868',
    'left',
    'serif',
  )
  s.box(x, 392, 135, 84, 6, ['#d6dbd7', '#ede9e4', '#cecac6'][index])
}

export function shop(s: Canvas) {
  banner(s)
  s.text('Filter', 77, 175, 7.4, 670, '#191518')
  s.path('M102 174h13M102 177h13M109 172v3M105 176v3', '#151318', 0.7)
  s.text('336 Items', 134, 175, 7.4, 470, '#191518')
  for (let i = 0; i < 3; i++) product(s, i)
}

export function conference(s: Canvas) {
  const c = s.ctx
  s.box(0, 0, pageWidth, 451, 0, '#3529ce')
  c.save()
  c.translate(42, 64)
  c.rotate(-0.094)
  s.text('ONETWO3', 0, 0, 25, 935, '#fffbef')
  c.letterSpacing = '1px'
  s.text('CONFERENCE', 139, 0.5, 7, 815, '#fffbef', 'left', 'Inter', 45)
  c.restore()
  s.text('LOS ANGELES, CA', 45, 90, 25, 928, '#fffcef', 'left', 'Inter', 220)
  s.text('07.25.23', 43, 116, 25, 920, '#fffcef')
  s.text('Unleashing the Future', 160, 161, 12, 600, '#ea7853', 'center', 'serif')
  s.text('of Architecture.', 160, 174, 12, 600, '#ea7853', 'center', 'serif')
  c.save()
  c.letterSpacing = '.6px'
  ;[
    'Join us in LA for a',
    'groundbreaking conference that',
    'explores the latest trends,',
    'technologies, and ideas shaping',
    'the world of architecture.',
  ].forEach((line, i) => s.text(line, 161, 202 + i * 16, 8, 525, '#e7e6f7', 'center', 'monospace'))
  c.restore()
  s.within(54, 292, 248, 167, () => {
    c.rotate(0.22)
    for (let i = 0; i < 11; i++) {
      s.box(-50, i * 28, 304, 0.65, 0, '#25178559')
      s.box(i * 25, -80, 0.7, 279, 0, '#25178555')
    }
    s.path('M45 26H136V79H52V161H194V80H240', '#24198262', 2)
  })
  s.within(304, 0, pageWidth - 304, 451, () => {
    s.box(0, 0, 310, 451, 0, '#4257c7')
    s.image('concrete', 0, 245, 310, 227)
    s.box(0, 244, 310, 227, 0, '#304dddac')
    s.path('M0 0H310V251Q155 169 0 251Z', '', 0, '#fffcfe')
    for (let i = 0; i < 22; i++) {
      s.path('M' + i * 15 + ' 0Q' + i * 12 + ' 173 300 ' + i * 13, '#6064b5', 0.65)
      s.path('M' + (310 - i * 15) + ' 0Q' + (310 - i * 12) + ' 175 0 ' + i * 13, '#6064b5', 0.65)
    }
    s.text('BUY TICKETS  ⟶', 181, 36, 13, 780, '#de2240')
  })
}

export function cards(s: Canvas, top: string, bottom: string, ink: string) {
  const c = s.ctx
  const gradient = c.createLinearGradient(0, 0, 0, 451)
  gradient.addColorStop(0, top)
  gradient.addColorStop(1, bottom)
  c.fillStyle = gradient
  c.fillRect(0, 0, 300, 451)
  const links = [
    [
      'Take Root: nine homes with gorgeous',
      'gardens for sale | Journal | The Modern',
      'House',
      'From an apartment with an easy-care',
      'courtyard to a house with glorious rolling grounds',
      'themodernhouse.com',
    ],
    [
      'Flamingo Estate',
      '',
      '',
      'Pleasure from the garden. We fight for',
      'elegance and imagination, with green thumbs.',
      'flamingoestate.com',
    ],
    [
      'This Floating Home in the Santa Barbara',
      'Harbor Was Entirely Rebuilt by a Father',
      'and Son',
      'It’s a heartfelt labor of love',
      '',
      'architecturaldigest.com',
    ],
  ]
  for (let i = 0; i < 3; i++) {
    const y = 89 + i * 94
    const text = links[i]
    s.shadow(5, 2, () => s.box(30, y, 244, 80, 5, '#fff'), 0.045)
    s.within(
      30,
      y,
      244,
      80,
      () => {
        s.within(0, 0, 81, 80, () => {
          if (i === 0) s.image('house', 0, 0, 81, 80)
          if (i === 1) {
            c.letterSpacing = '-2px'
            s.text('LAMINGO', -31, 26, 35, 400, '#30332c', 'left', 'serif')
            s.text('ESTATE', -21, 57, 35, 400, '#30332c', 'left', 'serif')
          }
          if (i === 2) s.image('concrete', 0, 0, 81, 80)
        })
        const start = i === 1 ? 24 : 15
        for (let j = 0; j < 3; j++)
          s.text(text[j], 87, start + j * 11, 7.6, 530, '#161415', 'left', undefined, 148)
        const ty = i === 1 ? 36 : 48
        s.text(text[3], 87, ty, 6.6, 415, '#333')
        s.text(text[4], 87, ty + 10, 6.6, 425, '#333')
        s.text(text[5], 87, text[4] ? ty + 21 : ty + 11, 6.5, 465, '#8e8e8e')
      },
      5,
    )
  }
  s.shadow(7, 2, () => s.box(7.5, 414, 180, 29, 7, '#ffffffdd'), 0.08)
  s.box(10, 416, 24, 24, 5, ink)
  s.path('M18 422L25 428H22L24 433 22 434 20 429 18 431Z', '', 0, '#fff')
  s.box(43, 424, 11, 9, 1.2, 'transparent', '#783849')
  s.path('M43 432L47 428 49 430 51 429 54 432', '#783849')
  s.text('Aa', 66, 429, 11, 520, '#783849')
  s.box(93, 423, 11, 11, 5.5, 'transparent', '#783849')
  s.box(118, 423, 10, 10, 0.7, 'transparent', '#783849')
  s.path('M142 433l9-9h-4m4 0v4M165 426l7 7-4-9 7 5', '#783849', 1.2)
}
