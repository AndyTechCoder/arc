import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SettingsSurface } from './SettingsDialog'
import { DefaultSiteIcon, RecentIcon } from './SiteSummary'

// Long imported lists should request local icons only around the viewport.
// A domain pattern has no single origin, so it always uses the globe.
const iconListeners = new WeakMap<Element, (visible: boolean) => void>()
let iconObserver: IntersectionObserver | undefined
export function SiteListIcon({
  profileId,
  site,
  template,
}: {
  profileId: string
  site?: string
  template?: string
}) {
  const node = useRef<HTMLSpanElement>(null)
  const [visible, show] = useState(false)
  useEffect(() => {
    const current = node.current
    if (!current || !site) return
    iconObserver ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) iconListeners.get(entry.target)?.(entry.isIntersecting)
      },
      { rootMargin: '96px' },
    )
    iconListeners.set(current, show)
    iconObserver.observe(current)
    return () => {
      iconObserver?.unobserve(current)
      iconListeners.delete(current)
    }
  }, [site])
  return (
    <span className="ws-exception-icon" ref={node}>
      {site && visible ? (
        <RecentIcon key={profileId + site} profileId={profileId} origin={site} template={template} />
      ) : (
        <DefaultSiteIcon />
      )}
    </span>
  )
}

export function SiteActionsMenu({
  anchor,
  offset = 0,
  site,
  children,
  dismiss,
}: {
  anchor: HTMLButtonElement
  offset?: number
  site: string
  children: ReactNode
  dismiss: () => void
}) {
  const host = useContext(SettingsSurface)?.current
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = menu.current
    if (!host || !box) return
    const position = () => {
      const area = host.getBoundingClientRect()
      const button = anchor.getBoundingClientRect()
      const viewport = anchor.closest('main')?.getBoundingClientRect()
      if (
        !anchor.isConnected ||
        (viewport && (button.top >= viewport.bottom || button.bottom <= viewport.top))
      ) {
        dismiss()
        return
      }
      const width = box.offsetWidth,
        height = box.offsetHeight
      // Like a Chromium action menu, place the popup on whole CSS
      // pixels even when the centered subpage starts between them.
      const x = Math.round(button.right - area.left - width)
      const y = Math.round(button.top - area.top) + offset
      const top = y + height + 4 <= area.height ? y : Math.round(button.bottom - area.top - height)
      box.style.left = Math.max(4, Math.min(x, area.width - width - 4)) + 'px'
      box.style.top = Math.max(4, Math.min(top, area.height - height - 4)) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(host)
    observer.observe(box)
    position()
    box.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    const outside = (e: Event) => {
      if (e.target instanceof Node && !box.contains(e.target) && !anchor.contains(e.target)) dismiss()
    }
    // The browser may scroll a focused button into view just after its
    // click. Follow that final movement unless the button leaves the pane.
    const scroll = (e: Event) => {
      if (e.target instanceof Node && host.contains(e.target) && !box.contains(e.target)) position()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    host.addEventListener('scroll', scroll, true)
    window.addEventListener('blur', dismiss)
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      host.removeEventListener('scroll', scroll, true)
      window.removeEventListener('blur', dismiss)
    }
  }, [host, anchor, dismiss, offset])
  if (!host) return null
  return createPortal(
    <div
      ref={menu}
      className="ws-rule-menu"
      role="menu"
      aria-label={'Site actions for ' + site}
      onKeyDown={(e) => {
        if (e.isDefaultPrevented() || e.nativeEvent.isComposing) return
        if (e.key === 'Escape' || e.key === 'Tab') {
          if (e.key === 'Escape') e.preventDefault()
          e.stopPropagation()
          dismiss()
          anchor.focus({ preventScroll: true })
          return
        }
        const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        let next = -1
        if (e.key === 'ArrowDown') next = (index + 1) % buttons.length
        else if (e.key === 'ArrowUp') next = (index + buttons.length - 1) % buttons.length
        else if (e.key === 'Home') next = 0
        else if (e.key === 'End') next = buttons.length - 1
        else if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key.length === 1 && e.key !== ' ') {
          next = buttons.findIndex((b) => b.textContent?.toLowerCase().startsWith(e.key.toLowerCase()))
        }
        if (next < 0) return
        e.preventDefault()
        e.stopPropagation()
        buttons[next]?.focus()
      }}
    >
      {children}
    </div>,
    host,
  )
}
