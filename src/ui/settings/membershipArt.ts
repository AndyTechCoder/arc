import { drawCutout } from './cardPatterns'
import type { CardDesign } from '../../shared/cardDesign'
import { membership } from '../../shared/membership'

export const editions = [
  ['Sunset', '#5149f6', '#f4385c', '#ffb945', '#f8a6fc', '#083eef'],
  ['Lagoon', '#00b692', '#0067dc', '#98f9cb', '#fffd86', '#1455bf'],
  ['Orchid', '#873bea', '#fc68dc', '#ffe7b0', '#9b9afa', '#1a48dd'],
  ['Citrus', '#ff9741', '#f93231', '#e8ff93', '#ffe25a', '#ff6052'],
  ['Daybreak', '#61bffa', '#5346f7', '#fd89bc', '#e5fbfa', '#2f5ac9'],
  ['Jade', '#648714', '#006459', '#fff966', '#b4f065', '#008963'],
  ['Watermelon', '#f33592', '#ed3626', '#ffad42', '#ffc3e9', '#ee4655'],
  ['Dusk', '#381c73', '#171435', '#3d6ffb', '#fb8ae2', '#4133c7'],
]
const cream = '#fbf8ed'
const ink = '#1c1923'
const sans = '"Inter Tight", -apple-system, sans-serif'
const mono = 'ui-monospace, Menlo, "Liberation Mono", monospace'
type Ink = CanvasRenderingContext2D

// In card coordinates. The sheen uses the same die cut as the printed artwork.
export const artShape = 'M0 0H240V131C203 134 202 194 146 180C103 169 91 213 48 181C28 166 31 138 0 146Z'

function landscape(c: Ink, art: number) {
  c.save()
  c.clip(new Path2D(artShape))
  const [, base, left, top, right, foot] = editions[art] ?? editions[0]
  c.fillStyle = base
  c.fillRect(0, 0, 240, 210)
  function glow(x: number, y: number, radius: number, color: string) {
    const gradient = c.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, color)
    gradient.addColorStop(0.38, color + 'da')
    gradient.addColorStop(1, color + '00')
    c.fillStyle = gradient
    c.fillRect(0, 0, 240, 210)
  }
  glow(30, 62, 155, left)
  glow(138, 0, 122, top)
  glow(235, 60, 125, right)
  glow(131, 189, 108, foot)
  // Fine curving lines, with the pitch increasing towards the lower edge.
  c.lineWidth = 0.43
  c.strokeStyle = '#fff9e952'
  for (let i = 0; i < 40; i++) {
    const offset = i * (1.6 + i * 0.04)
    c.beginPath()
    c.moveTo(-10, 76 + offset)
    c.bezierCurveTo(73, 1 + offset, 73, 179 - offset / 3, 176, 80 + offset)
    c.quadraticCurveTo(205, 35 + offset, 250, 80 - offset / 2)
    c.stroke()
  }
  c.restore()
}

function milestone(
  c: Ink,
  x: number,
  y: number,
  angle: number,
  color: string,
  value: string,
  unit: string,
) {
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.strokeStyle = c.fillStyle = color
  for (const radius of [23, 20.6]) {
    c.lineWidth = radius === 23 ? 1.15 : 0.5
    c.beginPath()
    c.arc(0, 0, radius, 0, 2 * Math.PI)
    c.stroke()
  }
  c.textAlign = 'center'
  c.letterSpacing = '-0.65px'
  c.font = 'italic 700 19px Georgia, serif'
  c.fillText(value, 0, 3.5, 32)
  c.font = '800 6.6px ' + sans
  c.letterSpacing = '0.65px'
  c.fillText(unit, 0, 12, 31)
  c.restore()
}

function badge(c: Ink, x: number, y: number, size: number, color: string) {
  c.save()
  c.translate(x, y)
  c.scale(size / 40, size / 40)
  c.lineCap = 'round'
  c.strokeStyle = color
  c.lineWidth = 7.5
  c.stroke(new Path2D('M7 33L17.5 8Q20 2 22.5 8L33 33M5 17Q20 35 35 17'))
  c.restore()
}

