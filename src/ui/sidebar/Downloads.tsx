import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react'
import { FileText, TriangleAlert, X } from 'lucide-react'
import { springTiming } from '../../shared/spring'
import {
  binHold,
  binSettle,
  trayLimit,
  transferTime,
  transferStatus,
  runningDownload,
  openableDownload,
  downloadFraction,
  fitDownloadName,
  flightGeometry,
  trayWait,
  trayClock,
  trayLeave,
  trayDockGrace,
  trayPitch,
  trayMask,
  type FolderItem,
} from '../../shared/downloads'
import { mediaUrl, recentImages, type RecentImage } from '../../shared/libraryMedia'
import { mediaAction, mediaMenu } from '../library/captureItems'
import { useComputerMedia, libraryAction, localMenu, sourceMenu } from '../library/mediaSources'
import type { Download, ID } from '../../shared/types'
import { current, get, request, update, useUI, notifyError } from '../store'
import { execute, library } from '../browser/actions'
import { DownloadRename } from './DownloadRename'
import { playLibraryGlyph } from './libraryGlyph'
import { RecentIcon, useRecentItems } from './RecentItems'
import { LibraryIcon } from '../common/Icons'

function FileImage({ image }: { image?: string }) {
  return image ? <img alt="" src={image} draggable={false} /> : <FileText size={21} />
}

