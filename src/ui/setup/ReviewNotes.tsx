import { useState } from 'react'
import type { NotePreview, SwitchReport } from '../../shared/arcSwitch'

export type ReviewedNotes = NotePreview & { targets: string[] }

export function ReviewNotes({
  plan,
  profiles,
  saving,
  update,
}: {
  plan: ReviewedNotes
  profiles: SwitchReport['profiles']
  saving: boolean
  update: (next: ReviewedNotes) => void
}) {
  const [query, filter] = useState('')
  const [limit, more] = useState(40)
  const term = query.trim().normalize('NFC').toLowerCase()
  const rows = plan.items.map((item, index) => ({ ...item, index }))
  const matched = term
    ? rows.filter(({ name, title }) =>
        [name, title].some((s) => s.normalize('NFC').toLowerCase().includes(term)),
      )
    : rows
  const used = new Set(plan.targets)
  const names = new Map(profiles.map((profile) => [profile.id, profile.name]))
  return (
    <>
      <h2>Choose where to save your Notes</h2>
      <p>
        Reconnect a matching title to its sidebar link or save a copy in a Profile’s Library. Identical
        Notes in that Profile will be skipped.
      </p>
      {plan.skipped > 0 && (
        <p className="switch-fine">
          {plan.skipped === 1
            ? 'One file couldn’t be read as a Note.'
            : plan.skipped.toLocaleString() + ' files couldn’t be read as Notes.'}{' '}
          Choose UTF-8 HTML, Markdown or plain text.
        </p>
      )}
      {rows.some((r) => r.omitted) && (
        <p className="switch-fine">
          Unsupported links or pictures will be left out. Keep the original export for these items.
        </p>
      )}
      {rows.length > 8 && (
        <div className="switch-filter">
          <input
            type="search"
            aria-label="Find a Note"
            placeholder="Find a Note"
            value={query}
            onChange={(e) => {
              filter(e.target.value)
              more(40)
            }}
          />
        </div>
      )}
      {matched
        .slice(0, limit)
        .map(({ name, title, repeated, ambiguous, index, length, formatted, images, omitted }) => {
          const links = plan.links.filter((link) => link.title === title.normalize('NFC').trim())
          const hint = repeated
            ? 'Already in Library'
            : ambiguous
              ? 'Check the title'
              : links.length
                ? 'Matching title'
                : 'No matching link'
          return (
            <label key={index} className="switch-select switch-easel">
              <span className="truncate" title={title + '\n' + name}>
                <bdi>{title}</bdi>
                <small className="truncate">
                  <bdi>{name}</bdi>
                </small>
              </span>
              <select
                aria-label={'Destination for ' + name}
                disabled={saving}
                value={plan.targets[index]}
                onChange={(e) => {
                  const targets = [...plan.targets]
                  targets[index] = e.target.value
                  update({ ...plan, targets })
                }}
              >
                <option value="">Leave out</option>
                {links.length > 0 && (
                  <optgroup label="Reconnect">
                    {links.map(({ id, profileId, where }) => (
                      <option key={id} value={id} disabled={used.has(id) && plan.targets[index] !== id}>
                        Reconnect · {names.get(profileId)} · {where}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Save in Library">
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.directory}
                    </option>
                  ))}
                </optgroup>
              </select>
              <small>
                {hint} · {length.toLocaleString()} {length === 1 ? 'character' : 'characters'}
                {formatted ? ' · Formatted' : ''}
                {images ? ' · ' + images + (images === 1 ? ' picture' : ' pictures') : ''}
                {omitted ? ' · Some items skipped' : ''}
              </small>
            </label>
          )
        })}
      {!matched.length && <p className="switch-fine">No matching Notes</p>}
      {matched.length > limit && (
        <button className="switch-link" onClick={() => more(limit + 40)}>
          Show more Notes
        </button>
      )}
    </>
  )
}
