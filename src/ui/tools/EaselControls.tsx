import { mediaUrl } from '../../shared/libraryMedia'
import { type PointerEvent, useEffect, useRef, useState } from 'react'
import {
  Check,
  Minus,
  Plus,
  UserRoundPlus,
  Copy,
  Undo2,
  Redo2,
  Hand,
  Link,
  StickyNote,
} from 'lucide-react'
import type { Easel, EaselObject, Shade, EaselFace } from '../../shared/types'
import {
  cursor,
  shadeColor,
  shades,
  textFaces,
  headingId,
  pointsOf,
  shape,
  textStyles,
  type Frame,
  type Point,
  type Handle,
} from '../../shared/easel'
import { drawingColors, textTools } from '../../shared/easelControls'
import { IconButton } from '../common/Controls'
import { request, isMac, notifyError, useUI } from '../store'
import { shareEasel } from './easelDocument'
import { reflow } from './easelDrawing'

export type Tool = EaselObject['kind'] | 'select' | 'hand'
const tools = [
  ['select', 'Pointer'],
  ['image', 'Image'],
  ['text', 'Text'],
  ['ellipse', 'Ellipse'],
  ['rectangle', 'Rectangle'],
  ['arrow', 'Arrow'],
  ['pen', 'Freehand'],
] as const
export type DrawingTool = (typeof tools)[number][0]
const letters: Record<DrawingTool, string> = {
  select: 'v',
  image: 'i',
  text: 't',
  ellipse: 'o',
  rectangle: 'r',
  arrow: 'a',
  pen: 'p',
}
export function drawingKey(key: string) {
  return tools.find(([name]) => letters[name] === key.toLowerCase())?.[0]
}
interface DrawingProps {
  tool: Tool
  choose: (key: DrawingTool) => void
  duplicate?: () => void
  captures?: { open: boolean; toggle: () => void; canInsert: boolean }
}
const marks = {
  select: <path d="M5.6 1.85v15.2l3.14-3.2 3.86 6.56 3.23-1.85-3.86-6.43 4.18-.1Z" />,
  image: (
    <>
      <rect x="3.25" y="2.86" width="15.1" height="15.1" rx="1.85" />
      <circle cx="8.1" cy="7.65" r="1.25" />
      <path d="m6.1 17.8 7.36-8.15a1.16 1.16 0 0 1 1.72.02l3.1 3.5" />
    </>
  ),
  text: (
    <path
      strokeWidth="1.74"
      d="M2.84 15.9 8.25 4.02a3 3 0 0 1 5.49 0l5.44 11.89c1.18 2.9-2.57 4.95-4.1 2.2l-1.16-2.7H8.04l-1.18 2.7c-1.46 2.71-5.25.74-4.02-2.21ZM9.85 10.8h2.36l-1.2-3Z"
    />
  ),
  ellipse: <circle cx="11" cy="11" r="7.12" />,
  rectangle: <rect x="3.97" y="3.97" width="14.06" height="14.06" strokeLinejoin="miter" />,
  arrow: (
    <>
      <path d="M3.52 18.95 14.7 7.85" />
      <path d="M10 6.2 19.32 3.55 16.63 12.85Z" stroke="none" fill="currentColor" />
    </>
  ),
  pen: (
    <path d="m11.12 16.9-6.1-6.46c-2.25-2.63-.57-3.38 1.64-2.07l5.28 3.09c1.65.95 2.76.4 1.53-1.21l-2.21-2.82c-1.13-1.43-.39-2.19 1.11-1.46l4.06 2.1c1.14.61 1.7.13.9-1.08l-1.55-2.2" />
  ),
}

function DrawingIcon({ tool }: { tool: DrawingTool }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 22 22"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      {marks[tool]}
    </svg>
  )
}

