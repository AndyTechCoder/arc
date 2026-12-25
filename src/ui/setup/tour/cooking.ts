import type { Stage } from './stage'

const ink = '#222'
const serif = '"Times New Roman", Georgia, serif'
const sans = 'Arial, sans-serif'

// The recipe goes edge to edge once its viewport is narrower than
// the desktop column, while the article heading retains its inset.
export function recipe(s: Stage, w: number) {
  const full = w > 650
  const pad = full ? 28 : 19
  const margin = full ? pad : 0
  const img = w - margin * 2
  s.box(0, 0, w, 582, 0, 'white')
  s.box(0, 41, w, 1, 0, '#d7d7d7')
  s.ctx.save()
  s.ctx.translate(full ? 18 : 11, 0)
  s.path('M0 13H17 M0 19H17 M0 25H17 M32 18a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M41 22l4 4', ink, 2)
  s.ctx.restore()
  s.text('T', w / 2 - 62, 21, 23, 900, '#000', 'left', serif)
  s.box(w / 2 - 42, 11, 0.75, 18, 0, '#999')
  s.text('Cooking', w / 2 - 37, 21, 25, 900, '#000', 'left', 'Georgia, Inter, serif', 99)
  s.ctx.save()
  s.ctx.translate(w - (full ? 58 : 51), 0)
  s.path(
    'M0 13H11V28L5.5 24L0 28ZM29 16a4 4 0 1 1 8 0a4 4 0 1 1-8 0M26 26Q33 18 40 26V28H26Z',
    '',
    0,
    ink,
  )
  s.ctx.restore()
  const top = full ? 168 : 159
  s.text('Blackberry Slump', pad, top - 76, 36, 410, ink, 'left', serif, 244)
  s.text('By', pad, top - 32, 14, 750, ink)
  s.text('Jessie Sheehan', pad + 21, top - 32, 14, 740, ink, 'left', undefined, 105)
  s.box(pad + 21, top - 26, 105, 1.3, 0, ink)
  s.image('dessert', margin, top, img, (img * 2) / 3)
  const foot = top + (img * 2) / 3
  const caption =
    w < 459
      ? ['Close-Up Photo of Stacked Brownies, by Ella Olsson for', 'Pexels.']
      : ['Close-Up Photo of Stacked Brownies, by Ella Olsson for Pexels.']
  caption.forEach((line, i) =>
    s.text(line, w - 5, foot + 13 + i * 16, 11, 410, '#666', 'right', sans, img - 10),
  )
  const y = foot + 55 + 16 * (caption.length - 1)
  s.text('Time', pad, y, 14, 750, ink)
  s.text('45 minutes', pad + 61, y, 14, 450, ink)
  s.text('Rating', pad, y + 31, 14, 750, ink)
  s.text('4  ★ ★ ★ ★', pad + 61, y + 31, 15, 450, ink)
  s.text('★', pad + 154, y + 31, 15, 450, '#ccc')
  s.text('(192)', pad + 177, y + 31, 14, 450, ink)
  s.text('Notes', pad, y + 62, 14, 750, ink)
  s.text('Read 33 community notes ↴', pad + 61, y + 62, 14, 450, ink)
  s.box(pad + 61, y + 68, 173, 1, 0, ink)
  s.box(pad, y + 92, w - 2 * pad, 1, 0, '#ccc')
}

const dark = '#444'
const red = '#b4322a'
const hairline = '#e9e9e9'

function calculatorHeader(s: Stage, w: number) {
  const narrow = w < 239
  const desktop = w > 650
  const h = narrow ? 61 : 49
  s.box(0, 0, w, h, 0, dark)
  s.box(0, h, w, 2, 0, '#0002')
  s.ctx.save()
  s.ctx.translate(14, narrow ? 20 : 13)
  if (narrow) s.ctx.scale(0.86, 0.86)
  s.path('M0 0H19V23H0ZM0 6H19M0 14H19M9.5 6V23', '#ea4a31', 2.3)
  s.ctx.restore()
  if (narrow) {
    s.text('INCH', 38, 22, 14.5, 550, 'white')
    s.text('CALCULATOR', 38, 40, 14.5, 550, 'white')
  } else s.text('INCH CALCULATOR', 42, 26, 17.5, 500, 'white', 'left', undefined, 157)
  if (desktop) {
    const labels = [
      ['CONSTRUCTION', 320],
      ['CONVERSION', 406],
      ['ELECTRICAL', 486],
      ['MATH', 564],
    ] as const
    for (const [label, x] of labels) {
      s.text(label, x, 19, 8.5, 550, 'white')
      s.text('CALCULATORS', x, 31, 8.5, 550, 'white')
    }
    s.text('MORE', 644, 25, 9, 550, 'white')
    s.path('M674 23l3 3 3-3', 'white', 1.8)
    s.path('M701 23a6 6 0 1 0 12 0a6 6 0 1 0-12 0 M711 27l5 5', 'white', 2.8)
  } else {
    for (let i = 0; i < 3; i++) s.box(w - (narrow ? 40 : 47), 15 + i * 7.5, 24, 2.6, 1.3, 'white')
  }
}

