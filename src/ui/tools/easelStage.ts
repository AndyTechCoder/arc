import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Easel, EaselObject } from '../../shared/types'
import {
  elements,
  shifted,
  textMetrics,
  type Point,
  type Guide,
  type EaselSpacing,
} from '../../shared/easel'
import { draw, loadImage, sources } from './easelDrawing'

export interface StageView {
  width: number
  height: number
  offset: Point
  scale: number
}

export function useStage(
  canvas: RefObject<HTMLCanvasElement | null>,
  view: StageView,
  doc: Easel,
  dark: boolean,
  preview: EaselObject | undefined,
  editing: string | undefined,
  guides: Guide[],
  live: ReadonlyMap<string, HTMLImageElement>,
  cut?: EaselSpacing,
) {
  const images = useRef(new Map<string, HTMLImageElement>())
  const pending = useRef(new Set<string>())
  const [version, refresh] = useState(0)
  const refreshFrame = () => refresh((c) => c + 1)
  const { scale, width, height, offset } = view
  useEffect(() => {
    document.fonts.addEventListener('loadingdone', refreshFrame)
    window.addEventListener('resize', refreshFrame)
    return () => {
      document.fonts.removeEventListener('loadingdone', refreshFrame)
      window.removeEventListener('resize', refreshFrame)
    }
  }, [])
  useEffect(() => {
    const list = new Set(sources(doc))
    for (const ref of images.current.keys()) if (!list.has(ref)) images.current.delete(ref)
    for (const ref of list) {
      if (pending.current.has(ref) || images.current.has(ref)) continue
      pending.current.add(ref)
      void loadImage(ref)
        .then((img) => {
          images.current.set(ref, img)
          refreshFrame()
        })
        .catch(() => {})
        .finally(() => pending.current.delete(ref))
    }
  }, [doc.objects])
  useLayoutEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const ratio = window.devicePixelRatio
    if (el.width !== Math.round(width * ratio) || el.height !== Math.round(height * ratio)) {
      el.width = Math.round(width * ratio)
      el.height = Math.round(height * ratio)
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, el.width, el.height)
    ctx.scale(ratio, ratio)
    ctx.translate(offset.x, offset.y)
    ctx.scale(scale, scale)
    const items = elements(doc)
    if (preview) {
      const index = items.findIndex((o) => o.id === preview.id)
      if (index === -1) items.push(preview)
      else items[index] = preview
    }
    const outlined: EaselObject[] = []
    for (const original of items) {
      const item = cut?.delta ? shifted(original, cut) : original
      if (item.y * scale + offset.y > height + 40 || (item.y + item.height) * scale + offset.y < -40)
        continue
      if (cut?.ids.has(item.id)) outlined.push(item)
      if (item.kind === 'text') {
        const font = textMetrics(item)
        if (!document.fonts.check(font.css)) void document.fonts.load(font.css).catch(() => {})
      }
      draw(ctx, item, {
        dark,
        palette: doc.palette,
        images: images.current,
        live: live.get(item.id),
        editing: editing === item.id,
      })
    }
    if (outlined.length) {
      ctx.save()
      ctx.lineWidth = 3 / scale
      ctx.strokeStyle = '#6cbad9'
      ctx.lineJoin = 'round'
      for (const box of outlined) ctx.strokeRect(box.x, box.y, box.width, box.height)
      ctx.restore()
    }
    ctx.lineWidth = 1 / scale
    ctx.strokeStyle = '#ff4977'
    for (const { axis, coord, start, end } of guides) {
      ctx.beginPath()
      if (axis === 'x') {
        ctx.moveTo(coord, start - 14 / scale)
        ctx.lineTo(coord, end + 14 / scale)
      } else {
        ctx.moveTo(start - 14 / scale, coord)
        ctx.lineTo(end + 14 / scale, coord)
      }
      ctx.stroke()
    }
  }, [
    canvas,
    doc,
    preview,
    editing,
    dark,
    scale,
    width,
    height,
    offset.x,
    offset.y,
    version,
    guides,
    live,
    cut,
  ])
}
