import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ID, Page, Tab } from '../../shared/types'
import { tabById, titleOf } from '../../shared/workspace'
import { layoutWeights } from '../../shared/splitLayout'
import { switcherSize, switcherHighlight } from '../../shared/switcher'
import { current, request, update, useUI, type Panel } from '../store'
import { Favicon } from '../common/Icons'
import { closePanel, closeSwitcherCard } from './actions'
import { focusTab } from './navigation'

type Selection = Extract<Panel, { kind: 'switcher' }>

function PreviewIcon({ page, icon }: { page: Page; icon?: string }) {
  if (page.favicon || icon || page.url.startsWith('arc://'))
    return <Favicon {...page} icon={icon} size={16} />
  return <i className="preview-icon" aria-hidden />
}
function Contents({ tab, images }: { tab: Tab; images: Record<ID, string> }) {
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
          {tab.pages.map((p) => (
            <PreviewIcon page={p} key={p.id} />
          ))}
        </div>
      ) : (
        <div className="preview-title">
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
  const { scale, x, y } = switcherSize(panel.ids.length, frame.w, frame.h)
  const { space } = current(state)
  const appearance = state.data.settings.appearance
  const highlight = switcherHighlight(
    space.theme,
    appearance === 'auto' ? state.dark : appearance === 'dark',
    'css',
  )
  const pages = panel.ids.flatMap((id) => tabById(state.data, id)?.pages.map((p) => p.id) ?? [])
  const pageKey = pages.join(',')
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
            return (
              <button
                key={id}
                id={'recent-' + i}
                className={'preview-card' + (i === panel.index ? ' picked' : '')}
                style={i === panel.index ? { backgroundColor: highlight } : undefined}
                aria-selected={i === panel.index}
                aria-label={titleOf(tab)}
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
                <Contents tab={tab} images={images} />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
