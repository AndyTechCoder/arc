import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Hammer, Pipette, RefreshCw } from 'lucide-react'
import type { EditorModel, EditorAction, EditorCommand } from '../../shared/boostPanel'
import type { SystemMasks } from '../../shared/systemSymbols'
import { NativeMask } from '../common/NativeMask'
import { IconButton } from '../common/IconButton'
import { Toggle } from '../common/TextEntry'

export function BoostCode({
  model: { boost: b, selector, origin: scriptSite, styleOrigin, picker, dark },
  back,
  send,
  masks,
}: {
  masks?: SystemMasks
  model: EditorModel
  back: () => void
  send: (action: EditorAction) => void
}) {
  const [js, choose] = useState(false)
  const [script, type] = useState(b.scriptDraft?.text ?? b.js)
  const [sheet, write] = useState(b.styleDraft?.text ?? '')
  const incoming = js ? b.scriptDraft : b.styleDraft
  const draft = js ? script : sheet
  const origin = js ? scriptSite : styleOrigin
  // Undo or discard can replace the source while the editor is open.
  useLayoutEffect(() => {
    type(b.scriptDraft?.text ?? b.js)
  }, [b.id, b.js, b.scriptDraft?.text])
  useLayoutEffect(() => {
    write(b.styleDraft?.text ?? '')
  }, [b.id, b.styleDraft?.text])
  const [decision, review] = useState<{
    id: string
    js: boolean
    origin: string
    text: string
    enabled: boolean
  }>()
  const code = useRef<HTMLDivElement>(null)
  const pending =
    !!decision &&
    decision.origin === origin &&
    decision.enabled === b.enabled &&
    decision.text === draft &&
    decision.id === b.id &&
    decision.js === js
  const wasPending = useRef(false)
  useLayoutEffect(() => {
    if (!pending && decision) review(undefined)
    if (!pending && wasPending.current) code.current?.querySelector('textarea')?.focus()
    wasPending.current = pending
  }, [decision, pending])
  const permitted = b.jsEnabled && origin === b.jsOrigin
  // Monaco keeps per-keystroke undo. The outer palette needs one CSS
  // checkpoint for a visit to Code, not a copy of the sheet after each key.
  const css = (value: string) => send({ kind: 'edit', patch: { css: value }, single: false })
  const command = (command: EditorCommand) => send({ kind: 'command', command })
  function saveCode() {
    if (!draft.trim()) {
      if (js && !incoming) command('clearScript')
    } else if (origin) review({ id: b.id, js, origin, text: draft, enabled: b.enabled })
  }
  function apply() {
    if (pending)
      send({ kind: decision.js ? 'script' : 'style', origin: decision.origin, text: decision.text })
    review(undefined)
  }
  function hide() {
    command('hide')
  }
  return (
    <>
      <header className="boost-head code-title" inert={pending}>
        <button
          className="code-back"
          onClick={() => {
            hide()
            back()
          }}
        >
          <NativeMask image={masks?.boostBack} name="boostBack">
            <ArrowLeft size={14} />
          </NativeMask>{' '}
          Back
        </button>
        <div role="tablist">
          <button role="tab" aria-selected={!js} onClick={() => choose(false)}>
            CSS
          </button>
          <button role="tab" aria-selected={js} onClick={() => choose(true)}>
            JS
          </button>
        </div>
      </header>
      <div className="boost-code-wrap">
        {!js && !incoming && b.cssOrigin && (
          <div className="boost-draft">
            <span>
              CSS applies only on <bdi dir="ltr">{b.cssOrigin}</bdi>
            </span>
          </div>
        )}
        {incoming && (
          <div className="boost-draft" inert={pending}>
            <span>
              <strong>Imported draft · Off</strong>
              {origin ? (
                js ? (
                  'Review the code before approving it.'
                ) : (
                  'Review the CSS before applying it.'
                )
              ) : (
                <>
                  {' '}
                  Open <bdi>{incoming.host}</bdi> securely to approve it.
                </>
              )}
            </span>
            <button type="button" onClick={() => command(js ? 'clearScript' : 'clearStyleDraft')}>
              Discard Draft
            </button>
          </div>
        )}
        <div className="boost-code-field" ref={code} inert={pending}>
          <CodeField
            js={js}
            dark={dark}
            value={js || incoming ? draft : b.css}
            change={js ? type : incoming ? write : css}
            save={() => {
              if (incoming || (js && draft !== b.js)) saveCode()
              else command('saved')
            }}
          />
        </div>
        {selector && !pending && (
          <div className="selector-prompt">
            <code>{selector.path}</code>
            <button
              onClick={() => {
                command('copy')
              }}
            >
              Copy selector for this
            </button>
            {selector.related && (
              <>
                <button
                  onClick={() => {
                    command('copyRelated')
                  }}
                >
                  Copy selector for related
                </button>
                <button
                  onClick={() => {
                    command('zapRelated')
                  }}
                >
                  Zap all related elements
                </button>
              </>
            )}
            <button onClick={hide}>Cancel</button>
          </div>
        )}
        {pending && (
          <div
            className="script-permission"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="script-question"
            aria-describedby="script-summary"
            onKeyDown={(e) => {
              if (e.isPropagationStopped() || e.nativeEvent.isComposing) return
              if (e.key === 'Escape') {
                e.preventDefault()
                review(undefined)
              } else if (e.key === 'Tab') {
                e.preventDefault()
                const [cancel, save] = e.currentTarget.querySelectorAll('button')
                if (e.target === cancel) save.focus()
                else cancel.focus()
              }
            }}
          >
            <h3 id="script-question">
              {!js ? 'Apply this CSS on ' : b.enabled ? 'Run this script on ' : 'Save this script for '}
              {origin}?
            </h3>
            <p id="script-summary">
              {js ? (
                <>
                  {incoming &&
                    'This script was imported from Arc. Only continue if you recognize it and have reviewed the code. '}
                  JavaScript can read or change anything you see on this site. Only run code you trust.
                  Your script is stored on this device.
                  {!b.enabled && ' It can run when you turn this Boost back on.'}
                </>
              ) : (
                <>
                  CSS imported from Arc can hide or replace page content and load images or fonts from
                  other sites. Only apply a style sheet you trust.
                  {!b.enabled &&
                    ' You’ll see a live preview while editing. The Boost stays off when you close the editor.'}
                </>
              )}
            </p>
            <div>
              <button autoFocus onClick={() => review(undefined)}>
                Cancel
              </button>
              <button onClick={apply} className="primary">
                {!js ? 'Apply CSS' : b.enabled ? 'Save and Run' : 'Save for Later'}
              </button>
            </div>
          </div>
        )}
      </div>
      <footer className="code-actions" inert={pending}>
        <IconButton
          label="Show / Hide Selector Picker"
          className={picker ? 'is-on' : ''}
          onClick={() => command('pick')}
        >
          <NativeMask image={masks?.boostPicker} name="boostPicker">
            <Pipette size={17} />
          </NativeMask>
        </IconButton>
        <IconButton label="Show / Hide Developer Tools" onClick={() => command('devtools')}>
          <NativeMask image={masks?.boostTools} name="boostTools">
            <Hammer size={17} />
          </NativeMask>
        </IconButton>
        {!js && incoming && (
          <>
            <i className="spacer" />
            <button className="code-apply" disabled={!origin || !draft.trim()} onClick={saveCode}>
              Review CSS…
            </button>
          </>
        )}
        {js && (
          <>
            <IconButton label="Refresh this Page" onClick={() => command('reload')}>
              <NativeMask image={masks?.boostRefresh} name="boostRefresh">
                <RefreshCw size={17} />
              </NativeMask>
            </IconButton>
            <i className="spacer" />
            {incoming || draft !== b.js ? (
              <button
                className="code-apply"
                disabled={incoming ? !origin || !draft.trim() : !origin && !!draft.trim()}
                onClick={saveCode}
              >
                {incoming ? 'Review Script…' : 'Save Script…'}
              </button>
            ) : (
              <>
                <span>Run on this site</span>
                <Toggle
                  label="Run on this site"
                  checked={permitted}
                  disabled={!draft.trim() || !origin}
                  onChange={(v) => (v ? saveCode() : command('disableScript'))}
                />
              </>
            )}
          </>
        )}
      </footer>
    </>
  )
}

