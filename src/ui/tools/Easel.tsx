import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowUpRight,
  Circle,
  Download,
  Hand,
  ImagePlus,
  Link,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react'
import type { Easel, EaselObject, ID } from '../../shared/types'
import { uid } from '../../shared/workspace'
import { asAddress } from '../../shared/urls'
import { notifyError, patchWorkspace, request, toast, useUI } from '../store'
import { IconButton } from '../common/Controls'
import { openURL } from '../browser/navigation'
import { bounds, webpage } from './publish'
import { renameDocument } from './Documents'

type Tool = EaselObject['kind'] | 'select' | 'hand'
const tools = [
  ['select', MousePointer2, 'Select'],
  ['hand', Hand, 'Pan'],
  ['text', Type, 'Text'],
  ['sticky', StickyNote, 'Sticky Note'],
  ['rectangle', Square, 'Rectangle'],
  ['ellipse', Circle, 'Ellipse'],
  ['arrow', ArrowUpRight, 'Arrow'],
  ['pen', Pencil, 'Draw'],
  ['link', Link, 'Link'],
  ['image', ImagePlus, 'Image'],
] as const
const colors = ['#27252c', '#e7425b', '#f17a38', '#fac537', '#27aa71', '#3976f1', '#ab56d9', '#ffffff']

export function changeEasel(id: ID, objects: EaselObject[]) {
  patchWorkspace((data) => {
    const item = data.docs[id]
    if (item?.type === 'easel') {
      item.objects = objects
      item.updated = Date.now()
    }
  })
}

export function draw(ctx: CanvasRenderingContext2D, object: EaselObject, img?: HTMLImageElement) {
  const { x, y, width: w, height: h, kind, color, points, text = '' } = object
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.strokeStyle = ctx.fillStyle = color
  ctx.lineWidth = 3
  if (kind === 'pen' || kind === 'arrow') {
    ctx.beginPath()
    for (const [dx, dy] of points ?? []) ctx.lineTo(x + dx, y + dy)
    ctx.stroke()
    if (kind === 'arrow' && points?.length === 2) {
      const [[ax, ay], [bx, by]] = points
      const theta = Math.atan2(by - ay, bx - ax)
      ctx.beginPath()
      ctx.moveTo(x + bx - 15 * Math.cos(theta - 0.5), y + by - 15 * Math.sin(theta - 0.5))
      ctx.lineTo(x + bx, y + by)
      ctx.lineTo(x + bx - 15 * Math.cos(theta + 0.5), y + by - 15 * Math.sin(theta + 0.5))
      ctx.stroke()
    }
  } else if (kind === 'ellipse') {
    ctx.beginPath()
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(w / 2, 1), Math.max(h / 2, 1), 0, 0, Math.PI * 2)
    ctx.stroke()
  } else if (kind === 'rectangle') {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 6)
    ctx.stroke()
  } else if (kind === 'image') {
    if (img?.complete && img.naturalWidth) {
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, 9)
      ctx.clip()
      ctx.drawImage(img, x, y, w, h)
      ctx.restore()
    }
  } else {
    if (kind !== 'text') {
      ctx.shadowColor = '#00000022'
      ctx.shadowBlur = 12
      ctx.shadowOffsetY = 3
      ctx.fillStyle = kind === 'sticky' ? color : '#fff'
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, kind === 'link' ? 12 : 4)
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.fillStyle = kind === 'sticky' ? '#23212b' : '#3449cc'
    }
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    const size = object.fontSize ?? 18
    ctx.font = '500 ' + size + 'px Inter, sans-serif'
    ctx.textBaseline = 'top'
    let top = y + 10
    for (const line of text.split('\n')) {
      let row = ''
      for (const word of line.split(' ')) {
        if (row && ctx.measureText(row + word).width > w - 20) {
          ctx.fillText(row, x + 10, top)
          top += size * 1.32
          row = ''
        }
        row += word + ' '
      }
      ctx.fillText(row, x + 10, top)
      top += size * 1.32
    }
  }
  ctx.restore()
}

export function loadImage(href: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Image could not be loaded.'))
    img.src = href
  })
}
export async function easelPNG(doc: Easel, max = 8192) {
  const items = doc.objects
  const { left, top, width, height } = bounds(doc)
  const ratio = Math.min(2, max / width, max / height, Math.sqrt(25000000 / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * ratio)
  canvas.height = Math.ceil(height * ratio)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#f8f8f8'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.scale(ratio, ratio)
  ctx.translate(-left, -top)
  for (const obj of items)
    draw(
      ctx,
      obj,
      obj.kind === 'image' && obj.href ? await loadImage(obj.href).catch(() => undefined) : undefined,
    )
  return canvas.toDataURL('image/png')
}

export async function exportEasel(doc: Easel, html = false) {
  const url = await easelPNG(doc)
  const name = doc.title || 'Untitled Easel'
  if (html) {
    const data = webpage(doc, url)
    await request('saveFile', { name: name + '.html', data })
  } else {
    await request('saveFile', {
      name: name + '.png',
      data: Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0)),
    })
  }
}

