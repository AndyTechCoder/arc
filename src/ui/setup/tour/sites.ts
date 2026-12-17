import type { Stage } from './stage'
const serif = 'Georgia, "Times New Roman", serif'
const ink = '#201c1a'
const gray = '#66615c'

// The browser in the examples has no web contents. Even a first run
// without a network or a signed-in profile gets the entire demonstration.
export function article(s: Stage, detail: boolean) {
  if (!detail) {
    s.box(0, 0, 736, 582, 0, '#f4efe4')
    s.image('room', 44, 0, 648, 328)
    s.text('Italy · Travel', 44, 344, 12, 400, gray)
    s.text('R E A D E R S ’   C H O I C E   A W A R D S', 368, 414, 10, 600, ink, 'center')
    s.text('Top 10 Hotels in Rome: Readers’ Choice', 368, 457, 41, 400, ink, 'center', serif, 670)
    s.text('Awards 2022', 368, 503, 41, 400, ink, 'center', serif)
    s.text('A guide to the best hotels in the Eternal City.', 368, 569, 20, 400, gray, 'center', serif)
    return
  }
  s.box(0, 0, 736, 582, 0, '#fff')
  s.text('E U R O P E    /    I T A L Y    /    R O M E', 44, 29, 10, 650, ink)
  s.text('R E V I E W', 44, 115, 10, 700, '#ad9c69')
  s.text('Hotel de Russie, A Rocco Forte Hotel', 44, 151, 39, 400, ink, 'left', serif, 665)
  s.text(
    'Everything a beautiful hotel should be, and filled with the most glamorous guests',
    44,
    215,
    18,
    400,
    gray,
    'left',
    serif,
    621,
  )
  s.text('imaginable.', 44, 240, 18, 400, gray, 'left', serif)
  s.text(
    '★  GOLD LIST 2020, 2018      ☆  READERS’ CHOICE AWARDS 2021, 2019, 2018, 2017',
    44,
    276,
    10,
    650,
    ink,
  )
  s.text('f       ♥      ✉      P', 63, 348, 24, 700, ink, 'left', serif)
  s.box(277, 324, 44, 44, 22, '#eeece8')
  s.path('M293 337H305V353L299 349L293 353Z', gray)
  s.image('country', 0, 437, 736, 212)
}
export function note(s: Stage, f: number) {
  s.box(0, 0, 736, 582, 0, '#fffeff')
  s.text('This Week', 96, 94, 31, 780, '#221061')
  s.text('Your best ideas, here…', 98, 149, 17, 420, '#c1bfc5')
  if (Math.floor(f / 31) % 2 === 0) s.box(96, 136, 2, 25, 0, '#4d2d83')
  s.path('M707 556H703V573H719V556H715 M711 564V548 M706 553L711 548L716 553', '#9d6454', 1.7)
}
export function recipe(s: Stage, w: number) {
  const small = w < 460
  const pad = small ? 10 : 28
  const img = w - pad * 2
  s.box(0, 0, w, 582, 0, 'white')
  s.path('M15 15H32 M15 21H32 M15 27H32 M48 20a6 6 0 1 0 12 0a6 6 0 1 0-12 0M58 24l6 6', ink, 2.5)
  s.text('Cooking', w / 2, 23, 24, 850, ink, 'center')
  s.text('Blackberry Slump', pad, 94, 34, 410, ink, 'left', serif, img)
  s.text('By Jessie Sheehan', pad, 141, 15, 690, ink)
  s.image('dessert', pad, 172, img, img * 0.71)
  const foot = 186 + img * 0.71
  s.text('Blackberries, berries and plenty of cream', pad, foot, 10, 450, gray)
  s.text('Time      45 minutes', pad + 8, foot + 48, 14, 630, ink)
  s.text('Rating    ★ ★ ★ ★ ★   (199)', pad + 8, foot + 80, 14, 630, ink)
  s.text('Notes     Read 32 community notes', pad + 8, foot + 112, 14, 630, ink)
}
export function calculator(s: Stage, w: number) {
  const dark = '#393735'
  s.box(0, 0, w, 582, 0, '#fff')
  s.box(0, 0, w, 50, 0, dark)
  for (let i = 0; i < 5; i++) s.box(13, 11 + i * 6, i === 0 || i === 4 ? 17 : 10, 3, 0, '#ed6870')
  s.text('INCH CALCULATOR', 38, 27, 16, 470, '#fff')
  s.box(w - 52, 0, 52, 50, 0, '#463d5c')
  for (let i = 0; i < 3; i++) s.box(w - 35, 18 + i * 7, 20, 2, 0, '#fff')
  s.text(
    'HOME   /   KITCHEN   /   COOKING CALCULATORS',
    14,
    69,
    9,
    600,
    '#af4d55',
    'left',
    undefined,
    w - 25,
  )
  const words =
    w > 500
      ? ['Recipe Scale Conversion Calculator – Recipe Multiplier']
      : w > 275
        ? ['Recipe Scale Conversion', 'Calculator – Recipe Multiplier']
        : ['Recipe Scale', 'Conversion', 'Calculator –', 'Recipe Multiplier']
  words.forEach((row, i) => s.text(row, 14, 104 + i * 27, 23, 560, dark, 'left', undefined, w - 27))
  const y = 114 + words.length * 27
  const rows =
    w >= 500
      ? ['Find the scale conversion factor of a recipe and adjust the serving size.']
      : ['Find the scale conversion factor', 'of a recipe and adjust the', 'serving size.']
  rows.forEach((row, i) => s.text(row, 14, y + i * 19, 14, 400, gray, 'left', undefined, w - 26))
  const top = y + rows.length * 19 + 28
  s.text('Convert by Scale', 25, top, 13, 615, '#af4d55')
  if (w > 285) s.text('Convert by Portion', 162, top, 13, 565, dark)
  s.box(16, top + 16, 126, 3, 1, '#c85c65')
  s.text('Recipe Ingredients', 20, top + 47, 14, 630, dark)
  s.text('Enter recipe ingredients here', 20, top + 75, 13, 400, '#969494', 'left', undefined, w - 36)
  s.text('Conversion Factor', 20, top + 258, 14, 600, dark)
  s.box(20, top + 286, 102, 27, 0, dark)
  s.text('CALCULATE', 71, top + 301, 14, 650, 'white', 'center')
}

