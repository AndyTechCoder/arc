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
} from '../../shared/downloads'
import type { Download, ID } from '../../shared/types'
import { current, get, request, update, useUI, notifyError } from '../store'
import { execute, library } from '../browser/actions'
import { DownloadRename } from './DownloadRename'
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
function RecentFiles({ cards, closing }: { cards: Download[]; closing: boolean }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  function menu(event: MouseEvent, id: ID) {
    event.preventDefault()
    event.stopPropagation()
    void request('menu', {
      items: [
        { label: 'Open', id: 'open' },
        { label: get().platform === 'darwin' ? 'Show in Finder' : 'Show in Folder', id: 'show' },
        {},
        { label: 'Remove from List', id: 'remove' },
      ],
    })
      .then((op) => {
        if (op === 'show' || op === 'open' || op === 'remove') return request('download', { id, op })
        return undefined
      })
      .catch(notifyError)
  }
  return (
    <div className={'recent-files' + (closing ? ' closing' : '')} aria-label="Recent Downloads">
      {cards.map((d, i) => (
        <div
          className="recent-download"
          key={d.id}
          style={{ '--order': cards.length - i - 1 } as CSSProperties}
          onContextMenu={(e) => menu(e, d.id)}
        >
          <button
            className="file-label"
            onClick={() => void request('download', { op: 'open', id: d.id }).catch(notifyError)}
            title={d.path}
            draggable
            onDragStart={(e) => {
              e.preventDefault()
              drag(d.id)
            }}
          >
            <div className="recent-thumbnail">
              <FilePreview file={d} />
            </div>
            <span>
              <strong className="truncate">{d.name}</strong>
              <small>{trayClock(d.started, now)}</small>
            </span>
          </button>
          <div className="recent-actions">
            <button
              aria-label={get().platform === 'darwin' ? 'Show in Finder' : 'Show in Folder'}
              onClick={() => void request('download', { id: d.id, op: 'show' })}
            >
              <Search size={13} />
            </button>
            <button
              aria-label="Remove from List"
              onClick={() => void request('download', { id: d.id, op: 'remove' })}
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
  const [files, setFiles] = useState<Download[]>([])
  const [closing, close] = useState(false)
  const eligible = hovered && s.focused && !s.panel && !s.drag && !s.intro
  const downloads = s.downloads
  // While a tray is open its thumbnails stay in place across a rename.
  const recent = files
    .map((file) => downloads.find((d) => d.id === file.id && d.profileId === profileId))
    .filter((file): file is Download => !!file)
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
    if (!eligible || !ids) {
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
    const wait = new Promise<void>((resolve) => window.setTimeout(resolve, files.length ? 0 : trayWait))
    void Promise.all([
      wait,
      request('downloadImages', { profileId, ids: ids.split(','), namesOnly: true }),
    ])
      .then(([, images]) => {
        if (obsolete) return
        const available = new Set(images.map((file) => file.id))
        const rows = get().downloads.filter((d) => d.profileId === profileId && available.has(d.id))
        setFiles(rows.sort((a, b) => a.started - b.started))
      })
      .catch(notifyError)
    return () => {
      obsolete = true
    }
  }, [eligible, ids, profileId])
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
        aria-label="Library"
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
        <DownloadBin />
      </button>
      {!!height && <RecentFiles cards={shown} closing={closing} />}
    </div>
  )
}
