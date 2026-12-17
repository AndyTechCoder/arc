import { useLayoutEffect, useState, type CSSProperties, type PointerEvent } from 'react'
import { Expand, ChevronDown, ChevronUp, Columns2, X } from 'lucide-react'
import type { Page, Tab } from '../../shared/types'
import { webURL } from '../../shared/urls'
import { previewWeights } from '../../shared/splitDrop'
import { resizeSplit, tabById } from '../../shared/workspace'
import { current, liveViews, pageById, present, update, useUI } from '../store'
import { IconButton } from '../common/Controls'
import { closePeek, promote, changeActivePage, openBar } from './navigation'
import { findInPage, stopFind } from './actions'
import { LoadingBar } from './LoadingBar'
import { WebPage } from './WebPage'
import { animatePeek } from './peekMotion'
import { PageToolbar, PeekToolbar } from './Toolbar'
import { InternalPage } from './InternalPage'

function geometry(tab: Pick<Tab, 'weights' | 'axis'>, index: number): CSSProperties {
  const vertical = tab.axis === 'vertical'
  const offset = tab.weights.slice(0, index).reduce((a, b) => a + b, 0)
  const fraction = tab.weights[index]
  const n = tab.weights.length - 1
  const start = 'calc(' + offset * 100 + '% + ' + (index - offset * n) * 10 + 'px)'
  const span = 'calc(' + fraction * 100 + '% - ' + fraction * n * 10 + 'px)'
  return vertical ? { top: start, height: span } : { left: start, width: span }
}
function Divider({ tab, index }: { tab: Tab; index: number }) {
  const vertical = tab.axis === 'vertical'
  const dims = geometry(tab, index)
  const edge = vertical
    ? { top: 'calc(' + dims.top + ' - 10px)' }
    : { left: 'calc(' + dims.left + ' - 10px)' }
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    const parent = e.currentTarget.parentElement!
    const bounds = parent.getBoundingClientRect()
    const start = vertical ? e.clientY : e.clientX
    const length = (vertical ? bounds.height : bounds.width) - (tab.weights.length - 1) * 10
    const initial = tab.weights[index - 1]
    parent.classList.add('resizing')
    function move(e: globalThis.PointerEvent) {
      const next = vertical ? e.clientY : e.clientX
      update((s) => {
        const item = tabById(s.data, tab.id)
        if (item)
          resizeSplit(
            item,
            index - 1,
            initial + (next - start) / length,
            (vertical ? 100 : 150) / length,
          )
      })
    }
    function end() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      parent.classList.remove('resizing')
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
  }
  return (
    <div
      className={'split-divider ' + (vertical ? 'vertical' : 'horizontal')}
      role="separator"
      aria-label="Resize Split View"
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

function FindBar() {
  const find = useUI((s) => s.find)
  if (!find) return null
  return (
    <div className="find">
      <input
        value={find.query}
        aria-label="Find in page"
        placeholder="Find in Page"
        autoFocus
        onChange={(e) => findInPage(undefined, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') findInPage(!e.shiftKey)
        }}
      />
      <span>
        {find.query ? (find.matches ? find.current + ' of ' + find.matches : 'No results') : ''}
      </span>
      <IconButton label="Previous Match" onClick={() => findInPage(false)}>
        <ChevronUp size={15} />
      </IconButton>
      <IconButton label="Next Match" onClick={() => findInPage(true)}>
        <ChevronDown size={15} />
      </IconButton>
      <IconButton label="Close Find" onClick={stopFind}>
        <X size={14} />
      </IconButton>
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
  const prefs = useUI((s) => s.data.settings)
  const fullscreen = useUI((s) => s.mediaFullscreen)
  const little = useUI((s) => s.options.mode === 'little')
  const dev = useUI((s) => !peek && developer(page, s))
  const showToolbar = useUI((s) => s.layout.toolbar)
  const toolbar = !little && (showToolbar || dev || peek) && !fullscreen
  const showing = visible && (!fullscreen || fullscreen === page.id)
  const className = [
    'page-frame',
    showing ? 'visible' : 'sleep',
    split ? 'split' : '',
    active ? 'active' : '',
    peek ? 'peek' : '',
    dev ? 'dev' : '',
  ].join(' ')
  function activate() {
    if (!split) return
    update((s) => {
      const tab = current(s).tab
      if (tab) changeActivePage(s, tab, page.id)
    })
  }
  return (
    <section
      aria-hidden={!showing}
      data-page={page.id}
      className={className}
      style={style}
      onPointerDownCapture={activate}
    >
      {toolbar &&
        (peek ? (
          <PeekToolbar page={page} />
        ) : (
          <PageToolbar page={page} dev={dev} split={split} active={active} />
        ))}
      {webURL(page.url) ? <WebPage id={page.id} visible={showing} /> : <InternalPage page={page} />}
      {prefs.dragFromTop && !toolbar && !fullscreen && <div className="drag-from-page" />}
      {split && !toolbar && !fullscreen && (
        <button
          className="split-controls"
          aria-label="Split Controls"
          onClick={(e) => {
            activate()
            present({ kind: 'developer' }, e.currentTarget)
          }}
        >
          <i />
        </button>
      )}
    </section>
  )
}

export function Panes() {
  const s = useUI()
  const { tab: selected, page, status } = current(s)
  const drop = s.drag?.split
  const preview = drop?.surface === 'pane' ? drop : undefined
  const tab = preview ? tabById(s.data, preview.tabId) : selected
  const inserting = preview?.kind === 'insert'
  const target =
    preview && tab ? { weights: previewWeights(preview, tab), axis: preview.axis } : undefined
  const [avoid, setAvoid] = useState(false)
  const split = !!(tab && tab.pages.length > 1 && !s.expanded && !s.mediaFullscreen)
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
    void liveViews
      .get(id)
      ?.executeJavaScript('document.fullscreenElement && document.exitFullscreen()')
      .catch(() => {})
    update((d) => {
      if (d.mediaFullscreen === id) d.mediaFullscreen = undefined
    })
  }, [s.mediaFullscreen, page?.id, s.library])
  const peekId = s.peek?.id
  useLayoutEffect(() => {
    if (peekId && s.peekNew === peekId) void animatePeek(peekId)
  }, [peekId, s.peekNew])
  return (
    <main
      className={
        'panes' +
        (s.peek ? ' has-peek' : '') +
        (s.drag ? ' dragging' : '') +
        (s.mediaFullscreen ? ' media-fullscreen' : '')
      }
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
        <div className="peek-backdrop" onClick={() => void closePeek()} />
      )}
      {[...ids].map((id) => {
        const item = pageById(s, id)
        if (!item) return null
        const index = pages.findIndex((p) => p.id === id)
        const peek = s.peek?.id === id
        const visible = peek || (index !== -1 && (!s.expanded || id === s.expanded))
        const shifted = inserting && index >= preview.index ? index + preview.count : index
        const style =
          index === -1 ? {} : target ? geometry(target, shifted) : split ? geometry(tab!, index) : {}
        return (
          <Frame
            key={id}
            page={item}
            visible={visible}
            active={id === page?.id}
            peek={peek || Object.values(s.parked).some((p) => p.id === id)}
            split={split && index !== -1}
            style={style}
          />
        )
      })}
      {split &&
        !inserting &&
        tab!.pages.slice(1).map((p, i) => <Divider key={'handle' + p.id} tab={tab!} index={i + 1} />)}
      {s.peek && !s.mediaFullscreen && (
        <div className="peek-tools">
          <IconButton label="Close Peek" action="close" onClick={() => void closePeek()}>
            <X size={17} />
          </IconButton>
          <IconButton label="Expand Peek" action="moveHere" onClick={() => promote()}>
            <Expand size={16} />
          </IconButton>
          <IconButton label="Open in Split View" onClick={() => promote(s.spaceId, 'horizontal')}>
            <Columns2 size={15} />
          </IconButton>
        </div>
      )}
      {preview &&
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
        target &&
        target.weights.slice(1).map((_, i) => {
          const pos = geometry(target, i + 1)
          return (
            <div
              key={'gap-' + i}
              className={'split-divider offered ' + target.axis}
              style={
                target.axis === 'vertical'
                  ? { top: 'calc(' + pos.top + ' - 10px)' }
                  : { left: 'calc(' + pos.left + ' - 10px)' }
              }
            >
              <i />
            </div>
          )
        })}
      {s.find && <FindBar />}
      {s.status && !s.drag && !s.panel && (
        <div className={'status-pill' + (avoid ? ' right' : '')} onMouseEnter={() => setAvoid(!avoid)}>
          {s.status}
        </div>
      )}
    </main>
  )
}
