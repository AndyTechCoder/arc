import { useEffect, useState, type MouseEvent } from 'react'
import { Check, Copy, EllipsisVertical, Languages, LoaderCircle, X } from 'lucide-react'
import { languageName, languages } from '../../shared/languages'
import { selectionLanguage } from '../../shared/selectionLanguage'
import { Popover } from '../common/Controls'
import { current, dismiss, get, notifyError, request, type Panel } from '../store'
import { translate, translateText } from './translate'

type Selection = Extract<Panel, { kind: 'translateSelection' }>
type Answer = { source: string; target: string; result?: string }
function placement(id: string) {
  const frame = document
    .querySelector('[data-page="' + CSS.escape(id) + '"] .web-container')
    ?.getBoundingClientRect()
  const width = Math.min(368, innerWidth - 24)
  const center = frame ? frame.left + frame.width / 2 : innerWidth / 2
  return { width, point: { x: Math.round(center - width / 2), y: Math.round((frame?.top ?? 30) + 10) } }
}

export function SelectionTranslation({ panel }: { panel: Selection }) {
  const { id, text } = panel
  const [from, setFrom] = useState(() => {
    const language = get().awake[id]?.language
    return selectionLanguage(text, language?.translated ?? language?.code)
  })
  const [to, setTo] = useState(panel.target)
  const [source, showSource] = useState(false)
  const [answer, setAnswer] = useState<Answer>()
  const [retry, again] = useState(0)
  const [copied, mark] = useState(false)
  const [position, setPosition] = useState(() => placement(id))
  useEffect(() => {
    const resize = () => setPosition(placement(id))
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [id])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => mark(false), 1200)
    return () => clearTimeout(timer)
  }, [copied])
  useEffect(() => {
    setAnswer(undefined)
    if (!from || from === to) return
    let cancelled = false
    const job = translateText(text, from, to)
    const finish = (result?: string) => {
      if (!cancelled) setAnswer({ source: from, target: to, result })
      job.dispose()
    }
    void job.result.then(finish, () => finish())
    return () => {
      cancelled = true
      job.dispose()
    }
  }, [text, from, to, retry])

  const match = answer?.source === from && answer?.target === to ? answer : undefined
  const choose = !from || from === to
  const result = source || choose ? text : match?.result
  const pending = !source && from && from !== to && !match
  function select(original: boolean) {
    mark(false)
    showSource(original)
  }
  function active() {
    const state = get()
    return (
      state.panel === panel &&
      current(state).page?.id === id &&
      state.awake[id]?.language?.document === panel.document
    )
  }
  async function options(event: MouseEvent, list?: 'from' | 'to') {
    const rect = event.currentTarget.getBoundingClientRect()
    const choices = (original: boolean) =>
      languages
        .filter((code) => original || code !== from)
        .map((code) => ({
          id: (original ? 'from:' : 'to:') + code,
          label: languageName(code),
          checked: (original ? from : to) === code,
        }))
    const action = await request('menu', {
      point: { x: Math.round(rect.left), y: Math.round(rect.bottom + 2) },
      items: list
        ? choices(list === 'from')
        : [
            { label: 'Choose Another Language…', submenu: choices(false) },
            {
              label: from ? 'Selection Not in ' + languageName(from) : 'Language to Translate from',
              submenu: choices(true),
            },
          ],
    }).catch(notifyError)
    if (!active() || !action) return
    const [side, language] = action.split(':')
    if (!languages.includes(language)) return
    if (side === 'from') setFrom(language)
    if (side === 'to') setTo(language)
    select(false)
  }
  const fullPage = () => {
    if (!active()) return
    const page = current().page!
    dismiss()
    void translate(page, to)
  }
  const fromLabel = from ? languageName(from) : 'Original'
  const toLabel = languageName(to)
  return (
    <Popover {...position} className="selection-translation" height={168}>
      <section role="dialog" aria-label="Translate Selection">
        <header>
          <Languages size={18} aria-hidden />
          {choose ? (
            <strong className="selection-language">{fromLabel}</strong>
          ) : (
            <div
              role="tablist"
              aria-label="Languages"
              onKeyDown={(event) => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                event.preventDefault()
                event.stopPropagation()
                select(!source)
                event.currentTarget.querySelectorAll('button')[source ? 1 : 0]?.focus()
              }}
            >
              {[fromLabel, toLabel].map((label, i) => (
                <button
                  type="button"
                  key={i}
                  role="tab"
                  className="truncate"
                  aria-selected={source === (i === 0)}
                  tabIndex={source === (i === 0) ? 0 : -1}
                  title={label}
                  onClick={() => select(!i)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <button
            aria-label="Translate Options"
            title="Translate Options"
            onClick={(event) => void options(event)}
          >
            <EllipsisVertical size={17} />
          </button>
          <button aria-label="Close" title="Close" onClick={dismiss}>
            <X size={15} />
          </button>
        </header>
        <div
          className="passage"
          role={choose ? 'region' : 'tabpanel'}
          aria-label={source || choose ? fromLabel : toLabel}
          aria-live="polite"
        >
          {result ? (
            <p dir="auto" lang={source || choose ? from : to}>
              {result}
            </p>
          ) : pending ? (
            <span role="status">
              <LoaderCircle size={16} /> Translating…
            </span>
          ) : (
            <span role="alert">
              Couldn’t translate this selection.{' '}
              <button className="selection-choice" onClick={() => again(retry + 1)}>
                Try Again
              </button>
            </span>
          )}
        </div>
        <footer>
          {result && (
            <button
              className="selection-copy"
              aria-label={copied ? 'Copied' : 'Copy'}
              title={copied ? 'Copied' : 'Copy'}
              onClick={() =>
                void request('clipboard', { text: result }).then(() => mark(true), notifyError)
              }
            >
              {copied ? <Check size={16} /> : <Copy size={15} />}
            </button>
          )}
          {choose ? (
            <button
              className="selection-full"
              onClick={(event) => void options(event, from ? 'to' : 'from')}
            >
              {from ? 'Choose Another Language…' : 'Choose source language…'}
            </button>
          ) : (
            <button className="selection-full" onClick={fullPage}>
              Translate Full Page
            </button>
          )}
        </footer>
      </section>
    </Popover>
  )
}
