import { ArrowDownToLine, Folder, Pause, Play, X } from 'lucide-react'
import type { Download } from '../../shared/types'
import { current, request, useUI } from '../store'
import { IconButton } from '../common/Controls'
import { library } from '../browser/actions'
import { NowPlaying, playersFor } from './NowPlaying'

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
  const { profile } = current(s)
  const downloads = s.downloads.filter(
    (d) => d.profileId === profile.id && ['progressing', 'paused'].includes(d.state),
  )
  const players = playersFor(s)
  if (!downloads.length && !players.length) return null
  return (
    <div className="shelf">
      {downloads.slice(0, 2).map((d) => (
        <div className="shelf-download" key={d.id}>
          <button className="download-open" onClick={() => library('downloads')}>
            <ArrowDownToLine size={16} />
            <span className="truncate">
              {d.name}
              <small>{sizeText(d.bytes) + (d.size ? ' of ' + sizeText(d.size) : '')}</small>
            </span>
          </button>
          <DownloadControls download={d} />
          {d.size > 0 && <i style={{ width: Math.min(100, (d.bytes / d.size) * 100) + '%' }} />}
        </div>
      ))}
      {!!players.length && <NowPlaying players={players} />}
    </div>
  )
}
