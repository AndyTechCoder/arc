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
import { semanticColor } from '../../shared/gamut'
import { themeStops } from '../../shared/themes'
import { siteColors } from '../../shared/siteTheme'
import { primaryPalette } from '../../shared/colors'
import {
  applySpacing,
  spacingAt,
  stretchSpacing,
  shifted,
  type EaselSpacing,
  contains,
  cornerAt,
  cursor,
  defaultShade,
  elements,
  dragObject,
  finishObject,
  type DrawingGesture,
  heading,
  headingId,
  sampleCaption,
  shadeColor,
  snapped,
  type Point,
  type Handle,
  type Guide,
} from '../../shared/easel'
import { current, notifyError, request, toast, useUI } from '../store'
import { DialogSheet } from '../common/DialogSheet'
import { openURL } from '../browser/navigation'
import { useEaselCamera } from './easelCamera'
import { previewTarget, videoPlayer } from '../../shared/easelEmbed'
import { EaselPreview, EmbedButtons, type OpenCard } from './EaselPreview'
import { validLayout } from '../../shared/capture'
import { useLiveCards } from './liveCards'
import { useStage } from './easelStage'
import { drawingMenu, drawingPNG, duplicate } from './drawingClipboard'
import { illustrations, reflow, textOutline, textStyle } from './easelDrawing'
import { RichEditor } from './RichEditor'
import { richLinkAt } from './richText'
import { exportEasel, imageInfo, importImage, useEaselHistory } from './easelDocument'
import { drawingKey, EaselTools, screenFrame, SelectionFrame, type Tool } from './EaselControls'
import './easel.css'

