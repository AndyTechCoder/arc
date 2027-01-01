import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { PhoneOff, X } from 'lucide-react'
import type { ID, Page, Tab } from '../../shared/types'
import { toolbarPalette } from '../../shared/toolbar'
import { documentURL } from '../../shared/urls'
import { LinkPreview } from './LinkPreview'
import { useSplitPreview } from './useSplitPreview'
import { beginPaneDrag } from './paneDrag'
import { paneGap, paneLengths, previewPaneOrder, samePaneLayout } from '../../shared/splitLayout'
import { SplitDivider, type PaneSizing } from './SplitDivider'
import { previewWeights, type SplitDrop } from '../../shared/splitDrop'
import { MAX_PANES, tabById } from '../../shared/workspace'
import {
  current,
  darkAppearance,
  dismiss,
  pageById,
  pendingSplit,
  update,
  useUI,
  usesToolbar,
} from '../store'
import { IconButton } from '../common/Controls'
import { SystemSymbol } from '../common/SystemSymbol'
import { springTiming } from '../../shared/spring'
import { closePeek, promote, changeActivePage, openBar, leavePlayer } from './navigation'
import { LoadingBar } from './LoadingBar'
import { watchPeekSwipe } from './peekSwipe'
import { WebPage } from './WebPage'
import { animatePeek, expandPeek, measureBackdrop, stopPeekMotion } from './peekMotion'
import { EmptyToolbar, NavControls, PageToolbar, PeekToolbar } from './Toolbar'
import { InternalPage } from './InternalPage'

const peekControls = {
  '--peek-hover': springTiming(0.15, 0.95, 0.18),
  '--peek-press': springTiming(0.28, 0.63, 0.42),
  '--peek-expand': springTiming(0.25, 0.8, 0.32),
} as CSSProperties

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
  const elsewhere = useUI((s) => s.awake[page.id]?.elsewhere)
  const showToolbar = useUI(
    (s) =>
      usesToolbar(s) || (s.libraryPreview?.section === 'archive' && s.libraryPreview.id === page.id),
  )
  const easelPeek = peek && page.url.startsWith('arc://easel/')
  // With View → Show Toolbar off, the sidebar already follows the Peek.
  // Even above a split or a developer page, avoid a second URL field.
  const toolbar = !little && !easelPeek && (showToolbar || (!peek && (dev || split))) && !fullscreen
  const showing = visible && (!fullscreen || fullscreen === page.id)
  const internal = !documentURL(page.url)
  const className = [
    'page-frame',
    showing ? 'visible' : 'sleep',
    split ? 'split' : '',
    active ? 'active' : '',
    peek ? 'peek' : '',
    dev ? 'dev' : '',
    elsewhere ? 'inactive-page' : '',
  ].join(' ')
  function activate(e?: PointerEvent<HTMLElement>) {
    if (!split || !showing || elsewhere) return
    if (!active)
      update((s) => {
        const tab = current(s).tab
        if (tab) changeActivePage(s, tab, page.id)
      })
    if (e) beginPaneDrag(e, page.id)
  }
  return (
    <section
      aria-hidden={!showing}
      data-page={page.id}
      data-internal={internal || undefined}
      tabIndex={internal && split ? -1 : undefined}
      data-sharing={sharing || undefined}
      className={className}
      style={style}
      onPointerDownCapture={activate}
      onFocusCapture={(e) => {
        // Keyboard navigation between panes changes the target of page
        // commands too. Dialogs in portals can belong to the whole window.
        if (e.currentTarget.contains(e.target)) activate()
      }}
    >
      {toolbar &&
        (peek ? <PeekToolbar page={page} /> : <PageToolbar page={page} dev={dev} split={split} />)}
      {!internal ? (
        <WebPage id={page.id} visible={showing} />
      ) : (
        <InternalPage page={page} visible={showing} />
      )}
      {showing && <LinkPreview id={page.id} peek={peek} little={little} />}
    </section>
  )
}

