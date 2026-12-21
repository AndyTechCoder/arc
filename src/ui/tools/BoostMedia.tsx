import { useLayoutEffect, useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import { Eraser, PenLine, ZoomIn, ZoomOut } from 'lucide-react'
import {
  maxPoints,
  maxStrokes,
  signWidth,
  signHeight,
  previewWidth,
  previewHeight,
  packPreview,
  unpackPreview,
  type Signature,
  type BoostCard,
} from '../../shared/boostShare'
import { tintColor } from '../../shared/boost'
import { clamp } from '../../shared/colors'

const point = (n: number) => (n % signWidth) + ' ' + Math.floor(n / signWidth)

function linePath(points: number[]) {
  let path = 'M' + point(points[0])
  if (points.length === 1) return path + 'l0.01 0'
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1]
    const x = ((a % signWidth) + (b % signWidth)) / 2
    const y = (Math.floor(a / signWidth) + Math.floor(b / signWidth)) / 2
    path += ' Q' + point(a) + ' ' + x + ' ' + y
  }
  return path + ' L' + point(points.at(-1)!)
}

export function SignaturePad({ value, change }: { value: Signature; change?: (s: Signature) => void }) {
  const drawing = useRef<number | undefined>(undefined)
  const length = value.reduce((n, line) => n + line.length, 0)
  const full = length >= maxPoints || value.length >= maxStrokes
  const add = (e: PointerEvent<SVGSVGElement>, start = false) => {
    if (!change || e.pointerId !== drawing.current || length >= maxPoints) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.round(clamp((e.clientX - rect.left) / rect.width) * (signWidth - 1))
    const y = Math.round(clamp((e.clientY - rect.top) / rect.height) * (signHeight - 1))
    const p = y * signWidth + x
    if (start) change([...value, [p]])
    else {
      const tail = value.at(-1)
      if (!tail || tail.at(-1) === p) return
      change([...value.slice(0, -1), [...tail, p]])
    }
  }
  return (
    <div className={'boost-signature' + (change ? ' writable' : '')}>
      {change && !value.length && (
        <span>
          <PenLine size={13} /> Sign your Boost
        </span>
      )}
      <svg
        viewBox={'0 0 ' + signWidth + ' ' + signHeight}
        preserveAspectRatio="none"
        aria-label={change ? 'Draw a signature' : 'Signature supplied by the creator'}
        role="img"
        onPointerDown={(e) => {
          if (!change || full || e.button || !e.isPrimary) return
          e.preventDefault()
          drawing.current = e.pointerId
          e.currentTarget.setPointerCapture(e.pointerId)
          add(e, true)
        }}
        onPointerMove={(e) => add(e)}
        onLostPointerCapture={() => {
          drawing.current = undefined
        }}
      >
        {value.map((line, i) => (
          <path
            key={i}
            d={linePath(line)}
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2.25}
          />
        ))}
      </svg>
      {change && !!value.length && (
        <button
          type="button"
          className="boost-erase"
          onClick={() => change([])}
          aria-label="Erase signature"
        >
          <Eraser size={14} />
        </button>
      )}
      {change && full && <small role="status">Signature full</small>}
    </div>
  )
}

export function BoostSample({ look }: { look: BoostCard['design'] }) {
  const ink = tintColor('rgb(40, 54, 93)', look)
  const bg = tintColor('rgb(229, 236, 250)', look)
  const accent = tintColor('rgb(248, 150, 108)', look)
  return (
    <div
      className="boost-sample"
      style={{ background: bg, color: ink, '--sample-accent': accent } as CSSProperties}
      aria-label="Font and color sample"
    >
      <span
        style={{
          fontFamily: look.font || 'system-ui',
          fontSize: Math.min(74, look.size * 0.54),
          textTransform: look.case,
        }}
      >
        Aa
      </span>
      <i />
      <i />
      <i />
      <i />
    </div>
  )
}

function display(canvas: HTMLCanvasElement, bytes: Uint8Array) {
  canvas
    .getContext('2d')!
    .putImageData(new ImageData(unpackPreview(bytes), previewWidth, previewHeight), 0, 0)
}
export function Miniature({ bytes }: { bytes: Uint8Array }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    display(canvas.current!, bytes)
  }, [bytes])
  return (
    <canvas ref={canvas} width={previewWidth} height={previewHeight} aria-label="Shared screenshot" />
  )
}

export function CropPreview({
  source,
  onCrop,
}: {
  source: HTMLImageElement
  onCrop: (pixels: Uint8Array) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [zoom, scale] = useState(1)
  const [pan, move] = useState({ x: 0, y: 0 })
  const drag = useRef<{ id: number; x: number; y: number; scale: number } | undefined>(undefined)
  const fit = Math.max(previewWidth / source.naturalWidth, previewHeight / source.naturalHeight)
  const w = source.naturalWidth * fit * zoom,
    h = source.naturalHeight * fit * zoom
  const limit = (value: number, size: number, edge: number) =>
    Math.min((size - edge) / 2, Math.max((edge - size) / 2, value))
  const x = limit(pan.x, w, previewWidth),
    y = limit(pan.y, h, previewHeight)
  useLayoutEffect(() => {
    const element = canvas.current!
    const context = element.getContext('2d', { willReadFrequently: true })!
    context.fillStyle = 'white'
    context.fillRect(0, 0, previewWidth, previewHeight)
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, (previewWidth - w) / 2 + x, (previewHeight - h) / 2 + y, w, h)
    const pixels = packPreview(context.getImageData(0, 0, previewWidth, previewHeight).data)
    display(element, pixels)
    onCrop(pixels)
  }, [source, x, y, w, h, onCrop])
  function zoomTo(n: number) {
    const next = Math.min(4, Math.max(1, n))
    move({ x: (x * next) / zoom, y: (y * next) / zoom })
    scale(next)
  }
  return (
    <div className="boost-crop">
      <canvas
        width={previewWidth}
        height={previewHeight}
        ref={canvas}
        tabIndex={0}
        aria-label="Drag or use arrow keys to pan the screenshot"
        onKeyDown={(e) => {
          const dx = e.key === 'ArrowLeft' ? -4 : e.key === 'ArrowRight' ? 4 : 0
          const dy = e.key === 'ArrowUp' ? -4 : e.key === 'ArrowDown' ? 4 : 0
          if (dx || dy) {
            e.preventDefault()
            move({ x: x + dx, y: y + dy })
          }
        }}
        onPointerDown={(e) => {
          if (e.button || !e.isPrimary) return
          const scale = previewWidth / e.currentTarget.getBoundingClientRect().width
          drag.current = { id: e.pointerId, x: e.clientX * scale - x, y: e.clientY * scale - y, scale }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const p = drag.current
          if (p?.id === e.pointerId) move({ x: e.clientX * p.scale - p.x, y: e.clientY * p.scale - p.y })
        }}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
      />
      <div className="boost-magnify">
        <button aria-label="Zoom out" disabled={zoom === 1} onClick={() => zoomTo(zoom - 0.25)}>
          <ZoomOut size={14} />
        </button>
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={zoom}
          aria-label="Screenshot zoom"
          onChange={(e) => zoomTo(e.currentTarget.valueAsNumber)}
        />
        <button aria-label="Zoom in" disabled={zoom === 4} onClick={() => zoomTo(zoom + 0.25)}>
          <ZoomIn size={14} />
        </button>
      </div>
    </div>
  )
}