interface Drag extends DrawingGesture {
  pointer: Point
  pan?: boolean
  interactive?: boolean
}
const keepPositive = (n: number) => Math.max(0, n)
function bounded(item: EaselObject) {
  return { ...item, x: keepPositive(item.x), y: keepPositive(item.y) }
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
    ...(canLive && previewTarget(item)
      ? [
          {
            id: 'browse',
            label: item.embed?.type === 'video' ? 'Play Video in Easel' : 'Browse in Easel',
          },
        ]
      : []),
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
    ...drawingMenu(item.id !== headingId),
  ]
}
export function EaselEditor({ doc }: { doc: Easel }) {
  const root = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const titleInput = useRef<HTMLTextAreaElement>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [card, setCard] = useState<OpenCard>()
  const [active, select] = useState<ID>()
  const [editing, edit] = useState<ID>()
  // A new text field starts with a selected example. Keep it outside the
  // document (and its undo stack, exports and previews) until it changes.
  const [draft, setDraft] = useState<EaselObject>()
  const textPoint = useRef<Point | undefined>(undefined)
  const [preview, show] = useState<EaselObject>()
  const [guides, align] = useState<Guide[]>([])
  const [link, writeLink] = useState('')
  const [alt, describe] = useState<{ item: EaselObject; text: string }>()
  const [spaceKey, holdSpace] = useState(false)
  const lastPointer = useRef<{ clientX: number; clientY: number } | null>(null)
  const [over, hover] = useState<ID>()
  const [overLink, hoverLink] = useState<string>()
  const drag = useRef<Drag | null>(null)
  const [cut, setCut] = useState<EaselSpacing>()
  const spacingDrag = useRef<EaselSpacing | undefined>(undefined)
  const state = useUI()
  const { space } = current(state)
  const dark =
    state.data.settings.appearance === 'auto' ? state.dark : state.data.settings.appearance === 'dark'
  const { theme } = themeStops(space.theme, dark)
  const palette = theme.palette ?? primaryPalette(theme.colors[0], theme.extended?.[0])
  const tones = siteColors(palette, dark, 'css')
  const usable = state.options.mode !== 'incognito'
  const history = useEaselHistory(doc.id)
  const objects = elements(doc)
  const title = preview?.id === headingId ? preview : heading(doc)
  const lookup = (id: ID) => (draft?.id === id ? draft : objects.find((o) => o.id === id))
  const picked = preview ?? (active ? lookup(active) : undefined)
  const writing = editing && editing !== headingId ? lookup(editing) : undefined
  const extra = preview ?? draft
  const frames = cut?.delta ? objects.map((o) => shifted(o, cut)) : objects
  const camera = useEaselCamera(extra ? [...frames, extra] : frames)
  const { canvas, surface, view, level, point, center, reveal, zoom } = camera
  const { scale, width } = view
  const hovered = objects.find((o) => o.id === over)
  const hoverBox = hovered && screenFrame(hovered, view)
  const outline =
    hovered && hovered.id !== active && !preview && tool === 'select' && !spaceKey
      ? textOutline(hovered)
      : undefined
  const hint = outline && screenFrame(outline, view)
  const live = useLiveCards(doc)
  useStage(canvas, view, doc, dark, preview, editing, guides, live.images, cut)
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
  const canBrowse = state.options.mode === 'browser'
  const cardItem = card && doc.id === card.doc ? doc.objects.find((o) => o.id === card.item) : undefined
  const showing =
    canBrowse &&
    cardItem &&
    previewTarget(cardItem) === card?.target &&
    current(state).page?.url === 'arc://easel/' + doc.id
  useLayoutEffect(() => {
    if (card && !showing) setCard(undefined)
  }, [card, showing])
  function browse(item: EaselObject) {
    const target = previewTarget(item)
    if (!canBrowse || !target) return
    clear()
    select(item.id)
    edit(undefined)
    setCard({ doc: doc.id, item: item.id, target })
  }
  function visit(item: EaselObject) {
    if (item.embed && canBrowse && previewTarget(item)) browse(item)
    else if (item.href && webURL(item.href)) openURL(item.href)
  }
  function clear() {
    if (spacingDrag.current) {
      spacingDrag.current = undefined
      setCut(undefined)
      if (canvas.current) canvas.current.style.cursor = 'default'
    }
    if (drag.current && lastPointer.current) indicate(point(lastPointer.current))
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
      embed: videoPlayer(href) ? { type: 'video', url: href } : undefined,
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
      const images = await illustrations({ ...doc, objects: [item] })
      image = drawingPNG(item, { palette: doc.palette, images, dark })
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
    const inline = item && richLinkAt(item, p)
    const action = await request('menu', {
      items: [
        ...(inline
          ? [{ id: 'open', label: 'Open Link in New Tab' }, { id: 'source', label: 'Copy Link' }, {}]
          : []),
        ...easelMenu(doc, item, !!item && live.enabled.has(item.id), state.options.mode === 'browser'),
      ],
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
    const url = inline ?? item.source?.url ?? item.href
    if (action === 'browse') browse(item)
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

  function beginText(p: Point) {
    const field = bounded({
      id: uid(),
      kind: 'text',
      x: p.x,
      y: p.y - 9,
      width: 283,
      height: 18,
      color: '#000000',
      shade: 'black',
      text: sampleCaption,
      style: 'body',
    })
    setDraft(field)
    setTool('select')
    select(field.id)
    edit(field.id)
    reveal(field)
  }

  function atMargin(p: Point) {
    const x = p.x * scale + view.offset.x
    return tool === 'select' && !spaceKey && x >= 0 && x < 30
  }
  function start(e: PointerEvent, handle?: Handle) {
    if (e.button !== 0 && e.button !== 1) return
    e.preventDefault()
    e.stopPropagation()
    const p = point(e)
    const pan = tool === 'hand' || e.button === 1 || spaceKey
    const item = !pan && tool === 'select' ? (handle ? picked : hit(p)) : undefined
    if (!handle || !draft) focus()
    if (!pan && !handle && atMargin(p)) {
      select(undefined)
      edit(undefined)
      const mark = spacingAt(objects, p.y)
      spacingDrag.current = mark
      setCut(mark)
      canvas.current!.setPointerCapture(e.pointerId)
      return
    }
    setCut(undefined)
    if (!item && !pan && tool === 'select') {
      select(undefined)
      edit(undefined)
      return
    }
    const inline = item && !handle && richLinkAt(item, p)
    if (inline && webURL(inline)) {
      openURL(inline)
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
    if (!pan && tool === 'text') return beginText(p)
    if (!pan && tool === 'sticky') {
      insert(
        {
          ...p,
          id: uid(),
          kind: 'sticky',
          width: 180,
          height: 180,
          color: '#ffe580',
          text: '',
          style: 'body',
        },
        true,
      )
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
    if (pan || (item && !handle)) canvas.current!.style.cursor = 'grabbing'
    if (pan) {
      hover(undefined)
      hoverLink(undefined)
    }
    if (!pan) select(subject.id)
  }

  function leave() {
    if (!spacingDrag.current) setCut(undefined)
    lastPointer.current = null
    hover(undefined)
    hoverLink(undefined)
  }

  function indicate(p: Point) {
    if (!canvas.current || spacingDrag.current) return
    if (atMargin(p)) {
      setCut(spacingAt(objects, p.y))
      hover(undefined)
      hoverLink(undefined)
      canvas.current.style.cursor = 'ns-resize'
      return
    }
    setCut(undefined)
    const hitItem = tool === 'select' && !spaceKey ? hit(p) : undefined
    const key = picked && cornerAt(picked, p, scale)
    hover(hitItem?.id)
    const inline = hitItem && richLinkAt(hitItem, p)
    hoverLink(inline)
    const link =
      inline ||
      hitItem?.kind === 'link' ||
      (hitItem?.source && p.x > hitItem.x + hitItem.width - 40 / scale && p.y < hitItem.y + 36 / scale)
    canvas.current.style.cursor =
      tool === 'hand' || spaceKey
        ? 'grab'
        : tool === 'text'
          ? 'text'
          : tool !== 'select'
            ? 'crosshair'
            : key
              ? cursor(key)
              : link
                ? 'pointer'
                : hitItem
                  ? 'grab'
                  : 'default'
  }

  // Scroll, zoom or switch tools under a stationary pointer.
  useLayoutEffect(() => {
    if (!drag.current && lastPointer.current) indicate(point(lastPointer.current))
  }, [tool, spaceKey, active, doc, preview, scale, view.offset.x, view.offset.y])

  function move(e: PointerEvent<HTMLCanvasElement>) {
    lastPointer.current = { clientX: e.clientX, clientY: e.clientY }
    const g = drag.current,
      p = point(e)
    if (spacingDrag.current) {
      const next = stretchSpacing(spacingDrag.current, p.y)
      spacingDrag.current = next
      setCut(next)
      return
    }
    if (!g) {
      indicate(p)
      return
    }
    if (g.pan) {
      const next = camera.screenPoint(e)
      surface.current?.scrollBy(g.pointer.x - next.x, g.pointer.y - next.y)
      g.pointer = next
      return
    }
    let result = dragObject(g, p, scale, e.shiftKey)
    if (!result) return
    let lines: Guide[] = []
    if (g.handle) result = reflow(result)
    else if (!g.create && doc.guides !== false && !e.metaKey && !e.ctrlKey) {
      const snap = snapped(result, objects, scale)
      result = snap.item
      lines = snap.guides
    }
    g.next = bounded(result)
    show(g.next)
    align(lines)
  }
  function finish() {
    const space = spacingDrag.current
    if (space) {
      clear()
      if (space.ids.size && space.delta) history.save((d) => applySpacing(d, space))
      if (lastPointer.current) indicate(point(lastPointer.current))
      return
    }
    const g = drag.current
    clear()
    if (!g || g.pan) return
    if (g.interactive && !g.moved) {
      live.click(g.item, g.origin.x, g.origin.y)
      return
    }
    const next = finishObject(g)
    if (next && next.id === draft?.id) setDraft(bounded(next))
    else if (next) history.put(bounded(next))
    if (g.create && g.item.kind !== 'pen') setTool('select')
  }

  function key(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    const primary = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    const toolKey = !primary && !e.altKey && drawingKey(k)
    // The sticky canvas can scroll on two axes at high zoom. Chromium's
    // Home alone leaves the beginning of the title off the left edge.
    const top = k === 'home' || (e.metaKey && k === 'arrowup')
    const bottom = k === 'end' || (e.metaKey && k === 'arrowdown')
    if ((top || bottom) && !e.altKey && !e.shiftKey && !drag.current && !spacingDrag.current) {
      const area = surface.current
      if (area) area.scrollTo(0, top ? 0 : area.scrollHeight)
    } else if (toolKey && (usable || toolKey !== 'image')) {
      choose(toolKey)
    } else if (k === 'escape') {
      if (drag.current || spacingDrag.current) clear()
      else if (tool === 'select' && !picked && root.current?.closest('.page-frame.peek')) return
      else choose('select')
    } else if (primary && !e.altKey && k === 'z') revert(e.shiftKey)
    else if (primary && !e.altKey && k === 'v') void paste().catch(notifyError)
    else if (primary && !e.altKey && (k === 'x' || k === 'c') && picked)
      void copy(picked, k === 'x').catch(notifyError)
    else if (primary && !e.altKey && k === 'd' && picked) insert(duplicate(picked))
    else if (!primary && k === ' ') holdSpace(true)
    else if ((k === 'backspace' || k === 'delete') && picked) remove(picked)
    else if (k === 'enter' && picked && (picked.kind === 'text' || picked.kind === 'sticky')) {
      if (picked.id === headingId) titleInput.current?.focus()
      else {
        textPoint.current = undefined
        edit(picked.id)
      }
    } else if (k === 'enter' && picked?.kind === 'link') visit(picked)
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
      if (card && id === 'reload') {
        el.querySelector<HTMLButtonElement>('.easel-preview [aria-label="Reload"]')?.click()
        return
      }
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
    const left = item.x * scale + Math.max(0, (width - scale * 1000) / 2)
    if (item.formats)
      return (
        <RichEditor
          key={item.id}
          item={item}
          dark={dark}
          palette={doc.palette}
          style={{ ...textStyle(item, scale, dark), left }}
          leave={focus}
          point={textPoint.current}
          undo={revert}
          change={(next) => history.put(reflow(next), true)}
          end={() => {
            const latest = history.latest()?.objects.find((o) => o.id === item.id)
            if (latest && !latest.text?.trim()) history.remove(item.id, true)
            edit(undefined)
            history.endTyping()
          }}
        />
      )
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
          left,
          // Only the active editor floats above the canvas. At rest the
          // title participates in drawing, hit testing and dragging.
          opacity: editing === item.id ? 1 : 0,
          pointerEvents: editing === item.id && tool === 'select' ? 'auto' : 'none',
        }}
        onFocus={(e) => {
          if (item.id === draft?.id) e.currentTarget.select()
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
        onChange={(e) => {
          const value = reflow({ ...item, text: e.target.value })
          if (item.id === draft?.id) {
            if (!value.text?.trim()) return setDraft(value)
            setDraft(undefined)
          }
          history.put(value, true)
        }}
        onBlur={(e) => {
          if (item.id === draft?.id) {
            setDraft(undefined)
            select(undefined)
          } else if (!e.currentTarget.value.trim()) {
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
          '--tools-color': semanticColor(theme, dark, 'backgroundExtra') ?? tones.backgroundExtra,
          '--tools-ink': semanticColor(theme, dark, 'foregroundPrimary') ?? tones.foregroundPrimary,
          '--tools-active': dark
            ? (semanticColor(theme, dark, 'focus') ??
              `color-mix(in srgb, color(from ${tones.focus} srgb r g b / 1) 80.75%, ${tones.backgroundExtra})`)
            : (semanticColor(theme, dark, 'foregroundTertiary') ?? tones.foregroundTertiary),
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
            onPointerEnter={(e) => {
              if (!drag.current) move(e)
            }}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={clear}
            onLostPointerCapture={clear}
            onPointerLeave={leave}
            onKeyDown={key}
            onKeyUp={(e) => {
              if (e.key === ' ') holdSpace(false)
            }}
            onBlur={() => {
              if (spacingDrag.current) clear()
              holdSpace(false)
            }}
            onDoubleClick={(e) => {
              if (tool !== 'select' || spaceKey || e.metaKey || e.ctrlKey || e.shiftKey) return
              const p = point(e)
              if (atMargin(p)) return
              const item = hit(p)
              if (!item) return beginText(p)
              if (item?.kind === 'link') visit(item)
              if (item?.kind === 'text' || item?.kind === 'sticky') {
                select(item.id)
                if (item.id === headingId) titleInput.current?.focus({ preventScroll: true })
                else {
                  textPoint.current = { x: e.clientX, y: e.clientY }
                  edit(item.id)
                }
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
                : overLink
            }
          />
          {title && editor(title, true)}
          {writing && editor(writing, false)}
        </div>
      </div>
      {cut && (
        <div
          className="easel-spacing"
          aria-hidden
          data-count={cut.ids.size}
          style={{ top: (cut.line + cut.delta) * scale + view.offset.y - 1 }}
        >
          <i />
        </div>
      )}
      {hint && (
        <div
          aria-hidden="true"
          className="easel-text-hover"
          style={{ left: hint.x, top: hint.y, width: hint.width, height: hint.height }}
        />
      )}
      {picked && tool === 'select' && (
        <SelectionFrame
          item={picked}
          doc={doc}
          view={view}
          dark={dark}
          moving={!!preview}
          start={start}
          change={(item) => {
            if (item.id === draft?.id) return setDraft(item)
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
      {canBrowse && !card && !preview && !editing && tool === 'select' && (
        <EmbedButtons objects={doc.objects} view={view} show={browse} />
      )}
      <EaselTools
        doc={doc}
        tool={tool}
        choose={choose}
        duplicate={
          picked && !draft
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
      {card && cardItem && showing && (
        <EaselPreview
          card={card}
          item={cardItem}
          view={view}
          leave={() => {
            setCard(undefined)
            if (root.current?.closest('.page-frame.active,.page-frame.peek')) focus()
          }}
        />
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
