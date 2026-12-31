import { useEffect, useRef, useState } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import { switchCopyName, type SwitchChoice, type SwitchPreview } from '../../shared/arcSwitch'
import { MAX_ARCHIVE } from '../../shared/easelArchive'
import {
  boardPictures,
  boardSuggestion,
  boardTargets,
  type BoardPreview,
  type BoardChoice,
} from '../../shared/switchEasels'
import { request } from '../store'
import { boardPNG } from '../tools/importEasels'

interface Draft {
  ticket: string
  preview: BoardPreview
  pictures: BoardChoice['pictures']
  selected: (string | undefined)[]
}

export function useSwitchBoards(choice?: SwitchChoice) {
  const [draft, setDraft] = useState<Draft>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const generation = useRef(0)
  const ticket = choice?.ticket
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

  async function choose() {
    if (!ticket || status) return
    const id = ++generation.current
    setError('')
    setStatus('Reading Easels…')
    try {
      const reply = await request('switchArc', { op: 'reviewEasels', ticket })
      if (id !== generation.current || reply.stage === 'cancelled') return
      if (reply.stage !== 'boardPreview')
        throw Error(reply.stage === 'error' ? reply.message : 'Review your Profiles again.')
      setDraft(undefined)
      const pictures: Draft['pictures'] = []
      let size = 0
      for (const [index, bytes] of reply.images.entries()) {
        if (id !== generation.current) return
        setStatus('Preparing picture ' + (index + 1) + ' of ' + reply.images.length + '…')
        const image = await boardPNG(bytes).catch(() => null)
        size += image?.length ?? 0
        if (size > MAX_ARCHIVE)
          throw Error(
            'The pictures exceed 128 MB after conversion. Choose a smaller export or use Import Easels after switching.',
          )
        pictures.push(image)
      }
      if (id === generation.current) setDraft({ ticket, preview: reply.preview, pictures, selected: [] })
    } catch (e) {
      if (id === generation.current)
        setError(e instanceof Error ? e.message : 'Couldn’t read this Easels export.')
    } finally {
      if (id === generation.current) setStatus('')
    }
  }

  const active = draft?.ticket === ticket ? draft : undefined
  const targets = active && choice ? boardTargets(active.preview, choice, active.selected) : []
  const included = targets.filter(Boolean).length
  const used = active ? boardPictures(active.preview.documents, targets) : new Set<number>()
  const selection: BoardChoice | undefined =
    active && included
      ? {
          token: active.preview.token,
          targets,
          pictures: active.pictures.map((bytes, i) => (used.has(i) ? bytes : null)),
        }
      : undefined
  return {
    active,
    targets,
    included,
    used,
    selection,
    status,
    error,
    clear,
    choose,
    select: (selected: Draft['selected']) => {
      if (active) setDraft({ ...active, selected })
    },
  }
}

export function SwitchBoards({
  board,
  preview,
  choice,
  waiting,
}: {
  waiting: boolean
  board: ReturnType<typeof useSwitchBoards>
  preview: SwitchPreview
  choice: SwitchChoice
}) {
  const { active, targets, included, used, status, error, choose, clear, select } = board
  const profiles = preview.profiles.filter((p) => choice.profiles.includes(p.id))
  const options = profiles.map((p) => (
    <option key={p.id} value={p.id}>
      {switchCopyName(p, choice)} · {p.directory}
    </option>
  ))
  const docs = active?.preview.documents ?? []
  const ready = active ? [...used].filter((i) => active.pictures[i]).length : 0
  const lost = docs.reduce((n, doc, i) => n + (targets[i] ? doc.missing : 0), 0) + used.size - ready
  return (
    <section className="switch-card switch-boards" aria-label="Easels export">
      <div className="board-heading">
        <PanelsTopLeft size={17} aria-hidden="true" />
        <span>
          <strong>Easels</strong>
          <small aria-live="polite">
            {status ||
              (active
                ? included +
                  ' of ' +
                  docs.length +
                  ' included' +
                  (ready ? ' · ' + ready + (ready === 1 ? ' picture' : ' pictures') : '')
                : 'Add a ZIP, folder or board from Export All Easels.')}
          </small>
        </span>
        {active && (
          <button
            className="secondary"
            disabled={!!status || waiting}
            onClick={clear}
            aria-label="Remove Easels export"
          >
            Remove
          </button>
        )}
        <button className="secondary" disabled={!!status || waiting} onClick={choose}>
          {active ? 'Replace…' : 'Add Easels…'}
        </button>
      </div>
      {error && (
        <p role="alert" className="switch-fine">
          {error}
        </p>
      )}
      {active && (
        <>
          <p className="switch-fine">
            Choose a Profile to save each board in its Library. Matching links keep their places.
            {lost > 0 && ' ' + lost + ' missing ' + (lost === 1 ? 'picture.' : 'pictures.')}
            {active.preview.skipped > 0 && ' ' + active.preview.skipped + ' skipped.'}
            {active.preview.flattened > 0 && ' ' + active.preview.flattened + ' simplified.'}
          </p>
          {docs.length > 1 && (
            <label className="switch-select">
              <span>Assign all boards</span>
              <select
                value="keep"
                disabled={!!status || waiting}
                onChange={(e) => {
                  const id = e.target.value
                  select(id === 'auto' ? [] : docs.map(() => id))
                }}
              >
                <option value="keep" disabled>
                  Choose…
                </option>
                <option value="auto">Use suggestions</option>
                <option value="">Leave all out</option>
                {options}
              </select>
            </label>
          )}
          {docs.map((doc, i) => {
            const { match, ambiguous } = boardSuggestion(doc, choice)
            const note = doc.duplicate
              ? 'Repeated board identifier'
              : ambiguous
                ? 'More than one match'
                : match?.owner === targets[i]
                  ? match.byTitle
                    ? 'Matching title'
                    : 'Matching ID'
                  : !targets[i]
                    ? doc.matches.length
                      ? 'Choose a Profile'
                      : 'No matching link'
                    : 'Library only'
            return (
              <label className="switch-select switch-easel" key={i}>
                <span className="truncate" title={doc.title}>
                  <bdi>{doc.title}</bdi>
                  <small>
                    {note}
                    {doc.recovered && ' · From HTML'}
                  </small>
                </span>
                <select
                  aria-label={'Profile for ' + doc.title}
                  disabled={!!status || waiting}
                  value={targets[i]}
                  onChange={(e) => {
                    const next = [...active.selected]
                    next[i] = e.target.value
                    select(next)
                  }}
                >
                  <option value="">Leave out</option>
                  {options}
                </select>
              </label>
            )
          })}
        </>
      )}
    </section>
  )
}
