import { useMemo, useState } from 'react'
import type { DownloadReview } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'
import { sizeText } from '../sidebar/Shelf'

export interface ReviewedFiles extends DownloadReview {
  selected: Set<string>
  setDefault?: boolean
}

export function reviewFiles(plan: DownloadReview): ReviewedFiles {
  const order = new Intl.Collator(undefined, { numeric: true })
  const files = plan.files.slice().sort((a, b) => order.compare(a.name, b.name))
  return {
    ...plan,
    files,
    selected: new Set(files.filter((f) => f.verified && !f.originalName).map((f) => f.id)),
  }
}

export function ReviewDownloads({
  plan,
  name,
  update,
  saving,
}: {
  plan: ReviewedFiles
  name: string
  update: (next: ReviewedFiles) => void
  saving: boolean
}) {
  const [query, filter] = useState('')
  const [limit, more] = useState(60)
  const { files, selected } = plan
  const matches = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return term
      ? files.filter(
          (f) =>
            f.name.toLocaleLowerCase().includes(term) ||
            f.subfolder?.toLocaleLowerCase().includes(term) ||
            f.originalName?.toLocaleLowerCase().includes(term),
        )
      : files
  }, [files, query])
  const groups = useMemo(
    () => [
      matches.filter((f) => !f.verified),
      matches.filter((f) => f.verified && f.originalName),
      matches.filter((f) => f.verified && !f.originalName),
    ],
    [matches],
  )
  function select(rows: DownloadReview['files'], on: boolean) {
    if (saving) return
    const next = new Set(selected)
    for (const f of rows) {
      if (on) next.add(f.id)
      else next.delete(f.id)
    }
    update({ ...plan, selected: next })
  }
  return (
    <>
      <h2>Reconnect downloads</h2>
      <p className="download-choice">
        Choose which files in{' '}
        <strong>
          <bdi>{plan.folder}</bdi>
        </strong>{' '}
        {!!plan.subfolders && (
          <>
            and {plan.subfolders.toLocaleString()}{' '}
            {plan.subfolders === 1 ? 'subfolder' : 'subfolders'}{' '}
          </>
        )}
        to link to{' '}
        <strong>
          <bdi>{name}</bdi>
        </strong>
        . Files stay where they are. Nothing is opened or uploaded.
      </p>
      <div className="switch-card switch-list">
        <CheckBox
          label={
            <span>
              Use this folder for new downloads in <bdi>{name}</bdi>
            </span>
          }
          checked={!!plan.setDefault}
          disabled={saving}
          onChange={(setDefault) => update({ ...plan, setDefault })}
        />
      </div>
      {(files.length > 8 || !!plan.subfolders) && (
        <div className="switch-filter">
          <input
            type="search"
            aria-label="Find a download"
            placeholder={plan.subfolders ? 'Find a download or subfolder' : 'Find a download'}
            value={query}
            onChange={(e) => {
              filter(e.target.value)
              more(60)
            }}
          />
        </div>
      )}
      {!matches.length && <p className="switch-fine">No matching downloads</p>}
      {groups.map((rows) => {
        if (!rows.length) return null
        const verified = rows[0].verified
        const renamed = !!rows[0].originalName
        const page = rows.slice(0, limit)
        const all = rows.every((f) => selected.has(f.id))
        const title = renamed
          ? 'Renamed downloads'
          : verified
            ? 'Verified by content'
            : 'Check these files'
        return (
          <section key={title} aria-label={title}>
            <div className="switch-select">
              <strong>
                {title} ({rows.length.toLocaleString()})
              </strong>
              <button className="switch-link" disabled={saving} onClick={() => select(rows, !all)}>
                {all ? 'Deselect All' : 'Select All'}
                {query.trim() ? ' Results' : ''}
              </button>
            </div>
            <small>
              {renamed
                ? 'The contents match. Check each new name against the original before reconnecting.'
                : verified
                  ? 'The files match the checksums saved by Arc.'
                  : 'Only the name, size and completion time match. Arc saved no checksums for these files. Choose only originals you recognize.'}
            </small>
            <div className="switch-card switch-list">
              {page.map((f) => (
                <CheckBox
                  label={
                    <>
                      <span
                        className={f.subfolder ? undefined : 'truncate'}
                        title={f.originalName ? f.originalName + ' → ' + f.name : f.name}
                      >
                        <bdi>{f.name}</bdi>
                        {f.originalName && (
                          <>
                            {' '}
                            (was <bdi>{f.originalName}</bdi>)
                          </>
                        )}
                        {f.subfolder && (
                          <small>
                            <bdi>{f.subfolder}</bdi>
                          </small>
                        )}
                      </span>
                      <b>{sizeText(f.bytes)}</b>
                    </>
                  }
                  checked={selected.has(f.id)}
                  onChange={(v) => select([f], v)}
                  key={f.id}
                />
              ))}
            </div>
          </section>
        )
      })}
      {groups.some((g) => g.length > limit) && (
        <button className="switch-link" onClick={() => more(limit + 60)}>
          Show more downloads
        </button>
      )}
    </>
  )
}