// The embedded page rewraps its copy as the split divider crosses it.
// Keep the two paragraphs independent so the form follows the text.
function wrap(s: Stage, copy: string, width: number, x: number, y: number) {
  s.ctx.font = '13.5px Inter, sans-serif'
  let line = ''
  for (const word of copy.split(' ')) {
    const next = line ? line + ' ' + word : word
    if (line && s.ctx.measureText(next).width > width) {
      s.text(line, x, y, 13.5, 420, dark)
      y += 20
      line = word
    } else line = next
  }
  s.text(line, x, y, 13.5, 420, dark)
  return y + 28
}

export function calculator(s: Stage, w: number) {
  const narrow = w < 239
  const desktop = w > 650
  const x = desktop ? 15 : narrow ? 7 : 9
  const width = w - 2 * x
  const gap = narrow ? 0 : 15
  const edge = x + gap
  s.box(0, 0, w, 582, 0, '#fff')
  calculatorHeader(s, w)
  const links = narrow ? 80 : 68
  const crumb = narrow ? x : x + 49
  if (!narrow) {
    s.text('home', x + 2, links, 11, 400, red)
    s.box(x + 2, links + 5, 28, 0.7, 0, red)
    s.text('›', x + 38, links, 14, 560, dark)
  }
  s.text('cooking & baking calculators', crumb, links, narrow ? 10 : 11, 400, red)
  s.box(crumb, links + 5, narrow ? 136 : 147, 0.7, 0, red)
  const heading = desktop
    ? ['Recipe Scale Conversion Calculator – Recipe Multiplier']
    : w >= 336
      ? ['Recipe Scale Conversion', 'Calculator – Recipe Multiplier']
      : w >= 271
        ? ['Recipe Scale Conversion', 'Calculator – Recipe', 'Multiplier']
        : ['Recipe Scale', 'Conversion', 'Calculator – Recipe', 'Multiplier']
  const step = w < 336 ? 26 : 32
  const first = narrow ? 118 : 106
  heading.forEach((line, i) =>
    s.text(line, x, first + i * step, w < 336 ? 20 : 25, 590, dark, 'left', undefined, width),
  )
  const paragraph = first + step * heading.length + 1
  const next = wrap(
    s,
    'If you find the process of scaling a recipe up or down confusing or tedious like we do, try this recipe scaling calculator!',
    width,
    x,
    paragraph,
  )
  const top =
    wrap(
      s,
      'Enter your ingredients, and the calculator will increase or decrease them automatically.',
      width,
      x,
      next,
    ) - 7
  if (!narrow) s.shadow(16, 5, () => s.box(x, top, width, 421, 3, '#fff', hairline), 0.06)
  const tabs = top + (narrow ? 13 : 39)
  const field = w - 2 * edge
  const stacked = field < 251
  const label = tabs + 39 + (stacked ? 33 : 0)
  s.text('Convert by Scale', edge + (narrow ? 6 : 11), tabs, 11.3, 600, red)
  s.box(edge, tabs + 15, narrow ? 103 : 113, 2, 0, '#cd3422')
  s.text('Convert by Portions', edge + (stacked ? 6 : 128), tabs + (stacked ? 33 : 0), 11.3, 600, dark)
  s.box(edge, label - 22, field, 1, 0, hairline)
  s.text('Recipe Ingredients:', edge, label, 13.5, 560, dark)
  s.box(edge, label + 12, field, 167, 2, 'white', hairline)
  s.text(
    'Enter or paste ingredients here',
    edge + 4,
    label + 26,
    13.5,
    410,
    '#737373',
    'left',
    undefined,
    field - 8,
  )
  s.text(desktop ? 'Conversion Factor:' : 'Conversion', edge, label + 207, 13.5, 560, dark)
  if (!desktop) s.text('Factor:', edge, label + 227, 13.5, 560, dark)
  const value = edge + (desktop ? 167 : 105)
  s.box(value, label + 193, 163, 30, 1, '#fff', hairline)
  s.text('Double (2x)', value + 5, label + 208, 13.5, 440, dark)
  s.text('▾', value + 149, label + 206, 12, 440, '#777')
  s.box(edge, label + 238, 100, 26, 2, dark)
  s.text('CALCULATE', edge + 50, label + 252, 14.5, 550, 'white', 'center')
  s.box(edge, label + 272, field, 54, 4, '#f8f8f8')
}
