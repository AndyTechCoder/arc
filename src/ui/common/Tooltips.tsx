import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { keyFor, keyStroke, modifierParts, normalizeStroke, shortcutParts } from '../../shared/commands'
import { profileFor } from '../../shared/workspace'
import { get, isMac, useUI } from '../store'

type Tip = {
  element: HTMLElement
  text: string
  shortcut?: string
  pressed?: string[]
  compact?: boolean
  rename?: boolean
  lightBar?: boolean
  profile?: string
  anchor:
    | 'space'
    | 'library'
    | 'cursor'
    | 'row'
    | 'transfer'
    | 'tab'
    | 'control'
    | 'profile-help'
    | 'little'
    | 'conflict'
    | 'site'
    | 'extension'
    | 'pin'
    | 'address'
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
      shortcut:
        index < 9 ? keyFor('space:' + (index + 1), s.data.settings.shortcuts, isMac()) : undefined,
      anchor: 'space',
      x: centerX,
      y: centerY - 19.75 - 28,
    }
  }
  if (dock === 'library' || (dock === 'exit' && tip)) {
    // The exit arrow slides into the trigger's slot. Anchor the bubble
    // at its destination even while the rail is moving underneath it.
    const slide = element.closest('.library')?.getBoundingClientRect().left ?? 0
    return {
      element,
      text: tip ?? 'View Library',
      shortcut: dock === 'library' ? keyFor('library', s.data.settings.shortcuts, isMac()) : undefined,
      anchor: 'library',
      x: centerX - slide + 19.5,
      y: centerY - 14,
    }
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
  if (element.matches('.pin-ext'))
    return { element, text: tip, anchor: 'pin', x: centerX + 1, y: centerY + 2 }
  if (element.closest('.site-grid'))
    return { element, text: tip, shortcut, anchor: 'extension', x: rect.x + 42, y: rect.y + 6 }
  if (element.closest('.site-tools'))
    return { element, text: tip, shortcut, anchor: 'site', x: centerX + 18, y: centerY + 24.5 }
  if (element.closest('.url-actions'))
    return { element, text: tip, shortcut, anchor: 'address', x: centerX + 8, y: centerY + 8 }
  if (element.matches('.download-row'))
    return { element, text: tip, anchor: 'transfer', x: rect.right + 1.5, y: rect.bottom - 5.5 }
  if (tipCursor !== undefined && element.closest('.download-row'))
    return { element, text: tip, anchor: 'row', x: x + 30, y: y + 20 }
  if (element.dataset.tipTab !== undefined)
    return {
      element,
      text: tip,
      anchor: 'tab',
      x: x + 13,
      y: y + 1,
      rename: element.dataset.tipTab === 'rename',
    }
  if (tipCursor !== undefined && element.closest('.side-row'))
    return { element, text: tip, shortcut, anchor: 'row', x: x + 13, y: y + 14 }
  if (tipCursor !== undefined)
    return {
      element,
      text: tip,
      shortcut,
      anchor: 'cursor',
      x: x + 6,
      y: y + 6,
      lightBar: !!element.closest('.command-layer:not(.bar-dark)'),
    }
  return { element, text: tip, shortcut, anchor: 'control', x: centerX + 8, y: centerY + 7 }
}

function modifierLabel(key: string) {
  const mac = isMac()
  if (key === 'Meta' && !mac) return
  const part =
    key === 'Meta'
      ? 'Mod'
      : key === 'Control'
        ? 'Ctrl'
        : key === 'Alt' || key === 'AltGraph'
          ? 'Alt'
          : key === 'Shift'
            ? 'Shift'
            : ''
  return part ? modifierParts([part], mac)[0] : undefined
}

function tipAction(el: HTMLElement) {
  if (el.matches('.space-dot[data-space]')) {
    const index = get().data.spaces.findIndex((s) => s.id === el.dataset.space)
    if (index >= 0 && index < 9) return 'space:' + (index + 1)
  }
  if (el.dataset.dock === 'library') return 'library'
  return el.dataset.tipAction
}

