import { useEffect, useState } from 'react'
import type { CardImage } from '../../shared/linkMetadata'
import { previewSymbol, type HoverAnswer } from '../../shared/hoverCard'

const paths: Record<string, string> = {
  '🏆': 'M4 2H12V5Q12 10 8 10T4 5ZM4 4H1.5Q1.5 8 5 8M12 4H14.5Q14.5 8 11 8M8 10V14M5 14H11',
  '📹': 'M2 4H10V12H2ZM10 7L14 4V12L10 9',
  '✏️': 'M2 14L3 10.6 12 1.6 14.4 4 5.4 13ZM10 4L12 6',
  '✈️': 'M1.5 7L14.5 1.5 10 14.5 7 9ZM7 9L14.5 1.5',
  '🏷️': 'M1.5 1.5H8L15 8.5 8.5 15 1.5 8ZM4.5 4.5H5V5H4.5Z',
  '📅': 'M2 3.5H14V14H2ZM2 6.5H14M5 1.5V4.5M11 1.5V4.5',
  '⏱️': 'M14 8A6 6 0 1 1 2 8A6 6 0 1 1 14 8M8 4V8L11 10',
  '📍': 'M8 15Q3 10 3 6A5 5 0 0 1 13 6Q13 10 8 15M10 6A2 2 0 1 1 6 6A2 2 0 1 1 10 6',
  '💡': 'M6 11Q3 8 3.5 6A4.5 4.5 0 1 1 12.5 6Q12.5 8 10 11ZM6.5 13H9.5M7.5 15H8.5',
  '📖': 'M1 3Q5 2 8 4Q11 2 15 3V13Q11 12 8 14Q5 12 1 13ZM8 4V14',
  '👤': 'M11 5A3 3 0 1 0 5 5A3 3 0 1 0 11 5M2.5 14C2.5 8 13.5 8 13.5 14Z',
  '📊': 'M2 14V9H4V14ZM7 14V5H9V14ZM12 14V2H14V14Z',
  '⭐': 'M8 1L10.2 5.5 15 6 11.5 9.5 12.5 14.5 8 12 3.5 14.5 4.5 9.5 1 6 5.8 5.5Z',
  '💬': 'M2 3H14V11H7L3 14V11H2Z',
  '🔗': 'M7 5L9 3C13 -1 17 4 13 8L11 10M5 6L3 8C-1 12 4 17 8 13L10 11M5.5 10.5L10.5 5.5',
  '📄': 'M3 1.5H10L13 4.5V14.5H3ZM9.5 2V5H13M6 8H10M6 11H10',
  ℹ️: 'M14 8A6 6 0 1 1 2 8A6 6 0 1 1 14 8M8 7V11M8 4.6V4.9',
}
const shape = (icon: string) => paths[previewSymbol(icon)]
export function FactIcon({ icon }: { icon: string }) {
  return (
    <svg
      aria-hidden
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeLinecap="round"
      strokeWidth="1.35"
    >
      <path d={shape(icon)} />
    </svg>
  )
}
const blob = (item: CardImage) => new Blob([new Uint8Array(item.data)], { type: item.type })

export function Banner({ image }: { image: CardImage }) {
  const [url, show] = useState<string>()
  useEffect(() => {
    const src = URL.createObjectURL(blob(image))
    const decoder = new Image()
    decoder.src = src
    let disposed = false
    void decoder
      .decode()
      .then(() => {
        if (!disposed) show(src)
      })
      .catch(() => {})
    return () => {
      disposed = true
      URL.revokeObjectURL(src)
    }
  }, [image])
  return url ? <img alt="" draggable={false} src={url} /> : null
}

function rows(c: CanvasRenderingContext2D, text: string, width: number, firstOffset = 0) {
  const lines: string[] = []
  let line = ''
  const full = () => width - (lines.length ? 0 : firstOffset)
  for (const word of text.split(/\s+/u)) {
    const proposed = line ? line + ' ' + word : word
    if (line && c.measureText(proposed).width > full()) {
      lines.push(line)
      line = ''
    }
    if (c.measureText(word).width > full()) {
      for (const char of word) {
        if (c.measureText(line + char).width > full()) {
          lines.push(line)
          line = ''
        }
        line += char
      }
    } else line += (line ? ' ' : '') + word
  }
  if (line) lines.push(line)
  return lines
}
const decode = async (item?: CardImage) => item && createImageBitmap(blob(item)).catch(() => undefined)

// The shared card is a separate, light 3× composition. It can paint all
// the text even when the on-screen card in a narrow split has to scroll.
export async function previewImage(answer: Extract<HoverAnswer, { kind: 'answer' }>, url: string) {
  const [banner, icon] = await Promise.all([decode(answer.image), decode(answer.favicon)])
  const host = new URL(url).host.replace(/^www\./, '')
  const canvas = document.createElement('canvas')
  const c = canvas.getContext('2d')!
  const family = getComputedStyle(document.body).fontFamily
  const bold = 'bold 13px ' + family,
    normal = '13px ' + family
  const h = banner ? Math.min(440, Math.round((300 * banner.height) / banner.width)) : 0
  c.font = bold
  const heading = rows(c, answer.title, 270)
  const facts = answer.details.map((detail) => {
    c.font = bold
    const offset = c.measureText(detail.label + ' ').width
    c.font = normal
    return { detail, offset, lines: rows(c, detail.info, 246, offset) }
  })
  const baseline = h + 29
  const divide = Math.ceil(
    baseline + heading.length * 18.5 + facts.reduce((v, row) => v + row.lines.length * 18.5 + 6, 0) + 5,
  )
  const height = divide + 50
  canvas.width = 304 * 3
  canvas.height = height * 3
  c.scale(3, 3)
  c.fillStyle = 'white'
  c.fillRect(0, 0, 304, height)
  if (banner) {
    c.save()
    c.beginPath()
    c.roundRect(2, 2, 300, h, 8)
    c.clip()
    c.drawImage(banner, 2, 2, 300, h)
    c.restore()
    banner.close()
  }
  c.fillStyle = '#191b1f'
  c.font = bold
  let y = baseline
  for (const line of heading) {
    c.fillText(line, 17, y)
    y += 18.5
  }
  for (const { detail, offset, lines } of facts) {
    y += 6
    c.save()
    c.translate(17, y - 12)
    c.strokeStyle = '#bbbbbc'
    c.lineWidth = 1.35
    c.lineJoin = c.lineCap = 'round'
    c.stroke(new Path2D(shape(detail.icon)))
    c.restore()
    c.font = bold
    c.fillText(detail.label, 41, y)
    c.font = normal
    lines.forEach((line, index) => {
      c.fillText(line, 41 + (index ? 0 : offset), y)
      y += 18.5
    })
  }
  c.fillStyle = '#f6f6ff'
  c.fillRect(0, divide, 304, 50)
  c.strokeStyle = '#cfd0fb'
  c.lineWidth = 1
  c.beginPath()
  c.setLineDash([4, 6])
  c.moveTo(3, divide)
  c.lineTo(304, divide)
  c.stroke()
  if (icon) {
    c.drawImage(icon, 17, divide + 17, 16, 16)
    icon.close()
  }
  c.fillStyle = '#9a9ab3'
  c.font = '12px ' + family
  c.fillText(host, icon ? 40 : 17, divide + 29, 150)
  c.textAlign = 'right'
  c.font = 'bold 12px ' + family
  c.fillText('Arc Rebuilt', 287, divide + 29)
  return canvas.toDataURL()
}
