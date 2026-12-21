import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { Expand, Columns2, PhoneOff, X } from 'lucide-react'
import type { ID, Page, Tab } from '../../shared/types'
import { toolbarPalette } from '../../shared/toolbar'
import { documentURL, webURL } from '../../shared/urls'
import { previewText } from '../../shared/linkPreview'
import { beginPaneDrag } from './paneDrag'
import { paneGap, paneLengths, previewPaneOrder, slideDivider } from '../../shared/splitLayout'
import { pulse } from '../common/haptics'
import { previewWeights, type SplitDrop } from '../../shared/splitDrop'
import { MAX_PANES, tabById } from '../../shared/workspace'
import { current, dismiss, pageById, pendingSplit, update, useUI, usesToolbar } from '../store'
import { IconButton } from '../common/Controls'
import { closePeek, promote, changeActivePage, openBar, leavePlayer } from './navigation'
import { LoadingBar } from './LoadingBar'
import { watchPeekSwipe } from './peekSwipe'
import { WebPage } from './WebPage'
import { animatePeek, expandPeek, measureBackdrop, stopPeekMotion } from './peekMotion'
import { NavControls, PageToolbar, PeekToolbar } from './Toolbar'
import { InternalPage } from './InternalPage'

interface Layout {
  axis: Tab['axis']
  lengths: number[]
}
function origin({ lengths }: Layout, index: number) {
  return lengths.slice(0, index).reduce((sum, width) => sum + width + paneGap, 0)
}
function geometry(target: Layout, index: number): CSSProperties {
  const start = origin(target, index)
  const span = target.lengths[index]
  return target.axis === 'vertical' ? { top: start, height: span } : { left: start, width: span }
}
function seam(target: Layout, index: number) {
  const start = origin(target, index) - paneGap
  return target.axis === 'vertical' ? { top: start } : { left: start }
}
function Divider({ tab, index, layout }: { tab: Tab; index: number; layout: Layout }) {
  const vertical = tab.axis === 'vertical'
  const edge = seam(layout, index)
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    const parent = e.currentTarget.parentElement!
    const bounds = parent.getBoundingClientRect()
    const start = vertical ? e.clientY : e.clientX
    const length = vertical ? bounds.height : bounds.width
    let snapped = false
    let displaced = false
    e.currentTarget.setPointerCapture(e.pointerId)
    parent.classList.add('resizing')
    function move(e: globalThis.PointerEvent) {
      const next = vertical ? e.clientY : e.clientX
      const delta = next - start
      if (Math.abs(delta) >= 6) displaced = true
      const result = slideDivider(
        tab.weights,
        tab.axis,
        length,
        index,
        delta,
        displaced,
        devicePixelRatio,
      )
      if (result.snapped && !snapped) pulse('snap')
      snapped = result.snapped
      update((s) => {
        const item = tabById(s.data, tab.id)
        if (item && item.pages.length === tab.pages.length && item.axis === tab.axis)
          item.weights = result.weights
      })
    }
    function end() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('blur', end)
      parent.classList.remove('resizing')
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('blur', end)
  }
  return (
    <div
      className={'split-divider ' + (vertical ? 'vertical' : 'horizontal')}
      role="separator"
      aria-label="Resize Split View"
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      style={edge}
      onPointerDown={begin}
      onDoubleClick={() =>
        update((s) => {
          const current = tabById(s.data, tab.id)!
          current.weights = current.pages.map(() => 1 / current.pages.length)
        })
      }
    >
      <i />
    </div>
  )
}

function LinkPreview({ id, peek, little }: { id: string; peek: boolean; little: boolean }) {
  const status = useUI((s) =>
    s.status?.pageId === id && !s.drag && !s.panel && !s.library ? s.status : undefined,
  )
  const keys = useUI((s) => (s.status?.pageId === id ? s.linkKeys : undefined))
  const settings = useUI((s) => s.data.settings)
  if (!status) return null
  const url = webURL(status.url)
  if (!url) return null
  const { address, suffix } = previewText(url, keys, {
    optionLittle: settings.optionLittle,
    shiftPeek: settings.shiftPeek,
    peekPage: peek,
    little,
  })
  return (
    <div className={'status-pill' + (status.leaving ? ' leaving' : '')} aria-hidden="true">
      {suffix && <span>Open </span>}
      <bdi className={suffix ? 'destination' : undefined} dir="ltr">
        {address}
      </bdi>
      {suffix && <span>{' ' + suffix}</span>}
    </div>
  )
}

