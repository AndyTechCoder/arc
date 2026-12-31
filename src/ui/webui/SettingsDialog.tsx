import {
  createContext,
  useContext,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { pulseDialog } from './dialogPulse'

// Chromium's settings dialogs are modal inside one page. Placing these
// on the shell document's top layer would also block the sidebar, Peek
// controls and every other pane in a split.
export const SettingsSurface = createContext<RefObject<HTMLDivElement | null> | null>(null)
function buttons(panel: HTMLElement) {
  const visible = [...panel.querySelectorAll<HTMLElement>('button, input, select, [tabindex]')].filter(
    (node) => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0,
  )
  // A named radio group contributes one tab stop. In particular, Shift+Tab
  // from a checked radio cannot escape through a preceding unchecked row.
  const groups = new Map<string, HTMLInputElement>()
  for (const node of visible) {
    if (
      node instanceof HTMLInputElement &&
      node.type === 'radio' &&
      node.name &&
      (node.checked || !groups.has(node.name))
    )
      groups.set(node.name, node)
  }
  return visible.filter(
    (node) =>
      !(node instanceof HTMLInputElement && node.type === 'radio' && node.name) ||
      groups.get(node.name) === node,
  )
}
type Props = {
  title: string
  className: string
  close: () => void
  anchor?: Element
  children: ReactNode
}
export function SettingsDialog({ title, className, children, close, anchor }: Props) {
  const surface = useContext(SettingsSurface)
  // A direct link can open a dialog on the very first render, before
  // its Settings page ref is populated.
  const [host, mount] = useState(surface?.current)
  useEffect(() => {
    mount(surface?.current)
  }, [surface])
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const current = panel.current
    if (!host || !current) return
    const focus = document.activeElement
    const behind = [...host.children].filter(
      (el): el is HTMLElement => el instanceof HTMLElement && !el.inert && !el.contains(current),
    )
    for (const el of behind) el.inert = true
    ;(
      current.querySelector<HTMLElement>('[data-initial-focus]') ??
      buttons(current)[0] ??
      current
    ).focus({ preventScroll: true })
    return () => {
      for (const el of behind) el.inert = false
      if (
        current.contains(document.activeElement) &&
        focus instanceof HTMLElement &&
        host.contains(focus)
      )
        focus.focus({ preventScroll: true })
    }
  }, [host])
  useLayoutEffect(() => {
    const current = panel.current
    if (!anchor || !current || !host) return
    const position = () => {
      const surface = host.getBoundingClientRect()
      const rect = anchor.getBoundingClientRect()
      const { offsetWidth: w, offsetHeight: h } = current
      const x = Math.min(rect.right - surface.left - w, surface.width - w - 8)
      const bottom = rect.bottom - surface.top
      const y = bottom + h + 8 <= surface.height ? bottom : rect.top - surface.top - h
      current.style.left = Math.max(8, x) + 'px'
      current.style.top = Math.max(8, Math.min(surface.height - h - 8, y)) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(host)
    observer.observe(current)
    position()
    return () => observer.disconnect()
  }, [host, anchor])
  if (!host) return null
  return createPortal(
    <div
      className="ws-shade"
      onPointerDown={anchor ? undefined : (e) => pulseDialog(e, panel.current)}
      onMouseDown={
        anchor
          ? (e) => {
              if (e.target === e.currentTarget) e.preventDefault()
            }
          : undefined
      }
      onClick={
        anchor
          ? (e) => {
              if (e.target === e.currentTarget) close()
            }
          : undefined
      }
    >
      <div
        role="dialog"
        aria-label={title}
        className={className}
        tabIndex={-1}
        ref={panel}
        onKeyDown={(e) => {
          // Page dialogs own text and focus traversal. Browser shortcuts
          // such as New Window still belong to the surrounding window.
          if ((e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) return
          e.stopPropagation()
          if (e.nativeEvent.isComposing || e.defaultPrevented) return
          if (e.key === 'Escape') {
            e.preventDefault()
            close()
          }
          if (e.key !== 'Tab') return
          const items = buttons(e.currentTarget)
          const first = items.at(0)
          const last = items.at(-1)
          if (
            e.target === e.currentTarget ||
            (e.target instanceof HTMLElement &&
              e.target.matches('[data-initial-focus][tabindex="-1"]')) ||
            e.target === (e.shiftKey ? first : last)
          ) {
            e.preventDefault()
            ;(e.shiftKey ? last : first)?.focus()
          }
        }}
      >
        {children}
      </div>
    </div>,
    host,
  )
}
