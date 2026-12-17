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
  box(x: number, y: number, w: number, h: number, r: number, color: string, stroke?: string) {
    const c = this.ctx
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fillStyle = color
    c.fill()
    if (stroke) {
      c.lineWidth = 1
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
    weight = 500,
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
  pointer({ x, y }: Point, scale: number) {
    const c = this.ctx
    c.save()
    c.translate(x, y)
    c.scale(scale, scale)
    this.shadow(
      4,
      2,
      () => this.path('M0 0V30L7.4 23L13.6 36.2L19.6 33.3L13.4 20.5H24Z', 'white', 2.4, '#080809'),
      0.55,
    )
    c.restore()
  }
}
