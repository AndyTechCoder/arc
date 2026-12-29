import { Folder, Pause, Play, ShieldAlert, X } from 'lucide-react'
import type { Download } from '../../shared/types'
import { request, useUI } from '../store'
import { IconButton } from '../common/Controls'
import { NowPlaying, playersFor } from './NowPlaying'

export function sizeText(n: number) {
  const i = Math.min(3, Math.max(0, Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024))))
  return Number((n / 1024 ** i).toFixed(i > 0 ? 1 : 0)) + ' ' + ['B', 'KB', 'MB', 'GB'][i]
}

export function DownloadControls({ download: d }: { download: Download }) {
  if (d.state === 'blocked')
    return (
      <div className="download-controls">
        <IconButton
          label="Review insecure download…"
          onClick={() => void request('download', { id: d.id, op: 'review' })}
        >
          <ShieldAlert size={14} />
        </IconButton>
        <IconButton label="Discard" onClick={() => void request('download', { id: d.id, op: 'cancel' })}>
          <X size={13} />
        </IconButton>
      </div>
    )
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
  const players = playersFor(s)
  if (!players.length) return null
  return (
    <div className="shelf">
      <NowPlaying players={players} />
    </div>
  )
}
