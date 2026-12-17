import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { ExtensionInfo, Requests } from '../../shared/bridge'
import { request } from '../store'

type Selected = NonNullable<Requests['packSource'][1]>
type Saved = NonNullable<Requests['packExtension'][1]>
export function ExtensionDialog({
  content,
  close,
  remove,
}: {
  content: ExtensionInfo | 'pack'
  close: () => void
  remove: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [root, folder] = useState<Selected>()
  const [key, file] = useState<Selected>()
  const [result, saved] = useState<Saved>()
  const [warning, warn] = useState('')
  const [busy, lock] = useState(false)
  async function browse(kind: 'key' | 'root') {
    lock(true)
    try {
      const choice = await request('packSource', { kind })
      if (choice) {
        warn('')
        if (kind === 'key') file(choice)
        else folder(choice)
      }
    } catch {
      warn('Could not open the file picker.')
    } finally {
      lock(false)
    }
  }
  async function pack() {
    if (!root || busy) return
    lock(true)
    warn('')
    try {
      const packaged = await request('packExtension', { root: root.ticket, key: key?.ticket })
      if (packaged) saved(packaged)
    } catch (error) {
      warn(
        String(error).includes('already exists')
          ? 'An output file already exists. Choose a new name.'
          : 'Check the Manifest V3 folder, signing key and destination. Save outside the extension folder.',
      )
    } finally {
      lock(false)
    }
  }
  const label = content === 'pack' ? 'Pack extension' : 'Remove “' + content.name + '”?'
  useLayoutEffect(() => {
    box.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
  }, [result])
  return (
    <div
      className="wh-shade"
      onMouseDown={(event) => {
        if (!busy && event.target === event.currentTarget) close()
      }}
    >
      <div
        ref={box}
        className="wh-confirm ex-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && busy) {
            event.preventDefault()
            event.stopPropagation()
          } else if (event.key === 'Tab') {
            const buttons = box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
            const index = Array.from(buttons).findIndex((el) => el === document.activeElement)
            event.preventDefault()
            buttons[(index + buttons.length + (event.shiftKey ? -1 : 1)) % buttons.length]?.focus()
          }
        }}
      >
        <h2>{label}</h2>
        {content !== 'pack' ? (
          <>
            <p>
              {content.unpacked
                ? 'The extension will be removed from this Profile. Its original folder will stay on disk.'
                : 'The extension will be removed from this Profile.'}
            </p>
            <div>
              <button className="ws-button" onClick={close}>
                Cancel
              </button>
              <button className="ws-button main" onClick={remove}>
                Remove
              </button>
            </div>
          </>
        ) : result ? (
          <>
            <p>
              Extension created at <strong>{result.path}</strong>.
            </p>
            {result.pem && (
              <p>
                Keep the private key at <strong>{result.pem}</strong> safe. Use it to sign future
                versions. Share only the CRX file.
              </p>
            )}
            <div>
              <button className="ws-button main" onClick={close}>
                OK
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              Select the root directory of the extension to pack. To update an extension, also select the
              private key file to reuse.
            </p>
            {(['root', 'key'] as const).map((kind) => {
              const label = kind === 'root' ? 'Extension root directory' : 'Private key file (optional)'
              const selection = kind === 'root' ? root : key
              return (
                <section key={kind}>
                  <span>{label}</span>
                  <div>
                    <input
                      aria-label={label}
                      value={selection?.label ?? ''}
                      readOnly
                      onClick={() => {
                        if (!busy) void browse(kind)
                      }}
                      tabIndex={-1}
                    />
                    {key && kind === 'key' && (
                      <button
                        className="ws-round"
                        aria-label="Clear private key"
                        onClick={() => file(undefined)}
                      >
                        <X size={15} />
                      </button>
                    )}
                    <button
                      className="ws-button"
                      aria-label={'Browse ' + label}
                      disabled={busy}
                      onClick={() => void browse(kind)}
                    >
                      Browse
                    </button>
                  </div>
                </section>
              )
            })}
            {warning && <p role="alert">{warning}</p>}
            <div>
              <button className="ws-button" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button className="ws-button main" disabled={!root || busy} onClick={() => void pack()}>
                Pack extension
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
