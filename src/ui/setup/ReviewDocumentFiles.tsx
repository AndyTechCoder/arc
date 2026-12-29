import { useMemo, useState } from 'react'
import { mediaTimeLabel } from '../../shared/localFile'
import type { DocumentFilePreview } from '../../shared/arcSwitch'
import { CheckBox } from '../common/Controls'

export interface ReviewedDocuments extends DocumentFilePreview {
  selected: Set<string>
}

export function ReviewDocumentFiles({
  plan,
  name,
  saving,
  update,
}: {
  plan: ReviewedDocuments
  name: string
  saving: boolean
  update: (next: ReviewedDocuments) => void
}) {
  const [query, filter] = useState('')
  const [limit, more] = useState(60)
  const { files, selected } = plan
  const term = query.normalize('NFC').trim().toLocaleLowerCase()
  const matches = useMemo(
    () =>
      term
        ? files.filter((f) =>
            (f.name + ' ' + f.where).normalize('NFC').toLocaleLowerCase().includes(term),
          )
        : files,
    [files, term],
  )
  function choose(rows: DocumentFilePreview['files'], on: boolean) {
    if (saving) return
    const next = new Set(selected)
    for (const row of rows) {
      if (on) next.add(row.id)
      else next.delete(row.id)
    }
    update({ ...plan, selected: next })
  }
  const all = matches.every((row) => selected.has(row.id))
  return (
    <>
      <p className="download-choice">
        {files.length ? 'Choose the original files for ' : 'No unique filenames matched links in '}
        <strong>
          <bdi>{name}</bdi>
        </strong>
        .{files.length > 0 && ' Matches use filenames only. Check each destination before reconnecting.'}
      </p>
      {!!plan.ambiguous && (
        <p>
          {plan.ambiguous === 1 ? 'One file has' : plan.ambiguous.toLocaleString() + ' files have'} a
          repeated name. Use “Choose File…” on the receipt to reconnect each link separately.
        </p>
      )}
      {!!plan.skipped && (
        <p>
          {plan.skipped === 1
            ? 'Skipped one file.'
            : 'Skipped ' + plan.skipped.toLocaleString() + ' files.'}{' '}
          Only supported documents with a matching link in this Profile appear here.
        </p>
      )}
      {(files.length > 8 || query) && (
        <div className="switch-filter">
          <input
            type="search"
            aria-label="Find a local file"
            placeholder="Find a file or Space"
            value={query}
            onChange={(e) => {
              filter(e.target.value)
              more(60)
            }}
          />
        </div>
      )}
      {!!files.length && (
        <section aria-label="Matching files">
          <div className="switch-select">
            <strong>Matching files ({matches.length.toLocaleString()})</strong>
            {!!matches.length && (
              <button className="switch-link" disabled={saving} onClick={() => choose(matches, !all)}>
                {all ? 'Deselect All' : 'Select All'}
                {term ? ' Results' : ''}
              </button>
            )}
          </div>
          {matches.length === 0 ? (
            <small>No matches for this search.</small>
          ) : (
            <div className="switch-card switch-list">
              {matches.slice(0, limit).map((row) => (
                <CheckBox
                  key={row.id}
                  disabled={saving}
                  label={
                    <span>
                      <bdi>{row.name}</bdi>
                      <small>
                        <bdi>{row.where || 'Unnamed Space'}</bdi>
                        {row.pdfPage && <> · Page {row.pdfPage}</>}
                        {row.mediaTime && <> · {mediaTimeLabel(row.mediaTime)}</>}
                      </small>
                    </span>
                  }
                  checked={selected.has(row.id)}
                  onChange={(v) => choose([row], v)}
                />
              ))}
            </div>
          )}
          {matches.length > limit && (
            <button className="switch-link" onClick={() => more(limit + 60)}>
              Show more files
            </button>
          )}
          <small>
            Files stay where they are. Reconnecting keeps your pins, split views and archived tabs in
            place.
          </small>
        </section>
      )}
    </>
  )
}
