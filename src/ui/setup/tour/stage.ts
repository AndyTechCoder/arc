import room from './room.jpg'
import country from './country.jpg'
import dessert from './dessert.jpg'

export const pictures = { room, country, dessert }
export type Photos = Record<keyof typeof pictures, HTMLImageElement>
type Point = { x: number; y: number }
const ink = '#171327'

export class Stage<P extends Record<string, HTMLImageElement> = Photos> {
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly photos: P,
  ) {}
  box(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: string,
    stroke?: string,
    strokeWidth = 1,
  ) {
    const c = this.ctx
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fillStyle = color
    c.fill()
    if (stroke) {
      c.lineWidth = strokeWidth
      c.strokeStyle = stroke
      c.stroke()
    }
  }
  within(x: number, y: number, w: number, h: number, draw: () => void, r = 0) {
    const c = this.ctx
    c.save()
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.clip()
    c.translate(x, y)
    draw()
    c.restore()
  }
  layer(alpha: number, draw: () => void) {
    if (alpha <= 0) return
    this.ctx.save()
    this.ctx.globalAlpha *= Math.min(1, alpha)
    draw()
    this.ctx.restore()
  }
  shadow(radius: number, y: number, draw: () => void, alpha = 0.2) {
    const c = this.ctx
    c.save()
    c.shadowOffsetY = y * c.getTransform().d
    c.shadowBlur = radius * c.getTransform().d
    c.shadowColor = 'rgba(0,0,0,' + alpha + ')'
    draw()
    c.restore()
  }
  path(d: string, stroke: string, width = 1.5, fill?: string) {
    const c = this.ctx
    const path = new Path2D(d)
    if (fill) {
      c.fillStyle = fill
      c.fill(path)
    }
    if (width) {
      c.lineJoin = c.lineCap = 'round'
      c.strokeStyle = stroke
      c.lineWidth = width
      c.stroke(path)
    }
  }
  text(
    value: string,
    x: number,
    y: number,
    size = 13,
    weight: number | 'italic' = 500,
    color = ink,
    align: CanvasTextAlign = 'left',
    font = 'Inter, -apple-system, sans-serif',
    width?: number,
  ) {
    const c = this.ctx
    c.font = weight + ' ' + size + 'px ' + font
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillStyle = color
    if (width) c.fillText(value, x, y, width)
    else c.fillText(value, x, y)
  }
  image(key: keyof P, x: number, y: number, w: number, h: number) {
    const image = this.photos[key]
    if (!image.naturalWidth) return
    const s = Math.max(w / image.naturalWidth, h / image.naturalHeight)
    const dw = w / s,
      dh = h / s
    this.ctx.drawImage(
      image,
      (image.naturalWidth - dw) / 2,
      (image.naturalHeight - dh) / 2,
      dw,
      dh,
      x,
      y,
      w,
      h,
    )
  }
  pointer({ x, y }: Point, scale: number, opacity: number) {
    if (!opacity) return
    const c = this.ctx
    c.save()
    c.globalAlpha *= opacity
    c.translate(x, y)
    c.scale(scale, scale)
    // A mitered white rim extends past the tip. Keep the black
    // triangle aligned to the point of contact as the cursor contracts.
    this.shadow(
      2.5,
      2.5,
      () => this.path('M-2.2 -5.3 V31 L4.9 24.2 L10.5 36.6 L18.6 33 L13 21 H23.8 Z', '', 0, 'white'),
      0.49,
    )
    this.path('M0 0 V25.7 L5.65 20.4 L11.6 33.3 L15.6 31.5 L9.5 18.7 H18.4 Z', '', 0, 'black')
    c.restore()
  }
}
