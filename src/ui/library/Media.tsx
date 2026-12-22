import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Ellipsis, Image, LockKeyhole, X } from 'lucide-react'
import type { MediaItem } from '../../shared/types'
import {
  localMediaURL,
  mediaSources,
  type MediaSource,
  type LocalMedia,
} from '../../shared/libraryMedia'
import { trayClock } from '../../shared/downloads'
import { IconButton } from '../common/Controls'
import { current, get, notifyError, organize, request, useUI } from '../store'
import { Empty } from './Library'
import { animateMedia } from './mediaMotion'
import { useComputerMedia, localMenu, libraryAction, sourceMenu } from './mediaSources'

function mediaAction(item: MediaItem, op: 'copy' | 'show' | 'save' | 'drag' | 'open') {
  return request('media', { id: item.id, op }).catch(notifyError)
}
async function mediaMenu(item: MediaItem) {
  const result = await request('menu', {
    items: [
      { id: 'copy', label: 'Copy Image' },
      { id: 'save', label: 'Save Image As…' },
      { id: 'open', label: 'Open Image' },
      {},
      { id: 'show', label: get().platform === 'darwin' ? 'Show in Finder' : 'Show in Folder' },
      {},
      { id: 'remove', label: 'Hide from Library' },
    ],
  })
  if (result === 'remove')
    organize('Delete Media', (s) => {
      s.data.media = s.data.media.filter((i) => i.id !== item.id)
    })
  else if (result === 'copy' || result === 'save' || result === 'show' || result === 'open')
    void mediaAction(item, result)
}
type Item = MediaItem | LocalMedia
const movie = (item: Item) => 'movie' in item && item.movie
const url = (item: Item, small = false) =>
  'source' in item ? localMediaURL(item, small) : 'arc-media://' + item.id
function menu(item: Item) {
  void ('source' in item ? localMenu(item) : mediaMenu(item)).catch(notifyError)
}
function action(item: Item, op: 'open' | 'drag') {
  if ('source' in item) void libraryAction({ op, id: item.id })
  else void mediaAction(item, op)
}

