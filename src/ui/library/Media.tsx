import { useId } from 'react'
import { Image, ShieldCheck, X } from 'lucide-react'
import type { MediaItem } from '../../shared/types'
import type { Requests } from '../../shared/bridge'
import { webURL } from '../../shared/webURL'
import { copyText } from '../browser/actions'
import { openURL } from '../browser/navigation'
import { mediaSources, type MediaSource, type LocalMedia } from '../../shared/libraryMedia'
import { current, get, notifyError, organize, request, useUI } from '../store'
import { Empty } from './Library'
import { useMediaPreview, movie, mediaUrl } from './MediaPreview'
import { useComputerMedia, localMenu, libraryAction, sourceMenu } from './mediaSources'

function mediaAction(item: MediaItem, op: Requests['media'][0]['op']) {
  return request('media', { id: item.id, op }).catch(notifyError)
}
async function mediaMenu(item: MediaItem) {
  const mac = get().platform === 'darwin'
  const source = webURL(item.url)?.href
  const result = await request('menu', {
    items: [
      { id: 'copy', label: 'Copy Image' },
      { id: 'save', label: 'Save Image As…' },
      { id: 'open', label: 'Open Image' },
      ...(mac
        ? [{}, { id: 'message', label: 'Send via iMessage…' }, { id: 'airdrop', label: 'AirDrop…' }]
        : []),
      {},
      { id: 'show', label: mac ? 'Show in Finder' : 'Show in Folder' },
      ...(source
        ? [{}, { id: 'openURL', label: 'Open URL' }, { id: 'copyURL', label: 'Copy URL' }]
        : []),
      {},
      { id: 'remove', label: 'Hide from Library' },
    ],
  })
  // A menu can outlive a Profile switch or a change in another window.
  const s = get()
  if (
    !result ||
    current(s).profile.id !== item.profileId ||
    !s.data.media.some((m) => m.id === item.id && m.profileId === item.profileId && m.url === item.url)
  )
    return
  if (result === 'openURL' && source) openURL(source)
  else if (result === 'copyURL' && source) await copyText(source, 'Copied URL', source)
  else if (result === 'remove')
    organize('Delete Media', (s) => {
      s.data.media = s.data.media.filter((i) => i.id !== item.id)
    })
  else if (
    result === 'copy' ||
    result === 'save' ||
    result === 'show' ||
    result === 'open' ||
    result === 'message' ||
    result === 'airdrop'
  )
    void mediaAction(item, result)
}
type Item = MediaItem | LocalMedia
function menu(item: Item) {
  void ('source' in item ? localMenu(item) : mediaMenu(item)).catch(notifyError)
}
function action(item: Item, op: 'viewer' | 'drag') {
  if ('source' in item) void libraryAction({ op, id: item.id })
  else void mediaAction(item, op)
}

function Photographs({ intro = false }: { intro?: boolean }) {
  const gradient = useId()
  const color = intro ? 'url(#' + gradient + ')' : 'currentColor'
  return (
    <svg width={intro ? 44 : 58} height={intro ? 36 : 48} viewBox="0 0 44 36" fill="none" aria-hidden>
      <defs>
        <linearGradient id={gradient} x1={0} x2={44} y1={0} y2={36} gradientUnits="userSpaceOnUse">
          <stop stopColor="#c592c1" />
          <stop offset={1} stopColor="#6670e9" />
        </linearGradient>
      </defs>
      <g stroke={color} strokeWidth={intro ? 4 : 2.5}>
        <path d="M8 28Q5 28 4.5 24.5L2.3 11Q1.5 6.8 5.7 6.1L26 2.4Q30 1.8 30.8 5.9L31.5 9" />
        <rect x={12} y={11} width={30} height={23} rx={4} />
      </g>
      <g fill={color}>
        <circle cx={22} cy={19} r={3.5} />
        <path d="M11 30L17 24Q19 22 21 24L24 27L30 21Q32 19 34 21L43 29V31Q43 35 38 35H16Q11 35 11 30Z" />
      </g>
    </svg>
  )
}

function Welcome({ sources }: { sources: MediaSource[] }) {
  const choices = sources
    .filter((s) => s !== 'screenshots' || get().platform === 'darwin')
    .map((s) => mediaSources[s])
  const folders = choices.length ? new Intl.ListFormat('en').format(choices) : 'No folders selected'
  return (
    <div className="media-intro">
      <div className="media-placeholder" aria-hidden>
        <strong>Today</strong>
        {Array.from({ length: 5 }, (_, i) => (
          <i key={i} />
        ))}
        <strong>Yesterday</strong>
        {Array.from({ length: 12 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
      <article className="media-welcome">
        <button
          type="button"
          className="media-dismiss"
          aria-label="Dismiss Media introduction"
          onClick={() => void libraryAction({ op: 'dismissIntro' })}
        >
          <X size={14} strokeWidth={2.5} />
        </button>
        <div className="media-welcome-symbol" aria-hidden>
          <Photographs intro />
        </div>
        <h2>Your Media in the Library</h2>
        <p>
          Quickly grab screenshots, images, and videos from your computer by showing them in the Arc
          Library!
        </p>
        <button
          className="show-media"
          aria-description={folders}
          title={folders}
          onClick={() => void libraryAction({ op: 'show' })}
        >
          Show Media
        </button>
        <footer>
          <ShieldCheck size={13} />
          <span>
            Media previews stay on your computer.{' '}
            <button
              className="media-choices"
              title={folders}
              aria-haspopup="menu"
              onClick={() => void sourceMenu().catch(notifyError)}
            >
              Choose Folders…
            </button>
          </span>
        </footer>
      </article>
    </div>
  )
}
function Thumbnail({ item }: { item: Item }) {
  if (movie(item))
    return (
      <video
        aria-label={item.name}
        src={mediaUrl(item) + '#t=0.01'}
        preload="metadata"
        muted
        playsInline
      />
    )
  return <img alt={item.name} src={mediaUrl(item, true)} loading="lazy" draggable={false} />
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
  const { selected, select, origin, preview } = useMediaPreview(items, menu, action)
  if (s.options.mode === 'incognito')
    return (
      <Empty icon={<Image size={40} />} title={query ? 'No matching media' : 'Nothing here yet!'}>
        Your regular Library and computer folders are hidden in Incognito.
      </Empty>
    )
  if (!local) return null
  return (
    <>
      {!local.enabled && !query && !local.introductionHidden && <Welcome sources={local.sources} />}
      {!!local.blocked.length && (
        <p className="media-blocked">
          Allow access to {local.blocked.map((name) => mediaSources[name]).join(', ')} in System Settings
          to see more media.
        </p>
      )}
      {!items.length && (query || local.enabled || local.introductionHidden) && (
        <div className="empty-library empty-media">
          <Photographs />
          <strong>{query ? 'No matching media' : 'Nothing here yet!'}</strong>
          <p>
            {query
              ? 'Try another name.'
              : 'Save media to your Documents, Desktop, and Download Folders to see them here, alongside your Captures in Arc.'}
          </p>
          {!query && (
            <button
              type="button"
              className="media-learn"
              onClick={() => {
                if (local.enabled) void sourceMenu().catch(notifyError)
                else void libraryAction({ op: 'learnMore' })
              }}
            >
              {local.enabled ? 'Choose Folders…' : 'Learn more'}
            </button>
          )}
        </div>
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
      {preview}
    </>
  )
}