function PeekSymbol({ name }: { name: 'peekClose' | 'peekExpand' | 'peekSplit' }) {
  // Platforms without the AppKit drawing keep the same optical weight in
  // a fixed 16 pt box. The Split divider is lighter than its outside edge.
  return (
    <SystemSymbol name={name}>
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {name === 'peekClose' ? (
          <path strokeWidth="1.82" d="M2.93 2.93l10.14 10.14M2.93 13.07L13.07 2.93" />
        ) : name === 'peekExpand' ? (
          <path
            strokeWidth="1.755"
            d="M1.718 6.75V2.068H6.4M1.938 2.288L6.59 6.94M9.6 14.632h4.682V9.95M14.062 14.412L9.41 9.76"
          />
        ) : (
          <>
            <rect x="1.91" y="1.91" width="12.18" height="12.18" rx="1.39" strokeWidth="1.69" />
            <path strokeWidth="1.55" d="M8 2V14" />
          </>
        )}
      </svg>
    </SystemSymbol>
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
      ? developer(base, s) || toolbarPalette(base.toolbarColor, darkAppearance(s)).dark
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
  const [sizing, previewSize] = useState<PaneSizing>()
  const target =
    tab && measuring
      ? {
          axis,
          lengths: paneLengths(
            preview
              ? previewWeights(preview, tab)
              : sizing && samePaneLayout(sizing.tab, tab)
                ? sizing.weights
                : tab.weights,
            axis,
            extent,
            devicePixelRatio,
          ),
        }
      : undefined
  useSplitPreview(
    surface,
    tab,
    drop,
    extent,
    s.data.settings.animations &&
      !s.mediaFullscreen &&
      !s.peek &&
      !s.library &&
      !s.panel &&
      !s.drag?.pane &&
      !sizing,
  )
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
        (s.libraryPreview && !s.mediaFullscreen ? ' library-preview' : '') +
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
          {usesToolbar(s) && !['little', 'settings'].includes(s.options.mode) && <EmptyToolbar />}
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
          .map((p, i) => (
            <SplitDivider
              key={'handle' + p.id}
              tab={tab!}
              lengths={target!.lengths}
              style={seam(target!, i + 1)}
              index={i + 1}
              preview={previewSize}
            />
          ))}
      {s.peek && !s.mediaFullscreen && (
        <div className="peek-tools" style={peekControls}>
          <IconButton
            label={
              s.peekClose?.reason === 'call'
                ? 'Hang up'
                : s.peekClose
                  ? 'Confirm Close Peek'
                  : 'Close Peek'
            }
            action="close"
            data-tip={s.peekClose ? undefined : 'Close'}
            className={'peek-close' + (s.peekClose ? ' confirm' : '')}
            onClick={() => void closePeek()}
          >
            <span className="peek-dismiss-icon">
              {s.peekClose?.reason === 'call' ? <PhoneOff size={15} /> : <PeekSymbol name="peekClose" />}
            </span>
            <span className="peek-confirm" aria-hidden={!s.peekClose}>
              Confirm
            </span>
          </IconButton>
          <IconButton label="Expand Peek" data-tip="Expand" action="moveHere" onClick={() => promote()}>
            <PeekSymbol name="peekExpand" />
          </IconButton>
          {!s.libraryPreview && !s.peek.url.startsWith('arc://easel/') && (
            <IconButton
              label="Open in Split View"
              data-tip="Add To Split"
              onClick={() => promote(s.spaceId, 'horizontal')}
            >
              <PeekSymbol name="peekSplit" />
            </IconButton>
          )}
        </div>
      )}
      {offer && target && (
        <section
          className="page-frame split pending"
          aria-label="New Split View Pane"
          style={geometry(target, offer.index)}
        >
          <div className="page-toolbar normal-toolbar">
            <div className="toolbar-left">
              <NavControls />
            </div>
            <span className="pending-address truncate" aria-hidden="true">
              Search or Enter URL…
            </span>
            <div className="toolbar-right">
              <IconButton className="close-split" label="Cancel Split View" onClick={dismiss}>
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
