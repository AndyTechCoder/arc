import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Hammer, Pipette, RefreshCw } from 'lucide-react'
import type { EditorModel, EditorAction, EditorCommand } from '../../shared/boostPanel'
import type { SystemMasks } from '../../shared/systemSymbols'
import { NativeMask } from '../common/NativeMask'
import { IconButton } from '../common/IconButton'
import { Toggle } from '../common/TextEntry'

export function BoostCode({
  model: { boost: b, selector, origin, picker, dark },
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
  const [draft, type] = useState(b.scriptDraft?.text ?? b.js)
  const incoming = b.scriptDraft
  // Undo or discard can replace the source while the editor is open.
  useLayoutEffect(() => {
    type(incoming?.text ?? b.js)
  }, [b.id, b.js, incoming?.text])
  const [decision, review] = useState<{ origin: string; text: string; enabled: boolean }>()
  const code = useRef<HTMLDivElement>(null)
  const pending =
    !!decision &&
    decision.origin === origin &&
    decision.enabled === b.enabled &&
    decision.text === draft &&
    js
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
  function saveScript() {
    if (!draft.trim()) command('clearScript')
    else if (origin) review({ origin, text: draft, enabled: b.enabled })
  }
  function apply() {
    if (pending) send({ kind: 'script', origin: decision.origin, text: decision.text })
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
        {incoming && js && (
          <div className="boost-draft" inert={pending}>
            <span>
              <strong>Imported draft · Off</strong>
              {origin ? (
                ' Review the code before approving it.'
              ) : (
                <>
                  {' '}
                  Open <bdi>{incoming.host}</bdi> securely to approve it.
                </>
              )}
            </span>
            <button type="button" onClick={() => command('clearScript')}>
              Discard Draft
            </button>
          </div>
        )}
        <div className="boost-code-field" ref={code} inert={pending}>
          <CodeField
            js={js}
            dark={dark}
            value={js ? draft : b.css}
            change={js ? type : css}
            save={() => {
              if (js && (incoming || draft !== b.js)) saveScript()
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
              {b.enabled ? 'Run this script on ' : 'Save this script for '}
              {origin}?
            </h3>
            <p id="script-summary">
              {incoming &&
                'This script was imported from Arc. Only continue if you recognize it and have reviewed the code. '}
              JavaScript can read or change anything you see on this site. Only run code you trust. Your
              script is stored on this device.
              {!b.enabled && ' It can run when you turn this Boost back on.'}
            </p>
            <div>
              <button autoFocus onClick={() => review(undefined)}>
                Cancel
              </button>
              <button onClick={apply} className="primary">
                {b.enabled ? 'Save and Run' : 'Save for Later'}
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
                onClick={saveScript}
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
                  onChange={(v) => (v ? saveScript() : command('disableScript'))}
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