// This layer lives above all webviews. Only the initiating window
// receives the flight, even if another window mirrors its Library.
export function DownloadFlights() {
  const root = useRef<HTMLDivElement>(null)
  const [approaching, approach] = useState<string>()
  const s = useUI()
  const little = s.options.mode === 'little'
  useEffect(() => {
    const cleanup = new Set<Animation>()
    const stop = window.arc.on('downloadStarted', ({ id, profileId, point }) => {
      const state = get()
      if (
        !root.current ||
        current(state).profile.id !== profileId ||
        state.library ||
        state.mediaFullscreen
      )
        return
      const hidden = state.layout.sidebarHidden && !state.edge
      const reduced =
        !state.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches
      const trajectory =
        point && !little && !reduced ? flightGeometry(point, innerWidth, innerHeight, hidden) : undefined
      if (trajectory) {
        const el = document.createElement('div')
        el.className = 'download-flight'
        root.current.append(el)
        const count = Math.ceil(trajectory.duration * 0.12)
        const frames = Array.from({ length: count + 1 }, (_, i) => {
          const f = trajectory.frame((trajectory.duration * i) / count)
          return {
            transform:
              'translate3d(' +
              f.x +
              'px,' +
              f.y +
              'px,0) scale(' +
              f.diameter / 48 +
              ',' +
              f.height / 48 +
              ') rotate(' +
              f.angle +
              'deg)',
            opacity: f.opacity,
          }
        })
        const animation = el.animate(frames, {
          duration: trajectory.duration,
          easing: 'linear',
          fill: 'both',
        })
        cleanup.add(animation)
        if (hidden) approach(id)
        animation.onfinish = animation.oncancel = () => {
          el.remove()
          cleanup.delete(animation)
          if (hidden) approach((current) => (current === id ? undefined : current))
        }
      }
      update((d) => {
        // Only this window receives the start notice. The Library's rows
        // alone cannot tell us which Little Arc owns a transfer.
        if (little && d.downloads.some((file) => file.id === id && runningDownload(file)))
          (d.littleTransfers ??= []).unshift(id)
        d.libraryDownload = id
        d.downloadPopup = { id, profileId, appeared: performance.now() }
      })
    })
    return () => {
      stop()
      for (const animation of cleanup) animation.cancel()
    }
  }, [little])
  const popup = s.downloadPopup
  const file = popup && s.downloads.find((d) => d.id === popup.id)
  const phase = file?.state
  useEffect(() => {
    if (!popup || !phase || runningDownload({ state: phase })) return
    const { id, profileId, appeared } = popup
    const clear = () =>
      update((d) => {
        if (d.downloadPopup?.id === id) d.downloadPopup = undefined
      })
    if (phase !== 'completed') {
      clear()
      return
    }
    let stopped = false
    void request('downloadImages', { ids: [id], profileId })
      .then(([preview]) => {
        if (stopped || get().downloadPopup?.id !== id) return
        if (!preview) return clear()
        update((d) => {
          if (d.downloadPopup?.id === id) {
            d.downloadPopup.image = preview.image
            d.downloadPopup.thumbnail = preview.thumbnail
          }
        })
      })
      .catch(notifyError)
    // The 30 seconds start when the badge appears. A running transfer
    // still keeps its controls until it finishes.
    let timer = window.setTimeout(
      () => {
        if (get().downloadPopup?.id !== id) return
        update((d) => {
          if (d.downloadPopup) d.downloadPopup.fading = true
        })
        timer = window.setTimeout(clear, transferTime + binSettle)
      },
      Math.max(0, appeared + binHold - performance.now()),
    )
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [popup?.id, phase])

  const hidden = (s.layout.sidebarHidden && !s.edge) || little
  const badge = hidden && !s.mediaFullscreen && (!little || s.little) ? badgeFile(s) : undefined
  return (
    <>
      <div className="flight-layer" aria-hidden ref={root} />
      {little && badge && runningDownload(badge) ? (
        <LittleTransfer key={badge.id} file={badge} />
      ) : (
        badge && (
          <button
            type="button"
            className="floating-download"
            aria-label="View Downloads"
            onClick={() => library('downloads')}
          >
            <LibraryIcon />
            <DownloadBin file={badge} floating={approaching === badge.id ? 'arriving' : 'landed'} />
          </button>
        )
      )}
      <DownloadRename />
    </>
  )
}

function badgeFile(s: ReturnType<typeof get>) {
  if (s.library) return
  const profileId = current(s).profile.id
  const popup = s.downloadPopup
  const latest =
    popup &&
    s.downloads.find(
      (d) =>
        d.id === popup.id &&
        d.profileId === profileId &&
        (d.state === 'completed' || runningDownload(d)),
    )
  if (s.options.mode === 'little') {
    // When a second, short transfer finishes, keep the first one in reach.
    for (const id of s.littleTransfers ?? []) {
      const file = s.downloads.find((d) => d.id === id && d.profileId === profileId)
      if (file && runningDownload(file)) return file
    }
    return latest
  }
  return latest ?? s.downloads.find((d) => d.profileId === profileId && runningDownload(d))
}

function TransferName({ name }: { name: string }) {
  const title = useRef<HTMLElement>(null)
  const [text, show] = useState(name)
  useLayoutEffect(() => {
    const row = title.current!
    const brush = document.createElement('canvas').getContext('2d')
    if (!brush) return
    const style = getComputedStyle(row)
    brush.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
    brush.letterSpacing = style.letterSpacing
    const measure = (str: string) => brush.measureText(str).width
    const fit = () => show(fitDownloadName(name, row.clientWidth, measure))
    fit()
    // The title gives up space to Cancel for both hover and keyboard focus.
    const observer = new ResizeObserver(fit)
    observer.observe(row)
    return () => observer.disconnect()
  }, [name])
  return (
    <strong ref={title} title={name} dir="auto">
      {text}
    </strong>
  )
}

function LittleTransfer({ file }: { file: Download }) {
  const blocked = file.state === 'blocked'
  const fraction = downloadFraction(file)
  const label = transferStatus(file)
  const cancel = blocked ? 'Discard' : 'Cancel Download'
  const open = blocked ? 'Review insecure download…' : 'View Downloads'
  return (
    <div className="little-transfer" role="group" aria-label="Download" data-state={file.state}>
      {blocked ? (
        <TriangleAlert size={24} color="#613200" fill="#ffbd36" aria-hidden />
      ) : (
        <svg
          className={
            'download-ring' + (fraction === undefined && file.state !== 'paused' ? ' indefinite' : '')
          }
          viewBox="0 0 30 30"
          role="progressbar"
          aria-label={file.name}
          aria-valuetext={label}
          aria-valuenow={fraction === undefined ? undefined : Math.round(fraction * 100)}
        >
          <circle cx="15" cy="15" r="14" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle
            className="transfer-fraction"
            cx="15"
            cy="15"
            r="14"
            fill="none"
            stroke="#0095f6"
            strokeWidth="2"
            pathLength="1"
            strokeDasharray="1"
            strokeDashoffset={1 - (fraction ?? 0.25)}
            transform="rotate(-90 15 15)"
          />
          <path
            fill="#fafafa"
            stroke="#d7d7da"
            strokeWidth=".5"
            d="M7.5 4h10l7 7v12.5c0 1.4-1 2.5-2.5 2.5H7.5C6 26 5 25 5 23.5v-17C5 5 6 4 7.5 4Z"
          />
          <path fill="#e1e1e4" d="M17.5 4v5a2 2 0 0 0 2 2h5Z" />
          {file.state === 'paused' && <path fill="#646466" d="M11 12h3v8h-3zm5 0h3v8h-3Z" />}
        </svg>
      )}
      <button
        type="button"
        className="transfer-info"
        aria-label={open}
        title={blocked ? open : file.name}
        onClick={() => {
          if (blocked) void request('download', { op: 'review', id: file.id }).catch(notifyError)
          else library('downloads')
        }}
      >
        <TransferName name={file.name} />
        <small className="truncate">{label}</small>
      </button>
      <button
        type="button"
        className="transfer-cancel"
        aria-label={cancel}
        title={cancel}
        onClick={() => void request('download', { id: file.id, op: 'cancel' }).catch(notifyError)}
      >
        <X size={14} strokeWidth={1.9} />
      </button>
    </div>
  )
}

// The compact and expanded indicators use a shared 24 pt drawing. Leave
// the ring open while Chromium finishes a transfer with all bytes received.
function ProgressDisc({ file }: { file: Download }) {
  if (file.state === 'blocked')
    return <TriangleAlert size={20} color="#613200" fill="#ffbd36" strokeWidth={2} aria-hidden />
  const amount = downloadFraction(file)
  const paused = file.state === 'paused'
  return (
    <svg
      className={'download-ring' + (amount === undefined && !paused ? ' indefinite' : '')}
      viewBox="0 0 24 24"
      width="24"
      height="24"
      aria-hidden
    >
      <circle cx="12" cy="12" r="11.5" fill="#b6b6fd" />
      <circle cx="12" cy="12" r="9.5" fill="#eeeefe" />
      <circle
        className="transfer-fraction"
        cx="12"
        cy="12"
        r="10.5"
        fill="none"
        stroke="#252adc"
        strokeWidth="3"
        pathLength="1"
        strokeDasharray="1"
        strokeDashoffset={1 - (amount ?? 0.25)}
        transform="rotate(-90 12 12)"
      />
      <circle cx="12" cy="12" r="8.95" fill="#eeeefe" />
      {paused ? (
        <path fill="#181951" d="M9 8h2v8H9zm4 0h2v8h-2z" />
      ) : (
        <path
          d="M12 8v8m-3.4-3.2L12 16.2l3.4-3.4"
          stroke="#1c235f"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      )}
    </svg>
  )
}

function DownloadBin({
  file,
  order = -1,
  closing = false,
  shotFading = false,
  floating,
}: {
  file: Download | RecentImage
  floating?: 'arriving' | 'landed'
  order?: number
  closing?: boolean
  shotFading?: boolean
}) {
  const badge = useUI((s) => s.downloadPopup)
  const own = file.id === badge?.id
  const shot = 'created' in file
  const live = !shot && runningDownload(file)
  const fading = shot ? shotFading : own && badge?.fading
  const inTray = order >= 0 && (!closing || !live)
  const retiring = closing && inTray
  return (
    <span
      key={file.id}
      aria-hidden
      className={
        'download-bin' +
        (floating === 'arriving' ? ' arriving' : '') +
        (inTray ? ' in-tray' : '') +
        (retiring ? ' retired' : '') +
        (fading && !inTray ? ' fading' : '')
      }
      style={{ '--bin-rise': -(30 + trayPitch * Math.max(0, order)) + 'px' } as CSSProperties}
      draggable={!live && !inTray}
      data-file={live ? undefined : file.name}
      data-state={shot ? 'completed' : file.state}
      data-download-id={file.id}
      onDragStart={(e) => {
        e.preventDefault()
        if (!live) act(file, 'drag')
      }}
    >
      {floating && !live ? (
        <span className="landed-arrow" />
      ) : (
        <span
          className={'bin-symbol' + (live ? ' transfer' : shot || badge?.thumbnail ? ' preview' : '')}
        >
          {live ? (
            <ProgressDisc file={file} />
          ) : (
            <FileImage image={shot ? mediaUrl(file, true) : own ? badge?.image : undefined} />
          )}
        </span>
      )}
    </span>
  )
}

// One slow thumbnail provider must never delay opening the tray, or
// prevent other rows from displaying their previews.
function FilePreview({ file }: { file: Download }) {
  const { id, profileId } = file
  const [preview, setPreview] = useState<{ image?: string; thumbnail?: boolean }>()
  useEffect(() => {
    let obsolete = false
    void request('downloadImages', { profileId, ids: [id] })
      .then(([row]) => {
        if (!obsolete) setPreview(row)
      })
      .catch(notifyError)
    return () => {
      obsolete = true
    }
  }, [id, profileId])
  return (
    <span className={'recent-picture' + (preview?.thumbnail ? ' preview' : '')}>
      <FileImage image={preview?.image} />
    </span>
  )
}
type TrayFile = (Download & { modified?: number }) | RecentImage | FolderItem
const dateOf = (d: TrayFile) =>
  'created' in d ? d.created : 'directory' in d ? d.modified : (d.modified ?? d.started)
function act(d: TrayFile, op: 'open' | 'drag' | 'show' | 'remove', trayOrder?: number) {
  if ('directory' in d)
    void request('recentFolder', {
      op: op === 'remove' ? 'hide' : op,
      id: d.id,
      trayOrder,
      profileId: current().profile.id,
    }).catch(notifyError)
  else if ('created' in d && !('source' in d)) {
    if (op !== 'remove') void mediaAction(d, op, trayOrder)
  } else if ('created' in d)
    void libraryAction({
      op: op === 'remove' ? 'hide' : op === 'show' ? 'showInFolder' : op,
      id: d.id,
      trayOrder,
    })
  else void request('download', { op, id: d.id, trayOrder }).catch(notifyError)
}
// The four row centers start 14 pt apart, then separate on one
// critically damped spring. Opacity follows each row in turn.
const trayMotion = { '--tray-rise': springTiming((2 * Math.PI) / 45, 1, 0.22) } as CSSProperties

function RecentFiles({
  cards,
  closing,
  hold,
  badgeId,
}: {
  badgeId?: ID
  cards: TrayFile[]
  closing: boolean
  hold: (active: boolean) => void
}) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  function menu(event: MouseEvent, file: TrayFile) {
    event.preventDefault()
    event.stopPropagation()
    hold(true)
    if ('created' in file) {
      void ('source' in file ? localMenu(file) : mediaMenu(file))
        .catch(notifyError)
        .finally(() => hold(false))
      return
    }
    const menu =
      'state' in file
        ? request('downloadMenu', file.id)
        : request('menu', {
            items: [
              { label: 'Open', id: 'open' },
              { label: get().platform === 'darwin' ? 'Show in Finder' : 'Show in Folder', id: 'show' },
              {},
              { label: 'Remove from List', id: 'remove' },
            ],
          }).then((op) => {
            if (op === 'show' || op === 'open' || op === 'remove') act(file, op)
          })
    void menu.catch(notifyError).finally(() => hold(false))
  }
  return (
    <div
      className={'recent-files' + (closing ? ' closing' : '')}
      aria-label="Recent Downloads"
      style={trayMotion}
    >
      {cards.map((d, i) => {
        const live = 'state' in d && runningDownload(d)
        const ready = !('state' in d) || d.state === 'completed'
        const blocked = 'state' in d && d.state === 'blocked'
        const canSchedule = live && openableDownload(d)
        return (
          <div
            className={
              'recent-download' + (live ? ' transferring' : '') + (d.id === badgeId ? ' carried' : '')
            }
            key={d.id}
            style={{ '--order': cards.length - i - 1 } as CSSProperties}
            onContextMenu={(e) => menu(e, d)}
          >
            <button
              className="file-label"
              aria-disabled={!ready && !canSchedule && !blocked}
              aria-label={blocked ? d.name + ', ' + transferStatus(d, now) : undefined}
              aria-pressed={canSchedule ? !!d.openWhenDone : undefined}
              onClick={() => {
                if (blocked) void request('download', { op: 'review', id: d.id }).catch(notifyError)
                else if (ready) act(d, 'open')
                else if (canSchedule)
                  void request('download', { op: 'toggleOpen', id: d.id }).catch(notifyError)
              }}
              title={
                blocked
                  ? 'Review insecure download…'
                  : canSchedule
                    ? 'Open when done'
                    : 'path' in d && d.path
                      ? d.path
                      : d.name
              }
              draggable={ready}
              onDragStart={(e) => {
                e.preventDefault()
                if (ready) act(d, 'drag', cards.length - i - 1)
              }}
            >
              <div className="recent-thumbnail">
                {'created' in d ? (
                  <span className="recent-picture preview">
                    <FileImage image={mediaUrl(d, true)} />
                  </span>
                ) : 'directory' in d ? (
                  <RecentIcon file={d} profileId={current().profile.id} />
                ) : live ? (
                  <ProgressDisc file={d} />
                ) : ready ? (
                  <FilePreview file={d} />
                ) : null}
              </div>
              <span className="recent-details">
                <strong className="truncate">{d.name}</strong>
                {blocked ? (
                  <small className="connection-warning">
                    <span>Download </span>blocked
                  </small>
                ) : (
                  <small className="truncate">
                    {'state' in d ? transferStatus(d, now) : trayClock(dateOf(d), now)}
                  </small>
                )}
              </span>
            </button>
            {live && (
              <div className="recent-actions">
                <button
                  aria-label={blocked ? 'Discard' : 'Cancel Download'}
                  onClick={() => void request('download', { id: d.id, op: 'cancel' }).catch(notifyError)}
                >
                  <X size={16} strokeWidth={1.5} />
                </button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function DownloadDock() {
  const s = useUI()
  const profileId = current(s).profile.id
  const root = useRef<HTMLDivElement>(null)
  const [hovered, hover] = useState(false)
  const [files, setFiles] = useState<TrayFile[]>([])
  const local = useComputerMedia()
  const [now, time] = useState(Date.now)
  useEffect(() => {
    if (!hovered) return
    time(Date.now())
    const timer = setInterval(() => time(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [hovered])
  const shots = useMemo(
    () => recentImages(local, s.data.media, profileId, Math.max(now, Date.now())),
    [local, s.data.media, profileId, now],
  )
  const shotIds = shots.map((d) => d.id).join(',')
  const [closing, close] = useState(false)
  const [menu, hold] = useState(false)
  const [crossing, cross] = useState(false)
  useEffect(() => {
    if (!crossing) return
    const footer = root.current?.parentElement
    const leave = () => cross(false)
    const clock = setTimeout(leave, trayDockGrace)
    footer?.addEventListener('pointerleave', leave)
    window.addEventListener('pointerdown', leave, true)
    return () => {
      clearTimeout(clock)
      footer?.removeEventListener('pointerleave', leave)
      window.removeEventListener('pointerdown', leave, true)
    }
  }, [crossing])
  const eligible =
    (hovered || menu || crossing) && s.focused && !s.panel && !s.drag && !s.intro && !s.library
  const entered = useRef(0)
  useEffect(() => {
    if (eligible) entered.current = performance.now()
  }, [eligible])
  const folder = useRecentItems(profileId, eligible || files.length > 0, shotIds).filter(
    (file) => file.modified > now - 86_400_000,
  )
  const folderIds = folder.map((file) => file.id).join(',')
  const downloads = s.downloads
  const shot = useScreenshotBadge(
    shots,
    local && [profileId, local.enabled, ...local.sources].join(':'),
    !!s.library,
  )
  const badge = badgeFile(s) ?? shot.pending
  // While a tray is open its thumbnails stay in place across a rename.
  const recent = files
    .map((file): TrayFile | undefined => {
      if ('created' in file) return shots.find((d) => d.id === file.id)
      if ('directory' in file) return folder.find((d) => d.id === file.id)
      const record = downloads.find((d) => d.id === file.id && d.profileId === profileId)
      return record && { ...record, modified: file.modified }
    })
    .filter((file): file is TrayFile => !!file)
  const ids = downloads
    .filter((d) => d.state === 'completed' && d.profileId === profileId && d.path)
    .slice(0, 32)
    .map((d) => d.id)
    .join(',')
  const unsettled = downloads
    .filter(
      (d) => d.profileId === profileId && (d.path || d.state === 'blocked') && d.state !== 'completed',
    )
    .slice(0, 32)
    .map((d) => d.id)
    .join(',')
  const [windowHeight, setWindowHeight] = useState(innerHeight)
  useEffect(() => {
    if (!hovered) return
    const measure = () => setWindowHeight(innerHeight)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [hovered])
  const limit = Math.max(1, Math.min(trayLimit, Math.floor((windowHeight - trayMask) / trayPitch)))
  const shown = recent.slice(-limit)
  const height = shown.length * trayPitch
  // The cancel control vanishes under the cursor. A native guest or a
  // detached target can swallow its mouseout, leaving React's hover state
  // latched. Trust the next pointer sample over another part of the window
  // while keeping the same grace period for a quick trip across the dock.
  useLayoutEffect(() => {
    if (!hovered || menu) return
    const move = (event: PointerEvent) => {
      const dock = root.current
      const next = event.target
      if (!dock || event.buttons || !(next instanceof Element) || dock.contains(next)) return
      cross(!!height && !closing && !!next.closest('.sidebar-footer'))
      hover(false)
    }
    const leave = () => {
      cross(false)
      hover(false)
    }
    // Layout alone can dispatch pointerover. In particular removing the
    // top file exposes a sidebar row without any movement of the pointer.
    window.addEventListener('pointermove', move, true)
    document.addEventListener('pointerleave', leave)
    return () => {
      window.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerleave', leave)
    }
  }, [hovered, menu, height, closing])
  const badgeOrder = shown
    .slice()
    .reverse()
    .findIndex((d) => d.id === badge?.id)
  const consume =
    badge && badgeOrder >= 0 && ('created' in badge || badge.state === 'completed')
      ? badge.id
      : undefined
  useLayoutEffect(() => {
    if (!consume || !closing) return
    // A completed preview is acknowledged when the user leaves the tray.
    // A live transfer keeps its badge and travels back to the button.
    const timer = setTimeout(() => {
      if (shot.pending?.id === consume) shot.clear()
      else if (get().downloadPopup?.id === consume)
        update((d) => {
          d.downloadPopup = undefined
        })
    }, 65)
    return () => clearTimeout(timer)
  }, [consume, closing])
  useLayoutEffect(() => {
    const side = root.current?.closest<HTMLElement>('.sidebar')
    if (!side || !height) return
    const viewport = side.querySelector('.space-deck')
    const measure = () => {
      // Align the mask with the tray even if an audio player or a download is in progress.
      const shelf = viewport
        ? side.getBoundingClientRect().bottom - 50 - viewport.getBoundingClientRect().bottom
        : 0
      side.style.setProperty('--tray-stop', height - 7 - shelf + 'px')
    }
    const observer = new ResizeObserver(measure)
    if (viewport) observer.observe(viewport)
    measure()
    side.style.setProperty('--tray-mask', trayMask + 'px')
    side.classList.add('display-files')
    side.classList.toggle('with-files', !closing)
    return () => {
      observer.disconnect()
      side.style.removeProperty('--tray-mask')
      side.style.removeProperty('--tray-stop')
      side.classList.remove('with-files', 'display-files')
    }
  }, [height, closing])
  useEffect(() => {
    if (!eligible || (!ids && !unsettled && !shotIds && !folderIds)) {
      if (!files.length) return
      let timer = window.setTimeout(
        () => {
          close(true)
          timer = window.setTimeout(() => setFiles([]), 290)
        },
        hovered ? 0 : trayLeave,
      )
      return () => clearTimeout(timer)
    }
    close(false)
    let obsolete = false
    const wait = new Promise<void>((resolve) =>
      window.setTimeout(
        resolve,
        files.length || badge ? 0 : Math.max(0, trayWait - (performance.now() - entered.current)),
      ),
    )
    void Promise.all([
      wait,
      ids
        ? request('downloadImages', { profileId, ids: ids.split(','), namesOnly: true })
        : Promise.resolve([]),
    ])
      .then(([, images]) => {
        if (obsolete) return
        const available = new Map(images.map((file) => [file.id, file.modified]))
        const rows = get()
          .downloads.filter(
            (d) =>
              d.profileId === profileId &&
              (available.has(d.id) ||
                d.state === 'blocked' ||
                (d.state !== 'completed' &&
                  d.path &&
                  (runningDownload(d) || d.started > Date.now() - 86_400_000))),
          )
          .map((d) => ({ ...d, modified: available.get(d.id) }))
        setFiles([...rows, ...shots, ...folder].sort((a, b) => dateOf(a) - dateOf(b)))
      })
      .catch(notifyError)
    return () => {
      obsolete = true
    }
  }, [eligible, ids, unsettled, profileId, shotIds, folderIds, badge?.id])
  return (
    <div
      className="download-dock"
      ref={root}
      onMouseEnter={() => {
        cross(false)
        hover(true)
      }}
      onMouseLeave={(e) => {
        const next = e.relatedTarget
        cross(!!height && !closing && next instanceof Element && !!next.closest('.sidebar-footer'))
        hover(false)
      }}
    >
      <button
        type="button"
        className="icon-btn library-trigger"
        data-dock="library"
        aria-label={s.library ? undefined : 'Library'}
        onContextMenu={(e) => {
          e.preventDefault()
          hover(false)
          void sourceMenu().catch(notifyError)
        }}
        onTransitionRun={playLibraryGlyph}
        onClick={() => {
          hover(false)
          execute('library')
        }}
      >
        <LibraryIcon />
        {badge && (
          <DownloadBin file={badge} closing={closing} order={badgeOrder} shotFading={shot.fading} />
        )}
      </button>
      {!!height && <RecentFiles badgeId={badge?.id} cards={shown} closing={closing} hold={hold} />}
    </div>
  )
}

// Only a newly arriving capture earns a badge. Opening Media, restoring a
// window or enabling a source must not replay yesterday's screenshots.
function useScreenshotBadge(shots: RecentImage[], scope: string | undefined, viewing: boolean) {
  const [pending, set] = useState<RecentImage>()
  const previous = useRef<{ scope: string; time: number } | undefined>(undefined)
  const [fading, fade] = useState(false)
  const newest = shots[0]
  useEffect(() => {
    const last = previous.current
    if (!scope || last?.scope !== scope) {
      // Changing Profile, showing Captures or enabling Screenshots should
      // expose the existing list without replaying its latest arrival.
      set(undefined)
      previous.current = scope ? { scope, time: Date.now() } : undefined
      return
    }
    if (!viewing && newest && newest.created > last.time && Date.now() - newest.created < binHold)
      set(newest)
    last.time = Math.max(newest?.created ?? 0, last.time)
  }, [newest?.id, scope])
  useEffect(() => {
    if (!pending) return
    if (!scope || viewing) {
      set(undefined)
      return
    }
    fade(false)
    let timer = setTimeout(
      () => {
        fade(true)
        timer = setTimeout(() => set(undefined), transferTime + binSettle)
      },
      Math.max(0, pending.created + binHold - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [pending, viewing, scope])
  return {
    pending: scope && !viewing && shots.some((item) => item.id === pending?.id) ? pending : undefined,
    fading,
    clear: () => set(undefined),
  }
}
