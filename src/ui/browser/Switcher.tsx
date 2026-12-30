import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ID, Page, Tab } from '../../shared/types'
import { tabById, titleOf } from '../../shared/workspace'
import { layoutWeights } from '../../shared/splitLayout'
import { switcherSize, switcherHighlight } from '../../shared/switcher'
import { current, request, update, useUI, type Panel } from '../store'
import { Favicon } from '../common/Icons'
import { RecordingDot, recordingIn, recordingLabel } from '../common/RecordingDot'
import { closePanel, closeSwitcherCard } from './actions'
import { focusTab } from './navigation'

type Selection = Extract<Panel, { kind: 'switcher' }>

// Frame positions from a 120 Hz recording. The card pitch in that
// capture is 318 pixels. Join the measured samples with a continuous
// velocity so the slide stays smooth at intermediate refresh rates.
const slide = [
  [0, 318, 0.333, 0.698],
  [3, 204, 0.365, 0.832],
  [7, 78, 0.499, 0.766],
  [12, 25, 0.432, 0.972],
  [16, 2, 0.639, 0.704],
  [20, 1, 0.37, 1],
  [25, 0, 0, 1],
]
function previewSlide(distance: number) {
  return slide.map(([frame, x, a, b]) => ({
    offset: frame / 25,
    transform: 'translateX(' + (x / 318) * distance + 'px)',
    easing: 'cubic-bezier(.333,' + a + ',.667,' + b + ')',
  }))
}

function PreviewIcon({ page, icon = page.pane?.icon }: { page: Page; icon?: string }) {
  if (page.favicon || icon || page.url.startsWith('arc://'))
    return <Favicon {...page} icon={icon} size={16} />
  return <i className="preview-icon" aria-hidden />
}
function recordingDescription(recording: boolean[]) {
  const panes = recording.flatMap((live, i) => (live ? [i + 1] : []))
  if (!panes.length) return
  if (recording.length === 1) return recordingLabel
  return recordingLabel + (panes.length === 1 ? ' in pane ' : ' in panes ') + panes.join(', ')
}

