import { useLayoutEffect, useRef, type CSSProperties, type MouseEvent } from 'react'
import { Share } from 'lucide-react'
import { toastColors } from '../../shared/colors'
import { webURL } from '../../shared/urls'
import { current, request, update, useUI, type BrowserState } from '../store'
import { execute, copyText } from '../browser/actions'
import { developer } from '../browser/site'

export function Toast({ note }: { note: NonNullable<BrowserState['toast']> }) {
  const state = useUI()
  const { page, space } = current(state)
  const little = state.options.mode === 'little'
  const ref = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  const shareURL = note.shareURL && webURL(note.shareURL)?.href
  const { dark, rgb } = toastColors(space.theme.colors)
  const bar =
    !little && page && !state.peek && developer(page, state) ? 40 : state.layout.toolbar ? 32 : 0
  const top = little ? 8 : 18 + bar
  useLayoutEffect(() => {
    if (
      !first.current &&
      state.data.settings.animations &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      ref.current?.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.044)', offset: 0.2 },
          { transform: 'scale(1)' },
        ],
        { duration: 200 },
      )
    first.current = false
  }, [note.sequence])
  async function share(event: MouseEvent) {
    if (!shareURL) return
    const { x, bottom: y } = event.currentTarget.getBoundingClientRect()
    const point = { x, y }
    if (state.platform === 'darwin') return request('share', { url: shareURL, point })
    const result = await request('menu', {
      point,
      items: [
        { id: 'copy', label: 'Copy Link' },
        { id: 'email', label: 'Email Link…' },
      ],
    })
    if (result === 'copy') copyText(shareURL)
    if (result === 'email') void request('openExternal', 'mailto:?body=' + encodeURIComponent(shareURL))
  }
  function activate() {
    if (!note.action) return
    update((s) => {
      s.toast = undefined
    })
    execute(note.action)
  }
  const standalone = !!note.action && !note.label
  return (
    <div
      ref={ref}
      role="status"
      className={
        'toast' + (dark ? ' deep' : '') + (note.leaving ? ' leaving' : '') + (shareURL ? ' copied' : '')
      }
      style={{ top, '--toast': rgb } as CSSProperties}
    >
      {standalone ? (
        <button className="toast-link" onClick={activate}>
          {note.message}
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
