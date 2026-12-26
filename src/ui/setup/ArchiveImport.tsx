import { useEffect, useState } from 'react'
import { Archive, ArrowRight } from 'lucide-react'
import type { ArchivePreview } from '../../shared/bridge'
import { archiveLimit, archiveSize } from '../../shared/workspace'
import { Modal } from '../common/Controls'
import { current, dismiss, get, notifyError, request, toast, useUI } from '../store'

const pageSize = 16
const tabs = (n: number) => n.toLocaleString() + (n === 1 ? ' tab' : ' tabs')
function description(total: number, folders = 0, separator = ' · ') {
  if (!folders) return tabs(total)
  const label = folders.toLocaleString() + (folders === 1 ? ' folder' : ' folders')
  return total === folders ? label : tabs(total - folders) + separator + label
}
const dates = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export function ArchiveImport({
  file,
  preview,
  choose,
}: {
  file: string
  preview: ArchivePreview
  choose: () => void
}) {
  const spaces = useUI((s) => s.data.spaces)
  const profiles = useUI((s) => s.data.profiles)
  const available = useUI((s) => Math.max(0, archiveLimit(s.data) - archiveSize(s.data)))
  const { ticket, sources } = preview
  const [pending, setPending] = useState(false)
  const [start, setStart] = useState(0)
  const end = Math.min(start + pageSize, sources.length)
  const [values, setValues] = useState(() => {
    const known = new Map<string, string>()
    for (const { id, arcSpaceId } of spaces)
      if (arcSpaceId) known.set(arcSpaceId, known.has(arcSpaceId) ? '' : id)
    return sources.map(({ original }) => (original ? (known.get(original) ?? '') : ''))
  })
  const live = new Set(spaces.map((space) => space.id))
  const targets = values.map((id) => (live.has(id) ? id : null))
  const count = sources.reduce((n, source, index) => n + (targets[index] ? source.count : 0), 0)
  const folders = sources.reduce(
    (n, source, index) => n + (targets[index] ? (source.folders ?? 0) : 0),
    0,
  )
  useEffect(
    () => () => {
      void request('cancelArchiveImport', ticket).catch(() => {})
    },
    [ticket],
  )

  async function apply() {
    if (pending || !count || !available) return
    setPending(true)
    try {
      const {
        added,
        folders: imported,
        overflow,
        duplicate,
      } = await request('importArchive', { ticket, targets })
      const { panel } = get()
      if (panel?.kind === 'importPreview' && panel.archive?.ticket === ticket) dismiss()
      const here = spaces.some(
        (space) => space.profileId === current().profile.id && targets.includes(space.id),
      )
      const result = added
        ? 'Added ' + description(added, imported, ' and ') + ' to Archive'
        : folders
          ? 'No new items to add'
          : 'No new tabs to add'
      const skipped =
        overflow || duplicate ? ' · ' + (overflow + duplicate).toLocaleString() + ' skipped' : ''
      if (added && here) toast(result + skipped, 'View', 'archive')
      else toast(result + skipped)
    } catch (error) {
      setPending(false)
      notifyError(error)
    }
  }

  return (
    <Modal label="Import Archived Tabs" className="import routes-import archive-import">
      <Archive size={30} />
      <h2>Import archived tabs</h2>
      <div className="row source-label">
        <b className="truncate">{file}</b>
        {preview.skipped > 0 && <span>{preview.skipped.toLocaleString()} skipped</span>}
      </div>
      <p>Choose a Space for each group. Tabs stay closed until you restore them.</p>
      <div className="import-summary" key={start}>
        {sources.slice(start, end).map((source, i) => {
          const index = start + i
          const range = dates.formatRange(source.oldest, source.newest)
          return (
            <div className="import-summary-row" key={index}>
              <span className="import-name">
                <b className="truncate" title={source.original}>
                  {source.name}
                </b>
                <small className="truncate" title={source.example}>
                  {source.example}
                </small>
                <small>
                  {description(source.count, source.folders)}
                  {source.splits
                    ? ' · ' +
                      source.splits.toLocaleString() +
                      (source.splits === 1 ? ' split' : ' splits')
                    : ''}
                  {source.auto ? ' · ' + source.auto.toLocaleString() + ' auto-closed' : ''}
                </small>
                <small>{range}</small>
              </span>
              <ArrowRight size={14} />
              <select
                aria-label={'Destination for ' + source.name}
                value={targets[index] ?? ''}
                disabled={pending}
                onChange={(event) => {
                  const id = event.currentTarget.value
                  setValues((prior) => prior.with(index, id))
                }}
              >
                <option value="">Skip</option>
                {profiles.map((profile) => {
                  const group = spaces.filter((space) => space.profileId === profile.id)
                  if (!group.length) return null
                  return (
                    <optgroup key={profile.id} label={profile.name}>
                      {group.map((space, j) => (
                        <option key={space.id} value={space.id}>
                          {space.name}
                          {profiles.length > 1 ? ' · ' + profile.name : ''}
                          {group.some((other) => other !== space && other.name === space.name)
                            ? ' (' + (j + 1) + ')'
                            : ''}
                        </option>
                      ))}
                    </optgroup>
                  )
                })}
              </select>
            </div>
          )
        })}
      </div>
      {sources.length > pageSize && (
        <div className="row route-pages">
          <button className="secondary" disabled={!start} onClick={() => setStart(start - pageSize)}>
            Previous
          </button>
          <span aria-live="polite">
            {start + 1}–{end} of {sources.length}
          </span>
          <button className="secondary" disabled={end === sources.length} onClick={() => setStart(end)}>
            Next
          </button>
        </div>
      )}
      <p className="import-tip" role="status">
        {!available
          ? 'Your Archive is full. Delete some archived tabs to make room.'
          : count > available
            ? folders
              ? 'Your Archive has room for ' +
                available.toLocaleString() +
                (available === 1 ? ' item.' : ' items.') +
                ' The newest items will be added first.'
              : 'Your Archive has room for ' + tabs(available) + '. The newest tabs will be added first.'
            : count
              ? description(count, folders, ' and ') +
                ' selected. Existing tabs stay in place and duplicates are skipped.'
              : 'Import StorableSidebar.json first to match Spaces automatically, or pick destinations above.'}
      </p>
      <div className="actions">
        <button className="secondary" disabled={pending} onClick={dismiss}>
          Cancel
        </button>
        <button className="secondary" disabled={pending} onClick={choose}>
          Choose Another File…
        </button>
        <button className="primary" disabled={pending || !count || !available} onClick={apply}>
          {pending ? 'Importing…' : 'Import'}
        </button>
      </div>
    </Modal>
  )
}
