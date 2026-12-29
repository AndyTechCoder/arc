import { useEffect, useRef, useState } from 'react'
import {
  releaseWords,
  saveWords,
  WordList,
  wordAction,
  WordReview,
  wordSummary,
  type WordSelection,
} from '../common/WordReview'
import { request, useUI } from '../store'
import { Group, type SectionProps } from './Rows'

export function Dictionary({ profile }: SectionProps) {
  const profileId = profile.id
  const [words, show] = useState<string[]>()
  const [plan, review] = useState<WordSelection>()
  const [input, type] = useState('')
  const [error, warn] = useState('')
  const [notice, inform] = useState('')
  const [busy, working] = useState(false)
  const focused = useUI((s) => s.focused)
  const system = useUI((s) =>
    s.platform === 'darwin' ? 'Mac' : s.platform === 'win32' ? 'Windows' : '',
  )
  const field = useRef<HTMLInputElement>(null)
  const alive = useRef(false)
  const preview = plan?.preview
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  useEffect(
    () => () => {
      if (preview) releaseWords(preview)
    },
    [preview],
  )
  useEffect(() => {
    if (busy || preview || !focused) return
    let current = true
    void request('spelling', { op: 'list', profileId }).then(
      (result) => {
        if (!current) return
        if (result.stage === 'list') show(result.words)
        else if (result.stage === 'error') warn(result.message)
      },
      () => {
        if (current) warn('Couldn’t load the dictionary.')
      },
    )
    return () => {
      current = false
    }
  }, [profileId, busy, preview, focused])

  async function edit(op: 'add' | 'remove' | 'choose' | 'save', word = input.trim()) {
    if (busy) return
    working(true)
    warn('')
    inform('')
    try {
      const result = await (op === 'save'
        ? saveWords(plan!)
        : op === 'choose'
          ? request('spelling', { op, profileId })
          : request('spelling', { op, profileId, word }))
      if (!alive.current) {
        if (result.stage === 'preview') releaseWords(result.preview)
        return
      }
      if (result.stage === 'error') warn(result.message)
      if (result.stage === 'preview') review({ preview: result.preview, selected: new Set() })
      if (result.stage === 'done') {
        review(undefined)
        inform(wordSummary(result))
      }
      if (result.stage === 'list') {
        show(result.words)
        inform(op === 'remove' ? 'Word removed.' : 'Word added.')
        if (op === 'add') {
          type('')
          requestAnimationFrame(() => field.current?.focus())
        }
      }
    } catch {
      warn('Couldn’t update your dictionary. Try again.')
    } finally {
      working(false)
    }
  }
  return (
    <Group>
      <div className="dict-manager">
        {plan ? (
          <WordReview selection={plan} update={review} saving={busy} />
        ) : (
          <>
            <p>
              Words you’ve added in{' '}
              <strong>
                <bdi>{profile.name}</bdi>
              </strong>
              .
              {system &&
                ' Adding or removing a word also changes your ' +
                  system +
                  ' dictionary and can affect spelling in other apps.'}
            </p>
            <form
              className="dict-form"
              onSubmit={(e) => {
                e.preventDefault()
                if (input.trim()) void edit('add')
              }}
            >
              <input
                ref={field}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
                aria-label="Add a new word"
                placeholder="Add a new word"
                value={input}
                onChange={(e) => type(e.target.value)}
              />
              <button type="submit" className="ws-button main" disabled={busy || !input.trim()}>
                Add word
              </button>
              <button
                type="button"
                className="ws-button"
                disabled={busy}
                onClick={() => void edit('choose')}
              >
                Import Learned Words…
              </button>
            </form>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {plan ? (
          <div className="dict-footer">
            <button
              className="ws-button"
              disabled={busy}
              onClick={() => {
                review(undefined)
                warn('')
              }}
            >
              Cancel
            </button>
            <button
              className="ws-button main"
              disabled={busy || !plan.selected.size}
              onClick={() => void edit('save')}
            >
              {wordAction(plan.selected.size)}
            </button>
          </div>
        ) : words ? (
          <WordList words={words} disabled={busy} remove={(word) => void edit('remove', word)} />
        ) : (
          !error && <p role="status">Loading dictionary…</p>
        )}
      </div>
    </Group>
  )
}