// One timer per window. A stationary pointer gets a delayed tooltip, but
// moving straight to a neighbouring control updates the existing bubble.
export function Tooltips() {
  const [tip, setTip] = useState<Tip>()
  const layer = useRef<HTMLDivElement>(null)
  const suppressed = useRef<HTMLElement | null>(null)
  const panel = useUI((s) => s.panel?.kind)
  const focused = useUI((s) => s.focused)
  const activeSpace = useUI((s) => s.spaceId)
  useEffect(() => {
    setTip(undefined)
    if (!focused) return
    let displayed: Tip | undefined
    let hovering: HTMLElement | undefined
    let completed = 0
    const held = new Set<string>()
    let showing = 0
    let hiding = 0
    let rowExit: { row: Element; until: number } | undefined
    let nextTabUntil = 0
    let speed: MutationObserver | undefined
    function hide() {
      speed?.disconnect()
      speed = undefined
      rowExit = undefined
      clearTimeout(completed)
      completed = 0
      clearTimeout(showing)
      if (!displayed) return
      const fade =
        displayed.anchor === 'transfer' || displayed.element.hasAttribute('data-tip-profile')
          ? 250
          : ['site', 'extension', 'pin', 'address'].includes(displayed.anchor)
            ? 300
            : 50
      displayed = undefined
      clearTimeout(hiding)
      setTip((prev) => prev && { ...prev, fading: true })
      hiding = window.setTimeout(() => setTip(undefined), fade)
    }
    let openingLibrary = false
    function down(event: PointerEvent) {
      openingLibrary =
        event.button === 0 &&
        displayed?.element.dataset.dock === 'library' &&
        displayed.element.contains(event.target as Node)
      hide()
    }
    function click({ target, clientX, clientY }: MouseEvent) {
      if (!openingLibrary) return
      openingLibrary = false
      if (!(target instanceof Element && target.closest('[data-dock="library"]'))) return
      // An already visible View Library tip changes without requiring a
      // second pointer move. Movement, a key or a wheel cancels the handoff.
      showing = window.setTimeout(() => {
        const back = document.querySelector<HTMLElement>('.library:not([inert]) [data-dock="exit"]')
        if (!back || !get().focused || get().drag || get().panel) return
        const next = describe(back, clientX, clientY)
        if (!next) return
        const rect = back.getBoundingClientRect()
        if (clientY < rect.top || clientY >= rect.bottom) return
        clearTimeout(hiding)
        hovering = back
        displayed = next
        setTip(next)
      }, 150)
    }
    function leave() {
      nextTabUntil = 0
      openingLibrary = false
      suppressed.current = null
      hovering = undefined
      hide()
    }
    function updateTip(next: Tip) {
      const alternate = next.element.dataset.tipOption
      const option = modifierLabel('Alt')
      const text = alternate && option && held.has(option) ? alternate : next.text
      setTip({ ...next, text, pressed: [...held] })
    }
    // Both the shell and the focused page deliver shortcut events. The page
    // reports modifiers and browser commands only, never ordinary typing.
    function modifier(key: string, down: boolean) {
      const label = modifierLabel(key)
      if (!label) return false
      if (down) held.add(label)
      else held.delete(label)
      if (completed || !displayed) return true
      if (displayed.element.dataset.tipOption && label === modifierLabel('Alt')) {
        updateTip(displayed)
        return true
      }
      const keys = displayed.shortcut
      if (!keys || !shortcutParts(keys, isMac()).includes(label)) {
        if (down && !keys) hide()
        return true
      }
      updateTip(displayed)
      return true
    }
    function finish() {
      if (!hovering || completed) return
      suppressed.current = hovering
      clearTimeout(showing)
      if (!displayed?.shortcut) return hide()
      // Keep the final pressed frame readable even for a quick tap. Don't
      // hold up the command itself, or transfer this timer to a new target.
      setTip({ ...displayed, pressed: shortcutParts(displayed.shortcut, isMac()) })
      completed = window.setTimeout(hide, 140)
    }
    function command(id: string) {
      if (hovering && tipAction(hovering) === id) finish()
      else hide()
    }
    function keyDown(e: KeyboardEvent) {
      if (modifier(e.key, true)) return
      const shortcut = displayed?.shortcut
      const mac = isMac()
      const stroke = keyStroke(
        {
          key: e.key,
          code: e.code,
          alt: e.altKey,
          meta: e.metaKey,
          control: e.ctrlKey,
          shift: e.shiftKey,
        },
        mac,
        get().data.settings.shortcuts,
      )
      if (shortcut && normalizeStroke(shortcut, mac) === normalizeStroke(stroke, mac)) finish()
      else hide()
    }
    function keyUp(e: KeyboardEvent) {
      modifier(e.key, false)
    }
    function move(event: PointerEvent) {
      openingLibrary = false
      const el = (event.target as Element)?.closest?.<HTMLElement>(
        '[data-tip],[data-dock],.space-dot[data-space]',
      )
      if (suppressed.current && suppressed.current !== el) suppressed.current = null
      if (el && suppressed.current === el) return
      hovering = el ?? undefined
      // A tab's bubble stays where the pointer first rested. When it
      // leaves, allow a short gap to reach the next row, then wait for
      // the pointer to settle there before showing another title.
      const tabTitle = el?.dataset.tipTab !== undefined
      if (displayed?.anchor === 'tab' && displayed.element !== el && !event.buttons)
        nextTabUntil = performance.now() + 300
      // The title and the trailing button are separated by five points.
      // Crossing that gap should not start a second 1.6 s idle timer.
      const row = displayed?.element.closest('.side-row') ?? rowExit?.row
      const sameRow = !event.buttons && row && row.contains(event.target as Node)
      if (!el && sameRow) {
        if (displayed) {
          hide()
          rowExit = { row, until: performance.now() + 150 }
        }
        return
      }
      const transfer = sameRow && rowExit && performance.now() < rowExit.until
      rowExit = undefined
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
      if (displayed?.element === el && (tabTitle || el.dataset.tipCursor === undefined)) return
      const nextTab = tabTitle && performance.now() < nextTabUntil
      if (nextTab && displayed?.anchor === 'tab') hide()
      held.clear()
      for (const key of ['Meta', 'Control', 'Alt', 'Shift']) {
        const label = modifierLabel(key)
        if (label && event.getModifierState(key)) held.add(label)
      }
      const show = () => {
        if (!el.isConnected || !el.matches(':hover') || get().drag || !get().focused) return hide()
        const next = describe(el, event.clientX, event.clientY)
        if (!next) return hide()
        clearTimeout(hiding)
        clearTimeout(completed)
        completed = 0
        next.compact = !displayed && (next.anchor === 'site' || next.anchor === 'extension')
        nextTabUntil = 0
        speed?.disconnect()
        speed = undefined
        if (next.anchor === 'transfer') {
          // A download can report several times a second. Keep the same
          // bubble and timer until the transfer stops or its row goes away.
          speed = new MutationObserver(() => {
            if (displayed?.element !== el) return
            if (!el.isConnected || !el.matches(':hover') || !el.dataset.tip) return hide()
            const rate = describe(el, event.clientX, event.clientY)
            if (rate) {
              displayed = rate
              updateTip(rate)
            }
          })
          speed.observe(el, { attributes: true, attributeFilter: ['data-tip'] })
          const list = el.closest('.library-scroll')
          if (list) speed.observe(list, { childList: true, subtree: true })
        }
        displayed = next
        updateTip(next)
      }
      if (displayed || transfer || el.hasAttribute('data-tip-profile')) return show()
      if (nextTab) {
        showing = window.setTimeout(show, 130)
        return
      }
      showing = window.setTimeout(
        show,
        el.matches('.download-row')
          ? 625
          : el.hasAttribute('data-tip-conflict') || el.closest('.download-row')
            ? 500
            : el.closest('.little-toolbar')
              ? 400
              : el.matches('.library-button')
                ? 450
                : el.closest('.site-tools,.site-grid,.url-actions')
                  ? 600
                  : el.matches('.space-dot,[data-dock]')
                    ? 610
                    : 1600,
      )
    }
    const events = [
      window.arc.on('webviewEntered', leave),
      window.arc.on('shortcutPress', (key) => modifier(key, true)),
      window.arc.on('shortcutRelease', (key) => modifier(key, false)),
      window.arc.on('command', command),
      window.arc.on('pageKey', ({ cmd, handled }) => {
        if (!handled) command(cmd)
      }),
    ]
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('click', click, true)
    document.addEventListener('pointerleave', leave)
    document.addEventListener('wheel', hide, true)
    document.addEventListener('arc:sidebar-swipe', hide)
    document.addEventListener('keydown', keyDown, true)
    document.addEventListener('keyup', keyUp, true)
    window.addEventListener('resize', hide)
    return () => {
      clearTimeout(showing)
      clearTimeout(hiding)
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('pointerleave', leave)
      document.removeEventListener('wheel', hide, true)
      document.removeEventListener('arc:sidebar-swipe', hide)
      document.removeEventListener('keydown', keyDown, true)
      document.removeEventListener('keyup', keyUp, true)
      clearTimeout(completed)
      speed?.disconnect()
      events.forEach((stop) => stop())
      window.removeEventListener('resize', hide)
    }
  }, [panel, focused, activeSpace])
  useLayoutEffect(() => {
    const box = layer.current
    if (!tip || !box) return
    const centered = tip.anchor === 'space' || tip.anchor === 'little' || tip.anchor === 'conflict'
    const x = centered ? tip.x - box.offsetWidth / 2 : tip.x
    // The extension caption grows around the same center line when the
    // name needs two rows. Pin and Unpin instead grow below the badge.
    const y =
      tip.anchor === 'site'
        ? tip.y - box.offsetHeight / 2
        : tip.anchor === 'extension'
          ? tip.y + Math.round((box.offsetHeight - 28) / 2)
          : tip.y
    const gap = tip.anchor === 'little' ? 7 : 3
    box.style.left = Math.max(gap, Math.min(x, innerWidth - box.offsetWidth - gap)) + 'px'
    box.style.top =
      (tip.anchor === 'conflict' || tip.anchor === 'extension'
        ? Math.max(gap, y - box.offsetHeight)
        : y + box.offsetHeight + 2 > innerHeight
          ? Math.max(3, y - box.offsetHeight - 21)
          : Math.max(3, y)) + 'px'
    if (!tip.element.isConnected) setTip(undefined)
  }, [tip])
  if (!tip) return null
  return (
    <div
      ref={layer}
      className={
        'tip tip-' +
        tip.anchor +
        (tip.lightBar ? ' light-bar' : '') +
        (tip.compact ? ' compact' : '') +
        (tip.fading ? ' fading' : '')
      }
      role="tooltip"
    >
      <span className="truncate" dir="auto">
        {tip.text}
      </span>
      {tip.rename && <small>Double-click to rename</small>}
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
      {tip.shortcut && <Keycaps keys={tip.shortcut} pressed={tip.pressed} />}
    </div>
  )
}

function Keycaps({ keys, pressed }: { keys: string; pressed?: string[] }) {
  const caps = shortcutParts(keys, isMac())
  return (
    <span className="tip-caps">
      {caps.map((cap, i) => (
        <kbd key={i} data-pressed={pressed?.includes(cap) || undefined}>
          <span>{cap}</span>
        </kbd>
      ))}
    </span>
  )
}
