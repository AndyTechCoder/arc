import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Puzzle } from 'lucide-react'
import {
  delayedSheet,
  sheetActionDelay,
  promptLimit,
  type SheetRequest,
  type SheetChoice,
} from '../../shared/bridge'
import { dismiss, notifyError, request, useUI } from '../store'
import './dialogSheet.css'

type Install = Extract<SheetRequest, { kind: 'install' }>
interface Props {
  variant:
    | 'quit'
    | 'install'
    | 'delete'
    | 'rename'
    | 'export'
    | 'previews'
    | 'info'
    | 'prompt'
    | 'stalled'
    | 'resubmit'
  title: string
  children?: ReactNode
  disabled?: boolean
  onCancel?: () => void
  onConfirm: (suppress: boolean) => void
  action: string
  alternative?: { label: string; select: () => void; disabled?: boolean }
  extension?: Install
}

function ReturnKey() {
  return (
    <kbd aria-hidden="true" className="submit-key">
      <svg width="14" height="12" viewBox="0 0 14 12" fill="none">
        <path
          d="M7.5 1.7h3.8c1 0 1.5.6 1.5 1.5v3.3c0 .9-.6 1.5-1.5 1.5H1.5m3-3L1.3 8l3.2 3"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </kbd>
  )
}

function Illustration({
  variant,
  dark,
  extension,
}: Pick<Props, 'variant' | 'extension'> & { dark: boolean }) {
  const icon = useUI((s) => s.data.settings.icon)
  if (
    variant === 'rename' ||
    variant === 'previews' ||
    variant === 'info' ||
    variant === 'prompt' ||
    variant === 'stalled' ||
    variant === 'resubmit'
  )
    return null
  const app = variant === 'quit' || variant === 'install'
  return (
    <div className="sheet-art" aria-hidden="true">
      <img
        draggable={false}
        alt=""
        className={app ? 'sheet-app' : 'sheet-mark'}
        src={
          !app
            ? './icon-mark.png'
            : icon
              ? './icon-' + icon + '.png'
              : dark
                ? './icon-sheet.png'
                : './icon.png'
        }
      />
      {extension && (
        <>
          <svg width="26" height="21" viewBox="0 0 26 21" fill="none">
            <path
              d="M24.2 10.5H1.6l9.1-9.1m-9.1 9.1 9.1 9.1"
              stroke="currentColor"
              strokeOpacity=".28"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {extension.icon ? (
            <img draggable={false} alt="" width={62} height={62} src={extension.icon} />
          ) : (
            <Puzzle size={46} strokeWidth={1.6} />
          )}
        </>
      )}
    </div>
  )
}

export function DialogSheet({
  variant,
  title,
  action,
  alternative,
  children,
  extension,
  disabled,
  onConfirm,
  onCancel = dismiss,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const single =
    variant === 'previews' || variant === 'info' || variant === 'stalled' || variant === 'resubmit'
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  // A real modal in the document top layer keeps the underlying webviews,
  // popovers and command editor inert, and restores focus on dismissal.
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    const input = el.querySelector('input')
    if (input) {
      input.focus()
      input.select()
    } else el.querySelector('h2')?.focus({ preventScroll: true })
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={'dialog-sheet ' + variant + (dark ? ' night' : '')}
      onCancel={(e) => {
        e.preventDefault()
        onCancel()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          onCancel()
        } else if (e.key === 'Enter') {
          if (!e.repeat && e.target instanceof HTMLButtonElement) return
          e.preventDefault()
          if (!disabled && !e.repeat) onConfirm(false)
        }
      }}
    >
      <Illustration variant={variant} dark={dark} extension={extension} />
      <h2 tabIndex={-1}>{title}</h2>
      {children}
      <div className="sheet-actions">
        {variant === 'quit' && (
          <button type="button" className="sheet-suppress" onClick={() => onConfirm(true)}>
            Quit, and don’t ask again
          </button>
        )}
        {alternative && (
          <button type="button" onClick={alternative.select} disabled={alternative.disabled}>
            {alternative.label}
          </button>
        )}
        {!single && (
          <button type="button" className="sheet-cancel" onClick={onCancel} aria-keyshortcuts="Escape">
            Cancel<kbd aria-hidden="true">ESC</kbd>
          </button>
        )}
        <button
          type="button"
          className="sheet-submit"
          disabled={disabled}
          onClick={() => onConfirm(false)}
          aria-keyshortcuts="Enter"
        >
          {action}
          <ReturnKey />
        </button>
      </div>
    </dialog>
  )
}