function Welcome({ sources }: { sources: MediaSource[] }) {
  const screenshots = get().platform === 'darwin' && sources.includes('screenshots')
  const folders = new Intl.ListFormat('en').format(
    (['documents', 'desktop', 'downloads'] as const)
      .filter((key) => sources.includes(key))
      .map((key) => mediaSources[key]),
  )
  return (
    <article className="media-welcome">
      <div className="media-welcome-symbol" aria-hidden>
        <svg width="92" height="74" viewBox="0 0 92 74" fill="none">
          <defs>
            <linearGradient id="media-cloud" x1="0" y1="0" x2="0.85" y2="1">
              <stop stopColor="var(--pink)" />
              <stop offset="1" stopColor="var(--blue)" />
            </linearGradient>
          </defs>
          <g transform="rotate(-11 42 39)">
            <rect x="9" y="11" width="58" height="45" rx="11" fill="url(#media-cloud)" />
            <circle cx="24" cy="25" r="5" fill="white" opacity=".94" />
            <path
              d="M14 47 26 34Q28 32 30 34L36 40 48 26Q50 24 52 26L62 38V45Q62 51 56 51H21Q15 51 14 47Z"
              fill="white"
              opacity=".89"
            />
          </g>
          <g transform="rotate(10 61 45)">
            <rect
              x="39"
              y="27"
              width="44"
              height="36"
              rx="10"
              fill="url(#media-cloud)"
              stroke="var(--media-card)"
              strokeWidth="3"
            />
            <path d="M57 38Q55 37 55 39.5V51Q55 53 57 52L67.5 46.5Q70 45 67.5 43.5Z" fill="white" />
          </g>
        </svg>
      </div>
      <h2>Your Media in the Library</h2>
      <p>
        Quickly grab screenshots, images, and videos from your computer by showing them in the Arc
        Library!
      </p>
      <button className="show-media" onClick={() => void libraryAction({ op: 'show' })}>
        Show Media
      </button>
      <button className="media-choices" onClick={() => void sourceMenu().catch(notifyError)}>
        Choose Folders…
      </button>
      <footer>
        <LockKeyhole size={11} />
        <span>
          Media stays on this computer. {folders && 'Use ' + folders + '. '}
          {screenshots && 'Include Mac screenshots in those folders and your screenshot location.'}
        </span>
      </footer>
    </article>
  )
}
function Thumbnail({ item }: { item: Item }) {
  if (movie(item))
    return (
      <video aria-label={item.name} src={url(item) + '#t=0.01'} preload="metadata" muted playsInline />
    )
  return <img alt={item.name} src={url(item, true)} loading="lazy" draggable={false} />
}
export function Media({ query }: { query: string }) {
  const s = useUI()
  const local = useComputerMedia()
  const profile = current(s).profile.id
  const captures = local?.sources.includes('captures')
    ? s.data.media.filter((item) => item.profileId === profile)
    : []
  const items: Item[] = [...captures, ...(local?.files ?? [])]
    .filter((item) =>
      (item.name + ' ' + ('url' in item ? item.url : mediaSources[item.source]))
        .toLowerCase()
        .includes(query),
    )
    .sort((a, b) => b.created - a.created)
  const [selected, select] = useState<string>()
  const origin = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const closing = useRef(false)
  const stopEffect = useRef<(() => void) | undefined>(undefined)
  const index = items.findIndex((item) => item.id === selected)
  const picked = items[index]
  const open = !!picked
  function move(delta: number) {
    if (!closing.current) select(items[index + delta]?.id ?? selected)
  }
  function close() {
    if (closing.current || !panel.current) return
    closing.current = true
    panel.current.querySelector('video')?.pause()
    stopEffect.current = animateMedia(panel.current, origin.current, true, () => select(undefined))
  }
  useLayoutEffect(() => {
    if (open)
      origin.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    else if (selected) select(undefined)
  }, [selected, open])
  useLayoutEffect(() => {
    const node = panel.current
    if (!open || !node) return
    node.focus({ preventScroll: true })
    closing.current = false
    stopEffect.current = animateMedia(node, origin.current, false)
    return () => {
      stopEffect.current?.()
      closing.current = false
      if (origin.current?.isConnected) origin.current.focus({ preventScroll: true })
    }
  }, [open])
  useLayoutEffect(() => {
    if (!open) return
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' || e.key === ' ') close()
      else if (e.key === 'Tab') {
        const controls = [
          ...(panel.current?.querySelectorAll<HTMLElement>('button:enabled,video[controls]') ?? []),
        ]
        const first = controls[0],
          last = controls.at(-1)
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current))
          last?.focus()
        else if (!e.shiftKey && document.activeElement === last) first?.focus()
        else return
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') move(e.key === 'ArrowLeft' ? -1 : 1)
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  if (s.options.mode === 'incognito')
    return (
      <Empty icon={<Image size={40} />} title={query ? 'No matching media' : 'Nothing here yet!'}>
        Your regular Library and computer folders are hidden in Incognito.
      </Empty>
    )
  if (!local) return null
  return (
    <>
      {!local.enabled && !query && <Welcome sources={local.sources} />}
      {!!local.blocked.length && (
        <p className="media-blocked">
          Allow access to {local.blocked.map((name) => mediaSources[name]).join(', ')} in System Settings
          to see more media.
        </p>
      )}
      {!items.length && (query || local.enabled) && (
        <Empty icon={<Image size={40} />} title={query ? 'No matching media' : 'Nothing here yet!'}>
          {query
            ? 'Try another name.'
            : 'Save media to your Documents, Desktop, and Download Folders to see them here, alongside your Captures in Arc.'}
        </Empty>
      )}
      {!!items.length && (
        <div className="collection-grid">
          {items.map((item) => (
            <button
              className="collection-tile capture-tile"
              key={item.id}
              title={item.name}
              aria-label={item.name}
              data-source={'source' in item ? item.source : 'captures'}
              ref={
                item.id === selected
                  ? (el) => {
                      if (el) origin.current = el
                    }
                  : undefined
              }
              onClick={() => select(item.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                menu(item)
              }}
              draggable
              onDragStart={(e) => {
                e.preventDefault()
                action(item, 'drag')
              }}
            >
              <Thumbnail item={item} />
              {movie(item) && (
                <svg
                  className="movie-play"
                  width="18"
                  height="20"
                  viewBox="0 0 18 20"
                  fill="white"
                  aria-hidden
                >
                  <path d="M0 2.5C0 .3 1.9-.6 3.8.5l12.7 7.4c2 1.2 2 3 0 4.2L3.8 19.5C1.9 20.6 0 19.7 0 17.5Z" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
      {picked && (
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
              <IconButton
                label="Next Image"
                disabled={index === items.length - 1}
                onClick={() => move(1)}
              >
                <ChevronRight size={16} />
              </IconButton>
              <span className="truncate">{picked.name}</span>
              <small title={new Date(picked.created).toLocaleString()}>
                {trayClock(picked.created)}
              </small>
              <i className="spacer" />
              <IconButton label="More" onClick={() => menu(picked)}>
                <Ellipsis size={17} />
              </IconButton>
              <button className="secondary" onClick={() => action(picked, 'open')}>
                {s.platform === 'darwin'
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
              {(!movie(picked) || s.platform === 'darwin') && (
                <img className="blurred" src={url(picked, true)} alt="" />
              )}
              {movie(picked) ? (
                <video
                  key={picked.id}
                  src={url(picked)}
                  aria-label={picked.name}
                  controls
                  playsInline
                  autoPlay
                />
              ) : (
                <img
                  alt={picked.name}
                  src={url(picked)}
                  draggable
                  onDragStart={(e) => {
                    e.preventDefault()
                    action(picked, 'drag')
                  }}
                />
              )}
            </div>
          </article>
        </div>
      )}
    </>
  )
}
