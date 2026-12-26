import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Hammer, Pipette, RefreshCw } from 'lucide-react'
import type { EditorModel, EditorAction, EditorCommand } from '../../shared/boostPanel'
import { IconButton } from '../common/IconButton'
import { Toggle } from '../common/TextEntry'

export function BoostCode({
  model: { boost: b, selector, origin, picker, dark },
  back,
  send,
}: {
  model: EditorModel
  back: () => void
  send: (action: EditorAction) => void
}) {
  const [js, choose] = useState(false)
  const [draft, type] = useState(b.js)
  const [confirm, ask] = useState(false)
  const permitted = b.jsEnabled && origin === b.jsOrigin
  const css = (value: string) => send({ kind: 'edit', patch: { css: value }, single: true })
  const command = (command: EditorCommand) => send({ kind: 'command', command })
  function apply() {
    if (origin && draft.trim()) send({ kind: 'script', origin, text: draft })
    else if (!draft.trim()) command('clearScript')
    ask(false)
  }
  function hide() {
    command('hide')
  }
  return (
    <>
      <header className="boost-head code-title">
        <button
          className="code-back"
          onClick={() => {
            hide()
            back()
          }}
        >
          <ArrowLeft size={14} /> Back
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
        <CodeField
          js={js}
          dark={dark}
          value={js ? draft : b.css}
          change={js ? type : css}
          save={() => {
            if (js && draft !== b.js) ask(true)
            else command('saved')
          }}
        />
        {selector && (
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
        {confirm && (
          <div className="script-permission">
            <h3>
              {b.enabled ? 'Run this script on ' : 'Save this script for '}
              {origin}?
            </h3>
            <p>
              JavaScript can read or change anything you see on this site. Only run code you trust. Your
              script is stored on this device.
              {!b.enabled && ' It can run when you turn this Boost back on.'}
            </p>
            <div>
              <button onClick={() => ask(false)}>Cancel</button>
              <button onClick={apply} className="primary">
                {b.enabled ? 'Save and Run' : 'Save for Later'}
              </button>
            </div>
          </div>
        )}
      </div>
      <footer className="code-actions">
        <IconButton
          label="Show / Hide Selector Picker"
          className={picker ? 'is-on' : ''}
          onClick={() => command('pick')}
        >
          <Pipette size={17} />
        </IconButton>
        <IconButton label="Show / Hide Developer Tools" onClick={() => command('devtools')}>
          <Hammer size={17} />
        </IconButton>
        {js && (
          <>
            <IconButton label="Refresh this Page" onClick={() => command('reload')}>
              <RefreshCw size={17} />
            </IconButton>
            <i className="spacer" />
            {draft !== b.js ? (
              <button
                className="code-apply"
                onClick={() => {
                  if (draft.trim()) ask(true)
                  else command('clearScript')
                }}
              >
                Save Script…
              </button>
            ) : (
              <>
                <span>Run on this site</span>
                <Toggle
                  label="Run on this site"
                  checked={permitted}
                  disabled={!draft.trim() || !origin}
                  onChange={(v) => (v ? ask(true) : command('disableScript'))}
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
