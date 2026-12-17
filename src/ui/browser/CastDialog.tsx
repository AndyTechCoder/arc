import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { ChevronLeft, CircleHelp, Monitor, Square, X } from 'lucide-react'
import type { CastDevices, CastSource } from '../../shared/cast'
import type { ShareSource } from '../../shared/display'
import { current, dismiss, get, liveViews, request, toast, useUI, type Panel } from '../store'
import { openURL } from './navigation'
import './cast.css'

export function CastDialog({ panel }: { panel: Extract<Panel, { kind: 'cast' }> }) {
  const { id, guestId, pageId, site } = panel
  const [reply, set] = useState<CastDevices>({ id, devices: [] })
  const [source, select] = useState<CastSource | 'site'>(site ? 'site' : 'tab')
  const unsupported = source === 'site' && !panel.supported
  const [waiting, wait] = useState(true)
  const [screens, choose] = useState<ShareSource[]>()
  const [device, pick] = useState<string>()
  const dialog = useRef<HTMLDivElement>(null)
  const connected = useUI((s) => s.sharing.find((item) => !!item.casting))
  const visible = useUI((s) => current(s).status?.guestId === guestId)
  const same = () => {
    const p = get().panel
    return p?.kind === 'cast' && p.id === id
  }
  useLayoutEffect(() => {
    const view = liveViews.get(pageId),
      element = dialog.current
    if (!visible || !view || !element) {
      dismiss()
      return
    }
    const align = () => {
      const r = view.getBoundingClientRect()
      element.style.left =
        Math.max(
          4,
          Math.min(
            innerWidth - element.offsetWidth - 4,
            Math.round(r.x + (r.width - element.offsetWidth) / 2),
          ),
        ) + 'px'
      element.style.top =
        Math.max(0, Math.min(innerHeight - element.offsetHeight, Math.round(r.y))) + 'px'
    }
    const observer = new ResizeObserver(align)
    observer.observe(view)
    observer.observe(element)
    align()
    element.focus({ preventScroll: true })
    return () => observer.disconnect()
  }, [pageId, visible])
  useEffect(() => {
    const listing = window.arc.on('castDevices', (result) => {
      if (result.id === id) set(result)
    })
    const done = window.arc.on('castDismiss', (key) => {
      if (key === id && same()) dismiss()
    })
    const timer = setTimeout(() => wait(false), 3000)
    void request('cast', { op: 'open', id, guestId }).then((ok) => {
      if (!ok && same()) dismiss()
    })
    return () => {
      listing()
      done()
      clearTimeout(timer)
      void request('cast', { op: 'close', id })
    }
  }, [id, guestId])
  async function menu(e: MouseEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    const kind = await request('menu', {
      point: { x: r.left, y: r.bottom + 2 },
      items: [
        ...(site ? [{ id: 'site', label: 'Cast ' + site, checked: source === 'site' }] : []),
        { id: 'tab', label: 'Cast tab', checked: source === 'tab' },
        { id: 'screen', label: 'Cast screen', checked: source === 'screen' },
      ],
    })
    if (same() && (kind === 'tab' || kind === 'screen' || kind === 'site')) select(kind)
  }
  async function start(device: string, screen?: string) {
    const ok = await request('cast', { op: 'start', id, device, screen, site: source === 'site' })
    if (!ok && same()) {
      pick(undefined)
      choose(undefined)
      toast('That device is no longer available.')
    }
  }
  async function connect(target: string) {
    if (source !== 'screen') return start(target)
    pick(target)
    const found = await request('cast', { op: 'screens', id })
    if (!same()) return
    if (!Array.isArray(found) || !found.length) {
      pick(undefined)
      toast('Allow screen recording to cast your screen.')
    } else choose(found)
  }
  const title = screens ? 'Choose a screen' : source === 'site' ? 'Cast ' + site : 'Cast ' + source
  return (
    <div
      className="dismiss-layer"
      onMouseDown={(e) => {
        if (e.currentTarget === e.target) dismiss()
      }}
    >
      <div
        ref={dialog}
        className="cast-dialog"
        role="dialog"
        tabIndex={-1}
        aria-label={title}
        aria-modal="true"
        onKeyDown={(e) => {
          if (e.key !== 'Tab') return
          const all = dialog.current!.querySelectorAll<HTMLButtonElement>('button:enabled')
          const index = Array.from(all).findIndex((node) => node === document.activeElement)
          e.preventDefault()
          all[
            (Math.max(index, e.shiftKey ? 0 : -1) + (e.shiftKey ? -1 : 1) + all.length) % all.length
          ]?.focus()
        }}
      >
        <header>
          {screens && (
            <button
              className="cast-round"
              aria-label="Back"
              onClick={() => {
                choose(undefined)
                pick(undefined)
              }}
            >
              <ChevronLeft size={19} />
            </button>
          )}
          <h2 className="truncate">{title}</h2>
          <button aria-label="Close" className="cast-round" onClick={dismiss}>
            <X size={18} />
          </button>
        </header>
        {source === 'site' && !screens && (
          <div className="cast-site truncate">{site} wants to cast content</div>
        )}
        <div className="cast-list">
          {screens ? (
            <div className="cast-screens">
              {screens.map((item) => (
                <button key={item.id} onClick={() => void start(device!, item.id)}>
                  {item.image ? <img src={item.image} alt="" /> : <Monitor />}
                  <span className="truncate">{item.name}</span>
                </button>
              ))}
            </div>
          ) : connected?.casting ? (
            <button
              className="cast-device"
              onClick={() => {
                void request('stopDisplay', connected.id)
                dismiss()
              }}
            >
              <Square size={18} fill="currentColor" />
              <span>
                <bdi className="truncate">{connected.casting.device}</bdi>
                <small>Stop casting</small>
              </span>
            </button>
          ) : reply.devices.length ? (
            reply.devices.map((d) => (
              <button
                className="cast-device"
                key={d.id}
                disabled={!!device || unsupported}
                onClick={() => void connect(d.id)}
              >
                <Monitor size={20} />
                <span>
                  <bdi className="truncate">{d.name}</bdi>
                  <small>{unsupported ? 'Source not supported' : 'Available'}</small>
                </span>
              </button>
            ))
          ) : (
            <div className="cast-message" role="status">
              {waiting && !reply.unavailable ? (
                <>
                  <i aria-hidden />
                  Looking for devices…
                </>
              ) : (
                <>
                  <button
                    className="cast-round"
                    aria-label="Get help finding devices"
                    title="Get help finding devices"
                    onClick={() => {
                      dismiss()
                      openURL('https://support.google.com/chromecast/answer/3249268')
                    }}
                  >
                    <CircleHelp size={22} />
                  </button>
                  {reply.unavailable ? 'Check your local network permission' : 'No devices found'}
                </>
              )}
            </div>
          )}
        </div>
        {!screens && (
          <footer>
            <button
              aria-haspopup="menu"
              disabled={!reply.devices.length || !!connected || !!device}
              onClick={menu}
            >
              Sources
              <svg width="12" height="6" viewBox="0 0 12 6" fill="currentColor" aria-hidden>
                <path d="M1 0h10L6 5Z" />
              </svg>
            </button>
          </footer>
        )}
      </div>
    </div>
  )
}