export function EaselEditor({ doc }: { doc: Easel }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [size, setSize] = useState({ w: 500, h: 400 })
  const [camera, setCamera] = useState({ x: 0, y: 0, z: 1 })
  const [tool, setTool] = useState<Tool>('select')
  const [color, setColor] = useState(colors[5])
  const [palette, setPalette] = useState(false)
  const [active, setActive] = useState<ID>()
  const [editing, setEditing] = useState<ID>()
  const [preview, setPreview] = useState<EaselObject>()
  const undo = useRef<EaselObject[][]>([])
  const redo = useRef<EaselObject[][]>([])
  const cache = useRef(new Map<string, HTMLImageElement>())
  const [loaded, setLoaded] = useState(0)
  const [link, setLink] = useState('')
  const selection = preview ?? doc.objects.find((o) => o.id === active)
  const usable = useUI((s) => s.options.mode !== 'incognito')
  const drag = useRef<{
    x: number
    y: number
    start: EaselObject
    resize: boolean
    pan?: boolean
    cx: number
    cy: number
  } | null>(null)
  useLayoutEffect(() => {
    const parent = canvas.current!.parentElement!
    const observer = new ResizeObserver(() => setSize({ w: parent.clientWidth, h: parent.clientHeight }))
    observer.observe(parent)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const dpr = window.devicePixelRatio
    el.width = size.w * dpr
    el.height = size.h * dpr
    ctx.scale(dpr, dpr)
    ctx.translate(camera.x, camera.y)
    ctx.scale(camera.z, camera.z)
    const objects = preview ? [...doc.objects.filter((o) => o.id !== preview.id), preview] : doc.objects
    for (const obj of objects) {
      if (obj.kind === 'image' && obj.href && !cache.current.has(obj.href)) {
        const href = obj.href
        void loadImage(href)
          .then((img) => {
            cache.current.set(href, img)
            setLoaded((n) => n + 1)
          })
          .catch(() => {})
      }
      draw(ctx, editing === obj.id ? { ...obj, text: '' } : obj, cache.current.get(obj.href ?? ''))
    }
    if (selection && !editing) {
      const { x, y, width: w, height: h } = selection
      ctx.strokeStyle = ctx.fillStyle = '#3f63ff'
      ctx.lineWidth = 1.5 / camera.z
      ctx.strokeRect(x - 3, y - 3, w + 6, h + 6)
      ctx.fillRect(x + w - 2, y + h - 2, 9, 9)
    }
  }, [doc, preview, editing, selection, camera, size, loaded])

  function commit(items: EaselObject[]) {
    undo.current.push(doc.objects)
    if (undo.current.length > 50) undo.current.shift()
    redo.current = []
    changeEasel(doc.id, items)
  }
  function put(item: EaselObject) {
    commit([...doc.objects.filter((o) => o.id !== item.id), item])
    setActive(item.id)
  }
  function revert(forward = false) {
    const queue = forward ? redo : undo
    const previous = queue.current.pop()
    if (previous) {
      ;(forward ? undo : redo).current.push(doc.objects)
      changeEasel(doc.id, previous)
      setActive(undefined)
    }
  }
  function remove() {
    commit(doc.objects.filter((o) => o.id !== active))
    setActive(undefined)
  }
  function point(e: React.MouseEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return [(e.clientX - r.left - camera.x) / camera.z, (e.clientY - r.top - camera.y) / camera.z]
  }
  function hit(x: number, y: number) {
    return doc.objects.findLast(
      (o) => x >= o.x - 6 && y >= o.y - 6 && x <= o.x + o.width + 8 && y <= o.y + o.height + 8,
    )
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    e.preventDefault()
    e.currentTarget.focus()
    setPalette(false)
    if (editing) return
    const [x, y] = point(e)
    const item = hit(x, y)
    const pan = tool === 'hand' || e.button === 1
    if (tool === 'select' && !item && !pan) {
      setActive(undefined)
      return
    }
    const selected = tool === 'select' ? item : undefined
    const start: EaselObject = selected ?? {
      id: uid(),
      kind: tool === 'select' || tool === 'hand' ? 'pen' : tool,
      x,
      y,
      width: 1,
      height: 1,
      color: tool === 'sticky' ? '#ffe580' : tool === 'text' ? '#24242a' : color,
      points: tool === 'pen' || tool === 'arrow' ? [[0, 0]] : undefined,
    }
    if (!pan && (tool === 'text' || tool === 'sticky')) {
      put({ ...start, width: tool === 'text' ? 250 : 180, height: tool === 'text' ? 68 : 180, text: '' })
      setEditing(start.id)
      setTool('select')
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setActive(pan ? undefined : start.id)
    drag.current = {
      x,
      y,
      start,
      pan,
      resize:
        !!selected &&
        active === start.id &&
        Math.abs(x - start.x - start.width) < 10 &&
        Math.abs(y - start.y - start.height) < 10,
      cx: e.clientX,
      cy: e.clientY,
    }
    if (!pan) setPreview(start)
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const draft = drag.current
    if (!draft) return
    const [x, y] = point(e)
    const { start, cx, cy } = draft
    const dx = x - draft.x,
      dy = y - draft.y
    if (draft.pan) {
      setCamera((c) => ({ ...c, x: c.x + e.clientX - cx, y: c.y + e.clientY - cy }))
      draft.cx = e.clientX
      draft.cy = e.clientY
    } else if (draft.resize) {
      const w = Math.max(15, start.width + dx)
      const h =
        start.kind === 'image' ? (w * start.height) / start.width : Math.max(15, start.height + dy)
      setPreview({
        ...start,
        width: w,
        height: h,
        points: start.points?.map(([u, v]) => [(u * w) / start.width, (v * h) / start.height]),
      })
    } else if (tool === 'select') setPreview({ ...start, x: start.x + dx, y: start.y + dy })
    else if (start.kind === 'pen' || start.kind === 'arrow') {
      const points =
        start.kind === 'arrow'
          ? [
              [0, 0],
              [dx, dy],
            ]
          : [...start.points!, [dx, dy]]
      draft.start = { ...start, points }
      setPreview(draft.start)
    } else
      setPreview({
        ...start,
        x: Math.min(start.x, x),
        y: Math.min(start.y, y),
        width: Math.abs(dx),
        height: Math.abs(dy),
      })
  }
  function finish() {
    const item = preview
    const draft = drag.current
    drag.current = null
    setPreview(undefined)
    if (!item || !draft || (item === draft.start && tool === 'select')) return
    if (item.points?.length) {
      const minX = Math.min(...item.points.map((p) => p[0])),
        minY = Math.min(...item.points.map((p) => p[1]))
      const points = item.points.map(([x, y]) => [x - minX, y - minY])
      put({
        ...item,
        x: item.x + minX,
        y: item.y + minY,
        points,
        width: Math.max(1, ...points.map((p) => p[0])),
        height: Math.max(1, ...points.map((p) => p[1])),
      })
    } else
      put({
        ...item,
        width: item.width < 3 ? 140 : item.width,
        height: item.height < 3 ? 100 : item.height,
      })
    if (tool !== 'pen') setTool('select')
  }
  function zoom(factor: number) {
    const z = Math.max(0.2, Math.min(4, camera.z * factor))
    setCamera({
      x: size.w / 2 - ((size.w / 2 - camera.x) * z) / camera.z,
      y: size.h / 2 - ((size.h / 2 - camera.y) * z) / camera.z,
      z,
    })
  }
  async function addImage(file?: File) {
    if (!file) return
    if (file.size > 20_000_000) {
      toast('Choose an image under 20 MB.')
      return
    }
    const buffer = await file.arrayBuffer()
    const data = await createImageBitmap(new Blob([buffer]))
    const c = document.createElement('canvas')
    const ratio = Math.min(1, 2800 / data.width, 2800 / data.height)
    c.width = data.width * ratio
    c.height = data.height * ratio
    c.getContext('2d')!.drawImage(data, 0, 0, c.width, c.height)
    data.close()
    const id = await request('capture', {
      image: c.toDataURL(),
      copy: false,
      store: true,
      name: file.name,
    })
    const w = Math.min(400, c.width)
    put({
      id: uid(),
      x: (size.w / 2 - camera.x) / camera.z - w / 2,
      y: (size.h / 2 - camera.y) / camera.z - 120,
      width: w,
      height: (w * c.height) / c.width,
      kind: 'image',
      color,
      href: 'arc-media://' + id,
    })
    setTool('select')
  }
  return (
    <div
      className="easel-editor"
      onDrop={(e) => {
        e.preventDefault()
        if (usable) void addImage(e.dataTransfer.files[0]).catch(notifyError)
      }}
      onDragOver={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvas}
        tabIndex={0}
        aria-label="Easel canvas"
        style={{
          backgroundPosition: camera.x + 'px ' + camera.y + 'px',
          backgroundSize: 20 * camera.z + 'px ' + 20 * camera.z + 'px',
          cursor: tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : 'crosshair',
        }}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) zoom(e.deltaY < 0 ? 1.08 : 0.93)
          else setCamera((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }))
        }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={() => {
          drag.current = null
          setPreview(undefined)
        }}
        onDoubleClick={(e) => {
          const o = hit(...(point(e) as [number, number]))
          if (o?.kind === 'link' && o.href) openURL(o.href)
          if (o?.kind === 'sticky' || o?.kind === 'text') setEditing(o.id)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Backspace' || e.key === 'Delete') {
            e.preventDefault()
            if (active) remove()
          }
          if (e.key === 'Escape') {
            setActive(undefined)
            setTool('select')
          }
          if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
            e.preventDefault()
            revert(e.shiftKey)
          }
        }}
      />
      {selection && editing === selection.id && (
        <textarea
          key={selection.id}
          autoFocus
          className="canvas-text"
          style={{
            left: camera.x + selection.x * camera.z,
            top: camera.y + selection.y * camera.z,
            width: selection.width * camera.z,
            height: selection.height * camera.z,
            padding: 10 * camera.z,
            fontSize: (selection.fontSize ?? 18) * camera.z,
            color: selection.kind === 'sticky' ? '#222' : selection.color,
          }}
          defaultValue={selection.text}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey)))
              e.currentTarget.blur()
          }}
          onBlur={(e) => {
            put({
              ...selection,
              text: e.target.value,
              height: Math.max(selection.height, e.target.scrollHeight / camera.z),
            })
            setEditing(undefined)
          }}
        />
      )}
      <input
        className="easel-title"
        aria-label="Easel title"
        value={doc.title}
        onChange={(e) => renameDocument(doc.id, e.target.value)}
        onFocus={(e) => e.target.select()}
      />
      <div className="canvas-tools top-right">
        <IconButton label="Undo" onClick={() => revert()} disabled={!undo.current.length}>
          <Undo2 size={15} />
        </IconButton>
        <IconButton label="Redo" onClick={() => revert(true)} disabled={!redo.current.length}>
          <Redo2 size={15} />
        </IconButton>
        <IconButton
          label="Export Easel"
          onClick={async () => {
            const choice = await request('menu', {
              items: [
                { label: 'Export as Image…', id: 'png' },
                { label: 'Export as Web Page…', id: 'html' },
              ],
            })
            if (choice) void exportEasel(doc, choice === 'html').catch(notifyError)
          }}
        >
          <Download size={15} />
        </IconButton>
      </div>
      <div className="canvas-tools bottom-left">
        {tools.map(([key, Icon, label]) => (
          <IconButton
            key={key}
            label={label}
            disabled={key === 'image' && !usable}
            className={tool === key ? 'chosen' : ''}
            onClick={() => {
              setActive(undefined)
              if (key === 'image') {
                input.current?.click()
                return
              }
              setTool(key)
            }}
          >
            <Icon size={17} />
          </IconButton>
        ))}
        <button
          aria-label="Drawing Color"
          className="brush-color"
          style={{ background: color }}
          onClick={() => setPalette(!palette)}
        />
        {active && (
          <IconButton label="Delete Selection" onClick={remove}>
            <Trash2 size={15} />
          </IconButton>
        )}
      </div>
      {palette && (
        <div className="canvas-tools color-palette">
          {colors.map((c) => (
            <button
              aria-label={c}
              key={c}
              className="brush-color"
              style={{ background: c }}
              onClick={() => {
                setColor(c)
                if (selection) put({ ...selection, color: c })
                setPalette(false)
              }}
            />
          ))}
        </div>
      )}
      {tool === 'link' && (
        <form
          className="canvas-tools canvas-link"
          onSubmit={(e) => {
            e.preventDefault()
            const href = asAddress(link)
            if (!href) return
            put({
              id: uid(),
              kind: 'link',
              href,
              text: href,
              x: (size.w / 2 - camera.x) / camera.z - 135,
              y: (size.h / 2 - camera.y) / camera.z - 40,
              width: 270,
              height: 80,
              fontSize: 14,
              color,
            })
            setTool('select')
            setLink('')
          }}
        >
          <input
            autoFocus
            placeholder="Paste a URL"
            className="field"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
          <button className="primary">Add</button>
        </form>
      )}
      <div className="canvas-tools bottom-right">
        <IconButton label="Zoom Out" onClick={() => zoom(0.8)}>
          <Minus size={14} />
        </IconButton>
        <button onClick={() => setCamera({ x: 0, y: 0, z: 1 })}>{Math.round(camera.z * 100)}%</button>
        <IconButton label="Zoom In" onClick={() => zoom(1.25)}>
          <Plus size={14} />
        </IconButton>
      </div>
      <input
        hidden
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void addImage(e.target.files?.[0]).catch(notifyError)
          e.target.value = ''
        }}
      />
    </div>
  )
}
