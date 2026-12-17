import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { Easel, EaselObject, ID } from '../../shared/types'
import type { NativeMenuItem } from '../../shared/bridge'
import { uid } from '../../shared/workspace'
import { asAddress, webURL } from '../../shared/urls'
import { siteColors } from '../../shared/siteTheme'
import { primaryPalette } from '../../shared/colors'
import {
  contains,
  cornerAt,
  cursor,
  defaultShade,
  elements,
  fitPoints,
  heading,
  headingId,
  ink,
  placedShape,
  resize,
  shadeColor,
  snapped,
  textMetrics,
  type Point,
  type Handle,
  type Guide,
} from '../../shared/easel'
import { current, notifyError, request, toast, useUI } from '../store'
import { DialogSheet } from '../common/DialogSheet'
import { openURL } from '../browser/navigation'
import { useEaselCamera } from './easelCamera'
import { validLayout } from '../../shared/capture'
import { useLiveCards } from './liveCards'
import { useStage } from './easelStage'
import { draw, illustrations, reflow } from './easelDrawing'
import { exportEasel, imageInfo, importImage, useEaselHistory } from './easelDocument'
import { drawingKey, EaselTools, screenFrame, SelectionFrame, type Tool } from './EaselControls'
import './easel.css'

interface Drag {
  item: EaselObject
  origin: Point
  pointer: Point
  pan?: boolean
  handle?: Handle
  create: boolean
  next?: EaselObject
  points?: Point[]
  moved?: boolean
  interactive?: boolean
}
const keepPositive = (n: number) => Math.max(0, n)
function bounded(item: EaselObject) {
  return { ...item, x: keepPositive(item.x), y: keepPositive(item.y) }
}
function duplicate(item: EaselObject) {
  return { ...item, id: uid(), x: item.x + 24, y: item.y + 24 }
}

function easelMenu(doc: Easel, item?: EaselObject, live = false, canLive = false): NativeMenuItem[] {
  if (!item)
    return [
      { id: 'paste', label: 'Paste', key: 'Mod+V' },
      {},
      {
        label: 'Color Palette',
        submenu: [
          { id: 'vibrant', label: 'Vibrant', checked: doc.palette !== 'chill' },
          { id: 'chill', label: 'Chill', checked: doc.palette === 'chill' },
        ],
      },
      {},
      { id: 'guides', label: 'Use Alignment Guides', checked: doc.guides !== false },
    ]
  const thumbnail = doc.thumbnail === item.id
  return [
    ...(item.source
      ? [
          ...(canLive && validLayout(item.source)
            ? [{ id: 'live', label: live ? 'Show Screenshot' : 'Show Live Website' }]
            : []),
          { id: 'open', label: 'Open Website in New Tab' },
          { id: 'source', label: 'Copy Capture URL' },
          {},
        ]
      : []),
    ...(item.kind === 'link'
      ? [{ id: 'open', label: 'Open Link in New Tab' }, { id: 'source', label: 'Copy Link' }, {}]
      : []),
    ...(item.kind === 'image'
      ? [
          { id: 'alt', label: item.alt ? 'Edit Alt Text…' : 'Add Alt Text…' },
          {
            id: 'thumbnail',
            label: thumbnail ? 'Reset to Default Thumbnail' : 'Set as Easel Thumbnail',
          },
          {},
        ]
      : []),
    ...(item.id === headingId
      ? []
      : [
          { id: 'front', label: 'Bring to Front' },
          { id: 'back', label: 'Send to Back' },
        ]),
    { id: 'delete', label: 'Delete' },
    {},
    { id: 'cut', label: 'Cut', key: 'Mod+X' },
    { id: 'copy', label: 'Copy', key: 'Mod+C' },
    { id: 'paste', label: 'Paste', key: 'Mod+V' },
    {},
    { id: 'duplicate', label: 'Duplicate', key: 'Mod+D' },
  ]
}
function textStyle(item: EaselObject, scale: number, dark: boolean): CSSProperties {
  const font = textMetrics(item)
  return {
    width: item.width,
    height: item.height,
    left: item.x * scale,
    top: item.y * scale,
    transform: 'scale(' + scale + ')',
    fontFamily: font.name,
    fontWeight: font.weight,
    fontSize: font.size,
    lineHeight: font.line + 'px',
    padding: item.kind === 'sticky' || item.fontSize ? '10px' : '0 5px',
    textAlign: font.center ? 'center' : 'left',
    color: item.kind === 'sticky' ? '#23212b' : ink(item, undefined, dark),
  }
}

