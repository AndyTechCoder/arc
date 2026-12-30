import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  captureLayout,
  fitCapture,
  type CapturedViewport,
  boxFor,
  centeredImage,
  cropBox,
  scaleBox,
  type Box,
  type Point,
} from '../../shared/capture'
import type { Page } from '../../shared/types'
import {
  current,
  dismiss,
  get,
  isMac,
  liveViews,
  notifyError,
  patchWorkspace,
  request,
  useUI,
  type Panel,
} from '../store'
import { guestAction } from '../browser/navigation'
import { loadImage } from './easelDrawing'
import { cropImage } from './captureImage'
import { CaptureMenu } from './CaptureMenu'
import { CaptureEdit, type CaptureLayers } from './CaptureEdit'
import { Portrait } from './Portrait'
import { shutter } from '../common/sound'

type CaptureMode = Extract<Panel, { kind: 'capture' }>
type Source = {
  image: HTMLImageElement
  frame: Box
  page: Page
  metrics?: CapturedViewport
  autoProfile?: string
}
type Target = { box: Box; image: string; from?: Box; revision?: number; layers?: CaptureLayers }

export function Capture({ panel }: { panel: CaptureMode }) {
  const page = useUI((s) => current(s).page)
  const [source, setSource] = useState<Source>()
  const [key, reload] = useState(0)
  useEffect(() => {
    if (!page) {
      dismiss()
      return
    }
    const view = liveViews.get(page.id)
    if (!view) {
      dismiss()
      return
    }
    const frame = view.getBoundingClientRect()
    // Never opt an already-open Capture into saving. An explicit setting
    // change in another window applies to the next Capture.
    const state = get()
    const autoProfile =
      state.options.mode !== 'incognito' && state.data.settings.saveCaptureToLibrary === true
        ? current(state).profile.id
        : undefined
    let canceled = false
    const capture = async () => {
      const [data, metrics] = await Promise.all([
        guestAction(panel.mode === 'full' ? 'fullCapture' : 'captureVisible', page),
        panel.mode === 'full' || panel.mode === 'portrait'
          ? undefined
          : request('captureViewport', view.getWebContentsId()).catch(() => undefined),
      ])
      if (canceled) return
      if (!data || typeof data !== 'string') {
        dismiss()
        return
      }
      const image = await loadImage(data)
      if (!canceled) setSource({ image, frame, page, metrics, autoProfile })
    }
    void capture().catch((e) => {
      if (!canceled) {
        dismiss()
        notifyError(e)
      }
    })
    return () => {
      canceled = true
    }
  }, [page?.id, key, panel.mode])
  useLayoutEffect(() => {
    if (source && panel.mode !== 'portrait') return
    const close = () => dismiss()
    window.addEventListener('resize', close)
    return () => window.removeEventListener('resize', close)
  }, [source, panel.mode])
  if (!source || page?.id !== source.page.id)
    return (
      <div className="capture-busy" onClick={dismiss}>
        {panel.mode === 'full' && <span>Capturing full page…</span>}
      </div>
    )
  const { image, frame } = source
  if (panel.mode === 'portrait') return <Portrait source={image} page={source.page} frame={frame} />
  return (
    <Region
      key={source.page.id}
      source={source}
      panel={key && panel.box ? { ...panel, box: undefined } : panel}
      retake={() => {
        setSource(undefined)
        reload((v) => v + 1)
      }}
    />
  )
}

// A preselected image opens directly in the menu. Mount the hint alongside
// the instructions so Retake can be the first opportunity to see it.
function GestureHint() {
  const [visible] = useState(() => {
    const { captureGesture, captureHintSeen } = get().data.settings
    return captureGesture && !captureHintSeen
  })
  useEffect(() => {
    if (visible)
      patchWorkspace((d) => {
        d.settings.captureHintSeen = true
      })
  }, [visible])
  if (!visible) return null
  return (
    <div className="cap-hint">
      Next time, hold {isMac() ? '⇧⌘' : 'Ctrl+Shift'} and drag your mouse to capture any time.
    </div>
  )
}

