import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { Share } from 'lucide-react'
import { get, notifyError, request, toast } from '../store'
import { previewText, type HoverLink, type HoverAnswer } from '../../shared/hoverCard'
import { webURL } from '../../shared/urls'
import { Banner, FactIcon, previewImage } from './previewArt'

async function menu(event: MouseEvent, result: Extract<HoverAnswer, { kind: 'answer' }>, url: string) {
  const option = await request('menu', {
    point: { x: event.clientX, y: event.clientY },
    items: [
      { id: 'text', label: 'Copy as Text' },
      { id: 'image', label: 'Copy as Image' },
      ...(get().platform === 'darwin' ? [{}, { label: 'Share', shareURL: url }] : []),
    ],
  })
  if (option !== 'text' && option !== 'image') return
  const info =
    option === 'text' ? { text: previewText(result, url) } : { image: await previewImage(result, url) }
  const copied = await request('copyPreview', info)
  toast(copied ? (option === 'text' ? 'Copied Text' : 'Copied Image') : 'Couldn’t copy the preview')
}

interface Intent extends HoverLink {
  id: string
}
export function HoverCard({ view }: { view: Electron.WebviewTag }) {
  const [link, open] = useState<Intent>()
  const [closing, close] = useState(false)
  const [content, show] = useState<HoverAnswer>()
  const [rows, reveal] = useState(0)
  const el = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const menuOpen = useRef(false)
  const onCard = useRef(false)
  const leave = useRef(0)
  function dismiss(immediate = false) {
    clearTimeout(leave.current)
    if (immediate) return close(true)
    leave.current = window.setTimeout(() => {
      if (!menuOpen.current && !onCard.current) close(true)
    }, 62)
  }
  useEffect(() => {
    const receive = (e: Electron.IpcMessageEvent) => {
      if (e.channel === 'summary-leave') {
        dismiss(e.args[0] === true)
        return
      }
      if (e.channel !== 'summary-link') return
      const item = e.args[0] as HoverLink
      const state = get()
      if (
        menuOpen.current ||
        !webURL(item.url) ||
        ![item.left, item.top, item.bottom].every((n) => n >= 0 && n <= 1) ||
        state.panel ||
        state.library ||
        state.drag ||
        state.mediaFullscreen ||
        state.sheet ||
        !state.focused ||
        !view.closest('.page-frame.visible')
      ) {
        if (view.isConnected) void view.send('summary-hidden', item.watch).catch(() => {})
        return
      }
      clearTimeout(leave.current)
      onCard.current = false
      close(false)
      reveal(0)
      show(undefined)
      open({ ...item, id: crypto.randomUUID() })
    }
    view.addEventListener('ipc-message', receive)
    return () => {
      clearTimeout(leave.current)
      view.removeEventListener('ipc-message', receive)
    }
  }, [view])

  useEffect(() => {
    if (!link || closing) return
    let obsolete = false
    let timer = 0
    const reduced =
      !get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches
    const load = request('hoverSummary', {
      id: link.id,
      url: link.url,
      guestId: view.getWebContentsId(),
    })
    void Promise.all([
      load,
      new Promise<void>((resolve) => window.setTimeout(resolve, reduced ? 0 : 410)),
    ])
      .then(([answer]) => {
        if (obsolete) return
        show(answer)
        if (answer.kind !== 'answer') return
        if (reduced) {
          reveal(answer.details.length)
          return
        }
        const next = (count: number) => {
          if (obsolete) return
          reveal(count)
          if (count < answer.details.length) timer = window.setTimeout(() => next(count + 1), 210)
        }
        timer = window.setTimeout(() => next(1), 170)
      })
      .catch(() => {
        if (!obsolete) show({ kind: 'blocked' })
      })
    return () => {
      obsolete = true
      clearTimeout(timer)
      if (view.isConnected) void view.send('summary-hidden', link.watch).catch(() => {})
      void request('stopPreview', link.id).catch(() => {})
    }
  }, [link, closing, view])
  useEffect(() => {
    if (!link || !closing) return
    const timer = window.setTimeout(() => open(undefined), 140)
    return () => clearTimeout(timer)
  }, [link, closing])
  useLayoutEffect(() => {
    const root = el.current,
      body = inner.current
    if (!link || !root || !body) return
    const measure = () => {
      const width = view.clientWidth,
        height = view.clientHeight
      const y1 = Math.round(link.top * height) - 6,
        y2 = Math.round(link.bottom * height) + 6
      const availableBelow = height - y2 - 4
      const above = availableBelow < Math.max(96, body.offsetHeight) && y1 > availableBelow
      const space = above ? y1 - 4 : availableBelow
      const left = Math.max(4, Math.min(width - root.offsetWidth - 4, Math.round(link.left * width) - 7))
      root.style.left = left + 'px'
      root.style.top = above ? 'auto' : y2 + 'px'
      root.style.bottom = above ? height - y1 + 'px' : 'auto'
      root.classList.toggle('above', above)
      root.style.height = Math.max(0, Math.min(space, body.offsetHeight)) + 'px'
    }
    const resize = new ResizeObserver(measure)
    resize.observe(body)
    resize.observe(view)
    measure()
    return () => resize.disconnect()
  }, [link, view])
  if (!link) return null
  return (
    <div
      key={link.id}
      ref={el}
      role="group"
      aria-label="Link Preview"
      className={'hover-card' + (closing ? ' closing' : '')}
      inert={closing}
      onPointerEnter={() => {
        onCard.current = true
        clearTimeout(leave.current)
      }}
      onPointerLeave={() => {
        onCard.current = false
        dismiss()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') dismiss(true)
      }}
    >
      <div className="answer-mask">
        <div ref={inner} aria-live="polite">
          {!content && (
            <div className="answer-loading" aria-label="Loading preview">
              <i />
              <i />
            </div>
          )}
          {content?.kind === 'blocked' && <div className="answer-blocked">No preview available</div>}
          {content?.kind === 'small' && (
            <div className="answer-small">
              <strong>{content.title}</strong>
              <div className="truncate">{link.url.replace(/^https?:\/\//, '')}</div>
            </div>
          )}
          {content?.kind === 'answer' && (
            <>
              {content.image && <Banner image={content.image} />}
              <div className="answer-facts">
                <strong>{content.title}</strong>
                {content.details.slice(0, rows).map((detail, i) => (
                  <div className="answer-fact" key={i}>
                    <FactIcon icon={detail.icon} />
                    <div>
                      <b>{detail.label}</b> {detail.info}
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  title="Share"
                  aria-label="Share preview"
                  onClick={(event) => {
                    menuOpen.current = true
                    void menu(event, content, link.url)
                      .catch(notifyError)
                      .finally(() => {
                        menuOpen.current = false
                        if (!onCard.current) dismiss()
                      })
                  }}
                >
                  <Share size={15} strokeWidth={2.05} />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
