import { useEffect, useRef, useState } from 'react'
import { Notebook } from 'lucide-react'
import { switchCopyName, type SwitchChoice, type SwitchPreview } from '../../shared/arcSwitch'
import { noteScope, revisedTargets, assignNotes, type ReviewedNotes } from '../../shared/switchNotes'
import { request } from '../store'
import { ReviewNotes } from './ReviewNotes'

interface Draft {
  ticket: string
  scope: string
  plan: ReviewedNotes
}

export function useSwitchNotes(choice: SwitchChoice | undefined, visible: boolean, waiting: boolean) {
  const [draft, setDraft] = useState<Draft>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const generation = useRef(0)
  const ticket = choice?.ticket
  const scope = choice && noteScope(choice)
  const active = draft?.ticket === ticket ? draft : undefined
  const stale = !!(visible && active && choice?.profiles.length && scope !== active.scope)
  const plan = active?.plan
  function clear() {
    generation.current++
    setDraft(undefined)
    setStatus('')
    setError('')
  }
  useEffect(() => {
    clear()
    return () => {
      generation.current++
    }
  }, [ticket])

  async function review(previous?: ReviewedNotes) {
    if (!choice || !scope || !ticket || status || waiting) return
    const id = ++generation.current
    setStatus(previous ? 'Checking Note destinations…' : 'Reading Notes…')
    setError('')
    try {
      const reply = await request('switchArc', {
        op: 'reviewNoteExport',
        ticket,
        choice,
        refresh: previous?.ticket,
      })
      if (id !== generation.current) return
      if (reply.stage === 'cancelled' && !previous) return
      if (reply.stage !== 'noteExportPreview')
        throw Error(reply.stage === 'error' ? reply.message : 'Review these Notes again.')
      const { preview } = reply
      const targets = previous
        ? revisedTargets(preview, previous, choice.profiles)
        : preview.items.map((item) => item.target)
      setDraft({ ticket, scope, plan: { ...preview, targets, assigned: previous?.assigned } })
    } catch (e) {
      if (id !== generation.current) return
      if (previous) setDraft(undefined)
      setError(e instanceof Error ? e.message : 'Couldn’t open this Notes export.')
    } finally {
      if (id === generation.current) setStatus('')
    }
  }
  // Match against the pending Library and Archive again if the user
  // changes the receiving Profiles or whether local Notes come along.
  useEffect(() => {
    if (stale && plan && !status && !waiting) void review(plan)
  }, [stale, status, waiting, scope])

  const included = plan?.targets.filter(Boolean).length ?? 0
  return {
    plan,
    clear,
    choose: () => review(),
    status: status || (stale ? 'Checking Note destinations…' : ''),
    error,
    included,
    selection:
      plan && !stale && included && choice?.profiles.length
        ? { token: plan.ticket, targets: plan.targets }
        : undefined,
    update: (next: ReviewedNotes) => {
      if (active) setDraft({ ...active, plan: next })
    },
  }
}

export function SwitchNoteExport({
  notes,
  preview,
  choice,
  waiting,
}: {
  notes: ReturnType<typeof useSwitchNotes>
  preview: SwitchPreview
  choice: SwitchChoice
  waiting: boolean
}) {
  const profiles = preview.profiles
    .filter((p) => choice.profiles.includes(p.id))
    .map((p) => ({ id: p.id, name: switchCopyName(p, choice), directory: p.directory }))
  const { plan, clear, choose, status, error, update, included } = notes
  const disabled = !!status || waiting
  const unmatched = plan?.items
    .map((item, i) => ({ item, i }))
    .filter(
      ({ item }) =>
        !item.ambiguous &&
        !item.repeated &&
        !plan.links.some((link) => link.title === item.title.normalize('NFC').trim()),
    )
  return (
    <section className="switch-card switch-boards switch-note-import" aria-label="Notes export">
      <div className="board-heading">
        <Notebook size={17} aria-hidden="true" />
        <span>
          <strong>Notes</strong>
          <small aria-live="polite">
            {status ||
              (plan
                ? included + ' of ' + plan.items.length + ' included'
                : 'Add Notes ZIPs, HTML, Markdown or text files.')}
          </small>
        </span>
        {plan && (
          <button
            className="secondary"
            disabled={disabled}
            onClick={clear}
            aria-label="Remove Notes export"
          >
            Remove
          </button>
        )}
        <button
          className="secondary"
          disabled={disabled}
          onClick={choose}
          aria-label={plan ? 'Replace Notes export' : 'Add Notes…'}
        >
          {plan ? 'Replace…' : 'Add Notes…'}
        </button>
      </div>
      {error && (
        <p role="alert" className="switch-fine">
          {error}
          {plan && ' Your previous selection is still here.'}
        </p>
      )}
      {plan && (
        <>
          {unmatched && unmatched.length > 1 && !plan.items.some((i) => i.archive) && (
            <label className="switch-select">
              <span>Notes without a match</span>
              <select
                value="keep"
                disabled={disabled}
                onChange={(e) => {
                  update(
                    assignNotes(
                      plan,
                      unmatched.map(({ i }) => i),
                      e.target.value,
                    ),
                  )
                }}
              >
                <option value="keep" disabled>
                  Choose…
                </option>
                <option value="">Leave out</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.directory}
                  </option>
                ))}
              </select>
            </label>
          )}
          <ReviewNotes
            key={plan.ticket}
            plan={plan}
            profiles={profiles}
            saving={disabled}
            update={update}
          />
        </>
      )}
    </section>
  )
}
