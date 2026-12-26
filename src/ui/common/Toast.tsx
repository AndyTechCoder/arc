import { useLayoutEffect, useRef, type CSSProperties, type MouseEvent } from 'react'
import { ArrowUpRight, Share } from 'lucide-react'
import { shortcutText } from '../../shared/commands'
import { themeStops } from '../../shared/themes'
import { toastColors } from '../../shared/colors'
import { webURL } from '../../shared/urls'
import { current, update, useUI, type BrowserState, usesToolbar } from '../store'
import { execute, shareLink } from '../browser/actions'
import { developer } from '../browser/site'

export function Toast({ note }: { note: NonNullable<BrowserState['toast']> }) {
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
  const top = little ? 8 : 18 + bar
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
          { transform: 'scale(1)' },
          { transform: 'scale(1.044)', offset: 0.2 },
          { transform: 'scale(1)' },
        ],
        { duration: 200 },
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
  if (note.retry)
    return (
      <div
        ref={ref}
        role="status"
        className={
          'toast shortcut-hint' + (systemDark ? ' deep' : '') + (note.leaving ? ' leaving' : '')
        }
        style={{ top }}
      >
        <kbd>{shortcutText(note.retry.stroke, state.platform === 'darwin')}</kbd>
        <span>{note.message}</span>
        <button onClick={activate}>
          {note.label}
          <ArrowUpRight size={12} strokeWidth={2.25} aria-hidden />
        </button>
      </div>
    )
  const standalone = (!!note.action || note.click === 'dismiss') && !note.label
  return (
    <div
      ref={ref}
      role="status"
      className={
        'toast' +
        (note.undoHint ? ' undo-notice' : '') +
        (dark ? ' deep' : '') +
        (note.leaving ? ' leaving' : '') +
        (shareURL ? ' copied' : '')
      }
      style={{ top, '--toast': rgb } as CSSProperties}
    >
      {note.undoHint ? (
        <span>
          {note.message} Use <kbd>{shortcutText('Mod+Z', state.platform === 'darwin')}</kbd> to undo.
        </span>
      ) : standalone ? (
        <button className="toast-link" onClick={activate}>
          <span>{note.message}</span>
        </button>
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