function Region({ source, panel, retake }: { source: Source; panel: CaptureMode; retake: () => void }) {
  const { page, frame, image } = source
  const whole = panel.mode === 'full' || panel.mode === 'visible'
  const previewScale = Math.min((frame.width - 34) / image.width, (frame.height - 34) / image.height)
  const [target, setTarget] = useState<Target | undefined>(() => {
    if (whole) {
      const width = image.width * previewScale,
        height = image.height * previewScale
      return {
        box: { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height },
        image: image.src,
      }
    }
    if (!panel.box) return
    const box = cropBox(scaleBox(panel.box, frame.width, frame.height), frame.width, frame.height)
    const moveImage = panel.mode === 'image'
    return {
      box: moveImage ? centeredImage(box, frame.width, frame.height) : box,
      from: moveImage ? box : undefined,
      image: cropImage(image, box, frame),
    }
  })
  const lens = useRef<HTMLDivElement>(null)
  const from = target?.from
  useEffect(() => {
    if (!from || !target || !lens.current || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    const { box } = target
    const lift = lens.current.animate(
      [
        {
          transformOrigin: 'top left',
          transform:
            'translate(' +
            (from.x - box.x) +
            'px,' +
            (from.y - box.y) +
            'px) scale(' +
            from.width / box.width +
            ')',
        },
        { transformOrigin: 'top left', transform: 'none' },
      ],
      { duration: 320, easing: 'cubic-bezier(.2,.84,.2,1.06)' },
    )
    return () => lift.cancel()
  }, [from])
  const selected = !!target
  // Page hit testing needs the original live bounds until a crop is
  // chosen. Afterwards resize only the preview, never the source image.
  const [viewport, refit] = useState(frame)
  useLayoutEffect(() => {
    const view = liveViews.get(page.id)
    const resize = () => {
      if (!selected) return dismiss()
      const rect = view?.getBoundingClientRect()
      if (rect && rect.width > 0 && rect.height > 0) refit(rect)
    }
    const observer = new ResizeObserver(resize)
    if (selected && view) observer.observe(view)
    window.addEventListener('resize', resize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [selected, page.id])
  useEffect(() => {
    if (selected) {
      shutter()
      for (const face of ['750 24px "Inter Tight"', '520 24px "EB Garamond"', '900 21px Inter'])
        void document.fonts.load(face).catch(() => {})
    }
  }, [selected])
  const [hover, setHover] = useState<Box>()
  const [drag, setDrag] = useState<Box>()
  const [editing, edit] = useState(false)
  const [keep, setKeep] = useState(true)
  const allowed = useUI(
    (s) => s.data.settings.saveCaptureToLibrary === true && current(s).profile.id === source.autoProfile,
  )
  const [autoProfile, clearAutomatic] = useState(source.autoProfile)
  // Re-enabling from another window shouldn't revive an earlier decision.
  useEffect(() => {
    if (!allowed) clearAutomatic(undefined)
  }, [allowed])
  const finish = useRef<(() => void) | null>(null)
  function done() {
    if (finish.current) finish.current()
    else dismiss()
  }
  const start = useRef<Point | undefined>(undefined)
  const pending = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const escape = useRef(false)
  useEffect(() => {
    if (!editing) {
      if (target)
        root.current
          ?.querySelector<HTMLInputElement>('.capture-menu input')
          ?.focus({ preventScroll: true })
      else root.current?.focus()
    }
    const hit = (event: Event) => {
      if (start.current || target) return
      const rect = (event as CustomEvent<Box | undefined>).detail
      setHover(
        rect
          ? cropBox(scaleBox(rect, frame.width, frame.height), frame.width, frame.height, 2)
          : undefined,
      )
    }
    const key = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        editing ||
        !target ||
        event.isComposing ||
        event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      )
        return
      event.stopImmediatePropagation()
      event.preventDefault()
      if (event.repeat) return
      if (escape.current) return done()
      root.current?.focus()
      escape.current = true
    }
    window.addEventListener('captureTarget', hit)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('captureTarget', hit)
      window.removeEventListener('keydown', key, true)
      cancelAnimationFrame(pending.current)
    }
  }, [target, editing])
  function point(e: PointerEvent) {
    return {
      x: Math.max(0, Math.min(e.clientX - frame.x, frame.width)),
      y: Math.max(0, Math.min(e.clientY - frame.y, frame.height)),
    }
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    if (fitted) {
      const x = e.clientX - viewport.x
      const y = e.clientY - viewport.y
      const b = fitted.lens
      if (x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) done()
      return
    }
    e.preventDefault()
    start.current = point(e)
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (target) return
    const p = point(e)
    if (start.current) {
      setDrag(boxFor(start.current, p))
      return
    }
    cancelAnimationFrame(pending.current)
    pending.current = requestAnimationFrame(() => {
      void liveViews
        .get(page.id)
        ?.send('capture-hit', { x: p.x / frame.width, y: p.y / frame.height })
        .catch(() => {})
    })
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (!start.current || target) return
    const rect = boxFor(start.current, point(e))
    const selection = rect.width > 3 && rect.height > 3 ? rect : hover
    start.current = undefined
    setDrag(undefined)
    if (!selection) return
    setTarget({ box: selection, image: cropImage(image, selection, frame) })
    setHover(undefined)
  }
  const fitted = target && fitCapture(frame, viewport, target.box)
  const rect = fitted?.lens ?? drag ?? hover
  const origin = fitted && {
    ...fitted.lens,
    x: fitted.lens.x + viewport.x,
    y: fitted.lens.y + viewport.y,
  }
  const resized =
    viewport.width !== frame.width ||
    viewport.height !== frame.height ||
    viewport.x !== frame.x ||
    viewport.y !== frame.y
  const position = (r: Box) => ({ left: r.x, top: r.y, width: r.width, height: r.height })
  return (
    <div
      className="capture-layer"
      role="dialog"
      aria-label="Take a Capture"
      tabIndex={-1}
      ref={root}
      onMouseDown={(e) => {
        if (e.button === 0 && e.target === e.currentTarget) done()
      }}
    >
      <div
        className={
          'capture-field' +
          (hover && !drag ? ' capture-ready' : '') +
          (target ? ' selected' : '') +
          (resized && !whole ? ' fitted' : '')
        }
        style={position(viewport)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          start.current = undefined
          setDrag(undefined)
        }}
        onMouseLeave={() => {
          if (!start.current) setHover(undefined)
        }}
        onDoubleClick={() => {
          if (target) edit(true)
        }}
      >
        <svg className="capture-filter">
          <defs>
            <filter id="capture-gray" colorInterpolationFilters="sRGB">
              <feColorMatrix
                type="matrix"
                values=".22425 .44025 .0855 0 0 .22425 .44025 .0855 0 0 .22425 .44025 .0855 0 0 0 0 0 1 0"
              />
            </filter>
          </defs>
        </svg>
        {!whole ? (
          <img
            className="cap-dim"
            style={fitted ? position(fitted.image) : undefined}
            src={image.src}
            alt=""
            draggable={false}
          />
        ) : (
          <div className="cap-cover" />
        )}
        {rect && (
          <div
            ref={lens}
            className={'cap-lens' + (hover && !drag && !target ? ' moving' : '')}
            style={position(rect)}
          >
            {target ? (
              <img alt="Selected area" draggable={false} src={target.image} />
            ) : (
              <img
                style={{
                  position: 'absolute',
                  left: -rect.x,
                  top: -rect.y,
                  width: frame.width,
                  height: frame.height,
                }}
                alt=""
                src={image.src}
                draggable={false}
              />
            )}
          </div>
        )}
        {!target && !drag && (
          <>
            <div className="cap-instructions">
              {hover ? 'Click or drag' : 'Drag'} to capture a portion of this page
            </div>
            <GestureHint />
          </>
        )}
      </div>
      {target && origin && (
        <CaptureMenu
          key={target.revision}
          finish={finish}
          automatic={
            allowed && autoProfile
              ? { keep, toggle: () => setKeep(!keep), profileId: autoProfile }
              : undefined
          }
          image={target.image}
          centered={!!target.from}
          viewport={viewport}
          editing={editing}
          layout={captureLayout(source.metrics, frame, whole ? undefined : (target.from ?? target.box))}
          frame={origin}
          page={page}
          edit={() => edit(true)}
          retake={() => {
            setKeep(true)
            if (whole || resized) retake()
            else {
              setTarget(undefined)
              escape.current = false
            }
          }}
        />
      )}
      {target && origin && editing && (
        <CaptureEdit
          src={target.layers?.original ?? target.image}
          layers={target.layers}
          origin={origin}
          done={(image, layers) => {
            edit(false)
            setTarget({
              ...target,
              image,
              layers,
              revision: (target.revision ?? 0) + Number(image !== target.image),
            })
          }}
        />
      )}
    </div>
  )
}
