import { Ellipsis, File } from 'lucide-react'
import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import {
  imageDownload,
  downloadSpeed,
  transferStatus,
  openableDownload,
  runningDownload,
  type DownloadFile,
} from '../../shared/downloads'
import type { Download } from '../../shared/types'
import { displayURL } from '../../shared/urls'
import { IconButton } from '../common/Controls'
import { SystemSymbol } from '../common/SystemSymbol'
import { BlockedDownloadControls, sizeText } from '../sidebar/Shelf'
import { ProgressDisc } from '../common/ProgressDisc'
import { notifyError, request } from '../store'

// Ask for metadata only near the viewport. Coming back from Finder, or
// scrolling a row back into view, picks up moved and restored files.
function useFile(item: Download) {
  const holder = useRef<HTMLDivElement>(null)
  const [file, setFile] = useState<DownloadFile>()
  const [revision, retry] = useState(0)
  useEffect(() => {
    const el = holder.current!
    if (item.state !== 'completed' || !item.path || item.imported) {
      setFile(undefined)
      return
    }
    let visible = false
    let generation = 0
    const refresh = () => {
      if (!visible) return
      const token = ++generation
      void request('downloadIcon', item.id)
        .then((result) => {
          if (generation === token) setFile(result)
        })
        .catch(() => {})
    }
    const seen = new IntersectionObserver(
      (entries) => {
        visible = !!entries.at(-1)?.isIntersecting
        refresh()
      },
      { root: el.closest('.library-scroll'), rootMargin: '56px' },
    )
    seen.observe(el)
    window.addEventListener('focus', refresh)
    return () => {
      ++generation
      seen.disconnect()
      window.removeEventListener('focus', refresh)
    }
  }, [item.id, item.state, item.path, item.imported, revision])
  return { holder, file, refresh: () => retry((n) => n + 1) }
}

function detail(d: Download, file?: DownloadFile) {
  if (d.state !== 'completed') return transferStatus(d)
  if (file?.unavailable === 'missing') return 'File deleted or moved'
  if (file?.unavailable === 'changed') return 'File changed'
  if (d.insecure) return 'Downloaded insecure file · ' + displayURL(d.source)
  if (imageDownload(d)) return 'Image'
  return (
    (d.imported || d.arcDownload?.linked ? 'From Arc · ' : '') +
    sizeText(d.bytes) +
    ' · ' +
    displayURL(d.source)
  )
}

export const DownloadRow = memo(function DownloadRow({
  item: d,
  preview,
  origin,
}: {
  item: Download
  preview: (id: string, search?: HTMLInputElement) => void
  origin?: RefObject<HTMLButtonElement | null>
}) {
  const { holder, file, refresh } = useFile(d)
  const search = useRef<HTMLInputElement | undefined>(undefined)
  const active = runningDownload(d)
  const blocked = d.state === 'blocked'
  const available = d.state === 'completed' && !!d.path && !d.imported && !file?.unavailable
  const canSchedule = active && openableDownload(d)
  const filenameTip = available && !d.arcDownload
  function failed(error: unknown) {
    refresh()
    notifyError(error)
  }
  function run(op: 'open' | 'drag' | 'toggleOpen' | 'review') {
    void request('download', { id: d.id, op }).catch(failed)
  }
  function menu() {
    void request('downloadMenu', d.id).then(refresh, failed)
  }
  return (
    <div
      className="library-row download-row"
      data-tip={downloadSpeed(d)}
      ref={holder}
      onContextMenu={(e) => {
        e.preventDefault()
        menu()
      }}
    >
      <button
        className="row-info"
        ref={
          origin
            ? (el) => {
                if (el) origin.current = el
              }
            : undefined
        }
        aria-haspopup={
          blocked || (available && imageDownload(d))
            ? 'dialog'
            : !available && !canSchedule
              ? 'menu'
              : undefined
        }
        aria-description={canSchedule ? 'Open when done' : undefined}
        title={
          blocked
            ? 'Review insecure download…'
            : d.state === 'progressing' || filenameTip
              ? undefined
              : canSchedule
                ? 'Open when done'
                : d.path || d.source
        }
        data-tip={filenameTip ? d.name : undefined}
        data-tip-cursor={filenameTip ? '' : undefined}
        aria-pressed={canSchedule ? !!d.openWhenDone : undefined}
        draggable={available}
        onMouseDown={() => {
          // Save the active editor before the native button takes focus.
          // Let the press proceed so starting a file drag still works.
          const field = document.activeElement
          search.current =
            field instanceof HTMLInputElement && field.value && field.closest('.library-tools')
              ? field
              : undefined
        }}
        onDragStart={(e) => {
          e.preventDefault()
          if (available) run('drag')
        }}
        onClick={(event) => {
          if (blocked) run('review')
          else if (canSchedule) run('toggleOpen')
          else if (available && imageDownload(d))
            preview(d.id, event.detail ? search.current : undefined)
          else if (available) run('open')
          else menu()
        }}
      >
        <i className="archive-image">
          {active ? (
            <ProgressDisc file={d} />
          ) : file?.image ? (
            <img width="24" height="24" draggable={false} alt="" src={file.image} />
          ) : (
            <File size={19} />
          )}
        </i>
        <span className="truncate">
          {d.name}
          <small className="truncate">{detail(d, file)}</small>
        </span>
      </button>
      <div className="row-actions">
        {blocked ? (
          <BlockedDownloadControls download={d} />
        ) : (
          <IconButton label="More" aria-haspopup="menu" onClick={menu}>
            <SystemSymbol name="libraryMore">
              <Ellipsis size={17} strokeWidth={3} />
            </SystemSymbol>
          </IconButton>
        )}
      </div>
    </div>
  )
})
