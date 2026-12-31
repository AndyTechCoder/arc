import { useEffect, useState } from 'react'
import { reviewNames } from '../../shared/reviewNames'
import { ArrowRight, Command } from 'lucide-react'
import type { ChoicePreview } from '../../shared/bridge'
import { dismiss, get, notifyError, request, toast, useUI } from '../store'
import { Modal } from '../common/Controls'

const pageSize = 16
const label = (n: number) => n.toLocaleString() + (n === 1 ? ' choice' : ' choices')

export function ChoiceImport({
  file,
  preview,
  choose,
}: {
  file: string
  preview: ChoicePreview
  choose: () => void
}) {
  const profiles = useUI((s) => s.data.profiles)
  const { ticket, sources } = preview
  const [pending, setPending] = useState(false)
  const [start, setStart] = useState(0)
  const end = Math.min(sources.length, start + pageSize)
  const [values, setValues] = useState(() => {
    const counts = new Map<string, number>()
    for (const source of sources) counts.set(source.name, (counts.get(source.name) ?? 0) + 1)
    const byName = new Map<string, string>()
    for (const profile of profiles) byName.set(profile.name, byName.has(profile.name) ? '' : profile.id)
    return sources.map(({ name }) => (counts.get(name) === 1 ? (byName.get(name) ?? '') : ''))
  })
  const live = new Set(profiles.map((p) => p.id))
  const targets = values.map((id) => (live.has(id) ? id : null))
  const selected = targets.filter(Boolean)
  const count = sources.reduce((n, source, i) => n + (targets[i] ? source.count : 0), 0)
  const merging = new Set(selected).size < selected.length
  useEffect(
    () => () => {
      void request('cancelChoiceImport', ticket).catch(() => {})
    },
    [ticket],
  )

  async function apply() {
    if (!count || pending) return
    setPending(true)
    try {
      const added = await request('importChoices', { ticket, targets })
      const { panel } = get()
      if (panel?.kind === 'importPreview' && panel.choices?.ticket === ticket) dismiss()
      toast(added ? 'Imported ' + label(added) : 'No new choices to add')
    } catch (error) {
      setPending(false)
      notifyError(error)
    }
  }

  return (
    <Modal label="Import Command Bar Choices" className="import routes-import choice-import">
      <Command size={30} />
      <h2>Import Command Bar choices</h2>
      <div className="row source-label">
        <b className="truncate">{file}</b>
        {preview.skipped > 0 && <span>{preview.skipped.toLocaleString()} skipped</span>}
      </div>
      <p>Choose where to use your saved suggestions from Arc. Skip any Profiles you don’t need.</p>
      <div className="import-summary" key={start}>
        {reviewNames(sources)
          .slice(start, end)
          .map(({ entry: source, label: sourceLabel }, i) => (
            <div className="import-summary-row" key={i}>
              <span className="import-name">
                <b>{sourceLabel}</b>
                <small>{label(source.count)}</small>
              </span>
              <ArrowRight size={14} />
              <select
                aria-label={'Destination for ' + sourceLabel}
                disabled={pending}
                value={targets[start + i] ?? ''}
                onChange={(event) => {
                  const value = event.currentTarget.value
                  setValues((previous) =>
                    previous.map((id, index) => (index === start + i ? value : id)),
                  )
                }}
              >
                <option value="">Skip</option>
                {reviewNames(profiles).map(({ entry: profile, label }) => (
                  <option key={profile.id} value={profile.id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          ))}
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
      {merging && (
        <p role="status">
          You’re combining choices from different Profiles. The most recent imported choice for each
          search wins.
        </p>
      )}
      <p className="import-tip">
        Matching addresses can move up in the Command Bar. Your existing choices come first. Importing
        won’t open pages or add visits to History.
      </p>
      <div className="actions">
        <button className="secondary" disabled={pending} onClick={dismiss}>
          Cancel
        </button>
        <button className="secondary" disabled={pending} onClick={choose}>
          Choose Another File…
        </button>
        <button className="primary" disabled={!count || pending} onClick={apply}>
          {pending ? 'Importing…' : count ? 'Import ' + label(count) : 'Import'}
        </button>
      </div>
    </Modal>
  )
}
