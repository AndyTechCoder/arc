import { gallery } from './gallery'
import { chrome } from './sidebar'
import { cards, conference, shop } from './pages'
import type { Canvas } from './pictures'
import { deskPosition, paletteStep, ramp, sidebarPosition } from './timeline'

const palettes = [
  ['f7959a', 'e78597', 'bb6296', 'f7e7e8', 'eedde6'],
  ['f8e993', 'fbe381', 'fdcc5c', 'f7f3e7', 'f8efdd'],
  ['a4f698', 'a3f68a', 'b2eb67', 'ebf6e8', 'eaf4e0'],
  ['92e2f6', '7edceb', '51d9cc', 'e7f4f6', 'dcf0f1'],
  ['c392f7', 'b38df3', '8683e3', 'efe6f6', 'e5e3f3'],
]

function mix(a: string, b: string, t: number) {
  return (
    'rgb(' +
    [0, 2, 4]
      .map((i) =>
        Math.round((1 - t) * parseInt(a.slice(i, i + 2), 16) + t * parseInt(b.slice(i, i + 2), 16)),
      )
      .join(',') +
    ')'
  )
}

function wash(s: Canvas, colors: string[]) {
  const c = s.ctx
  const g = c.createLinearGradient(46, 0, 88, 456)
  colors.forEach((color, i) => g.addColorStop(i / 2, color))
  c.fillStyle = g
  c.fillRect(0, 0, 774, 464)
}
function photos(s: Canvas, f: number) {
  const pos = sidebarPosition(f)
  s.box(0, 0, 774, 464, 0, '#ededed')
  chrome(s, 'photos', pos)
  gallery(s, pos)
}
function desk(s: Canvas, f: number) {
  const transition = ramp(f, 229, 239) - ramp(f, 265, 279)
  const swiping = deskPosition(f)
  wash(
    s,
    ['efb939', 'f0785c', 'f26069'].map((v) => mix(v, 'c5c6fd', transition)),
  )
  chrome(s, 'home', 1, swiping)
  s.shadow(3, 1, () => s.box(156.5, 6.4, 610, 451, 3, '#fff'))
  s.within(
    156.5,
    6.4,
    610,
    451,
    () => {
      const opacity = ramp(f, 230, 235) ** 0.64 - ramp(f, 269, 275) ** 0.82
      if (opacity < 1) shop(s)
      if (opacity > 0) {
        s.ctx.globalAlpha = opacity
        conference(s)
      }
    },
    3,
  )
}
function easel(s: Canvas, f: number) {
  const n = paletteStep(f)
  const k = Math.floor(n)
  const colors = palettes[k].map((v, i) => mix(v, palettes[(k + 1) % palettes.length][i], n - k))
  wash(s, colors.slice(0, 3))
  chrome(s, 'life')
  s.shadow(3, 1, () => s.box(155, 6.4, 302, 451, 3, '#fff'))
  s.within(155, 6.4, 302, 451, () => cards(s, colors[3], colors[4], colors[1]), 3)
  s.box(464, 6.4, 302, 451, 3, '#fefbeb')
  s.text('mf', 489, 48, 20, 540, '#6d65bc', 'left', 'monospace')
  s.text('zine', 489, 64, 20, 540, '#6d65bc', 'left', 'monospace')
  s.text('v.013', 489, 102, 20, 535, '#6d65bc', 'left', 'monospace')
  for (let i = 0; i < 3; i++) s.box(489 + i * 28, 129 + i * 25, 208, 168, 3, '#fffffe72', '#7967d6')
  s.shadow(8, 2, () => s.box(597, 190, 234, 305, 7, '#efeff2ef'))
  palettes.forEach((p, i) => s.box(613 + i * 25, 415, 16, 16, 9, '#' + p[1]))
}

// A few dissolves include the entire browser. Draw the incoming image on
// a second surface only at these cuts, so its opaque layers blend as one.
export function draw(s: Canvas, other: Canvas, f: number, scale: number) {
  const mixFrom = (a: number, b: number) => ramp(f, a, b)
  const previous = f < 178 ? photos : f < 352 ? desk : easel
  const next = f < 178 ? desk : f < 352 ? easel : photos
  const t = f < 178 ? mixFrom(162, 178) : f < 352 ? mixFrom(337, 352) : mixFrom(511, 536)
  const paint = (stage: Canvas, fn: typeof photos) => {
    stage.ctx.save()
    stage.ctx.scale(scale, stage.ctx.canvas.height / 464)
    fn(stage, f)
    stage.ctx.restore()
  }
  if (t === 1) paint(s, next)
  else {
    paint(s, previous)
    if (t > 0) {
      paint(other, next)
      s.ctx.globalAlpha = t
      s.ctx.drawImage(other.ctx.canvas, 0, 0)
      s.ctx.globalAlpha = 1
    }
  }
}
