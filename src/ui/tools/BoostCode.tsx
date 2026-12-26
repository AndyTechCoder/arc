import { useState } from 'react'
import { ArrowLeft, Hammer, Pipette, RefreshCw } from 'lucide-react'
import type { Boost } from '../../shared/types'
import { webURL } from '../../shared/urls'
import { IconButton, Toggle } from '../common/Controls'
import { current, notifyError, request, toast, update, useUI } from '../store'
import { guestAction } from '../browser/navigation'

export function BoostCode({
  b,
  back,
  edit,
  pick,
}: {
  b: Boost
  back: () => void
  edit: (part: Partial<Boost>) => void
  pick: () => void
}) {
  const [js, choose] = useState(false)
  const [draft, type] = useState(b.js)
  const [confirm, ask] = useState(false)
  const s = useUI()
  const { page } = current(s)
  const origin = webURL(page?.url ?? '')?.origin
  const selector = s.pickedSelector
  const permitted = b.jsEnabled && origin === b.jsOrigin
  const css = (value: string) => edit({ css: value })
  function apply() {
    edit({ js: draft, jsEnabled: true, jsOrigin: origin })
    ask(false)
  }
  function hide() {
    update((s) => {
      s.pickedSelector = undefined
    })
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
        <textarea
          key={js ? 'js' : 'css'}
          aria-label={js ? 'Boost JavaScript' : 'Boost CSS'}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          placeholder={js ? '// JavaScript for ' + b.host : '/* Custom CSS for ' + b.host + ' */'}
          value={js ? draft : b.css}
          onChange={(e) => (js ? type(e.target.value) : css(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault()
              const node = e.currentTarget
              node.setRangeText('  ', node.selectionStart, node.selectionEnd, 'end')
              if (js) type(node.value)
              else css(node.value)
            }
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
              e.stopPropagation()
              e.preventDefault()
              if (js && draft !== b.js) ask(true)
              else toast('Boost saved')
            }
          }}
        />
        {selector && (
          <div className="selector-prompt">
            <code>{selector.path}</code>
            <button
              onClick={() => {
                void request('clipboard', { text: selector.path }).then(
                  () => toast('Selector copied'),
                  notifyError,
                )
                hide()
              }}
            >
              Copy selector for this
            </button>
            {selector.related && (
              <>
                <button
                  onClick={() => {
                    void request('clipboard', { text: selector.related }).then(
                      () => toast('Selector copied'),
                      notifyError,
                    )
                    hide()
                  }}
                >
                  Copy selector for related
                </button>
                <button
                  onClick={() => {
                    if (selector.related && !b.hidden.includes(selector.related))
                      edit({ hidden: [...b.hidden, selector.related] })
                    hide()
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
          className={s.picker ? 'is-on' : ''}
          onClick={pick}
        >
          <Pipette size={17} />
        </IconButton>
        <IconButton label="Show / Hide Developer Tools" onClick={() => void guestAction('devtools')}>
          <Hammer size={17} />
        </IconButton>
        {js && (
          <>
            <IconButton label="Refresh this Page" onClick={() => void guestAction('reload')}>
              <RefreshCw size={17} />
            </IconButton>
            <i className="spacer" />
            {draft !== b.js ? (
              <button
                className="code-apply"
                onClick={() => {
                  if (draft.trim()) ask(true)
                  else edit({ js: '', jsEnabled: false })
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
                  onChange={(v) => (v ? ask(true) : edit({ jsEnabled: false }))}
                />
              </>
            )}
          </>
        )}
      </footer>
    </>
  )
}
