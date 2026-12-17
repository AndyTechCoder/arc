import { useEffect, useState } from 'react'
import { Undo2, X } from 'lucide-react'
import type { Events } from '../../shared/bridge'
import { current, get, notifyError, request, toast, useUI } from '../store'

type Change = Events['downloadRenamed']

function undo(change: Change) {
  void request('revertDownloadName', change.id)
    .then((ok) =>
      toast(
        ok
          ? 'Download name reverted!'
          : 'Couldn’t restore the original name. The file changed or that name is in use.',
      ),
    )
    .catch(notifyError)
}

export function DownloadRename() {
  const [card, setCard] = useState<Change>()
  const [leaving, leave] = useState(false)
  const s = useUI()
  useEffect(
    () =>
      window.arc.on('downloadRenamed', (change) => {
        const state = get()
        if (current(state).profile.id !== change.profileId) return
        if (state.library || !state.downloadPopup || state.mediaFullscreen) {
          toast('Download renamed!', 'Revert', () => undo(change))
          return
        }
        leave(false)
        setCard(change)
      }),
    [],
  )
  useEffect(() => {
    if (!card) return
    const timer = window.setTimeout(
      () => {
        if (leaving) setCard(undefined)
        else leave(true)
      },
      leaving ? 120 : 7960,
    )
    return () => clearTimeout(timer)
  }, [card, leaving])
  if (
    !card ||
    s.mediaFullscreen ||
    s.library ||
    !s.downloadPopup ||
    current(s).profile.id !== card.profileId ||
    !s.downloads.some((file) => file.id === card.id && file.name === card.name)
  )
    return null
  return (
    <div
      key={card.id}
      role="group"
      aria-label="Download renamed"
      className={'download-rename' + (leaving ? ' leaving' : '')}
      inert={leaving}
    >
      <div className="rename-message">
        <button
          className="rename-info"
          onClick={() => void request('download', { id: card.id, op: 'show' }).catch(notifyError)}
          aria-label={s.platform === 'darwin' ? 'Show in Finder' : 'Show in Folder'}
        >
          <span className="truncate">Download renamed to:</span>
          <strong className="truncate" title={card.name}>
            {card.name}
          </strong>
          <span className="old-name truncate" title={card.original}>
            {card.original}
          </span>
        </button>
        <div className="rename-actions">
          <button
            aria-label="Revert to original name"
            title="Revert to original name"
            onClick={() => {
              leave(true)
              undo(card)
            }}
          >
            <Undo2 size={14} strokeWidth={2.25} />
          </button>
          <button aria-label="Dismiss" title="Dismiss" onClick={() => leave(true)}>
            <X size={13} strokeWidth={2.5} />
          </button>
        </div>
        <div className="rename-sparks" aria-hidden>
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
      <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden className="rename-tail">
        <path d="M0 0H24C18 1 15 10 12 10S6 1 0 0Z" fill="currentColor" />
      </svg>
    </div>
  )
}