export function EaselEditor({ doc }: { doc: Easel }) {
  const root = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const titleInput = useRef<HTMLTextAreaElement>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [active, select] = useState<ID>()
  const [editing, edit] = useState<ID>()
  const [preview, show] = useState<EaselObject>()
  const [guides, align] = useState<Guide[]>([])
  const [link, writeLink] = useState('')
  const [alt, describe] = useState<{ item: EaselObject; text: string }>()
  const [over, hover] = useState<ID>()
  const drag = useRef<Drag | null>(null)
  const state = useUI()
  const { space } = current(state)
  const dark =
    state.data.settings.appearance === 'auto' ? state.dark : state.data.settings.appearance === 'dark'
  const palette = space.theme.palette ?? primaryPalette(space.theme.colors[0])
  const tones = siteColors(palette, dark)
  const usable = state.options.mode !== 'incognito'
  const history = useEaselHistory(doc.id)
  const objects = elements(doc)
  const title = preview?.id === headingId ? preview : heading(doc)
  const picked = preview ?? objects.find((o) => o.id === active)
  const writing = editing && editing !== headingId ? objects.find((o) => o.id === editing) : undefined
  const camera = useEaselCamera(preview ? [...objects, preview] : objects)
  const { canvas, surface, view, level, point, center, reveal, zoom } = camera
  const { scale, width } = view
  const hovered = objects.find((o) => o.id === over)
  const hoverBox = hovered && screenFrame(hovered, view)
  const live = useLiveCards(doc)
  useStage(canvas, view, doc, dark, preview, editing, guides, live.images)
  useLayoutEffect(() => {
    if (
      !doc.titleFrame &&
      doc.title === 'Untitled Easel' &&
      !doc.objects.length &&
      root.current?.closest('.page-frame.active')
    ) {
      titleInput.current?.focus({ preventScroll: true })
      titleInput.current?.select()
    }
  }, [])
  const focus = () => canvas.current?.focus({ preventScroll: true })
  function clear() {
    drag.current = null
    show(undefined)
    align([])
  }
  function choose(key: Tool) {
    focus()
    select(undefined)
    edit(undefined)
    clear()
    if (key === 'image') {
      setTool('select')
      picker.current?.click()
    } else setTool(key)
  }
  function revert(redo: boolean) {
    clear()
    focus()
    edit(undefined)
    select(undefined)
    setTool('select')
    history.revert(redo)
  }
  function insert(item: EaselObject, editing = false) {
    if (!history.latest()) return
    const next = bounded(item)
    history.put(next, editing)
    select(next.id)
    setTool('select')
    if (editing) edit(next.id)
    else focus()
    reveal(next)
  }
  function remove(item: EaselObject) {
    history.remove(item.id)
    select(undefined)
    edit(undefined)
    focus()
  }
  async function picture(
    file: File | undefined,
    p?: Point,
    source?: EaselObject['source'],
    href?: string,
  ) {
    if (!usable || (!file && !href)) return
    const data = file ? await importImage(file) : await imageInfo(href!)
    const target = p ?? center()
    insert({
      id: uid(),
      kind: 'image',
      color: '#fff',
      ...data,
      source,
      x: target.x - data.width / 2,
      y: target.y - data.height / 2,
    })
  }

  function addLink(url: string, p = center()) {
    const href = webURL(url)?.href
    if (!href) return
    const width = 459,
      height = 324
    const id = uid()
    insert({
      id,
      kind: 'link',
      href,
      text: href,
      color: '#3139fb',
      width,
      height,
      x: p.x - width / 2,
      y: p.y - height / 2,
    })
    if (usable) void history.previewLink(id).catch(() => {})
    writeLink('')
  }
  function addText(text: string, p = center()) {
    const href = webURL(text.trim())
    if (href && !/[\r\n]/.test(text.trim())) {
      addLink(href.href, p)
      return
    }
    if (!text) return
    insert(
      reflow({
        id: uid(),
        kind: 'text',
        shade: 'black',
        color: '#000000',
        width: 283,
        height: 22,
        text,
        style: 'body',
        x: p.x - 141.5,
        y: p.y - 12,
      }),
    )
  }
  async function copy(item: EaselObject, cut = false) {
    const drawing = item.kind !== 'text' && item.kind !== 'link'
    let image
    if (drawing) {
      const data = document.createElement('canvas')
      const ratio = Math.min(2, 2800 / Math.max(item.width + 8, item.height + 8))
      data.width = Math.ceil((item.width + 8) * ratio)
      data.height = Math.ceil((item.height + 8) * ratio)
      const ctx = data.getContext('2d')!
      ctx.scale(ratio, ratio)
      const images = await illustrations({ ...doc, objects: [item] })
      draw(ctx, { ...item, x: 4, y: 4 }, { palette: doc.palette, images, dark })
      image = data.toDataURL()
    }
    await request('copyEaselItem', { doc: doc.id, id: item.id, image })
    if (cut && history.latest()?.updated === doc.updated) remove(item)
  }
  async function paste(point?: Point) {
    const clip = await request('pasteEaselItem', doc.id)
    if (clip.item) {
      const item = duplicate(clip.item)
      if (point) {
        item.x = point.x - item.width / 2
        item.y = point.y - item.height / 2
      }
      insert(item)
    } else if (clip.image && usable) {
      const data = new Uint8Array(clip.image)
      await picture(new File([data], 'Pasted image.png', { type: 'image/png' }), point)
    } else if (clip.text) addText(clip.text, point)
  }

  function hit(p: Point) {
    return objects.findLast((item) => contains(item, p, scale))
  }
  async function menu(p: Point) {
    const item = hit(p)
    select(item?.id)
    const action = await request('menu', {
      items: easelMenu(doc, item, !!item && live.enabled.has(item.id), state.options.mode === 'browser'),
    })
    const present = history.latest()
    if (!action || !present) return
    if (action === 'paste') return paste(p)
    if (action === 'vibrant' || action === 'chill')
      return history.save((d) => {
        d.palette = action
      })
    if (action === 'guides')
      return history.save((d) => {
        d.guides = d.guides === false
      })
    if (!item || !elements(present).some((o) => o.id === item.id)) return
    const url = item.source?.url ?? item.href
    if (action === 'live') live.toggle(item)
    if (action === 'open' && url && webURL(url)) openURL(url)
    if (action === 'source' && url && webURL(url)) {
      await request('clipboard', { text: url })
      toast('URL copied')
    }
    if (action === 'front' || action === 'back')
      history.save((d) => {
        const index = d.objects.findIndex((o) => o.id === item.id)
        if (index === -1) return
        const [o] = d.objects.splice(index, 1)
        if (action === 'front') d.objects.push(o)
        else d.objects.unshift(o)
      })
    if (action === 'alt') describe({ item, text: item.alt ?? '' })
    if (action === 'thumbnail')
      history.save((d) => {
        d.thumbnail = d.thumbnail === item.id ? undefined : item.id
      })
    if (action === 'duplicate') insert(duplicate(item))
    if (action === 'cut' || action === 'copy') return copy(item, action === 'cut')
    if (action === 'delete') remove(item)
  }

  function start(e: PointerEvent, handle?: Handle) {
    if (e.button !== 0 && e.button !== 1) return
    e.preventDefault()
    e.stopPropagation()
    const p = point(e)
    const pan = tool === 'hand' || e.button === 1 || spaceKey.current
    const item = !pan && tool === 'select' ? (handle ? picked : hit(p)) : undefined
    focus()
    if (!item && !pan && tool === 'select') {
      select(undefined)
      edit(undefined)
      return
    }
    if (
      !pan &&
      item?.kind === 'link' &&
      item.href &&
      p.x > item.x + item.width - 52 &&
      p.y > item.y + item.height - 54
    ) {
      if (webURL(item.href)) openURL(item.href)
      return
    }
    if (
      !pan &&
      item?.source &&
      !handle &&
      item.id === over &&
      p.y <= item.y + 36 / scale &&
      p.x > item.x + item.width - 40 / scale
    ) {
      if (webURL(item.source.url)) openURL(item.source.url)
      return
    }
    if (!pan && (tool === 'text' || tool === 'sticky')) {
      const sticky = tool === 'sticky'
      const block: EaselObject = {
        id: uid(),
        kind: tool,
        x: p.x,
        y: p.y,
        width: sticky ? 180 : 283,
        height: sticky ? 180 : 18,
        color: sticky ? '#ffe580' : '#000000',
        shade: sticky ? undefined : 'black',
        text: '',
        style: 'body',
      }
      insert(block, true)
      return
    }
    const kind = tool === 'select' || tool === 'hand' ? 'pen' : tool
    const shade = defaultShade(kind)
    const subject: EaselObject = item ?? {
      ...p,
      id: uid(),
      kind,
      width: 1,
      height: 1,
      color: shadeColor(shade),
      shade,
    }
    const shapePoints = (subject.kind === 'pen' || subject.kind === 'arrow') && !item ? [p] : undefined
    drag.current = {
      item: subject,
      origin: p,
      pointer: camera.screenPoint(e),
      pan,
      create: !item,
      handle,
      points: shapePoints,
      interactive: !!item && active === item.id && !handle && live.images.has(item.id),
    }
    canvas.current!.setPointerCapture(e.pointerId)
    if (!pan) select(subject.id)
  }

  function move(e: PointerEvent<HTMLCanvasElement>) {
    const g = drag.current,
      p = point(e)
    if (!g) {
      const hitItem = tool === 'select' ? hit(p) : undefined
      const key = picked && cornerAt(picked, p, scale)
      hover(hitItem?.id)
      e.currentTarget.style.cursor =
        tool === 'hand' || spaceKey.current
          ? 'grab'
          : tool === 'text'
            ? 'text'
            : tool !== 'select'
              ? 'crosshair'
              : key
                ? cursor(key)
                : hitItem?.kind === 'link' ||
                    (hitItem?.source &&
                      p.x > hitItem.x + hitItem.width - 40 / scale &&
                      p.y < hitItem.y + 36 / scale)
                  ? 'pointer'
                  : hitItem
                    ? 'move'
                    : 'default'
      return
    }
    if (g.pan) {
      const next = camera.screenPoint(e)
      surface.current?.scrollBy(g.pointer.x - next.x, g.pointer.y - next.y)
      g.pointer = next
      return
    }
    const dx = p.x - g.origin.x,
      dy = p.y - g.origin.y
    if (!g.moved && Math.hypot(dx, dy) * scale < 2) return
    g.moved = true
    let result: EaselObject
    let lines: Guide[] = []
    if (g.handle) {
      result = resize(g.item, g.handle, dx, dy, e.shiftKey)
      if (result.kind === 'text') result = reflow(result)
    } else if (g.create) {
      if (g.points) {
        if (g.item.kind === 'pen') g.points.push(p)
        else g.points[1] = p
        result = fitPoints(g.item, g.points)
      } else result = placedShape(g.item, p, e.shiftKey)
    } else {
      result = { ...g.item, x: g.item.x + dx, y: g.item.y + dy }
      if (doc.guides !== false && !e.metaKey && !e.ctrlKey) {
        const snap = snapped(result, objects, scale)
        result = snap.item
        lines = snap.guides
      }
    }
    g.next = bounded(result)
    show(g.next)
    align(lines)
  }
  function finish() {
    const g = drag.current
    clear()
    if (!g || g.pan) return
    if (g.interactive && !g.moved) {
      live.click(g.item, g.origin.x, g.origin.y)
      return
    }
    let next = g.next
    if (!next && g.create) {
      const item = g.item
      if (item.kind === 'pen' || item.kind === 'arrow') {
        const end = { x: g.origin.x + 140, y: g.origin.y - 70 }
        next = fitPoints(item, item.kind === 'arrow' ? [g.origin, end] : [g.origin])
      } else next = placedShape(item, g.origin)
    }
    if (next) history.put(bounded(next))
    if (g.create && g.item.kind !== 'pen') setTool('select')
  }

  const spaceKey = useRef(false)
  function key(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    const primary = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    const toolKey = !primary && !e.altKey && drawingKey(k)
    if (toolKey && (usable || toolKey !== 'image')) {
      choose(toolKey)
    } else if (k === 'escape') {
      if (drag.current) clear()
      else if (tool === 'select' && !picked && root.current?.closest('.page-frame.peek')) return
      else choose('select')
    } else if (primary && !e.altKey && k === 'z') revert(e.shiftKey)
    else if (primary && !e.altKey && k === 'v') void paste().catch(notifyError)
    else if (primary && !e.altKey && (k === 'x' || k === 'c') && picked)
      void copy(picked, k === 'x').catch(notifyError)
    else if (primary && !e.altKey && k === 'd' && picked) insert(duplicate(picked))
    else if (!primary && k === ' ') spaceKey.current = true
    else if ((k === 'backspace' || k === 'delete') && picked) remove(picked)
    else if (k === 'enter' && picked && (picked.kind === 'text' || picked.kind === 'sticky')) {
      if (picked.id === headingId) titleInput.current?.focus()
      else edit(picked.id)
    } else if (k === 'enter' && picked?.kind === 'link' && picked.href && webURL(picked.href))
      openURL(picked.href)
    else if (k.startsWith('arrow') && picked) {
      const amount = e.shiftKey ? 10 : 1
      const moved = bounded({
        ...picked,
        x: picked.x + (k === 'arrowleft' ? -amount : k === 'arrowright' ? amount : 0),
        y: picked.y + (k === 'arrowup' ? -amount : k === 'arrowdown' ? amount : 0),
      })
      history.put(moved)
      reveal(moved)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  useLayoutEffect(() => {
    const el = root.current!
    const command = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      if (id === 'zoomIn') zoom(1.25)
      if (id === 'zoomOut') zoom(0.8)
      if (id === 'resetZoom') zoom(0)
      if (id === 'undo' || id === 'redo') revert(id === 'redo')
      if (id === 'save') void exportEasel(doc).catch(notifyError)
      if (id === 'reload') live.refresh()
      if (id === 'share') el.querySelector<HTMLButtonElement>('.easel-share')?.click()
    }
    const drop = (e: Event) => {
      const data = (e as CustomEvent<{ clientX: number; clientY: number; url: string }>).detail
      if (webURL(data.url)) addLink(data.url, point(data))
    }
    el.addEventListener('arc:easel-drop', drop)
    el.addEventListener('arc:easel', command)
    return () => {
      el.removeEventListener('arc:easel-drop', drop)
      el.removeEventListener('arc:easel', command)
    }
  })

  function editor(item: EaselObject, title: boolean) {
    return (
      <textarea
        key={item.id}
        ref={title ? titleInput : undefined}
        wrap="soft"
        aria-label={title ? 'Easel title' : item.kind === 'sticky' ? 'Sticky note text' : 'Easel text'}
        className={title ? 'easel-title' : 'canvas-text'}
        autoFocus={!title}
        value={item.text ?? ''}
        maxLength={title ? 200 : 100000}
        style={{
          ...textStyle(item, scale, dark),
          left: item.x * scale + Math.max(0, (width - scale * 1000) / 2),
          // Only the active editor floats above the canvas. At rest the
          // title participates in drawing, hit testing and dragging.
          opacity: editing === item.id ? 1 : 0,
          pointerEvents: editing === item.id && tool === 'select' ? 'auto' : 'none',
        }}
        onFocus={() => {
          edit(item.id)
          select(item.id)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (
            e.key === 'Escape' ||
            (e.key === 'Enter' && (title || e.ctrlKey || e.metaKey)) ||
            e.key === 'Tab'
          ) {
            e.preventDefault()
            e.stopPropagation()
            focus()
          }
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
            e.preventDefault()
            e.stopPropagation()
          }
        }}
        onChange={(e) => history.put(reflow({ ...item, text: e.target.value }), true)}
        onBlur={(e) => {
          if (!e.currentTarget.value.trim()) {
            if (title) history.put(reflow({ ...item, text: 'Untitled Easel' }), true)
            else if (item.kind === 'text') history.remove(item.id, true)
          }
          edit(undefined)
          history.endTyping()
        }}
      />
    )
  }
  return (
    <div
      ref={root}
      data-easel-id={doc.id}
      className={
        'easel-editor' +
        (state.drag?.easel === doc.id ? ' easel-drop' : '') +
        (dark ? ' easel-night' : '')
      }
      style={
        {
          '--page-color': tones.background,
          '--tools-color': tones.backgroundExtra,
          '--tools-ink': tones.foregroundPrimary,
          '--tools-active': dark
            ? 'color-mix(in srgb, ' + tones.focus.slice(0, 7) + ' 81%, ' + tones.backgroundExtra + ')'
            : tones.foregroundTertiary,
        } as CSSProperties
      }
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) {
          void picture(e.dataTransfer.files[0], point(e)).catch(notifyError)
          return
        }
        const text =
          e.dataTransfer
            .getData('text/uri-list')
            .split('\n')
            .find((line) => line.trim() && !line.startsWith('#')) ?? e.dataTransfer.getData('text/plain')
        if (text) addText(text.slice(0, 100000), point(e))
      }}
      onDragOver={(e) => e.preventDefault()}
    >
      <div ref={surface} className="easel-scroll" onScroll={camera.updateScroll}>
        <div className="easel-paper" style={camera.paper}>
          <canvas
            ref={canvas}
            tabIndex={0}
            aria-label="Easel canvas"
            data-live={live.images.size || undefined}
            style={{ width, height: view.height }}
            onPointerDown={(e) =>
              start(e, tool === 'select' && picked ? cornerAt(picked, point(e), scale) : undefined)
            }
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={clear}
            onLostPointerCapture={clear}
            onPointerLeave={() => hover(undefined)}
            onKeyDown={key}
            onKeyUp={(e) => {
              if (e.key === ' ') spaceKey.current = false
            }}
            onBlur={() => {
              spaceKey.current = false
            }}
            onDoubleClick={(e) => {
              const item = hit(point(e))
              if (item?.kind === 'link' && item.href && webURL(item.href)) openURL(item.href)
              if (item?.kind === 'text' || item?.kind === 'sticky') {
                select(item.id)
                if (item.id === headingId) titleInput.current?.focus({ preventScroll: true })
                else edit(item.id)
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              focus()
              void menu(point(e)).catch(notifyError)
            }}
            onPaste={(e) => {
              e.preventDefault()
              void paste().catch(notifyError)
            }}
            onCut={(e) => {
              if (picked) {
                e.preventDefault()
                void copy(picked, true).catch(notifyError)
              }
            }}
            onCopy={(e) => {
              if (picked) {
                e.preventDefault()
                void copy(picked).catch(notifyError)
              }
            }}
            title={
              hovered?.kind === 'link'
                ? [...new Set([hovered.text, hovered.href].filter(Boolean))].join('\n')
                : undefined
            }
          />
          {title && editor(title, true)}
          {writing && editor(writing, false)}
        </div>
      </div>
      {picked && tool === 'select' && (
        <SelectionFrame
          item={picked}
          doc={doc}
          view={view}
          dark={dark}
          moving={!!preview}
          start={start}
          change={(item) => {
            history.put(item)
            if (!editing) focus()
          }}
        />
      )}
      {hovered?.source && hoverBox && !preview && (
        <div
          className="easel-source"
          style={{ left: hoverBox.x, top: hoverBox.y, width: hoverBox.width }}
        >
          {live.enabled.has(hovered.id) && (
            <strong className="easel-live">{live.images.has(hovered.id) ? 'Live' : 'Loading…'}</strong>
          )}
          <span className="truncate">{hovered.source.title || hovered.source.url}</span>
          <ArrowUpRight size={16} />
        </div>
      )}
      <EaselTools
        doc={doc}
        tool={tool}
        choose={choose}
        duplicate={
          picked
            ? () => {
                edit(undefined)
                insert(duplicate(picked))
              }
            : undefined
        }
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        revert={revert}
        scale={level}
        zoom={zoom}
        insert={(href, title, url, layout) =>
          void picture(
            undefined,
            undefined,
            webURL(url) ? { url, title, ...layout } : undefined,
            href,
          ).catch(notifyError)
        }
      />
      {tool === 'link' && (
        <form
          className="easel-link"
          onSubmit={(e) => {
            e.preventDefault()
            const url = asAddress(link)
            if (url && webURL(url)) addLink(url)
          }}
        >
          <input
            className="field"
            placeholder="Paste a URL"
            autoFocus
            value={link}
            onChange={(e) => writeLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                choose('select')
              }
            }}
          />
          <button className="primary" disabled={!asAddress(link)}>
            Add
          </button>
        </form>
      )}
      {live.prompt}
      {alt && (
        <DialogSheet
          variant="rename"
          title={alt.item.alt ? 'Edit Alt Text' : 'Add Alt Text'}
          action="Save"
          onCancel={() => describe(undefined)}
          onConfirm={() => {
            history.put({ ...alt.item, alt: alt.text.trim() || undefined })
            describe(undefined)
          }}
        >
          <input
            className="field"
            aria-label="Alt text"
            maxLength={1000}
            value={alt.text}
            onChange={(e) => describe({ ...alt, text: e.target.value })}
          />
        </DialogSheet>
      )}
      <input
        ref={picker}
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          void picture(e.target.files?.[0]).catch(notifyError)
          e.target.value = ''
        }}
      />
    </div>
  )
}
