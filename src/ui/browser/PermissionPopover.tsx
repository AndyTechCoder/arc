import { Bell, CircleArrowDown, Clipboard, Keyboard, Mic, Navigation } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PopoverSurface } from '../common/PopoverSurface'
import { SystemSymbol } from '../common/SystemSymbol'
import { useUI, usesToolbar } from '../store'
import { siteAnchor } from './site'
import { siteOpening, sitePanelWidth as width } from './SiteMaterial'

interface Position {
  x: number
  y: number
  tip: number
}

// A request belongs to one renderer and one origin, even when its visual
// surface has to cross the page boundary to point at the address field.
export function PermissionPopover({ children }: { children: (attached: boolean) => ReactNode }) {
  const available = useUI((s) => s.options.mode !== 'little' && !s.peek && !s.mediaFullscreen)
  const toolbar = useUI(usesToolbar)
  const sidebar = useUI((s) => !s.layout.sidebarHidden || s.edge)
  const [position, setPosition] = useState<Position>()
  const [height, setHeight] = useState(0)
  const content = useRef<HTMLDivElement>(null)
  const app = document.querySelector('.app')

  useLayoutEffect(() => {
    if (!app || !available) {
      setPosition(undefined)
      return
    }
    let anchor: Element | undefined
    const align = () => {
      const next = siteAnchor() ?? undefined
      if (anchor !== next) {
        anchor?.removeAttribute('data-permission-open')
        anchor = next
        anchor?.setAttribute('data-permission-open', '')
      }
      if (!anchor) {
        setPosition(undefined)
        return
      }
      const rect = anchor.getBoundingClientRect()
      const field = anchor.closest('.address, .page-toolbar') ?? anchor
      const center = rect.left + rect.width / 2
      const x = Math.max(3, Math.min(center - width / 2, innerWidth - width - 3))
      const y = field.getBoundingClientRect().bottom + 9
      const tip = Math.max(14, Math.min(width - 14, center - x))
      setPosition((old) => (old && old.x === x && old.y === y && old.tip === tip ? old : { x, y, tip }))
    }
    align()
    const observer = new ResizeObserver(align)
    for (const el of app.querySelectorAll(
      '.sidebar, .address, .page-frame.active, .page-frame.active .page-toolbar, .site-trigger',
    ))
      observer.observe(el)
    observer.observe(app)
    app.addEventListener('transitionend', align)
    app.addEventListener('animationend', align)
    return () => {
      observer.disconnect()
      app.removeEventListener('transitionend', align)
      app.removeEventListener('animationend', align)
      anchor?.removeAttribute('data-permission-open')
    }
  }, [app, available, toolbar, sidebar])

  const attached = !!(app && available && position)
  useLayoutEffect(() => {
    const body = content.current
    if (!body) return
    const measure = () => setHeight(body.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(body)
    return () => observer.disconnect()
  }, [attached])
  if (!app || !available || !position) return children(false)
  const { x, y, tip } = position
  return createPortal(
    <div
      className="permission-anchor"
      style={{ ...siteOpening, left: x, top: y, width, transformOrigin: tip + 'px -11px' }}
    >
      <PopoverSurface className="site-material" tip={tip} width={width} height={height} />
      <div
        className="permission-content"
        ref={content}
        style={{ maxHeight: 'calc(100vh - ' + (y + 10) + 'px)' }}
      >
        {children(true)}
      </div>
    </div>,
    app,
  )
}

export function PermissionGlyph({ name }: { name: string }) {
  switch (name) {
    case 'media':
    case 'media:video':
      return (
        <SystemSymbol name="permissionCamera">
          <svg width="17" height="13" viewBox="0 0 17 13" aria-hidden fill="currentColor">
            <path
              fillRule="evenodd"
              d="M2.5 2h2q.6 0 .99-.75L6 .5q.33-.5 1-.5h3q.67 0 1 .5l.51.75Q11.9 2 12.5 2h2Q17 2 17 4.5v6Q17 13 14.5 13h-12Q0 13 0 10.5v-6Q0 2 2.5 2ZM8.5 3.5a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 1 0 0-7.5Zm0 1.25a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5ZM14 3.5a.75.75 0 1 0 0 1.5.75.75 0 1 0 0-1.5Z"
            />
          </svg>
        </SystemSymbol>
      )
    case 'media:audio':
      return (
        <SystemSymbol name="permissionMic">
          <Mic size={17} />
        </SystemSymbol>
      )
    case 'notifications':
      return (
        <SystemSymbol name="permissionBell">
          <Bell size={16} />
        </SystemSymbol>
      )
    case 'geolocation':
    case 'geolocation-approximate':
      return (
        <SystemSymbol name="permissionLocation">
          <Navigation size={15} fill="currentColor" />
        </SystemSymbol>
      )
    case 'automatic-downloads':
      return (
        <SystemSymbol name="permissionDownload">
          <CircleArrowDown size={16} />
        </SystemSymbol>
      )
    case 'keyboardLock':
      return (
        <SystemSymbol name="permissionKeyboard">
          <Keyboard size={17} />
        </SystemSymbol>
      )
    case 'clipboard-read':
      return (
        <SystemSymbol name="permissionClipboard">
          <Clipboard size={16} />
        </SystemSymbol>
      )
  }
  return <PermissionInfo />
}

export function PermissionInfo() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <circle cx="8" cy="3" r="1.25" />
      <path
        d="M6.25 6.4H8v6.6m-2 0h4"
        stroke="currentColor"
        fill="none"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