export function DrawingButtons({ tool, choose, duplicate, captures }: DrawingProps) {
  return (
    <>
      {tools.map(([key, label]) => {
        const extra = key === 'image' && captures
        return (
          <IconButton
            key={key}
            label={label}
            aria-keyshortcuts={letters[key]}
            data-key={key !== 'select' ? letters[key] : undefined}
            data-tip={extra ? 'Image · Right-click for more tools' : label}
            className={tool === key || (extra && extra.open) ? 'chosen' : ''}
            aria-pressed={tool === key}
            aria-expanded={extra ? extra.open : undefined}
            disabled={!!extra && !extra.canInsert}
            onContextMenu={
              extra
                ? (e) => {
                    e.preventDefault()
                    extra.toggle()
                  }
                : undefined
            }
            onClick={() => choose(key)}
          >
            <DrawingIcon tool={key} />
          </IconButton>
        )
      })}
      {captures && (
        <>
          <span className="drawing-rule" />
          <IconButton label="Duplicate" disabled={!duplicate} onClick={duplicate}>
            <Copy size={18} strokeWidth={1.9} />
          </IconButton>
        </>
      )}
    </>
  )
}
const labels: Record<Shade, string> = {
  black: 'Black',
  white: 'White',
  gray: 'Gray',
  lightGreen: 'Light Green',
  darkGreen: 'Dark Green',
  yellow: 'Yellow',
  pink: 'Pink',
  red: 'Red',
  lightBlue: 'Light Blue',
  darkBlue: 'Dark Blue',
  purple: 'Purple',
}
const faces: Record<EaselFace, string> = { clean: 'Clean', hip: 'Hip', fancy: 'Fancy', mono: 'Mono' }
const handles: Handle[] = ['nw', 'ne', 'sw', 'se']
const positions: Record<Exclude<Handle, 'start' | 'end'>, [number, number]> = {
  nw: [0, 0],
  ne: [1, 0],
  sw: [0, 1],
  se: [1, 1],
  n: [0.5, 0],
  e: [1, 0.5],
  s: [0.5, 1],
  w: [0, 0.5],
}

