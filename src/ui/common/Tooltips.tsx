import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { keyFor, shortcutText } from '../../shared/commands'
import { profileFor } from '../../shared/workspace'
import { get, isMac, useUI } from '../store'

type Tip = {
  element: HTMLElement
  text: string
  shortcut?: string
  profile?: string
  anchor: 'space' | 'library' | 'cursor' | 'control' | 'profile-help' | 'little' | 'conflict'
  x: number
  y: number
  fading?: boolean
}

function describe(element: HTMLElement, x: number, y: number): Tip | undefined {
  const s = get()
  const { space, tip, tipAction, tipCursor, dock } = element.dataset
  const rect = element.getBoundingClientRect()
  const centerX = rect.x + rect.width / 2
  const centerY = rect.y + rect.height / 2
  if (space && element.matches('.space-dot')) {
    const index = s.data.spaces.findIndex((v) => v.id === space)
    const target = s.data.spaces[index]
    if (!target) return
    const profile = profileFor(s.data, target)
    return {
      element,
      text: target.name,
      profile: profile.name,
      shortcut: index < 9 ? (isMac() ? 'Ctrl+' : 'Alt+') + (index + 1) : undefined,
      anchor: 'space',
      x: centerX,
      y: centerY - 19.75 - 28,
    }
  }
  if (dock === 'library')
    return {
      element,
      text: 'View Library',
      shortcut: keyFor('library', s.data.settings.shortcuts),
      anchor: 'library',
      x: centerX + 19.5,
      y: centerY - 14,
    }
  if (!tip) return
  if (element.hasAttribute('data-tip-conflict')) {
    const row = element.closest('.shortcut-row')?.getBoundingClientRect()
    return {
      element,
      text: tip,
      anchor: 'conflict',
      x: (row?.right ?? rect.right) - 52,
      y: rect.top - 4,
    }
  }
  if (element.hasAttribute('data-tip-profile'))
    return { element, text: tip, anchor: 'profile-help', x: centerX + 12, y: centerY + 11 }
  const shortcut = tipAction
    ? keyFor(tipAction, s.data.settings.shortcuts, s.platform === 'darwin')
    : element.dataset.tipKeys
  if (element.closest('.little-toolbar'))
    return { element, text: tip, shortcut, anchor: 'little', x: centerX, y: 46 }
  if (tipCursor !== undefined)
    return { element, text: tip, shortcut, anchor: 'cursor', x: x + 13, y: y + 14 }
  return { element, text: tip, shortcut, anchor: 'control', x: centerX + 8, y: centerY + 7 }
}

// One timer per window. A stationary pointer gets a delayed tooltip, but
// moving straight to a neighbouring control updates the existing bubble.
export function Tooltips() {
  const [tip, setTip] = useState<Tip>()
  const layer = useRef<HTMLDivElement>(null)
  const panel = useUI((s) => s.panel?.kind)
  const focused = useUI((s) => s.focused)
  const activeSpace = useUI((s) => s.spaceId)
  useEffect(() => {
    setTip(undefined)
    if (!focused) return
    let displayed: HTMLElement | undefined
    let showing = 0
    let hiding = 0
    function hide() {
      clearTimeout(showing)
      if (!displayed) return
      const fade = displayed.hasAttribute('data-tip-profile') ? 250 : 50
      displayed = undefined
      clearTimeout(hiding)
      setTip((prev) => prev && { ...prev, fading: true })
      hiding = window.setTimeout(() => setTip(undefined), fade)
    }
    function move(event: PointerEvent) {
      const el = (event.target as Element)?.closest?.<HTMLElement>(
        '[data-tip],[data-dock],.space-dot[data-space]',
      )
      const s = get()
      if (
        !el ||
        (s.panel?.kind === 'appPreview' && !!el.closest('.sidebar')) ||
        event.buttons ||
        s.drag ||
        s.editing ||
        !s.focused ||
        el.closest('[inert],.dragging-space') ||
        el.matches(':disabled')
      )
        return hide()
      clearTimeout(showing)
      if (displayed === el && el.dataset.tipCursor === undefined) return
      const show = () => {
        if (!el.isConnected || !el.matches(':hover') || get().drag || !get().focused) return hide()
        const next = describe(el, event.clientX, event.clientY)
        if (!next) return hide()
        clearTimeout(hiding)
        displayed = el
        setTip(next)
      }
      if (displayed || el.hasAttribute('data-tip-profile')) return show()
      showing = window.setTimeout(
        show,
        el.hasAttribute('data-tip-conflict')
          ? 500
          : el.closest('.little-toolbar')
            ? 400
            : el.matches('.library-button')
              ? 450
              : el.matches('.space-dot,[data-dock]')
                ? 610
                : 1600,
      )
    }
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('pointerleave', hide)
    document.addEventListener('wheel', hide, true)
    document.addEventListener('keydown', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      clearTimeout(showing)
      clearTimeout(hiding)
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('pointerleave', hide)
      document.removeEventListener('wheel', hide, true)
      document.removeEventListener('keydown', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [panel, focused, activeSpace])
  useLayoutEffect(() => {
    const box = layer.current
    if (!tip || !box) return
    const centered = tip.anchor === 'space' || tip.anchor === 'little' || tip.anchor === 'conflict'
    const x = centered ? tip.x - box.offsetWidth / 2 : tip.x
    const gap = tip.anchor === 'little' ? 7 : 3
    box.style.left = Math.max(gap, Math.min(x, innerWidth - box.offsetWidth - gap)) + 'px'
    box.style.top =
      (tip.anchor === 'conflict'
        ? Math.max(gap, tip.y - box.offsetHeight)
        : tip.y + box.offsetHeight + 2 > innerHeight
          ? Math.max(3, tip.y - box.offsetHeight - 21)
          : Math.max(3, tip.y)) + 'px'
    if (!tip.element.isConnected) setTip(undefined)
  }, [tip])
  if (!tip) return null
  return (
    <div ref={layer} className={'tip tip-' + tip.anchor + (tip.fading ? ' fading' : '')} role="tooltip">
      <span className="truncate">{tip.text}</span>
      {tip.profile && (
        <span className="tip-profile">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
            <circle cx="7" cy="7" r="7" fillOpacity=".102" />
            <path
              d="M4.9 4.45v1.65m4.2-1.65v1.65M4.1 8.3c.75 2.61 5.05 2.61 5.8 0"
              strokeWidth="1.25"
              strokeLinecap="round"
              stroke="currentColor"
              fill="none"
            />
          </svg>
          <span className="truncate">{tip.profile}</span>
        </span>
      )}
      {tip.shortcut && <Keycaps keys={tip.shortcut} />}
    </div>
  )
}

export function Keycaps({ keys }: { keys: string }) {
  const caps = isMac()
    ? [...shortcutText(keys, true).matchAll(/Space|Esc|F\d{1,2}|./gu)].map((m) => m[0])
    : shortcutText(keys, false).split('+')
  return (
    <span className="tip-caps">
      {caps.map((cap, i) => (
        <kbd key={i}>{cap}</kbd>
      ))}
    </span>
  )
}
