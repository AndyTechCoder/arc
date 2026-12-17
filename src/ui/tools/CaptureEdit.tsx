import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowUpRight, Check, Circle, MousePointer2, Pencil, Square, Type, Undo2 } from 'lucide-react'
import type { EaselObject } from '../../shared/types'
import { uid } from '../../shared/workspace'
import { boxFor, type Point } from '../../shared/capture'
import { IconButton } from '../common/Controls'
import { draw, loadImage } from './easelDrawing'
import { canvas } from './captureImage'
import { notifyError } from '../store'

const tools = [
  ['select', MousePointer2, 'Select'],
  ['text', Type, 'Text'],
  ['rectangle', Square, 'Rectangle'],
  ['ellipse', Circle, 'Ellipse'],
  ['arrow', ArrowUpRight, 'Arrow'],
  ['pen', Pencil, 'Draw'],
] as const
type Tool = (typeof tools)[number][0]

export function CaptureEdit({ src, done }: { src: string; done: (result: string) => void }) {
  const [base, setBase] = useState<HTMLImageElement>()
  const [items, apply] = useState<EaselObject[]>([])
  const [draft, setDraft] = useState<EaselObject>()
  const [text, write] = useState<{ x: number; y: number; value: string }>()
  const [mode, tool] = useState<Tool>('text')
  const [color, choose] = useState('#27b372')
  const ref = useRef<HTMLCanvasElement>(null)
  const moving = useRef<{ start: Point; item: EaselObject } | undefined>(undefined)
  const undo = useRef<EaselObject[][]>([])
  const scale = base
    ? Math.min(1, (innerWidth - 75) / base.naturalWidth, (innerHeight - 100) / base.naturalHeight)
    : 1
  const size = { width: (base?.naturalWidth ?? 1) * scale, height: (base?.naturalHeight ?? 1) * scale }
  const fontSize = Math.max(18, Math.round(Math.min(size.width, size.height) / 14))
  const render = (ctx: CanvasRenderingContext2D, objects: EaselObject[]) => {
    if (!base) return
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.drawImage(base, 0, 0)
    ctx.save()
    ctx.scale(1 / scale, 1 / scale)
    for (const item of objects) draw(ctx, item)
    ctx.restore()
  }
  useEffect(() => {
    void loadImage(src).then(setBase, notifyError)
  }, [src])
  useEffect(() => {
    const stop = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (text) write(undefined)
      }
    }
    window.addEventListener('keydown', stop, true)
    return () => window.removeEventListener('keydown', stop, true)
  }, [text])
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx || !base) return
    render(ctx, draft ? [...items.filter((i) => i.id !== draft.id), draft] : items)
  }, [items, draft, base])
  function save(item: EaselObject) {
    undo.current.push(items)
    apply([...items.filter((e) => e.id !== item.id), item])
    tool('select')
  }
  function point(e: PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - rect.x, y: e.clientY - rect.y }
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (!base || e.button !== 0) return
    const p = point(e)
    if (mode === 'text') {
      write({ ...p, value: '' })
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (mode === 'select') {
      const item = items.findLast(
        (obj) => obj.x <= p.x && p.x <= obj.x + obj.width && obj.y <= p.y && p.y <= obj.y + obj.height,
      )
      if (item) moving.current = { start: p, item }
      return
    }
    const item: EaselObject = {
      ...p,
      width: 1,
      height: 1,
      id: uid(),
      kind: mode,
      color,
      points: mode === 'pen' || mode === 'arrow' ? [[0, 0]] : undefined,
    }
    moving.current = { start: p, item }
    setDraft(item)
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!moving.current) return
    const p = point(e)
    const { start, item } = moving.current
    const a = p.x - start.x,
      b = p.y - start.y
    if (mode === 'select') setDraft({ ...item, x: item.x + a, y: item.y + b })
    else if (mode === 'arrow' || mode === 'pen') {
      if (mode === 'pen') item.points!.push([a, b])
      else
        item.points = [
          [0, 0],
          [a, b],
        ]
      const xs = item.points!.map(([x]) => x),
        ys = item.points!.map(([, y]) => y)
      const dx = Math.min(...xs),
        dy = Math.min(...ys)
      setDraft({
        ...item,
        x: start.x + dx,
        y: start.y + dy,
        width: Math.max(...xs) - dx,
        height: Math.max(...ys) - dy,
        points: item.points!.map(([x, y]) => [x - dx, y - dy]),
      })
    } else setDraft({ ...item, ...boxFor(p, start) })
  }
  function end() {
    moving.current = undefined
    if (draft && (draft.height > 3 || draft.width > 3)) save(draft)
    setDraft(undefined)
  }
  function textItem() {
    if (!text?.value.trim()) return
    return {
      kind: 'text',
      id: uid(),
      x: text.x - 10,
      y: text.y - 10,
      width: Math.max(50, size.width - text.x + 10),
      height: Math.max(55, size.height - text.y + 10),
      color,
      fontSize,
      text: text.value,
    } as EaselObject
  }
  function confirmText() {
    const item = textItem()
    if (item) save(item)
    write(undefined)
  }
  function finish() {
    if (!base) return
    const target = canvas({ width: base.naturalWidth, height: base.naturalHeight })
    const item = textItem()
    render(target.getContext('2d')!, item ? [...items, item] : items)
    done(target.toDataURL())
  }
  return (
    <div
      className="capture-edit"
      role="dialog"
      aria-label="Edit Capture"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) finish()
      }}
    >
      {base && (
        <div style={size} className="capture-edit-card">
          <canvas
            width={base.naturalWidth}
            height={base.naturalHeight}
            ref={ref}
            style={{
              ...size,
              cursor: mode === 'text' ? 'text' : mode === 'select' ? 'default' : 'crosshair',
            }}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={() => {
              setDraft(undefined)
              moving.current = undefined
            }}
          />
          {text && (
            <textarea
              autoFocus
              value={text.value}
              aria-label="Annotation"
              onClick={(e) => e.stopPropagation()}
              style={{
                left: text.x,
                top: text.y,
                width: Math.max(70, size.width - text.x),
                fontSize,
                color,
              }}
              onBlur={confirmText}
              onChange={(e) => write({ ...text, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  confirmText()
                }
              }}
            />
          )}
          <div
            className="capture-editor-tools"
            style={{
              left: size.width < 300 ? '50%' : 12,
              translate: size.width < 300 ? '-50% 0' : 'none',
              bottom: size.height < 130 ? -52 : 12,
            }}
          >
            {tools.map(([key, Icon, label]) => (
              <IconButton
                key={key}
                label={label}
                className={mode === key ? 'active' : ''}
                onClick={() => tool(key)}
              >
                <Icon size={16} />
              </IconButton>
            ))}
            <label title="Color" style={{ background: color }}>
              <input
                type="color"
                aria-label="Annotation color"
                value={color}
                onChange={(e) => choose(e.target.value)}
              />
            </label>
            <IconButton
              label="Undo Annotation"
              disabled={!undo.current.length}
              onClick={() => {
                const last = undo.current.pop()
                if (last) apply(last)
              }}
            >
              <Undo2 size={15} />
            </IconButton>
            <IconButton label="Done" onClick={finish}>
              <Check size={17} />
            </IconButton>
          </div>
        </div>
      )}
    </div>
  )
}
