import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { FileText, Search, X } from 'lucide-react'
import {
  binHold,
  flightGeometry,
  trayWait,
  trayClock,
  trayLeave,
  trayPitch,
  trayMask,
  type FolderItem,
} from '../../shared/downloads'
import { localMediaURL, recentScreenshots, type LocalMedia } from '../../shared/libraryMedia'
import { useComputerMedia, libraryAction, localMenu, sourceMenu } from '../library/mediaSources'
import type { Download, ID } from '../../shared/types'
import { current, get, request, update, useUI, notifyError } from '../store'
import { execute, library } from '../browser/actions'
import { DownloadRename } from './DownloadRename'
import { RecentIcon, useRecentItems } from './RecentItems'
import { LibraryIcon } from '../common/Icons'

function FileImage({ image }: { image?: string }) {
  return image ? <img alt="" src={image} draggable={false} /> : <FileText size={21} />
}

function drag(id: ID) {
  void request('download', { id, op: 'drag' }).catch(notifyError)
}

// This layer lives above all webviews. Only the initiating window
// receives the flight, even if another window mirrors its Library.
export function DownloadFlights() {
  const root = useRef<HTMLDivElement>(null)
  const s = useUI()
  useEffect(() => {
    let timer = 0
    const cleanup = new Set<Animation>()
    const stop = window.arc.on('downloadComplete', ({ id, profileId, point }) => {
      const state = get()
      if (
        !root.current ||
        current(state).profile.id !== profileId ||
        state.library ||
        state.mediaFullscreen
      )
        return
      const hidden = (state.layout.sidebarHidden && !state.edge) || state.options.mode === 'little'
      const trajectory = flightGeometry(point, innerWidth, innerHeight, hidden)
      const reduced =
        !state.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches
      if (!reduced) {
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
              Math.max(0, f.diameter / 48) +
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
        animation.onfinish = () => {
          el.remove()
          cleanup.delete(animation)
        }
      }
      update((d) => {
        d.downloadPopup = { id, profileId }
      })
      void request('downloadImages', { ids: [id], profileId })
        .then(([file]) => {
          if (get().downloadPopup?.id === id)
            update((d) => {
              if (!file) d.downloadPopup = undefined
              else if (d.downloadPopup) d.downloadPopup.image = file.image
            })
        })
        .catch(notifyError)
      clearTimeout(timer)
      timer = window.setTimeout(
        () => {
          if (get().downloadPopup?.id !== id) return
          update((d) => {
            if (d.downloadPopup) d.downloadPopup.fading = true
          })
          timer = window.setTimeout(
            () =>
              update((d) => {
                if (d.downloadPopup?.id === id) d.downloadPopup = undefined
              }),
            150,
          )
        },
        (reduced ? 0 : trajectory.duration) + binHold,
      )
    })
    return () => {
      stop()
      clearTimeout(timer)
      for (const animation of cleanup) animation.cancel()
    }
  }, [])
  const hidden = (s.layout.sidebarHidden && !s.edge) || s.options.mode === 'little'
  return (
    <>
      <div className="flight-layer" aria-hidden ref={root} />
      <DownloadRename />
      {hidden && !s.library && s.downloadPopup?.profileId === current(s).profile.id && (
        <button
          type="button"
          className="floating-download"
          aria-label="View Downloads"
          onClick={() => library('downloads')}
        >
          <DownloadBin />
        </button>
      )}
    </>
  )
}

function DownloadBin() {
  const s = useUI()
  const badge = s.downloadPopup
  if (!badge || badge.profileId !== current(s).profile.id) return null
  const download = s.downloads.find((d) => d.id === badge.id)
  if (!download) return null
  return (
    <span
      key={badge.id}
      className={'download-bin' + (badge.fading ? ' fading' : '')}
      draggable
      data-file={download.name}
      onDragStart={(e) => {
        e.preventDefault()
        drag(download.id)
      }}
    >
      <FileImage image={badge.image} />
    </span>
  )
}

