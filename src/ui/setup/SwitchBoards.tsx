import { useEffect, useRef, useState } from 'react'
import { PanelsTopLeft, TriangleAlert } from 'lucide-react'
import { switchCopyName, type SwitchChoice, type SwitchPreview } from '../../shared/arcSwitch'
import { ReviewPictures } from './ReviewPictures'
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
  originals: ReviewPictures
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
      setDraft({
        ticket,
        preview: reply.preview,
        originals: new ReviewPictures(reply.images, boardPNG),
        selected: [],
      })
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
  // Selection can change while a large board is being prepared. Gate
  // Start Switch on the exact image set, without blocking edits or Back.
  const key = active && included ? active.preview.token + '/' + [...used].join(',') : ''
  const [conversion, setConversion] = useState<{
    key: string
    progress?: number
    pictures?: BoardChoice['pictures'] | 'oversize'
  }>()
  const originals = active?.originals
  useEffect(() => {
    if (!originals || !key) {
      setConversion(undefined)
      return
    }
    const controller = new AbortController()
    void originals
      .prepare(used, controller.signal, (progress) => setConversion({ key, progress }))
      .then((pictures) => {
        if (!controller.signal.aborted && pictures) setConversion({ key, pictures })
      })
    return () => controller.abort()
  }, [originals, key])
  const current = conversion?.key === key ? conversion : undefined
  const pictures = current?.pictures
  const oversize = pictures === 'oversize'
  const invalid = new Set<number>()
  if (active && Array.isArray(pictures))
    active.preview.documents.forEach((doc, i) => {
      if (targets[i] && doc.imageOnly && !pictures[doc.pictures[0]]) invalid.add(i)
    })
  const pending = !!key && !pictures
  const selection: BoardChoice | undefined =
    active && pictures && !oversize
      ? {
          token: active.preview.token,
          targets,
          pictures,
        }
      : undefined
  return {
    active,
    targets,
    included,
    used,
    selection,
    status,
    pending,
    progress:
      pending && used.size
        ? 'Preparing picture ' + (current?.progress ?? 1) + ' of ' + used.size + '…'
        : '',
    oversize,
    invalid,
    blocked: oversize || invalid.size > 0,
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
  const firstInvalid = useRef<HTMLSelectElement>(null)
  const docs = active?.preview.documents ?? []
  const ready = board.selection ? board.selection.pictures.filter(Boolean).length : 0
  const lost =
    docs.reduce((n, doc, i) => n + (targets[i] ? doc.missing : 0), 0) +
    (board.selection ? used.size - ready - board.invalid.size : 0)
  return (
    <section className="switch-card switch-boards" aria-label="Easels export">
      <div className="board-heading">
        <PanelsTopLeft size={17} aria-hidden="true" />
        <span>
          <strong>Easels</strong>
          <small aria-live="polite">
            {status ||
              board.progress ||
              (active
                ? included +
                  ' of ' +
                  docs.length +
                  ' included' +
                  (ready ? ' · ' + ready + (ready === 1 ? ' picture' : ' pictures') : '')
                : 'Add a ZIP, folder, board or exported image.')}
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
      {board.oversize && (
        <p role="alert" className="switch-fine" data-picture-limit tabIndex={-1}>
          The selected pictures exceed 128 MB after conversion. Leave some boards out and import those
          later from the receipt.
        </p>
      )}
      {active && board.invalid.size > 0 && (
        <div role="alert" className="switch-warning" data-picture-limit tabIndex={-1}>
          <TriangleAlert size={16} aria-hidden="true" />
          <span>
            {board.invalid.size === 1
              ? 'One image couldn’t be opened.'
              : board.invalid.size + ' images couldn’t be opened.'}{' '}
            <button
              type="button"
              className="switch-link"
              disabled={!!status || waiting}
              onClick={() => {
                firstInvalid.current?.focus()
                select(docs.map((_, i) => (board.invalid.has(i) ? '' : active.selected[i])))
              }}
            >
              {board.invalid.size === 1 ? 'Leave this image out' : 'Leave unreadable images out'}
            </button>
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="switch-fine">
          {error}
          {active && ' Your previous selection is still here.'}
        </p>
      )}
      {active && (
        <>
          <p className="switch-fine">
            Choose a Profile to save each board in its Library. Matching links keep their places.
            {docs.some((d) => d.imageOnly) &&
              ' PNG and JPEG boards contain one picture. Text and links stay part of the picture.'}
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
                    {doc.imageOnly && (board.invalid.has(i) ? ' · Unreadable image' : ' · Image only')}
                  </small>
                </span>
                <select
                  aria-label={'Profile for ' + doc.title}
                  ref={i === board.invalid.values().next().value ? firstInvalid : undefined}
                  aria-invalid={board.invalid.has(i) || undefined}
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
