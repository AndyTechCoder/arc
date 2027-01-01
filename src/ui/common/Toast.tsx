import { useLayoutEffect, useRef, type CSSProperties, type MouseEvent } from 'react'
import { ArrowUpRight, Share } from 'lucide-react'
import { shortcutText } from '../../shared/commands'
import { themeStops } from '../../shared/themes'
import { toastColors } from '../../shared/colors'
import { springEasing } from '../../shared/spring'
import { webURL } from '../../shared/urls'
import {
  current,
  dismissToast,
  finishToast,
  update,
  useUI,
  type BrowserState,
  usesToolbar,
} from '../store'
import { execute, shareLink } from '../browser/actions'
import { developer } from '../browser/site'
import { toastSwipe } from './toastSwipe'

// The first visible frame is already moving. One continuous spring
// takes the notice from 41% to its small overshoot around 200 ms.
const entrance = springEasing(0.3, 0.65, 0.4, 4)

function EscapeGlyph() {
  return (
    <svg
      width="12"
      aria-hidden="true"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6.3 1A5 5 0 1 1 1 6M5.7 5.7 1.1 1.1M1.1 3.8V1.1H4" />
    </svg>
  )
}

export function Toast({
  note,
  floating,
}: {
  note: NonNullable<BrowserState['toast']>
  floating: boolean
}) {
  const state = useUI()
  const { page, space } = current(state)
  const little = state.options.mode === 'little'
  const ref = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  const shareURL = note.shareURL && webURL(note.shareURL)?.href
  const appearance = state.data.settings.appearance
  const systemDark = appearance === 'auto' ? state.dark : appearance === 'dark'
  const { raw, theme } = themeStops(state.themePreview ?? space.theme, systemDark)
  const { dark, rgb } = toastColors(raw, theme.extended)
  const bar = !little && page && !state.peek && developer(page, state) ? 40 : usesToolbar(state) ? 32 : 0
  const reminder = !!(note.fullscreenWindow || note.fullscreenPage)
  const top = note.fullscreenWindow ? 4 : little || state.mediaFullscreen ? 8 : 18 + bar
  const style = { top, '--toast': rgb, '--toast-spring': entrance } as CSSProperties
  const exit = note.swiped ? ' leaving swiped' : note.leaving ? ' leaving' : ''
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // A nonmodal top-layer notice remains visible over a fullscreen
    // guest without pulling focus from video controls or its keyboard.
    if (floating && !el.matches(':popover-open')) el.showPopover()
    // A webview can reach the top layer *after* enter-html-full-screen.
    // Reinsert the nonmodal notice above it without moving keyboard focus.
    const abovePlayer = () => {
      if (document.fullscreenElement && el.matches(':popover-open')) {
        el.hidePopover()
        el.showPopover()
      }
    }
    if (floating) document.addEventListener('fullscreenchange', abovePlayer)
    const off = toastSwipe(el, () => dismissToast(note.sequence, true))
    function end(event: AnimationEvent) {
      if (
        event.target === el &&
        (event.animationName === 'toast-out' || event.animationName === 'toast-swipe')
      )
        finishToast(note.sequence)
    }
    el.addEventListener('animationend', end)
    return () => {
      document.removeEventListener('fullscreenchange', abovePlayer)
      el.removeEventListener('animationend', end)
      off()
    }
  }, [note.sequence, floating])
  useLayoutEffect(() => {
    const el = ref.current
    let bump: Animation | undefined
    if (
      !first.current &&
      state.data.settings.animations &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      bump = el?.animate(
        [
          { transform: 'scale(1)', easing: 'cubic-bezier(.33,.8,.67,1)' },
          { transform: 'scale(1.044)', offset: 0.2, easing: 'cubic-bezier(.2,0,.35,1)' },
          { transform: 'scale(1)' },
        ],
        // A second copy can arrive before the first spring has settled.
        { duration: 200, composite: 'add' },
      )
    first.current = false
    return () => bump?.cancel()
  }, [note.sequence])
  async function share(event: MouseEvent) {
    if (!shareURL) return
    const { x, bottom: y } = event.currentTarget.getBoundingClientRect()
    await shareLink(shareURL, { x, y })
  }
  function activate() {
    if (note.click !== 'keep')
      update((s) => {
        if (s.toast?.sequence === note.sequence) s.toast = undefined
      })
    if (!note.action) return
    if (typeof note.action === 'function') note.action()
    else execute(note.action)
  }
  if (note.retry) {
    const bare = note.retry.exitFullscreen && note.retry.stroke === 'Escape'
    const text = shortcutText(note.retry.stroke, state.platform === 'darwin')
    return (
      <div
        ref={ref}
        role="status"
        popover={floating ? 'manual' : undefined}
        className={
          'toast shortcut-hint' +
          (note.retry.exitFullscreen ? ' exit-hint' : '') +
          ((note.retry.exitFullscreen ? dark : systemDark) ? ' deep' : '') +
          exit
        }
        aria-label={
          note.retry.exitFullscreen ? (bare ? 'Escape' : text) + ' again to exit fullscreen' : undefined
        }
        style={style}
      >
        <kbd>{bare ? <EscapeGlyph /> : text}</kbd>
        <span>{note.message}</span>
        <button onClick={activate}>
          {note.label}
          <ArrowUpRight size={12} strokeWidth={2.25} aria-hidden />
        </button>
      </div>
    )
  }
  const standalone = (!!note.action || note.click === 'dismiss') && !note.label
  return (
    <div
      ref={ref}
      role="status"
      popover={floating ? 'manual' : undefined}
      className={
        'toast' +
        (note.undoHint ? ' undo-notice' : '') +
        (note.sidebarKey ? ' sidebar-notice' : '') +
        (reminder ? ' fullscreen-reminder' : '') +
        (note.fullscreenWindow ? ' window-entry' : '') +
        (dark ? ' deep' : '') +
        exit +
        (shareURL ? ' copied' : '')
      }
      aria-label={reminder ? note.message : undefined}
      style={style}
    >
      {note.sidebarKey ? (
        <span>
          {note.message} <kbd>{note.sidebarKey}</kbd> to easily show and hide your Sidebar!
        </span>
      ) : note.undoHint ? (
        <span>
          {note.message} Use <kbd>{shortcutText('Mod+Z', state.platform === 'darwin')}</kbd> to undo.
        </span>
      ) : standalone ? (
        <button className="toast-link" onClick={activate}>
          <span>{note.message}</span>
        </button>
      ) : reminder ? (
        <span aria-hidden>
          To exit full screen, press{' '}
          {note.fullscreenWindow && note.fullscreenWindow !== 'Escape' ? (
            shortcutText(note.fullscreenWindow, state.platform === 'darwin')
          ) : (
            <EscapeGlyph />
          )}
          .
        </span>
      ) : (
        <span>{note.message}</span>
      )}
      {shareURL && (
        <button aria-label="Share" className="toast-share" onClick={share}>
          <Share size={15} strokeWidth={2.1} />
        </button>
      )}
      {note.action && note.label && <button onClick={activate}>{note.label}</button>}
    </div>
  )
}