export function renderCard(
  canvas: HTMLCanvasElement,
  day: string | undefined,
  name: string,
  nickname: string,
  art: number,
  design?: CardDesign,
) {
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) return
  const { season, joined, months, years } = membership(day)
  c.reset()
  c.scale(canvas.width / 240, canvas.height / 360)
  c.beginPath()
  c.roundRect(0, 0, 240, 360, 16)
  c.clip()
  c.fillStyle = cream
  c.fillRect(0, 0, 240, 360)
  if (design) {
    c.save()
    c.translate(16, 16)
    drawCutout(c, design)
    c.restore()
    badge(c, 23, 22, 25, design.shape === 'Squiggle' || design.shape === 'Curve' ? cream : ink)
  } else {
    landscape(c, art)
    badge(c, 18, 16, 27, cream)
  }
  c.fillStyle = design && (design.shape === 'Arch' || design.shape === 'Squiggle') ? ink : cream
  c.font = 'bold 9px ' + mono
  c.letterSpacing = '0.55px'
  c.textAlign = 'right'
  c.fillText(season, design ? 212 : 221, design ? 34 : 32)
  c.textAlign = 'left'
  c.fillStyle = ink
  c.font = '640 24px ' + sans
  c.letterSpacing = '-0.8px'
  // Fit lengthy display names on two lines without clipping an emoji.
  const words = name.split(' ')
  let tail = ''
  while (words.length > 1 && c.measureText(words.join(' ')).width > 200)
    tail = (words.pop() + ' ' + tail).trim()
  if (tail) c.font = '640 20px ' + sans
  c.fillText(words.join(' '), 19, design ? (tail ? 227 : 233) : tail ? 215 : 223, 202)
  if (tail) c.fillText(tail, 19, design ? 246 : 236, 202)
  c.font = 'italic 15px Georgia, "Times New Roman", serif'
  c.letterSpacing = '-0.25px'
  c.fillText(nickname, 19, design ? (tail ? 262 : 252) : tail ? 254 : 243, 202)

  if (years) {
    const n = Math.min(5, years)
    for (let i = 0; i < n; i++) {
      c.globalAlpha = 1 - (n - 1 - i) * 0.165
      const year = years - n + i + 1
      milestone(
        c,
        44 + i * 41,
        (design ? 291 : 285) + (i % 2 ? 3 : 0),
        i % 2 ? 0.23 : -0.25,
        ['#155bef', '#ed4b2f', '#099777', '#b844a6'][(year - 1) % 4],
        String(year),
        year === 1 ? 'YEAR' : 'YEARS',
      )
    }
    c.globalAlpha = 1
  } else {
    milestone(
      c,
      44,
      design ? 291 : 285,
      -0.25,
      '#165bf3',
      months ? String(months) : '✦',
      !months ? 'NEW' : months === 1 ? 'MONTH' : 'MONTHS',
    )
  }
  c.strokeStyle = '#29232158'
  c.lineWidth = 0.6
  c.stroke(new Path2D('M19 319H221'))
  c.font = '750 8.5px ' + sans
  c.letterSpacing = '0.6px'
  c.fillText('ARC REBUILT', 19, 340)
  c.textAlign = 'right'
  c.font = '500 9.25px ' + mono
  c.letterSpacing = '-0.25px'
  c.fillText('Joined ' + joined, 221, 340, 131)

  // The same fine-grained paper is present in PNG, clipboard and screen.
  const paper = c.getImageData(0, 0, canvas.width, canvas.height)
  const pixels = paper.data
  let seed = 1961
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const tone = ((seed >>> 24) - 128) * (pixels[i + 1] < 226 ? 0.092 : 0.022)
    for (let channel = i; channel < i + 3; channel++) pixels[channel] += tone
  }
  c.putImageData(paper, 0, 0)
}

// A separate, printable card. Keep the secret out of the public member
// artwork, which also supports sharing and drag to other applications.
export function renderRecoveryCard(canvas: HTMLCanvasElement, phrase: string, art: number) {
  const c = canvas.getContext('2d')!
  c.reset()
  c.scale(canvas.width / 360, canvas.height / 204)
  c.fillStyle = cream
  c.fillRect(0, 0, 360, 204)
  c.save()
  c.scale(1.5, 0.4)
  landscape(c, art)
  c.restore()
  badge(c, 18, 15, 27, cream)
  c.fillStyle = cream
  c.textAlign = 'right'
  c.font = 'bold 10px ' + mono
  c.letterSpacing = '.5px'
  c.fillText('ARC REBUILT', 340, 32)
  c.fillStyle = ink
  c.textAlign = 'left'
  c.font = '640 19px ' + sans
  c.letterSpacing = '-.65px'
  c.fillText('Recovery Phrase', 20, 100)
  c.letterSpacing = '.35px'
  c.font = 'bold 15.5px ' + mono
  const blocks = phrase.split('-')
  for (let i = 0; i < 2; i++) c.fillText(blocks.slice(i * 4, i * 4 + 4).join('-'), 20, 126 + i * 22, 320)
  c.strokeStyle = '#29232156'
  c.lineWidth = 0.6
  c.stroke(new Path2D('M20 164H340'))
  c.font = '650 10px ' + sans
  c.letterSpacing = '.2px'
  c.fillText('SYNC SIDEBAR', 20, 186)
  c.textAlign = 'right'
  c.font = 'italic 12px Georgia, "Times New Roman", serif'
  c.fillText('Keep this card private', 340, 186)
}
