import type { Page } from '../../shared/types'
import { permitsQuote, quoteURL } from '../../shared/quotes'
import { displayURL } from '../../shared/urls'
import { get, notifyError, pageById, request, toast } from '../store'

function imageCard(page: Page, text: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 630
  const c = canvas.getContext('2d')!
  const gradient = c.createLinearGradient(0, 0, 1200, 630)
  gradient.addColorStop(0, '#c5d6ff')
  gradient.addColorStop(0.6, '#e1d7ff')
  gradient.addColorStop(1, '#fbd2d4')
  c.fillStyle = gradient
  c.fillRect(0, 0, 1200, 630)
  c.fillStyle = '#fff'
  c.beginPath()
  c.roundRect(50, 50, 1100, 530, 38)
  c.fill()
  c.fillStyle = '#3331ac'
  c.font = 'bold 120px Georgia, serif'
  c.fillText('“', 112, 196)
  c.fillStyle = '#191824'
  const quote = text.replace(/\s+/g, ' ').slice(0, 650)
  function layout(size: number) {
    c.font = '550 ' + size + 'px system-ui, sans-serif'
    const result: string[] = []
    let line = ''
    for (const raw of quote.split(/(\s+)/)) {
      if (line && c.measureText(line + raw).width > 950) {
        result.push(line.trim())
        line = ''
      }
      for (const letter of raw) {
        if (c.measureText(line + letter).width > 950) {
          result.push(line)
          line = ''
        }
        line += letter
      }
    }
    if (line.trim()) result.push(line.trim())
    return result
  }
  let size = 52
  let lines = layout(size)
  while (size > 30 && lines.length * size * 1.24 > 274) {
    size -= 2
    lines = layout(size)
  }
  const limit = Math.floor(274 / (size * 1.24))
  if (lines.length > limit || text.length > 650) {
    lines = lines.slice(0, limit)
    lines[lines.length - 1] = lines.at(-1)!.slice(0, -2) + '…'
  }
  const start = 308 - (lines.length - 1) * size * 0.62
  c.textBaseline = 'middle'
  lines.forEach((line, i) => c.fillText(line, 120, start + i * size * 1.24, 958))
  c.fillStyle = '#747180'
  c.font = '500 26px system-ui, sans-serif'
  c.fillText(displayURL(page.url), 120, 503, 960)
  return canvas.toDataURL()
}

export async function shareQuote(page: Page, selection?: string) {
  try {
    const id = get().awake[page.id]?.guestId
    if (!id || !permitsQuote(page.url)) return toast('Shared Quotes are unavailable on this page.')
    const text = selection ?? (await request('guest', { id, op: 'selection' }))
    if (typeof text !== 'string' || !text.trim())
      return toast('Highlight text on the page to share a quote.')
    const state = get()
    if (state.awake[page.id]?.guestId !== id || pageById(state, page.id)?.url !== page.url) return
    if (!quoteURL(page.url, text)) return toast('Try selecting a shorter passage.')
    const url = await request('copyQuote', {
      address: page.url,
      title: page.title,
      text,
      image: imageCard(page, text),
    })
    toast('Copied Quote', undefined, undefined, url)
  } catch (error) {
    notifyError(error)
  }
}
