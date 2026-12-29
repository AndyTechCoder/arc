import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import type { WordPreview, SpellingResult } from '../../shared/spelling'
import { request, useUI } from '../store'
import './words.css'

export type WordSelection = { preview: WordPreview; selected: Set<number> }
export const wordCount = (n: number) => n.toLocaleString() + (n === 1 ? ' word' : ' words')
export const wordAction = (n: number) => (n ? 'Add ' + wordCount(n) + '…' : 'Add Words…')

export function wordSummary(result: Extract<SpellingResult, { stage: 'done' }>) {
  return [
    'Added ' + wordCount(result.added) + '.',
    result.already && result.already + ' already saved.',
    result.failed && 'Couldn’t add ' + wordCount(result.failed) + '.',
  ]
    .filter(Boolean)
    .join(' ')
}
export function releaseWords({ profileId, ticket }: WordPreview) {
  void request('spelling', { op: 'cancel', ticket, profileId }).catch(() => {})
}
export function saveWords({ preview, selected }: WordSelection) {
  return request('spelling', {
    op: 'save',
    profileId: preview.profileId,
    ticket: preview.ticket,
    indices: [...selected].sort((a, b) => a - b),
  })
}

const batch = 50
const folded = (word: string) => word.normalize('NFC').toLowerCase()

export function WordList({
  words,
  selection,
  disabled = false,
  remove,
}: {
  words: string[]
  selection?: { selected: Set<number>; change: (next: Set<number>) => void }
  disabled?: boolean
  remove?: (word: string) => void
}) {
  const [filter, search] = useState('')
  const [offset, from] = useState(0)
  const rows = useMemo(() => {
    const key = folded(filter.trim())
    return words.flatMap((word, i) => (!key || folded(word).includes(key) ? [i] : []))
  }, [filter, words])
  const start = Math.min(offset, Math.max(0, Math.floor((rows.length - 1) / batch) * batch))
  const all = !!rows.length && !!selection && rows.every((i) => selection.selected.has(i))
  function select(indices: number[], on: boolean) {
    if (!selection) return
    const next = new Set(selection.selected)
    for (const i of indices)
      if (on) next.add(i)
      else next.delete(i)
    selection.change(next)
  }
  if (!words.length)
    return <p className="dict-empty">{selection ? 'No new words to add.' : 'No words added yet.'}</p>
  return (
    <div className="dict-choices">
      <div className="dict-controls">
        <label className="dict-filter">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search words"
            placeholder="Search words"
            spellCheck={false}
            autoComplete="off"
            value={filter}
            onChange={(e) => {
              search(e.target.value)
              from(0)
            }}
          />
        </label>
        {selection && (
          <button
            className="dict-link"
            disabled={!rows.length || disabled}
            onClick={() => select(rows, !all)}
          >
            {all ? 'Deselect' : 'Select'} {filter.trim() ? 'matches' : 'all'}
          </button>
        )}
      </div>
      <div key={start + ':' + filter} className="dict-items">
        {!rows.length && <p className="dict-empty">No matching words</p>}
        {rows.slice(start, start + batch).map((i) =>
          selection ? (
            <label key={i}>
              <input
                type="checkbox"
                disabled={disabled}
                checked={selection.selected.has(i)}
                onChange={(e) => select([i], e.target.checked)}
              />
              <bdi>{words[i]}</bdi>
            </label>
          ) : (
            <div key={words[i]}>
              <bdi>{words[i]}</bdi>
              <button
                disabled={disabled}
                className="dict-link"
                aria-label={'Remove ' + words[i]}
                onClick={() => remove?.(words[i])}
              >
                Remove
              </button>
            </div>
          ),
        )}
      </div>
      <div className="dict-count">
        <span role="status">
          {selection
            ? selection.selected.size.toLocaleString() + ' of ' + wordCount(words.length) + ' selected'
            : wordCount(rows.length)}
        </span>
        {rows.length > batch && (
          <>
            <button
              aria-label="Previous words"
              disabled={start === 0}
              onClick={() => from(start - batch)}
            >
              <ChevronLeft size={16} />
            </button>
            <span>
              {start + 1}–{Math.min(rows.length, start + batch)} of {rows.length}
            </span>
            <button
              aria-label="Next words"
              disabled={start + batch >= rows.length}
              onClick={() => from(start + batch)}
            >
              <ChevronRight size={16} />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export function WordReview({
  selection,
  update,
  saving,
}: {
  selection: WordSelection
  update: (selection: WordSelection) => void
  saving: boolean
}) {
  const platform = useUI((s) => s.platform)
  const { preview, selected } = selection
  const { words, already, repeated, skipped, profile, backup } = preview
  const notes = [
    already && already + ' already in this Profile',
    repeated && repeated + (repeated === 1 ? ' duplicate skipped' : ' duplicates skipped'),
    skipped && skipped + (skipped === 1 ? ' unsupported entry' : ' unsupported entries'),
  ].filter(Boolean)
  const system = platform === 'darwin' ? 'Mac' : platform === 'win32' ? 'Windows' : ''
  return (
    <section className="dict-review" aria-label="Review learned words">
      <p>
        Choose the words to add to{' '}
        <bdi>
          <strong>{profile}</strong>
        </bdi>
        .
        {system &&
          ' These will also be added to your ' +
            system +
            ' dictionary and can affect spelling in other apps.'}
      </p>
      {backup && <p>This backup may include words you removed in Arc.</p>}
      {!!notes.length && <p className="dict-details">{notes.join(' · ')}</p>}
      <WordList
        words={words}
        disabled={saving}
        selection={{ selected, change: (next) => update({ preview, selected: next }) }}
      />
    </section>
  )
}