import { developer } from './site'
function Frame({
  page,
  visible,
  peek,
  split,
  style,
  active,
}: {
  page: Page
  visible: boolean
  peek: boolean
  split: boolean
  style: CSSProperties
  active: boolean
}) {
  const sharing = useUI((s) => s.sharing.some((share) => share.sharedPage === page.id))
  const fullscreen = useUI((s) => s.mediaFullscreen)
  const little = useUI((s) => s.options.mode === 'little')
  const dev = useUI((s) => !peek && developer(page, s))
  const showToolbar = useUI(usesToolbar)
  const easelPeek = peek && page.url.startsWith('arc://easel/')
  // With View → Show Toolbar off, the sidebar already follows the Peek.
  // Even above a split or a developer page, avoid a second URL field.
  const toolbar = !little && !easelPeek && (showToolbar || (!peek && (dev || split))) && !fullscreen
  const showing = visible && (!fullscreen || fullscreen === page.id)
  const className = [
    'page-frame',
    showing ? 'visible' : 'sleep',
    split ? 'split' : '',
    active ? 'active' : '',
    peek ? 'peek' : '',
    dev ? 'dev' : '',
  ].join(' ')
  function activate(e: PointerEvent<HTMLElement>) {
    if (!split) return
    update((s) => {
      const tab = current(s).tab
      if (tab) changeActivePage(s, tab, page.id)
    })
    beginPaneDrag(e, page.id)
  }
  return (
    <section
      aria-hidden={!showing}
      data-page={page.id}
      data-sharing={sharing || undefined}
      className={className}
      style={style}
      onPointerDownCapture={activate}
    >
      {toolbar &&
        (peek ? <PeekToolbar page={page} /> : <PageToolbar page={page} dev={dev} split={split} />)}
      {documentURL(page.url) ? (
        <WebPage id={page.id} visible={showing} />
      ) : (
        <InternalPage page={page} visible={showing} />
      )}
      {showing && <LinkPreview id={page.id} peek={peek} little={little} />}
    </section>
  )
}

