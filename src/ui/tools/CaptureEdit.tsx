import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { EaselObject } from '../../shared/types'
import { uid } from '../../shared/workspace'
import type { Box } from '../../shared/capture'
import { captureMotion } from './captureMotion'
import { captureToolbar } from '../../shared/easelControls'
import {
  contains,
  cornerAt,
  cursor,
  defaultShade,
  dragObject,
  finishObject,
  sampleCaption,
  shadeColor,
  type DrawingGesture,
  type Handle,
  type Point,
} from '../../shared/easel'
import { drawingKey, DrawingButtons, SelectionFrame, type DrawingTool } from './EaselControls'
import { draw, loadImage } from './easelDrawing'
import { captionStyle, captionWidth, drawCaption, reflow, restyleCaption } from './captureText'
import { canvas } from './captureImage'
import { notifyError, request } from '../store'
import { drawingMenu, drawingPNG, duplicate } from './drawingClipboard'

function put(items: EaselObject[], item: EaselObject) {
  const index = items.findIndex((o) => o.id === item.id)
  return index === -1 ? [...items, item] : items.with(index, item)
}

// Annotation objects and imported pictures are transient even in a regular
// window. Only explicit user actions write the clipboard or save the result.
export type CaptureLayers = {
  original: string
  scale: number
  items: EaselObject[]
  images: Map<string, HTMLImageElement>
  undo: EaselObject[][]
  redo: EaselObject[][]
  copied?: { marker: string; item: EaselObject }
}
export function CaptureEdit({
  src,
  origin,
  layers,
  done,
}: {
  src: string
  origin: Box
  layers?: CaptureLayers
  done: (result: string, layers: CaptureLayers) => void
}) {
  const [base, setBase] = useState<HTMLImageElement>()
  const [items, apply] = useState<EaselObject[]>(layers?.items ?? [])
  const [draft, preview] = useState<EaselObject>()
  const [writing, write] = useState<EaselObject>()
  const placeholder = useRef<string>(undefined)
  const placing = useRef<{ point: Point; item: EaselObject }>(undefined)
  const [selected, select] = useState<string>()
  const [hovered, hover] = useState<string>()
  const [tool, setTool] = useState<DrawingTool>('text')
  const ref = useRef<HTMLCanvasElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const motion = useRef<ReturnType<typeof captureMotion>>(undefined)
  const leaving = useRef(false)
  const picker = useRef<HTMLInputElement>(null)
  const copied = useRef(layers?.copied)
  const copying = useRef<Promise<void>>(undefined)
  const images = useRef(layers?.images ?? new Map<string, HTMLImageElement>())
  const moving = useRef<DrawingGesture | undefined>(undefined)
  const latest = useRef(items)
  const undo = useRef<EaselObject[][]>(layers?.undo ?? [])
  const redo = useRef<EaselObject[][]>(layers?.redo ?? [])
  // Keep the drawing, text wraps, pasted layers and Undo stack in the
  // coordinate space of the first Edit. Only the presentation can resize.
  const [initial] = useState(() => ({ width: innerWidth, height: innerHeight }))
  const fit = (width: number, height: number) =>
    base ? Math.min(1, (width - 84) / base.naturalWidth, (height - 100) / base.naturalHeight) : 1
  const scale = layers?.scale ?? fit(initial.width, initial.height)
  const displayScale = fit(innerWidth, innerHeight)
  const zoom = displayScale / scale
  const size = { width: (base?.naturalWidth ?? 1) * scale, height: (base?.naturalHeight ?? 1) * scale }
  const display = {
    width: (base?.naturalWidth ?? 1) * displayScale,
    height: (base?.naturalHeight ?? 1) * displayScale,
  }
  const toolbar = captureToolbar(display)
  const density = Math.min(devicePixelRatio, 1 / displayScale)
  const picked = draft ?? writing ?? items.find((item) => item.id === selected)
  const focus = () => ref.current?.focus({ preventScroll: true })
  const hit = (p: Point) => latest.current.findLast((o) => contains(o, p, zoom))
  const point = (e: { clientX: number; clientY: number }) => {
    const rect = ref.current!.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.x) * size.width) / rect.width,
      y: ((e.clientY - rect.y) * size.height) / rect.height,
    }
  }
  function render(ctx: CanvasRenderingContext2D, objects: EaselObject[], interactive = false) {
    if (!base) return
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.drawImage(base, 0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.save()
    ctx.scale(ctx.canvas.width / size.width, ctx.canvas.height / size.height)
    for (const item of objects) {
      const over = interactive && item.id === hovered && item !== picked && !writing && tool === 'select'
      if (item.kind === 'text') {
        drawCaption(ctx, item, interactive && item.id === writing?.id, over)
      } else {
        const creating = interactive && item === draft && moving.current?.create
        const pickedLine =
          interactive &&
          item === picked &&
          tool === 'select' &&
          (item.kind === 'arrow' || item.kind === 'pen')
        draw(ctx, item, {
          images: images.current,
          capture: creating ? 'draft' : over || pickedLine ? 'edge' : undefined,
        })
      }
    }
    ctx.restore()
  }
  useEffect(() => {
    void loadImage(src).then(setBase, notifyError)
  }, [src])
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx || !base) return
    const overlay = draft ?? writing
    render(ctx, overlay ? put(items, overlay) : items, true)
  }, [items, draft, base, writing, hovered, tool, selected, displayScale, density])
  useLayoutEffect(() => {
    if (!base || !card.current) return
    focus()
    motion.current = captureMotion(card.current, origin)
    return () => {
      motion.current?.cancel()
      motion.current = undefined
    }
  }, [base])
  function commit(next: EaselObject[]) {
    undo.current.push(latest.current)
    if (undo.current.length > 120) undo.current.shift()
    redo.current = []
    latest.current = next
    apply(next)
  }
  function save(item: EaselObject) {
    commit(put(latest.current, item))
    setTool('select')
    select(item.id)
  }
  function clear() {
    moving.current = undefined
    hover(undefined)
    placing.current = undefined
    preview(undefined)
  }
  function choose(mode: DrawingTool) {
    focus()
    clear()
    select(undefined)
    if (mode === 'image') {
      setTool('select')
      picker.current?.click()
    } else setTool(mode)
  }
  function revert(forward: boolean) {
    const previous = (forward ? redo : undo).current.pop()
    if (!previous) return
    choose('select')
    ;(forward ? undo : redo).current.push(latest.current)
    latest.current = previous
    apply(previous)
  }
  function confirmText() {
    if (!writing) return
    const existing = latest.current.find((o) => o.id === writing.id)
    if (placeholder.current === writing.id) {
      placeholder.current = undefined
      select(undefined)
    } else if (writing.text?.trim()) {
      if (existing !== writing) save(writing)
    } else if (existing) commit(latest.current.filter((o) => o !== existing))
    placing.current = undefined
    write(undefined)
  }
  function finish() {
    if (!base || leaving.current) return
    confirmText()
    let result = src
    if (latest.current.length) {
      const target = canvas({ width: base.naturalWidth, height: base.naturalHeight })
      render(target.getContext('2d')!, latest.current)
      result = target.toDataURL('image/png')
    }
    leaving.current = true
    hover(undefined)
    select(undefined)
    if (card.current) card.current.inert = true
    const complete = () =>
      done(result, {
        original: src,
        scale,
        items: latest.current,
        images: images.current,
        undo: undo.current,
        redo: redo.current,
        copied: copied.current,
      })
    if (motion.current) motion.current.leave(complete, origin)
    else complete()
  }
  function locate(item: EaselObject, at?: Point) {
    const x = at ? at.x - item.width / 2 : item.x
    const y = at ? at.y - item.height / 2 : item.y
    return {
      ...item,
      x: Math.max(0, Math.min(x, size.width - item.width)),
      y: Math.max(0, Math.min(y, size.height - item.height)),
    }
  }
  async function insert(file?: File, at?: Point) {
    if (!file || !file.type.startsWith('image/')) return
    if (file.size > 32_000_000) throw new Error('Choose an image smaller than 32 MB.')
    const url = URL.createObjectURL(file)
    try {
      const img = await loadImage(url)
      if (!ref.current || leaving.current) return
      if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 40_000_000)
        throw new Error('Choose a smaller image.')
      const ratio = Math.min(
        1,
        (0.6 * size.width) / img.naturalWidth,
        (0.6 * size.height) / img.naturalHeight,
      )
      const width = img.naturalWidth * ratio,
        height = img.naturalHeight * ratio
      const id = uid()
      images.current.set(id, img)
      save(
        locate(
          {
            id,
            href: id,
            kind: 'image',
            color: '#fff',
            width,
            height,
            x: (size.width - width) / 2,
            y: (size.height - height) / 2,
          },
          at,
        ),
      )
      focus()
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  function remove(item: EaselObject) {
    if (!latest.current.includes(item)) return
    commit(latest.current.filter((o) => o !== item))
    choose('select')
  }
  function copy(item: EaselObject, cut = false) {
    const write = async () => {
      const data =
        item.kind === 'text'
          ? { text: item.text }
          : { image: drawingPNG(item, { images: images.current }) }
      const marker = await request('copyAnnotation', data)
      if (!ref.current || leaving.current) return
      copied.current = { marker, item }
      if (cut) remove(item)
    }
    copying.current = write().catch(notifyError)
  }
  async function paste(at?: Point) {
    await copying.current
    if (!ref.current || leaving.current) return
    const last = copied.current
    const clip = await request('pasteAnnotation', last?.marker)
    if (!ref.current || leaving.current || moving.current) return
    if (clip.match && last) save(locate(duplicate(last.item), at))
    else if (clip.image) {
      const file = new File([new Uint8Array(clip.image)], 'Pasted image.png', { type: 'image/png' })
      return insert(file, at)
    } else if (clip.text?.trim()) {
      const width = Math.min(captionWidth, size.width)
      const item = caption(clip.text.replaceAll(/\r\n?/g, '\n').slice(0, 10000), width)
      save(locate(item, at ?? { x: size.width / 2, y: size.height / 2 }))
    }
    focus()
  }
  function caption(text: string, width: number) {
    return reflow({
      id: uid(),
      kind: 'text',
      text,
      style: 'h2',
      shade: 'black',
      color: '#000000',
      x: 0,
      y: 0,
      width,
      height: 18,
    })
  }
  async function menu(p: Point) {
    focus()
    const item = hit(p)
    setTool('select')
    select(item?.id)
    const action = await request('menu', {
      items: item ? drawingMenu(true, false) : [{ id: 'paste', label: 'Paste' }],
    })
    if (!ref.current || leaving.current || !action) return
    if (action === 'paste') return paste(p)
    if (!item || !latest.current.includes(item)) return
    if (action === 'front' || action === 'back') {
      const others = latest.current.filter((o) => o !== item)
      if (action === 'front' ? latest.current.at(-1) !== item : latest.current[0] !== item)
        commit(action === 'front' ? [...others, item] : [item, ...others])
    } else if (action === 'cut' || action === 'copy') copy(item, action === 'cut')
    else if (action === 'delete') remove(item)
    else if (action === 'duplicate') save(locate(duplicate(item)))
  }
  // An asynchronous paste can paint the selection before passive effects
  // run. Return must edit the layer whose handles are already on screen.
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (leaving.current) {
        e.preventDefault()
        e.stopImmediatePropagation()
        return
      }
      if (e.isComposing || e.altKey) return
      const primary = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      const mode = !primary && drawingKey(k)
      if (k === 'escape') {
        // Arc ignores Escape here. The surrounding Capture menu has its own
        // two-stage Escape handling which must stay untouched.
      } else if (primary && k === 'enter') finish()
      else if (writing || moving.current) return
      else if (primary && k === 'z') revert(e.shiftKey)
      else if (primary && k === 'v') void paste().catch(notifyError)
      else if (primary && picked && (k === 'x' || k === 'c')) copy(picked, k === 'x')
      else if (primary && picked && k === 'd') save(locate(duplicate(picked)))
      else if (mode) choose(mode)
      else if (picked && (k === 'delete' || k === 'backspace')) remove(picked)
      else if (picked?.kind === 'text' && k === 'enter') write(picked)
      else if (picked && k.startsWith('arrow')) {
        const step = e.shiftKey ? 10 : 1
        save({
          ...picked,
          x: picked.x + (k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0),
          y: picked.y + (k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0),
        })
      } else return
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  function start(e: PointerEvent, handle?: Handle) {
    if (e.button !== 0 || !base) return
    hover(undefined)
    e.preventDefault()
    e.stopPropagation()
    focus()
    const p = point(e)
    if (tool === 'text') {
      setTool('select')
      const width = Math.max(42, Math.min(captionWidth, size.width - p.x + 5))
      const item = {
        ...caption(sampleCaption, width),
        x: Math.max(0, Math.min(size.width - width, p.x - 5)),
        y: Math.max(0, p.y - 17),
      }
      placeholder.current = item.id
      placing.current = { point: p, item }
      ref.current!.setPointerCapture(e.pointerId)
      select(item.id)
      write(item)
      return
    }
    const item = tool === 'select' ? (handle ? picked : hit(p)) : undefined
    if (!item && tool === 'select') return select(undefined)
    const kind = tool === 'select' ? 'pen' : tool
    const shade = kind === 'pen' ? 'red' : defaultShade(kind)
    const subject = item ?? {
      ...p,
      id: uid(),
      kind,
      width: 1,
      height: 1,
      shade,
      color: shadeColor(shade),
    }
    moving.current = {
      item: subject,
      origin: p,
      create: !item,
      handle,
      points: !item && (kind === 'pen' || kind === 'arrow') ? [p] : undefined,
    }
    select(subject.id)
    ref.current!.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const g = moving.current,
      p = point(e)
    const sizing = placing.current
    if (sizing) {
      const dx = p.x - sizing.point.x
      if (Math.abs(dx) < 4) return
      const width = Math.min(size.width, Math.max(42, Math.abs(dx)))
      const x = Math.max(0, Math.min(sizing.point.x, p.x, size.width - width))
      write(reflow({ ...sizing.item, x, width }))
      return
    }
    if (!g) {
      if (tool === 'select') {
        const handle = picked && cornerAt(picked, p, zoom)
        const under = handle ? undefined : hit(p)
        e.currentTarget.style.cursor = handle ? cursor(handle) : under ? 'grab' : 'default'
        hover(under?.id)
      }
      return
    }
    const item = dragObject(g, p, zoom, e.shiftKey)
    if (item) {
      g.next = reflow(item)
      preview(g.next)
    }
  }
  function end() {
    const g = moving.current
    clear()
    if (!g) return
    const item = finishObject(g)
    if (!item) return
    save(item)
    if (g.create && item.kind === 'pen') setTool('pen')
  }
  return (
    <div
      className="capture-edit"
      role="dialog"
      aria-label="Edit Capture"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault()
          finish()
        }
      }}
    >
      {base && (
        <div ref={card} style={display} className="capture-edit-card">
          <canvas
            width={Math.max(1, Math.round(display.width * density))}
            height={Math.max(1, Math.round(display.height * density))}
            ref={ref}
            tabIndex={0}
            aria-label="Capture canvas"
            style={{
              ...display,
              cursor: tool === 'text' ? 'text' : tool === 'select' ? 'default' : 'crosshair',
            }}
            onPointerDown={(e) =>
              start(e, tool === 'select' && picked ? cornerAt(picked, point(e), zoom) : undefined)
            }
            onPointerMove={move}
            onPointerLeave={() => hover(undefined)}
            onPointerUp={end}
            onPointerCancel={clear}
            onLostPointerCapture={clear}
            onDoubleClick={(e) => {
              const item = hit(point(e))
              if (item?.kind === 'text') write(item)
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              e.stopPropagation()
              void menu(point(e)).catch(notifyError)
            }}
            onCopy={(e) => {
              if (picked) {
                e.preventDefault()
                copy(picked)
              }
            }}
            onCut={(e) => {
              if (picked) {
                e.preventDefault()
                copy(picked, true)
              }
            }}
            onPaste={(e) => {
              e.preventDefault()
              void paste().catch(notifyError)
            }}
          />
          {writing && (
            <textarea
              autoFocus
              className="canvas-text"
              value={writing.text}
              aria-label="Annotation"
              maxLength={10000}
              style={captionStyle(writing, zoom)}
              onFocus={(e) => {
                if (writing.id === placeholder.current) e.currentTarget.select()
              }}
              onBlur={confirmText}
              onChange={(e) => {
                placeholder.current = undefined
                write(reflow({ ...writing, text: e.target.value }))
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  focus()
                }
              }}
            />
          )}
          {picked && tool === 'select' && (
            <SelectionFrame
              item={picked}
              view={{ ...display, scale: zoom, offset: { x: 0, y: 0 } }}
              floating
              captionAction={(action) => restyleCaption(picked, action, size.width)}
              doc={{ palette: 'vibrant' }}
              dark={false}
              moving={!!draft}
              start={start}
              change={(item) => {
                if (writing) write(item)
                else {
                  save(item)
                  focus()
                }
              }}
            />
          )}
          <div
            className="easel-bar"
            role="toolbar"
            aria-label="Capture tools"
            style={{ left: toolbar.x, top: toolbar.y, bottom: 'auto' }}
          >
            <DrawingButtons tool={tool} choose={choose} />
          </div>
          <input
            ref={picker}
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(e) => {
              void insert(e.target.files?.[0]).catch(notifyError)
              e.target.value = ''
            }}
          />
        </div>
      )}
    </div>
  )
}
