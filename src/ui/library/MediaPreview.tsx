import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Ellipsis, X } from 'lucide-react'
import type { Download, MediaItem } from '../../shared/types'
import { mediaUrl, type LocalMedia } from '../../shared/libraryMedia'
import { trayClock } from '../../shared/downloads'
import { IconButton } from '../common/Controls'
import { request, useUI } from '../store'
import { animateMedia } from './mediaMotion'

type Item = MediaItem | LocalMedia
export const movie = (item: Item | Download) => 'movie' in item && item.movie

function fit(image: HTMLImageElement) {
  image.style.setProperty('--image-ratio', String(image.naturalWidth / image.naturalHeight))
}

function DownloadedImage({
  item,
  drag,
  ready,
}: {
  item: Download
  drag: () => void
  ready: () => void
}) {
  const [src, show] = useState<string>()
  const [failed, fail] = useState(false)
  const { id, profileId } = item
  useEffect(() => {
    let obsolete = false
    let local: string | undefined
    void request('previewDownload', { id, profileId })
      .then((image) => {
        if (obsolete) return
        if (!image) return fail(true)
        local = URL.createObjectURL(new Blob([image.data], { type: image.mime }))
        show(local)
      })
      .catch(() => {
        if (!obsolete) fail(true)
      })
    return () => {
      obsolete = true
      if (local) URL.revokeObjectURL(local)
    }
  }, [id, profileId])
  if (failed) return <p role="status">This image is unavailable.</p>
  if (!src) return null
  return (
    <>
      <img className="blurred" src={src} alt="" draggable={false} />
      <img
        alt={item.name}
        src={src}
        draggable
        onLoad={(event) => {
          fit(event.currentTarget)
          ready()
        }}
        onError={() => fail(true)}
        onDragStart={(event) => {
          event.preventDefault()
          drag()
        }}
      />
    </>
  )
}