function Contents({
  tab,
  images,
  recording,
}: {
  tab: Tab
  images: Record<ID, string>
  recording: boolean[]
}) {
  const split = tab.pages.length > 1
  const first = tab.pages[0]
  const layout = useUI((s) => s.layout)
  const vertical = tab.axis === 'vertical'
  const span = vertical
    ? innerHeight - 20
    : innerWidth - 10 - (layout.sidebarHidden ? 10 : layout.sidebarWidth)
  const shares = layoutWeights(tab.weights, tab.axis, span, devicePixelRatio)
    .map((w) => w + 'fr')
    .join(' ')
  return (
    <>
      <div
        className={'preview-screen' + (split ? ' multiple' : '')}
        style={
          split ? (vertical ? { gridTemplateRows: shares } : { gridTemplateColumns: shares }) : undefined
        }
      >
        {tab.pages.map((page) => (
          <div className="preview-pane" key={page.id}>
            {images[page.id] ? (
              <img alt="" draggable={false} src={images[page.id]} />
            ) : page.url.startsWith('arc://') ? (
              <Favicon {...page} size={split ? 22 : 34} />
            ) : null}
          </div>
        ))}
      </div>
      {split ? (
        <div
          className="preview-icons"
          style={{ gridTemplateColumns: vertical ? 'repeat(' + tab.pages.length + ',1fr)' : shares }}
        >
          {tab.pages.map((p, i) =>
            recording[i] ? (
              <span className="preview-recording" key={p.id}>
                <PreviewIcon page={p} />
                <RecordingDot />
              </span>
            ) : (
              <PreviewIcon page={p} key={p.id} />
            ),
          )}
        </div>
      ) : (
        <div className="preview-title">
          {recording[0] && <RecordingDot />}
          <PreviewIcon page={first} icon={tab.icon} />
          <span className="truncate">{titleOf(tab)}</span>
        </div>
      )}
    </>
  )
}
export function Switcher({ panel }: { panel: Selection }) {
  const state = useUI()
  const layer = useRef<HTMLDivElement>(null)
  const [visible, show] = useState(false)
  const [images, setImages] = useState<Record<ID, string>>({})
  const [frame, measure] = useState({ w: innerWidth, h: innerHeight })
  const { scale, x, y } = switcherSize(panel.ids.length, frame.w, frame.h, devicePixelRatio)
  const { space } = current(state)
  const appearance = state.data.settings.appearance
  const highlight = switcherHighlight(
    space.theme,
    appearance === 'auto' ? state.dark : appearance === 'dark',
    'css',
  )
  const pages = panel.ids.flatMap((id) => tabById(state.data, id)?.pages.map((p) => p.id) ?? [])
  const pageKey = pages.join(',')
  const prior = useRef(panel.ids)
  useLayoutEffect(() => {
    const root = layer.current!
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const stop = () => {
      for (const motion of root.getAnimations({ subtree: true })) {
        if (motion.id === 'switcher-slide') motion.cancel()
      }
    }
    if (!state.data.settings.animations) {
      stop()
      return
    }
    reduced.addEventListener('change', stop)
    return () => {
      reduced.removeEventListener('change', stop)
      stop()
    }
  }, [state.data.settings.animations])
  useLayoutEffect(() => {
    const before = prior.current
    prior.current = panel.ids
    if (
      !state.data.settings.animations ||
      before === panel.ids ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    // React keeps each surviving card keyed by tab. A second close can
    // arrive before the first slide has settled. Leave unmoved cards on
    // their original clock and carry the trailing offset into new cards.
    let remaining = 0
    let next = before.length
    const moves: [HTMLElement, number][] = []
    layer.current?.querySelectorAll<HTMLElement>('.preview-card').forEach((card, i) => {
      const previous = before.indexOf(panel.ids[i])
      if (previous !== -1) {
        const transform = getComputedStyle(card.firstElementChild!).transform
        remaining = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41
      }
      const places = (previous === -1 ? next++ : previous) - i
      if (places > 0) moves.push([card, places * card.offsetWidth + remaining])
    })
    // The panel recenters immediately. Only the image and caption travel
    // over the stationary selection, clipped to the new panel bounds.
    for (const [card, distance] of moves) {
      for (const child of card.children) {
        for (const motion of child.getAnimations()) {
          if (motion.id === 'switcher-slide') motion.cancel()
        }
        child.animate(previewSlide(distance), 25000 / 120).id = 'switcher-slide'
      }
    }
  }, [panel.ids, state.data.settings.animations])
  useLayoutEffect(() => {
    layer.current?.focus({ preventScroll: true })
    const resize = () => measure({ w: innerWidth, h: innerHeight })
    window.addEventListener('resize', resize)
    const timer = setTimeout(() => show(true), Math.max(0, 195 - (performance.now() - panel.started)))
    return () => {
      clearTimeout(timer)
      window.removeEventListener('resize', resize)
    }
  }, [panel.started])
  useEffect(() => {
    let closed = false
    const ids = pageKey.split(',')
    // Read cached previews immediately and refresh the active surface while
    // the modifier is held. Short taps do not wait on the compositor.
    void request('previews', { ids }).then(async (cached) => {
      if (closed) return
      setImages(cached)
      const fresh = await request('previews', { ids, refreshVisible: true })
      if (!closed) setImages(fresh)
    })
    return () => {
      closed = true
    }
  }, [pageKey])
  function pick(index: number) {
    if (index !== panel.index)
      update((s) => {
        if (s.panel?.kind === 'switcher') s.panel.index = index
      })
  }
  return (
    <div
      className="switcher-layer"
      tabIndex={-1}
      ref={layer}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePanel()
        else e.preventDefault()
      }}
    >
      {visible && (
        <div
          role="listbox"
          aria-label="Recent Tabs"
          aria-activedescendant={'recent-' + panel.index}
          className="switcher"
          style={{ top: y, left: x, transform: 'scale(' + scale + ')' }}
        >
          {panel.ids.map((id, i) => {
            const tab = tabById(state.data, id)
            if (!tab) return null
            const recording = tab.pages.map(recordingIn(state, tab))
            return (
              <button
                key={id}
                id={'recent-' + i}
                className={'preview-card' + (i === panel.index ? ' picked' : '')}
                style={i === panel.index ? { backgroundColor: highlight } : undefined}
                aria-selected={i === panel.index}
                aria-label={titleOf(tab)}
                aria-description={recordingDescription(recording)}
                role="option"
                tabIndex={-1}
                onMouseMove={() => pick(i)}
                onClick={() => focusTab(id)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    pick(i)
                    closeSwitcherCard()
                  }
                }}
              >
                <Contents tab={tab} images={images} recording={recording} />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
