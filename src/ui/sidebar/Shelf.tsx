import { ShieldAlert, X } from 'lucide-react'
import type { Download } from '../../shared/types'
import { request, useUI } from '../store'
import { IconButton } from '../common/Controls'
import { NowPlaying, playersFor } from './NowPlaying'

export function sizeText(n: number) {
  const i = Math.min(3, Math.max(0, Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024))))
  return Number((n / 1024 ** i).toFixed(i > 0 ? 1 : 0)) + ' ' + ['B', 'KB', 'MB', 'GB'][i]
}

export function BlockedDownloadControls({ download: d }: { download: Download }) {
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