// One slow thumbnail provider must never delay opening the tray, or
// prevent other rows from displaying their previews.
function FilePreview({ file }: { file: Download }) {
  const { id, profileId } = file
  const [image, setImage] = useState<string>()
  useEffect(() => {
    let obsolete = false
    void request('downloadImages', { profileId, ids: [id] })
      .then(([row]) => {
        if (!obsolete) setImage(row?.image)
      })
      .catch(notifyError)
    return () => {
      obsolete = true
    }
  }, [id, profileId])
  return <FileImage image={image} />
}
type TrayFile = (Download & { modified?: number }) | LocalMedia | FolderItem
const dateOf = (d: TrayFile) =>
  'created' in d ? d.created : 'directory' in d ? d.modified : (d.modified ?? d.started)
function act(d: TrayFile, op: 'open' | 'drag' | 'show' | 'remove') {
  if ('directory' in d)
    void request('recentFolder', {
      op: op === 'remove' ? 'hide' : op,
      id: d.id,
      profileId: current().profile.id,
    }).catch(notifyError)
  else if ('created' in d)
    void libraryAction({ op: op === 'remove' ? 'hide' : op === 'show' ? 'showInFolder' : op, id: d.id })
  else void request('download', { op, id: d.id }).catch(notifyError)
}
function RecentFiles({
  cards,
  closing,
  hold,
}: {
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
    if ('created' in file) {
      void localMenu(file).catch(notifyError)
      return
    }
    hold(true)
    void request('menu', {
      items: [
        { label: 'Open', id: 'open' },
        { label: get().platform === 'darwin' ? 'Show in Finder' : 'Show in Folder', id: 'show' },
        {},
        { label: 'Remove from List', id: 'remove' },
      ],
    })
      .then((op) => {
        if (op === 'show' || op === 'open' || op === 'remove') act(file, op)
      })
      .catch(notifyError)
      .finally(() => hold(false))
  }
  return (
    <div className={'recent-files' + (closing ? ' closing' : '')} aria-label="Recent Downloads">
      {cards.map((d, i) => (
        <div
          className="recent-download"
          key={d.id}
          style={{ '--order': cards.length - i - 1 } as CSSProperties}
          onContextMenu={(e) => menu(e, d)}
        >
          <button
            className="file-label"
            onClick={() => act(d, 'open')}
            title={'path' in d ? d.path : d.name}
            draggable
            onDragStart={(e) => {
              e.preventDefault()
              act(d, 'drag')
            }}
          >
            <div className="recent-thumbnail">
              {'created' in d ? (
                <FileImage image={localMediaURL(d, true)} />
              ) : 'directory' in d ? (
                <RecentIcon file={d} profileId={current().profile.id} />
              ) : (
                <FilePreview file={d} />
              )}
            </div>
            <span>
              <strong className="truncate">{d.name}</strong>
              <small>{trayClock(dateOf(d), now)}</small>
            </span>
          </button>
          <div className="recent-actions">
            <button
              aria-label={get().platform === 'darwin' ? 'Show in Finder' : 'Show in Folder'}
              onClick={() => act(d, 'show')}
            >
              <Search size={13} />
            </button>
            <button
              aria-label={'created' in d ? 'Hide from Arc' : 'Remove from List'}
              onClick={() => act(d, 'remove')}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      ))}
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
  const shots = recentScreenshots(local?.files ?? [], Math.max(now, Date.now())).slice(0, 6)
  const shotIds = shots.map((d) => d.id).join(',')
  const [closing, close] = useState(false)
  const [menu, hold] = useState(false)
  const eligible = (hovered || menu) && s.focused && !s.panel && !s.drag && !s.intro && !s.library
  const entered = useRef(0)
  useEffect(() => {
    if (eligible) entered.current = performance.now()
  }, [eligible])
  const folder = useRecentItems(profileId, eligible || files.length > 0, shotIds).filter(
    (file) => file.modified > now - 86_400_000,
  )
  const folderIds = folder.map((file) => file.id).join(',')
  const downloads = s.downloads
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
    .filter((d) => d.state === 'completed' && d.profileId === profileId)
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
  const limit = Math.max(1, Math.min(5, Math.floor((windowHeight - trayMask) / trayPitch)))
  const shown = recent.slice(-limit)
  const height = shown.length * trayPitch
  useLayoutEffect(() => {
    const side = root.current?.closest<HTMLElement>('.sidebar')
    if (!side || !height) return
    const viewport = side.querySelector('.space-deck')
    const measure = () => {
      // Align the mask with the tray even if an audio player or a download is in progress.
      const shelf = viewport
        ? side.getBoundingClientRect().bottom - 50 - viewport.getBoundingClientRect().bottom
        : 0
      side.style.setProperty('--tray-stop', height + 1 - shelf + 'px')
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
    if (!eligible || (!ids && !shotIds && !folderIds)) {
      if (!files.length) return
      let timer = window.setTimeout(
        () => {
          close(true)
          timer = window.setTimeout(() => setFiles([]), 165)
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
        files.length ? 0 : Math.max(0, trayWait - (performance.now() - entered.current)),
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
          .downloads.filter((d) => d.profileId === profileId && available.has(d.id))
          .map((d) => ({ ...d, modified: available.get(d.id) }))
        setFiles([...rows, ...shots, ...folder].sort((a, b) => dateOf(a) - dateOf(b)))
      })
      .catch(notifyError)
    return () => {
      obsolete = true
    }
  }, [eligible, ids, profileId, shotIds, folderIds])
  return (
    <div
      className="download-dock"
      ref={root}
      onMouseEnter={() => hover(true)}
      onMouseLeave={() => hover(false)}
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
        onTransitionRun={(e) => {
          if (!(e.target as Element).matches('.library-star') || e.propertyName !== 'transform') return
          if (!get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches)
            return
          const dot = e.currentTarget.querySelector('.library-dot circle')
          const triangle = e.currentTarget.querySelector('.library-triangle path')
          dot?.getAnimations().forEach((a) => a.cancel())
          triangle?.getAnimations().forEach((a) => a.cancel())
          dot?.animate(
            [{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0, offset: 0.65 }, { opacity: 1 }],
            440,
          )
          triangle?.animate(
            [
              { scale: 1, opacity: 1 },
              { scale: 0.5, opacity: 0, offset: 0.29 },
              { scale: 1.4, opacity: 0, offset: 0.32 },
              { scale: 1.19, opacity: 1, offset: 0.49 },
              { scale: 1, opacity: 1 },
            ],
            440,
          )
        }}
        onClick={() => {
          hover(false)
          execute('library')
        }}
      >
        <LibraryIcon />
        <ScreenshotBadge shots={shots} enabled={!!local?.enabled} />
        <DownloadBin />
      </button>
      {!!height && <RecentFiles cards={shown} closing={closing} hold={hold} />}
    </div>
  )
}

// Only a newly arriving capture earns a badge. Opening Media, restoring a
// window or enabling a source must not replay yesterday's screenshots.
function ScreenshotBadge({ shots, enabled }: { shots: LocalMedia[]; enabled: boolean }) {
  const [pending, set] = useState<LocalMedia>()
  const previous = useRef<number | undefined>(undefined)
  const busy = useUI((s) => !!s.downloadPopup)
  const newest = shots[0]
  useEffect(() => {
    if (
      enabled &&
      newest &&
      previous.current !== undefined &&
      newest.created > previous.current &&
      Date.now() - newest.created < binHold
    )
      set(newest)
    previous.current = enabled
      ? Math.max(newest?.created ?? 0, previous.current ?? Date.now())
      : undefined
  }, [newest?.id, enabled])
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(() => set(undefined), Math.max(0, pending.created + binHold - Date.now()))
    return () => clearTimeout(timer)
  }, [pending])
  if (!pending || busy || !shots.some((item) => item.id === pending.id)) return null
  return (
    <span
      className="download-bin"
      draggable
      data-file={pending.name}
      onDragStart={(event) => {
        event.preventDefault()
        act(pending, 'drag')
      }}
    >
      <FileImage image={localMediaURL(pending, true)} />
    </span>
  )
}