interface View {
  width: number
  height: number
  scale: number
  offset: Point
}
export function screenFrame(item: Frame, view: View) {
  const { offset, scale } = view
  return {
    x: offset.x + scale * item.x,
    y: offset.y + scale * item.y,
    width: item.width * scale,
    height: item.height * scale,
  }
}
interface Controls {
  view: View
  doc: Pick<Easel, 'palette'>
  item: EaselObject
  dark: boolean
  moving: boolean
  floating?: boolean
  captionAction?: (action: 'face' | 'larger' | 'smaller') => EaselObject
  change: (item: EaselObject) => void
  start: (e: PointerEvent, handle: Handle) => void
}
export function SelectionFrame({
  view,
  doc,
  item,
  dark,
  moving,
  floating,
  captionAction,
  change,
  start,
}: Controls) {
  const frame = screenFrame(item, view)
  const { x, y, width: w, height: h } = frame
  if (x + w < 0 || y + h < 0 || x > view.width || y > view.height) return null
  const arrow = item.kind === 'arrow',
    link = item.kind === 'link',
    text = item.kind === 'text'
  const corners = arrow ? (['start', 'end'] as Handle[]) : link ? [] : handles
  const edges: Handle[] =
    text || item.kind === 'rectangle' || item.kind === 'ellipse' || item.kind === 'sticky'
      ? ['n', 'e', 's', 'w']
      : []
  const colorPicker = shape(item.kind) && !moving
  const selected = item.shade ?? shades.find((key) => shadeColor(key, doc.palette, dark) === item.color)
  const screen = floating ? { width: innerWidth, height: innerHeight } : undefined
  const colors = drawingColors(frame, view, screen)
  const font = textTools(frame, view, screen)
  const chosen = item.style ?? 'body'
  const step = textStyles.indexOf(chosen)
  const next = (dir: 1 | -1) =>
    change(
      captionAction
        ? captionAction(dir > 0 ? 'larger' : 'smaller')
        : reflow({ ...item, style: textStyles[step + dir], fontSize: undefined }),
    )
  async function chooseFace() {
    if (captionAction) return change(captionAction('face'))
    const value = await request('menu', {
      items: textFaces.map((face) => ({
        id: face,
        label: faces[face],
        checked: (item.face ?? 'clean') === face,
      })),
    })
    if (value && textFaces.includes(value as EaselFace))
      change(reflow({ ...item, face: value as EaselFace, fontSize: undefined }))
  }
  const controls = pointsOf(item)
  return (
    <>
      <div
        className={'easel-frame ' + item.kind + (moving ? ' dragging' : '')}
        data-object={item.id}
        style={{ left: x, top: y, width: w, height: h }}
      >
        {!moving &&
          [...edges, ...corners].map((key) => {
            const pt = key === 'start' || key === 'end' ? controls[key === 'start' ? 0 : 1] : undefined
            if (!pt && (key === 'start' || key === 'end')) return null
            const [fx, fy] = key === 'start' || key === 'end' ? [0, 0] : positions[key]
            const edge = edges.includes(key)
            return (
              <i
                key={key}
                data-handle={key}
                className={edge ? (fx === 0.5 ? 'h-edge' : 'v-edge') : 'corner'}
                style={{
                  left: pt ? (pt.x - item.x) * view.scale : fx * w,
                  top: pt ? (pt.y - item.y) * view.scale : fy * h,
                  cursor: cursor(key),
                }}
                onPointerDown={(e) => start(e, key)}
              />
            )
          })}
      </div>
      {colorPicker && (
        <div
          role="group"
          className={'easel-colors ' + colors.side}
          aria-label="Drawing Color"
          style={{
            left: colors.x,
            top: colors.y,
            ...(colors.scale < 1 && { scale: colors.scale, transformOrigin: 'top left' }),
          }}
          onPointerDown={(e) => e.preventDefault()}
        >
          {floating && (
            <span
              className="color-tip"
              style={
                colors.side === 'right' || colors.side === 'left'
                  ? { top: Math.max(13, Math.min(58, y + h / 2 - colors.y)) }
                  : { left: Math.max(13, Math.min(169, x + w / 2 - colors.x)) }
              }
            />
          )}
          {shades.map((name) => {
            const label =
              labels[dark && name === 'black' ? 'white' : dark && name === 'white' ? 'black' : name]
            const color = shadeColor(name, doc.palette, dark)
            return (
              <button
                key={name}
                type="button"
                aria-label={label}
                data-tip={label}
                style={{
                  background: color,
                  color: [
                    '#ffffff',
                    '#bbbbbb',
                    '#ffd335',
                    '#d0d87f',
                    '#f2c2ac',
                    '#34e895',
                    '#00c7f3',
                    '#ff994e',
                  ].includes(color)
                    ? '#101017'
                    : 'white',
                }}
                aria-pressed={name === selected}
                onClick={() => change({ ...item, shade: name, color: shadeColor(name, doc.palette) })}
              >
                {name === selected && <Check size={13} strokeWidth={3.3} />}
              </button>
            )
          })}
        </div>
      )}
      {text && !moving && (
        <div
          className="easel-font"
          role="group"
          aria-label={item.id === headingId ? 'Title style' : 'Text style'}
          style={{ left: font.x, top: font.y }}
          onPointerDown={(e) => e.preventDefault()}
        >
          <IconButton
            label="Increase text size"
            disabled={step >= textStyles.length - 1}
            onClick={() => next(1)}
          >
            <Plus size={floating ? 14 : 17} strokeWidth={floating ? 2.5 : 2.9} />
          </IconButton>
          <IconButton label="Typeface" onClick={() => void chooseFace()}>
            Aa
          </IconButton>
          <IconButton label="Decrease text size" disabled={!step} onClick={() => next(-1)}>
            <Minus size={floating ? 14 : 17} strokeWidth={floating ? 2.5 : 2.9} />
          </IconButton>
        </div>
      )}
    </>
  )
}
interface ToolbarProps {
  doc: Easel
  tool: Tool
  choose: (t: Tool) => void
  duplicate?: () => void
  canUndo: boolean
  canRedo: boolean
  revert: (redo: boolean) => void
  scale: number
  zoom: (amount: number) => void
  insert: (
    image: string,
    title: string,
    url: string,
    layout?: import('../../shared/capture').CaptureLayout,
  ) => void
}
export function EaselTools({
  doc,
  tool,
  choose,
  duplicate,
  canUndo,
  canRedo,
  revert,
  scale,
  zoom,
  insert,
}: ToolbarProps) {
  const [open, setOpen] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function dismiss(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      bar.current?.querySelector<HTMLButtonElement>('[aria-expanded]')?.focus()
    }
    window.addEventListener('keydown', dismiss, true)
    return () => window.removeEventListener('keydown', dismiss, true)
  }, [open])
  const captures = useUI((s) => s.data.media)
  const usable = useUI((s) => s.options.mode !== 'incognito')
  const available = captures.filter((m) => m.profileId === doc.profileId).slice(0, 15)
  async function share(button: HTMLButtonElement) {
    const rect = button.getBoundingClientRect()
    const point = { x: Math.round(rect.x), y: Math.round(rect.bottom) }
    const choice = await request('menu', {
      items: [
        ...(isMac() ? [{ id: 'share', label: 'Share Image…' }] : []),
        { id: 'copy', label: 'Copy as Image' },
        {},
        { id: 'png', label: 'Export as Image…' },
        { id: 'html', label: 'Export as Web Page…' },
      ],
      point,
    })
    if (choice) await shareEasel(doc, choice, point)
  }
  function useTool(next: Tool) {
    setOpen(false)
    choose(next)
  }
  return (
    <>
      <div ref={bar} className="easel-bar" role="toolbar" aria-label="Easel tools">
        <DrawingButtons
          tool={tool}
          choose={useTool}
          duplicate={duplicate}
          captures={{ open, toggle: () => setOpen(!open), canInsert: usable }}
        />
      </div>
      {open && (
        <>
          <div className="easel-tool-catcher" onPointerDown={() => setOpen(false)} />
          <div className="easel-attachments" role="group" aria-label="More Easel tools">
            {available.length > 0 && (
              <div className="easel-photos">
                {available.map((m) => (
                  <button
                    key={m.id}
                    aria-label={'Insert ' + m.name}
                    data-tip={m.name}
                    onClick={() => {
                      setOpen(false)
                      insert('arc-media://' + m.id, m.name, m.url, m.layout)
                    }}
                  >
                    <img draggable={false} alt="" src={mediaUrl(m, true)} />
                  </button>
                ))}
              </div>
            )}
            <div className="easel-extras">
              <IconButton label="Sticky Note" onClick={() => useTool('sticky')}>
                <StickyNote size={17} />
              </IconButton>
              <IconButton label="Link" onClick={() => useTool('link')}>
                <Link size={17} />
              </IconButton>
              <IconButton label="Pan" onClick={() => useTool('hand')}>
                <Hand size={17} />
              </IconButton>
              <span />
              <IconButton label="Undo" disabled={!canUndo} onClick={() => revert(false)}>
                <Undo2 size={17} />
              </IconButton>
              <IconButton label="Redo" disabled={!canRedo} onClick={() => revert(true)}>
                <Redo2 size={17} />
              </IconButton>
            </div>
            <div className="easel-zoom">
              <IconButton label="Zoom Out" onClick={() => zoom(0.8)}>
                <Minus size={15} />
              </IconButton>
              <button aria-label="Reset Easel Zoom" onClick={() => zoom(0)}>
                {Math.round(scale * 100)}%
              </button>
              <IconButton label="Zoom In" onClick={() => zoom(1.25)}>
                <Plus size={15} />
              </IconButton>
            </div>
          </div>
        </>
      )}
      <IconButton
        label="Share Easel"
        className="easel-share"
        onClick={(e) => void share(e.currentTarget).catch(notifyError)}
      >
        <UserRoundPlus size={18} />
      </IconButton>
    </>
  )
}
