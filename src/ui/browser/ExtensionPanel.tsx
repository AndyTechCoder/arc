import { useLayoutEffect, useRef, useState } from 'react'
import { X, Puzzle } from 'lucide-react'
import {
  defaultPanelWidth,
  maxPanelWidth,
  minPanelWidth,
  panelTop,
  panelWidth,
  type PanelHeading,
} from '../../shared/extensionPanel'
import { request, update, useUI } from '../store'
import { useActionIcons } from './ExtensionIcon'
import { useExtensions } from './Utility'
import { IconButton } from '../common/IconButton'

function storeWidth(width: number) {
  update((s) => {
    s.data.settings.extensionPanelWidth = panelWidth(width)
  })
}

export function ExtensionPanel({ heading }: { heading: PanelHeading }) {
  const { items } = useExtensions(heading.profileId)
  const icon = useActionIcons(heading.profileId, true, heading.tabId)
  const item = items.find((x) => x.id === heading.id)
  const preferred = useUI((s) => panelWidth(s.data.settings.extensionPanelWidth))
  const covered = useUI(
    (s) =>
      !!(
        s.panel ||
        s.sheet ||
        s.find ||
        s.editing ||
        s.drag ||
        s.peek ||
        s.permissions.length ||
        s.sidebarRing ||
        s.libraryPreview
      ),
  )
  const [preview, setPreview] = useState<number>()
  const moving = preview !== undefined
  const frame = useRef<HTMLElement>(null)
  const drag = useRef<{ x: number; width: number; id: number } | undefined>(undefined)
  const key = heading.key
  const width = preview ?? preferred

  useLayoutEffect(() => {
    const panel = frame.current!
    const app = panel.closest<HTMLElement>('.app')!
    app.style.setProperty('--extension-width', width + 'px')
    const publish = () =>
      void request('extensionPanel', {
        op: 'layout',
        key,
        width: panel.offsetWidth,
        covered:
          covered ||
          document.body.classList.contains('resizing-sidebar') ||
          document.body.classList.contains('resizing'),
      })
    const size = new ResizeObserver(publish)
    size.observe(panel)
    window.addEventListener('resize', publish)
    const changes = new MutationObserver(publish)
    changes.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    publish()
    return () => {
      changes.disconnect()
      size.disconnect()
      window.removeEventListener('resize', publish)
      app.style.removeProperty('--extension-width')
    }
  }, [key, width, covered])
  useLayoutEffect(
    () => () => {
      if (drag.current) document.body.classList.remove('resizing-sidebar')
      void request('extensionPanel', { op: 'hide', key })
    },
    [key],
  )

  function finish(save: boolean) {
    if (!drag.current) return
    drag.current = undefined
    document.body.classList.remove('resizing-sidebar')
    if (save && preview !== undefined && preview !== preferred) storeWidth(preview)
    setPreview(undefined)
  }
  useLayoutEffect(() => {
    if (!moving) return
    const cancel = () => finish(false)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        cancel()
      }
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
    }
  }, [moving])
  return (
    <aside className="extension-panel" ref={frame} aria-label={heading.name + ' side panel'}>
      <div
        role="separator"
        aria-label="Resize side panel"
        aria-orientation="vertical"
        aria-valuenow={width}
        aria-valuemin={minPanelWidth}
        aria-valuemax={maxPanelWidth}
        className="extension-panel-divider"
        tabIndex={0}
        onDoubleClick={() => storeWidth(defaultPanelWidth)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End')
            return
          e.preventDefault()
          e.stopPropagation()
          storeWidth(
            e.key === 'Home'
              ? minPanelWidth
              : e.key === 'End'
                ? maxPanelWidth
                : width + (e.key === 'ArrowLeft' ? 1 : -1) * (e.shiftKey ? 40 : 10),
          )
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || drag.current) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          const actual = frame.current!.offsetWidth
          drag.current = { id: e.pointerId, x: e.clientX, width: actual }
          document.body.classList.add('resizing-sidebar')
          setPreview(preferred)
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (start?.id !== e.pointerId) return
          setPreview(panelWidth(start.width + start.x - e.clientX))
        }}
        onPointerUp={() => finish(true)}
        onPointerCancel={() => finish(false)}
        onLostPointerCapture={() => finish(false)}
      />
      <header style={{ height: panelTop }}>
        {item ? icon(item, 16) : <Puzzle size={16} />}
        <button
          className="extension-panel-title"
          title={heading.name}
          onClick={() => void request('extensionPanel', { op: 'focus', key })}
        >
          <bdi>{heading.title || heading.name}</bdi>
        </button>
        <IconButton
          label="Close side panel"
          onClick={() => void request('extensionPanel', { op: 'close', key })}
        >
          <X size={15} />
        </IconButton>
      </header>
    </aside>
  )
}
