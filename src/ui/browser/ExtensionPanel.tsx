import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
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
import { windowCutout } from './windowMaterial'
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
  return (
    <SidePanel
      profileId={heading.profileId}
      name={heading.name}
      hostKey={heading.key}
      layered={heading.layered}
      title={heading.title}
      icon={item ? icon(item, 16) : <Puzzle size={16} />}
      focus={() => void request('extensionPanel', { op: 'focus', key: heading.key })}
      close={() => void request('extensionPanel', { op: 'close', key: heading.key })}
    />
  )
}

interface SidePanelProps {
  profileId: string
  name: string
  title?: string
  icon: ReactNode
  hostKey?: string
  layered?: boolean
  focus: () => void
  close: () => void
  children?: ReactNode
}

// An extension hosts its own WebContentsView below the header. Built-in
// panels render here and only need the space reserved beside the page.
export function SidePanel({
  profileId,
  name,
  title,
  icon,
  hostKey: key,
  layered,
  focus,
  close,
  children,
}: SidePanelProps) {
  const left = useUI((s) => s.data.profiles.find((p) => p.id === profileId)?.sidePanelRight === false)
  const direction = left ? 1 : -1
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
  const width = preview ?? preferred

  useLayoutEffect(() => {
    const panel = frame.current!
    const app = panel.closest<HTMLElement>('.app')!
    app.style.setProperty('--extension-width', width + 'px')
    if (!key)
      return () => {
        app.style.removeProperty('--extension-width')
      }
    const publish = () => {
      // While browser controls are over the panel its live document
      // sits behind this renderer. Leave the body clear, like a web tab.
      if (layered)
        windowCutout(panel, {
          x: panel.offsetLeft,
          y: panel.offsetTop + panelTop,
          width: panel.offsetWidth,
          height: panel.offsetHeight - panelTop,
          radius: 6,
          flatTop: true,
        })
      void request('extensionPanel', {
        op: 'layout',
        key,
        width: panel.offsetWidth,
        left: left ? panel.offsetLeft : undefined,
        covered:
          covered ||
          (left && app.matches('.sidebar-hidden.edge, .sidebar-toggling')) ||
          document.body.classList.contains('resizing-sidebar') ||
          document.body.classList.contains('resizing'),
      })
    }
    const size = new ResizeObserver(publish)
    size.observe(panel)
    window.addEventListener('resize', publish)
    const changes = new MutationObserver(publish)
    changes.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    // Pinning the sidebar or moving its divider changes the panel's
    // origin even when the panel itself hasn't resized.
    if (left) {
      changes.observe(app, { attributes: true, attributeFilter: ['class'] })
      const sidebar = app.querySelector(':scope > .sidebar')
      if (sidebar) size.observe(sidebar)
    }
    publish()
    return () => {
      changes.disconnect()
      size.disconnect()
      if (layered) windowCutout(panel)
      window.removeEventListener('resize', publish)
      app.style.removeProperty('--extension-width')
    }
  }, [key, width, covered, left, layered])
  useLayoutEffect(
    () => () => {
      if (drag.current) document.body.classList.remove('resizing-sidebar')
      if (key) void request('extensionPanel', { op: 'hide', key })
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
    <aside
      className="extension-panel"
      data-side={left ? 'left' : 'right'}
      ref={frame}
      aria-label={name + ' side panel'}
    >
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
                : width + direction * (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 40 : 10),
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
          setPreview(panelWidth(start.width + direction * (e.clientX - start.x)))
        }}
        onPointerUp={() => finish(true)}
        onPointerCancel={() => finish(false)}
        onLostPointerCapture={() => finish(false)}
      />
      <header style={{ height: panelTop }}>
        {icon}
        <button className="extension-panel-title" title={name} onClick={focus}>
          <bdi>{title || name}</bdi>
        </button>
        <IconButton label="Close side panel" onClick={close}>
          <X size={15} />
        </IconButton>
      </header>
      {children}
    </aside>
  )
}