export function playlist(s: Stage, loaded: boolean) {
  s.box(0, 0, 736, 582, 0, '#fff')
  s.box(45, 13, 24, 16, 4, '#fc1115')
  s.path('M54 16L62 21L54 26Z', '', 0, '#fff')
  s.text('Premium', 72, 22, 17, 830)
  s.box(222, 8, 308, 27, 14, '#fff', '#dfdfdf')
  s.text('Search', 240, 22, 12, 410, '#999')
  s.box(0, 50, 736, 271, 0, '#221773')
  if (loaded) {
    s.box(26, 71, 295, 158, 9, '#393be7')
    s.box(195, 85, 118, 129, 5, '#ebe5ef')
    s.box(204, 93, 31, 109, 4, '#d0c1ef')
    for (let i = 0; i < 5; i++) s.box(242, 98 + i * 15, 59 - i * 4, 9, 3, '#ffffff')
    s.text('A Quick Tour', 46, 127, 22, 830, 'white')
    s.text('of Arc Basics', 46, 153, 22, 830, 'white')
    s.text('The Browser Company', 365, 164, 13, 640, '#fefeff')
    s.text('We’re just getting started.', 365, 201, 13, 520, '#eeebff')
  }
  s.text('Arc Browser | Getting Started', 365, 113, 24, 740, '#fff', 'left', undefined, 345)
  s.box(29, 264, 325, 34, 17, 'white')
  s.text('▶  Play all', 192, 281, 14, 650, '#131127', 'center')
  s.box(369, 264, 325, 34, 17, '#ffffff21')
  s.text('Shuffle', 531, 281, 14, 640, 'white', 'center')
  ;['A Quick Tour of Arc Basics', 'Setting up Spaces & Profiles', 'Welcome to Arc for iPhone'].forEach(
    (name, i) => {
      const y = 345 + i * 98
      s.text(String(i + 1), 18, y + 37)
      if (loaded) {
        s.box(44, y, 148, 85, 6, ['#4143de', '#ffe3a7', '#bce5e1'][i])
        s.box(115, y + 9, 65, 67, 4, '#fff8')
        s.box(120, y + 13, 18, 55, 2, '#6b5ad65a')
        s.text('Arc', 58, y + 30, 17, 900, i ? '#121212' : '#fff')
      }
      s.text('Arc Browser | ' + name, 210, y + 13, 15, 670)
      s.text('The Browser Company', 210, y + 40, 11, 450, '#767676')
    },
  )
}