type Monaco = typeof import('./boostMonaco')
type CodeOptions = Parameters<Monaco['start']>[1]
let loading: Promise<Monaco> | undefined

function loadEditor() {
  if (loading) return loading
  const css = new Promise<void>((resolve, reject) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = './boost-code.css'
    link.onload = () => resolve()
    link.onerror = () => reject(new Error('Cannot load editor styles'))
    document.head.append(link)
  })
  const source = new URL('./boost-code.js', document.baseURI)
  loading = Promise.all([import(source.href), css]).then(([editor]) => editor)
  return loading
}

function CodeField(options: CodeOptions) {
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(options)
  const instance = useRef<ReturnType<Monaco['start']> | undefined>(undefined)
  const [plain, fallback] = useState(false)
  useLayoutEffect(() => {
    latest.current = options
    instance.current?.update(options)
  })
  useLayoutEffect(() => {
    let disposed = false
    loadEditor()
      .then(({ start }) => {
        if (!disposed && host.current) instance.current = start(host.current, latest.current)
      })
      .catch(() => {
        if (!disposed) fallback(true)
      })
    return () => {
      disposed = true
      instance.current?.dispose()
      instance.current = undefined
    }
  }, [])

  // Keep the user's text editable even if the optional module failed to load.
  if (!plain) return <div ref={host} className="boost-code-editor" />
  const { js, value, change, save } = options
  return (
    <textarea
      key={js ? 'js' : 'css'}
      aria-label={js ? 'Boost JavaScript' : 'Boost CSS'}
      autoFocus
      maxLength={2_000_000}
      autoComplete="off"
      spellCheck={false}
      autoCorrect="off"
      value={value}
      onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Tab') {
          e.preventDefault()
          const node = e.currentTarget
          node.setRangeText('  ', node.selectionStart, node.selectionEnd, 'end')
          change(node.value)
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          e.stopPropagation()
          save()
        }
      }}
    />
  )
}