export function Panes() {
  const s = useUI()
  const { tab: selected, page, status } = current(s)
  // The strip lies over the underlying card's toolbar in borderless
  // fullscreen. A Peek can be loading but does not reach the top edge.
  const base = current(s).primary
  const lightInk =
    s.fullscreen && s.layout.sidebarHidden && base
      ? developer(base, s) || toolbarPalette(base.toolbarColor).dark
      : undefined
  const drop = s.drag?.split
  const bar = pendingSplit(s)
  const offer: SplitDrop | undefined =
    bar && selected && selected.pages.length < MAX_PANES
      ? {
          surface: 'pane',
          kind: 'insert',
          axis: bar.mode === 'split' ? 'horizontal' : 'vertical',
          count: 1,
          index: bar.before ? 0 : selected.pages.length,
          tabId: selected.id,
        }
      : undefined
  const preview = drop?.surface === 'pane' ? drop : offer
  const tab = preview ? tabById(s.data, preview.tabId) : selected
  const inserting = preview?.kind === 'insert'
  const split = !!(tab && (tab.pages.length > 1 || offer) && !s.mediaFullscreen)
  const surface = useRef<HTMLElement>(null)
  const axis = preview?.axis ?? tab?.axis ?? 'horizontal'
  const [extent, resize] = useState(0)
  const measuring = split || !!preview
  useLayoutEffect(() => {
    if (!measuring) return
    const area = surface.current!
    const measure = () => resize(axis === 'vertical' ? area.clientHeight : area.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(area)
    return () => observer.disconnect()
  }, [axis, measuring])
  const target =
    tab && measuring
      ? {
          axis,
          lengths: paneLengths(
            preview ? previewWeights(preview, tab) : tab.weights,
            axis,
            extent,
            devicePixelRatio,
          ),
        }
      : undefined
  const pane = s.drag?.pane
  const reorder =
    pane && target && pane.tabId === tab?.id
      ? {
          from: pane.from,
          offsets: previewPaneOrder(target.lengths, pane.from, pane.to),
        }
      : undefined
  const pages = s.little ? [s.little] : (tab?.pages ?? [])
  const ids = new Set([
    ...Object.keys(s.awake),
    ...pages.map((p) => p.id),
    ...(s.peek ? [s.peek.id] : []),
  ])
  // Sidebar actions may change the selected page while an element owns
  // full screen. Release the previous guest before showing its replacement.
  useLayoutEffect(() => {
    const id = s.mediaFullscreen
    if (!id || (id === page?.id && !s.library)) return
    leavePlayer(id)
  }, [s.mediaFullscreen, page?.id, s.library])
  const peekId = s.peek?.id
  useLayoutEffect(() => {
    if (!peekId || s.mediaFullscreen || !surface.current) return
    return watchPeekSwipe(surface.current, peekId, () => closePeek('backdrop'))
  }, [peekId, s.mediaFullscreen])
  const priorPeek = useRef<ID | undefined>(undefined)
  useLayoutEffect(() => {
    const old = priorPeek.current
    priorPeek.current = peekId
    const area = surface.current
    if (!area) return
    if (s.mediaFullscreen) return stopPeekMotion(area)
    if (peekId) return measureBackdrop(area)
    if (old && old === page?.id && !split) expandPeek(area, old)
    return
  }, [peekId, page?.id, split, s.mediaFullscreen])
  useLayoutEffect(() => {
    const area = surface.current
    if (!area || !peekId || s.mediaFullscreen) return
    if (s.peekNew === peekId) void animatePeek(peekId)
    return () => stopPeekMotion(area)
  }, [peekId, s.peekNew])
  return (
    <main
      className={
        'panes' +
        (s.peek ? ' has-peek' : '') +
        (s.drag && !s.drag.external ? ' dragging' : '') +
        (reorder ? ' reordering-pane' : '') +
        (s.mediaFullscreen ? ' media-fullscreen' : '')
      }
      ref={surface}
      aria-label="Browser content"
      onPointerDownCapture={() => {
        if (s.library)
          update((d) => {
            d.library = undefined
          })
      }}
    >
      {page && status && !s.mediaFullscreen && (
        <LoadingBar
          key={'progress-' + page.id}
          lightInk={lightInk}
          status={status}
          animations={s.data.settings.animations}
        />
      )}
      {!pages.length && (
        <div className="empty-page" onDoubleClick={() => openBar()}>
          {s.options.mode === 'incognito' && (
            <div className="private-page">
              <h1>Incognito</h1>
              <p>
                Tabs and browsing history in this window disappear when you close it. Files you download
                stay on this device.
              </p>
            </div>
          )}
        </div>
      )}
      {s.peek && !s.mediaFullscreen && (
        <div className="peek-backdrop" onClick={() => void closePeek('backdrop')} />
      )}
      {[...ids].map((id) => {
        const item = pageById(s, id)
        if (!item) return null
        const index = pages.findIndex((p) => p.id === id)
        const peek = s.peek?.id === id
        const visible = peek || index !== -1
        const shifted = inserting && index >= preview.index ? index + preview.count : index
        const style: CSSProperties = index !== -1 && target ? geometry(target, shifted) : {}
        if (reorder && target && index !== -1) {
          if (index === reorder.from) {
            style.zIndex = 24
            style.translate = 'var(--grab-x) var(--grab-y)'
            style.transformOrigin = 'var(--grab-origin)'
          } else {
            const offset = reorder.offsets[index] - origin(target, index) + 'px'
            style.translate = target.axis === 'vertical' ? '0 ' + offset : offset + ' 0'
          }
        }
        return (
          <Frame
            key={id}
            page={item}
            visible={visible}
            active={!offer && id === page?.id}
            peek={peek || Object.values(s.parked).some((p) => p.id === id)}
            split={split && index !== -1}
            style={style}
          />
        )
      })}
      {reorder && target && (
        <div
          className="split-preview pane-gap"
          aria-hidden
          style={
            target.axis === 'vertical'
              ? { top: reorder.offsets[reorder.from], height: target.lengths[reorder.from] }
              : { left: reorder.offsets[reorder.from], width: target.lengths[reorder.from] }
          }
        />
      )}
      {split &&
        !reorder &&
        !inserting &&
        tab!.pages
          .slice(1)
          .map((p, i) => <Divider key={'handle' + p.id} tab={tab!} layout={target!} index={i + 1} />)}
      {s.peek && !s.mediaFullscreen && (
        <div className="peek-tools">
          <IconButton
            label={
              s.peekClose?.reason === 'call'
                ? 'Hang up'
                : s.peekClose
                  ? 'Confirm Close Peek'
                  : 'Close Peek'
            }
            action="close"
            className={'peek-close' + (s.peekClose ? ' confirm' : '')}
            onClick={() => void closePeek()}
          >
            {s.peekClose?.reason === 'call' ? <PhoneOff size={15} /> : <X size={17} />}
            <span aria-hidden={!s.peekClose}>Confirm</span>
          </IconButton>
          <IconButton label="Expand Peek" action="moveHere" onClick={() => promote()}>
            <Expand size={16} />
          </IconButton>
          {!s.peek.url.startsWith('arc://easel/') && (
            <IconButton label="Open in Split View" onClick={() => promote(s.spaceId, 'horizontal')}>
              <Columns2 size={15} />
            </IconButton>
          )}
        </div>
      )}
      {offer && target && (
        <section
          className="page-frame split active pending"
          aria-label="New Split View Pane"
          style={geometry(target, offer.index)}
        >
          <div className="page-toolbar normal-toolbar">
            <div className="toolbar-left">
              <NavControls />
            </div>
            <div className="toolbar-right">
              <IconButton label="Cancel Split View" onClick={dismiss}>
                <X size={16} />
              </IconButton>
            </div>
          </div>
        </section>
      )}
      {preview &&
        !offer &&
        target &&
        Array.from({ length: inserting ? preview.count : 1 }, (_, i) => (
          <div
            key={'offer-' + i}
            aria-hidden="true"
            className={'split-preview ' + preview.kind + ' ' + preview.axis}
            style={geometry(target, preview.index + i)}
          />
        ))}
      {inserting &&
        !offer &&
        target &&
        target.lengths.slice(1).map((_, i) => {
          return (
            <div
              key={'gap-' + i}
              className={'split-divider offered ' + target.axis}
              style={seam(target, i + 1)}
            >
              <i />
            </div>
          )
        })}
    </main>
  )
}