export function BrowserSheet({ sheet }: { sheet: SheetRequest }) {
  const [armed, arm] = useState(false)
  const deciding = useRef(false)
  const field = useRef<HTMLInputElement>(null)
  const silence = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    let live = true
    let timer: number | undefined
    // Start the delay after presentation. The main process checks the same
    // deadline independently before approving a sensitive action.
    void request('sheetAnswer', { id: sheet.id, choice: 'shown' })
      .then((ok) => {
        if (!live || !ok) return
        if (delayedSheet(sheet)) timer = window.setTimeout(() => arm(true), sheetActionDelay)
        else arm(true)
      })
      .catch(notifyError)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [sheet.id, sheet.kind])
  function answer(choice: SheetChoice) {
    if (deciding.current) return
    deciding.current = true
    void request('sheetAnswer', {
      id: sheet.id,
      choice,
      value: choice === 'accept' ? field.current?.value : undefined,
      silence: silence.current?.checked,
    })
      .then((ok) => {
        if (!ok) deciding.current = false
      })
      .catch((e) => {
        deciding.current = false
        notifyError(e)
      })
  }
  if (sheet.kind === 'resubmit')
    return (
      <DialogSheet
        variant="resubmit"
        title="Confirm Form Resubmission"
        action="Cancel"
        onConfirm={() => answer('cancel')}
        onCancel={() => answer('cancel')}
        alternative={{ label: 'Continue', disabled: !armed, select: () => answer('accept') }}
      >
        <p>
          This webpage requires data that you entered earlier in order to be properly displayed. You can
          send this data again, but by doing so you will repeat any action this page previously
          performed.
        </p>
        <div className="resubmit-origin" dir="ltr">
          {sheet.origin}
        </div>
      </DialogSheet>
    )
  if (sheet.kind === 'stalled')
    return (
      <DialogSheet
        variant="stalled"
        title="Page Unresponsive"
        action="Wait"
        onConfirm={() => answer('cancel')}
        onCancel={() => answer('cancel')}
        alternative={{ label: 'Exit Page', disabled: !armed, select: () => answer('accept') }}
      >
        <p>You can wait for it to become responsive or exit the page.</p>
        <div className="stalled-page">
          {sheet.title && <bdi dir="auto">{sheet.title}</bdi>}
          <span dir="ltr">{sheet.origin}</span>
        </div>
      </DialogSheet>
    )
  if (sheet.kind === 'prompt')
    return (
      <DialogSheet
        variant="prompt"
        title={sheet.origin + ' says'}
        action="OK"
        disabled={!armed}
        onCancel={() => answer('cancel')}
        onConfirm={() => answer('accept')}
      >
        {sheet.message && (
          <p id="site-question" dir="auto">
            {sheet.message}
          </p>
        )}
        <input
          ref={field}
          type="text"
          className="field"
          aria-label="Your response"
          aria-describedby={sheet.message ? 'site-question' : undefined}
          defaultValue={sheet.initial}
          maxLength={promptLimit}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {sheet.repeat && (
          <label className="silence-prompts">
            <input ref={silence} type="checkbox" />
            Prevent this page from asking again
          </label>
        )}
      </DialogSheet>
    )
  const extension = sheet.kind === 'install' ? sheet : undefined
  return (
    <DialogSheet
      variant={sheet.kind}
      title={extension ? 'Add the “' + extension.name + '” extension to Arc?' : 'Quit Arc?'}
      action={extension ? 'Add Extension' : 'Quit'}
      disabled={!armed}
      onCancel={() => answer('cancel')}
      onConfirm={(suppress) => answer(suppress ? 'suppress' : 'accept')}
      extension={extension}
    >
      {extension &&
        (extension.access.length ? (
          <section className="sheet-access" tabIndex={0} aria-label="Requested permissions">
            <b>This extension requests access to</b>
            <ul>
              {extension.access.map((item, i) => (
                <li key={i}>
                  <bdi>{item}</bdi>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p>This extension requires no special permissions.</p>
        ))}
    </DialogSheet>
  )
}