// Keep one set of preview controls, focus behavior and return animations
// for the Media grid and the virtualized Downloads list.
export function useMediaPreview<T extends Item | Download>(
  all: T[],
  menu: (item: T) => void,
  action: (item: T, op: 'viewer' | 'drag') => void,
  more?: { from: string; load: () => string },
) {
  const mac = useUI((s) => s.platform === 'darwin')
  const [selected, select] = useState<string>()
  const [decoded, decode] = useState<string>()
  const origin = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const closing = useRef(false)
  const restoreFocus = useRef(false)
  const editor = useRef<HTMLInputElement | undefined>(undefined)
  const show = useCallback((id: string, search?: HTMLInputElement) => {
    editor.current = search
    select(id)
  }, [])
  const control = useRef<HTMLElement | null>(null)
  const stopEffect = useRef<(() => void) | undefined>(undefined)
  const picked = selected ? all.find((item) => item.id === selected) : undefined
  const items =
    picked && 'started' in picked
      ? all.filter((item) => 'started' in item && item.profileId === picked.profileId)
      : all
  const index = picked ? items.indexOf(picked) : -1
  const open = !!picked
  const next = picked && items[index + 1]
  const last = next ? undefined : picked
  const canLoad = more && last?.id === more.from
  function move(delta: number) {
    if (closing.current) return
    const id = items[index + delta]?.id ?? (delta > 0 && canLoad ? more.load() : undefined)
    // Once the user navigates, return to that image in the list.
    if (id) show(id)
  }
  function close() {
    if (closing.current || !panel.current) return
    closing.current = true
    panel.current.querySelector('video')?.pause()
    stopEffect.current = animateMedia(panel.current, origin.current, true, () => select(undefined))
  }
  useLayoutEffect(() => {
    decode(undefined)
    if (open)
      origin.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    else if (selected) select(undefined)
  }, [selected, open])
  useLayoutEffect(() => {
    const node = panel.current
    if (!open || !node) {
      // Restore focus after React finishes removing the overlay. During
      // cleanup it suppresses focus events, so the virtual list cannot
      // learn which row must survive a later page insertion.
      const target = editor.current?.isConnected ? editor.current : origin.current
      if (restoreFocus.current && target?.isConnected) target.focus({ preventScroll: true })
      editor.current = undefined
      restoreFocus.current = false
      control.current = null
      origin.current = null
      return
    }
    restoreFocus.current = true
    node.focus({ preventScroll: true })
    closing.current = false
    stopEffect.current = animateMedia(node, origin.current, false)
    return () => {
      stopEffect.current?.()
      stopEffect.current = undefined
      closing.current = false
    }
  }, [open])
  useLayoutEffect(() => {
    if (!open) return
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' || e.key === ' ') close()
      else if (e.key === 'Tab') {
        // The last Next/Previous click disables that very button. Blink
        // then moves focus to the body, but the next Tab should continue
        // from the button's position and stay in this dialog.
        const controls = [
          ...(panel.current?.querySelectorAll<HTMLElement>('button,video[controls]') ?? []),
        ]
        let at = controls.findIndex((node) => node === control.current)
        if (at < 0 && e.shiftKey) at = 0
        for (let count = 0; count < controls.length; count++) {
          at = (at + controls.length + (e.shiftKey ? -1 : 1)) % controls.length
          if (!controls[at].matches(':disabled')) {
            controls[at].focus({ preventScroll: true })
            break
          }
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') move(e.key === 'ArrowLeft' ? -1 : 1)
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  const created = picked ? ('started' in picked ? picked.started : picked.created) : 0
  const preview = picked && (
    <div
      className="media-layer"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <article
        role="dialog"
        tabIndex={-1}
        ref={panel}
        onFocusCapture={(event) => {
          control.current = event.target
        }}
        aria-modal
        aria-label={movie(picked) ? 'Preview Video' : 'Preview Image'}
      >
        <header>
          <IconButton label="Close Preview" onClick={close}>
            <X size={16} />
          </IconButton>
          <IconButton label="Previous Image" disabled={index <= 0} onClick={() => move(-1)}>
            <ChevronLeft size={16} />
          </IconButton>
          <IconButton label="Next Image" disabled={!next && !canLoad} onClick={() => move(1)}>
            <ChevronRight size={16} />
          </IconButton>
          <span className="truncate">{picked.name}</span>
          <small title={new Date(created).toLocaleString()}>{trayClock(created)}</small>
          <i className="spacer" />
          <IconButton label="More" onClick={() => menu(picked)}>
            <Ellipsis size={17} />
          </IconButton>
          <button
            className="secondary"
            disabled={'started' in picked && decoded !== picked.id}
            onClick={() => action(picked, 'viewer')}
          >
            {mac
              ? movie(picked)
                ? 'Open in QuickTime Player'
                : 'Open in Preview'
              : movie(picked)
                ? 'Open Video'
                : 'Open Image'}
            <ArrowUpRight size={14} />
          </button>
        </header>
        <div
          onContextMenu={(e) => {
            e.preventDefault()
            menu(picked)
          }}
        >
          {'started' in picked ? (
            <DownloadedImage
              key={picked.id}
              item={picked}
              ready={() => decode(picked.id)}
              drag={() => action(picked, 'drag')}
            />
          ) : (
            <>
              {(!movie(picked) || mac) && (
                <img className="blurred" src={mediaUrl(picked, true)} alt="" />
              )}
              {movie(picked) ? (
                <video
                  key={picked.id}
                  src={mediaUrl(picked)}
                  aria-label={picked.name}
                  controls
                  playsInline
                  autoPlay
                />
              ) : (
                <img
                  key={picked.id}
                  alt={picked.name}
                  onLoad={(event) => fit(event.currentTarget)}
                  src={mediaUrl(picked)}
                  draggable
                  onDragStart={(e) => {
                    e.preventDefault()
                    action(picked, 'drag')
                  }}
                />
              )}
            </>
          )}
        </div>
      </article>
    </div>
  )
  return { selected, select: show, origin, preview, last }
}
