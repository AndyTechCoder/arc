import {
  ArrowDownToLine,
  Check,
  Folder,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react'
import type { Download } from '../../shared/types'
import { findPage } from '../../shared/workspace'
import { current, get, liveViews, pageById, request, update, useUI } from '../store'
import { Favicon } from '../common/Icons'
import { IconButton } from '../common/Controls'
import { focusTab } from '../browser/navigation'
import { library } from '../browser/actions'

export function sizeText(n: number) {
  const i = Math.min(3, Math.max(0, Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024))))
  return Number((n / 1024 ** i).toFixed(i > 0 ? 1 : 0)) + ' ' + ['B', 'KB', 'MB', 'GB'][i]
}

export function DownloadControls({ download: d }: { download: Download }) {
  const active = d.state === 'progressing' || d.state === 'paused'
  return (
    <div className="download-controls">
      {active ? (
        <>
          <IconButton
            label={d.state === 'paused' ? 'Resume' : 'Pause'}
            onClick={() =>
              void request('download', { id: d.id, op: d.state === 'paused' ? 'resume' : 'pause' })
            }
          >
            {d.state === 'paused' ? <Play size={12} /> : <Pause size={12} />}
          </IconButton>
          <IconButton
            label="Cancel Download"
            onClick={() => void request('download', { id: d.id, op: 'cancel' })}
          >
            <X size={13} />
          </IconButton>
        </>
      ) : (
        <>
          {d.state === 'completed' && (
            <IconButton
              label="Show in Folder"
              onClick={() => void request('download', { id: d.id, op: 'show' })}
            >
              <Folder size={13} />
            </IconButton>
          )}
          <IconButton
            label="Remove from List"
            onClick={() => void request('download', { id: d.id, op: 'remove' })}
          >
            <X size={12} />
          </IconButton>
        </>
      )}
    </div>
  )
}

export function Shelf() {
  const s = useUI()
  const { tab, profile } = current(s)
  const downloads = s.downloads.filter(
    (d) =>
      d.profileId === profile.id &&
      (['progressing', 'paused'].includes(d.state) || s.downloadPopup === d.id),
  )
  const players = Object.entries(s.awake).filter(
    ([id, r]) => r.profileId === profile.id && r.media && !tab?.pages.some((p) => p.id === id),
  )
  if (!downloads.length && !players.length) return null
  return (
    <div className="shelf">
      {downloads.slice(0, 2).map((d) => (
        <div className="shelf-download" key={d.id}>
          <button
            className="download-open"
            onClick={() =>
              d.state === 'completed'
                ? void request('download', { op: 'open', id: d.id })
                : library('downloads')
            }
            draggable={d.state === 'completed'}
            onDragStart={(e) => {
              e.preventDefault()
              void request('download', { id: d.id, op: 'drag' })
            }}
          >
            {d.state === 'completed' ? <Check size={16} /> : <ArrowDownToLine size={16} />}
            <span className="truncate">
              {d.name}
              <small>
                {d.state === 'completed'
                  ? 'Downloaded'
                  : sizeText(d.bytes) + (d.size ? ' of ' + sizeText(d.size) : '')}
              </small>
            </span>
          </button>
          <DownloadControls download={d} />
          {d.size > 0 && <i style={{ width: Math.min(100, (d.bytes / d.size) * 100) + '%' }} />}
        </div>
      ))}
      {players.slice(0, 2).map(([id, r]) => {
        const page = pageById(s, id)
        const media = r.media
        if (!page || !media) return null
        const control = (action: string, position?: number) =>
          void liveViews.get(id)?.send('playback', action, position)
        function show() {
          const match = findPage(get().data, id)
          if (match) focusTab(match.tab.id, id)
        }
        return (
          <div className="mini-player" key={id}>
            <button className="player-label" onClick={show}>
              <Favicon {...page} />
              <span className="truncate">
                {media.title || page.title}
                {media.artist && <small>{media.artist}</small>}
              </span>
            </button>
            <div className="row">
              <IconButton label="Back 10 Seconds" onClick={() => control('back')}>
                <RotateCcw size={14} />
              </IconButton>
              <IconButton
                label={media.playing ? 'Pause' : 'Play'}
                onClick={() => control(media.playing ? 'pause' : 'play')}
              >
                {media.playing ? (
                  <Pause fill="currentColor" size={15} />
                ) : (
                  <Play fill="currentColor" size={15} />
                )}
              </IconButton>
              <IconButton label="Forward 10 Seconds" onClick={() => control('forward')}>
                <RotateCw size={14} />
              </IconButton>
              {media.video && (
                <IconButton label="Picture in Picture" onClick={() => control('pip')}>
                  <PictureInPicture2 size={14} />
                </IconButton>
              )}
              <IconButton
                label="Dismiss Player"
                onClick={() => {
                  control('pause')
                  update((d) => {
                    if (d.awake[id]) d.awake[id].media = undefined
                  })
                }}
              >
                <X size={14} />
              </IconButton>
            </div>
            {media.duration > 0 && (
              <input
                type="range"
                aria-label="Seek"
                min={0}
                step="0.1"
                max={media.duration}
                value={media.position}
                onChange={(e) => control('seek', Number(e.target.value))}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
