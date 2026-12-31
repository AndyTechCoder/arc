import { useState } from 'react'
import type { SwitchReport } from '../../shared/arcSwitch'
import { assignNotes, type ReviewedNotes } from '../../shared/switchNotes'

export function ReviewNotes({
  plan,
  profiles,
  saving,
  update,
}: {
  plan: ReviewedNotes
  profiles: Pick<SwitchReport['profiles'][number], 'id' | 'name' | 'directory'>[]
  saving: boolean
  update: (next: ReviewedNotes) => void
}) {
  const [query, filter] = useState('')
  const [limit, more] = useState(40)
  const term = query.trim().normalize('NFC').toLowerCase()
  const [source, setSource] = useState('')
  const groups = new Map<string, string>()
  const rows = plan.items.map((item, index) => {
    const key = String(item.archive?.position ?? 0)
    groups.set(key, item.archive?.name ?? 'Individual files')
    return { ...item, index, key }
  })
  const matched = rows.filter(
    ({ name, title, key }) =>
      (!source || key === source) &&
      (!term || [name, title].some((s) => s.normalize('NFC').toLowerCase().includes(term))),
  )
  const used = new Set(plan.targets)
  const names = new Map(profiles.map((profile) => [profile.id, profile.name]))
  return (
    <>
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
      {groups.size > 1 && (
        <label className="switch-select">
          <span>Show Notes from</span>
          <select
            value={source}
            disabled={saving}
            onChange={(e) => {
              setSource(e.target.value)
              filter('')
              more(40)
            }}
          >
            <option value="">All files</option>
            {[...groups].map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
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
      {source && matched.length > 0 && (
        <label className="switch-select">
          <span>
            {matched.length === 1 ? 'Assign 1 Note' : 'Assign all ' + matched.length + ' Notes'}
            {term && ' matching the search'}
          </span>
          <select
            value="keep"
            disabled={saving}
            onChange={(e) =>
              update(
                assignNotes(
                  plan,
                  matched.map((row) => row.index),
                  e.target.value,
                ),
              )
            }
          >
            <option value="keep" disabled>
              Choose…
            </option>
            <option value="">Leave out</option>
            <optgroup label="Save copies in Library">
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.directory}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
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
                  update(assignNotes(plan, [index], e.target.value))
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
