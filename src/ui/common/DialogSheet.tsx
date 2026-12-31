import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Puzzle } from 'lucide-react'
import { appIconFile } from '../../shared/appIcons'
import {
  limitedSitesNotice,
  nativeMessagingNotice,
  permissionLabel,
} from '../../shared/extensionCompatibility'
import {
  delayedSheet,
  sheetActionDelay,
  promptLimit,
  type SheetRequest,
  type SheetChoice,
} from '../../shared/bridge'
import { current, dismiss, get, notifyError, request, update, useUI } from '../store'
import { ArchiveMark } from './ArchiveMark'
import './dialogSheet.css'

type Install = Extract<SheetRequest, { kind: 'install' }>
type ExtensionReview = Extract<SheetRequest, { kind: 'extensionReview' }>
interface Props {
  variant:
    | 'quit'
    | 'profileMove'
    | 'install'
    | 'delete'
    | 'archive'
    | 'rename'
    | 'export'
    | 'previews'
    | 'performance'
    | 'info'
    | 'prompt'
    | 'stalled'
    | 'resubmit'
  title: string
  heading?: ReactNode
  children?: ReactNode
  disabled?: boolean
  acknowledgeOnly?: boolean
  showQuitPreference?: boolean
  onCancel?: () => void
  onConfirm: (suppress: boolean) => void
  action: string
  alternative?: { label: string; select: () => void; disabled?: boolean }
  extension?: Install | ExtensionReview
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
  if (variant === 'archive')
    return (
      <div className="sheet-art" aria-hidden="true">
        <ArchiveMark />
      </div>
    )
  if (variant === 'profileMove')
    return (
      <svg className="move-profile-mark" aria-hidden="true" width="62" height="62" viewBox="0 0 62 62">
        <circle
          cx="31"
          cy="31"
          r="30"
          fill="none"
          stroke="var(--sheet-subtle)"
          strokeOpacity=".24"
          strokeWidth="1.25"
          strokeDasharray="3 3.08"
        />
        <circle
          cx="31"
          cy="31"
          r="25"
          fill="var(--sheet-secondary)"
          stroke="var(--sheet-edge)"
          strokeWidth="3.25"
        />
        <path
          d="M24 18.5V28M38 18.5V28M20.5 40Q31 45.7 41.5 40"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="5.6"
        />
        <circle cx="53" cy="53" r="9.5" fill="currentColor" stroke="var(--move-hole)" strokeWidth="2" />
        <path
          d="M49 53h8m-5.3-2.7L49 53l2.7 2.7m2.6-5.4L57 53l-2.7 2.7"
          fill="none"
          stroke="var(--sheet-secondary)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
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
        src={app ? './' + appIconFile(icon, dark) : './icon-mark.png'}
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
  heading,
  action,
  alternative,
  children,
  extension,
  disabled,
  acknowledgeOnly,
  showQuitPreference,
  onConfirm,
  onCancel = dismiss,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const skip = useRef<HTMLInputElement>(null)
  const accept = () => onConfirm(skip.current?.checked === true)
  const reviewing = extension?.kind === 'extensionReview'
  const enabling = reviewing && extension.action === 'enable'
  const explicit = enabling || (reviewing && extension.action === 'request')
  const cancel = () => {
    const el = ref.current
    if (!el || variant !== 'quit') return onCancel()
    if (el.classList.contains('closing')) return
    // Keep the dialog in the top layer until both the backdrop and the
    // card have left. Changing direction mid-flight reverses the transition.
    el.classList.add('closing')
    const slide = el
      .getAnimations()
      .find((motion) => motion instanceof CSSTransition && motion.transitionProperty === 'transform')
    if (!slide) return onCancel()
    const finish = () => {
      if (ref.current === el && el.open) onCancel()
    }
    void slide.finished.then(finish, finish)
  }
  const single =
    acknowledgeOnly ||
    variant === 'previews' ||
    variant === 'info' ||
    variant === 'stalled' ||
    variant === 'resubmit'
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  // A real modal in the document top layer keeps the underlying webviews,
  // popovers and command editor inert, and restores focus on dismissal.
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    // An empty Space keeps its sidebar under the scrim. Over an open
    // document, fold the transient sidebar even if the pointer is still on it.
    if (get().edge && current().page)
      update((s) => {
        s.edge = false
      })
    const input = el.querySelector<HTMLInputElement>('input:not([type="checkbox"])')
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
      className={
        'dialog-sheet ' +
        variant +
        (variant === 'archive' ? ' delete' : '') +
        (reviewing ? ' extension-review' : '') +
        (dark ? ' night' : '')
      }
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.currentTarget.classList.contains('closing')) {
          e.preventDefault()
          return
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          cancel()
        } else if (e.key === 'Enter') {
          if (!e.repeat && e.target instanceof HTMLButtonElement) return
          e.preventDefault()
          // New access for an existing extension requires choosing a button.
          if (!disabled && !e.repeat && !explicit) accept()
        }
      }}
    >
      <Illustration variant={variant} dark={dark} extension={extension} />
      <h2 tabIndex={-1}>{heading ?? title}</h2>
      {children}
      <div className="sheet-actions">
        {variant === 'profileMove' && (
          <label className="move-profile-always">
            <input ref={skip} type="checkbox" />
            <svg width="16" height="16" aria-hidden="true" viewBox="0 0 16 16">
              <path
                d="M3.3 8.7l3.2 3.4 6.1-8.3"
                stroke="white"
                fill="none"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Don’t ask again
          </label>
        )}
        {showQuitPreference && (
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
          <button type="button" className="sheet-cancel" onClick={cancel} aria-keyshortcuts="Escape">
            {enabling ? 'Keep Off' : 'Cancel'}
            <kbd aria-hidden="true">ESC</kbd>
          </button>
        )}
        <button
          type="button"
          className="sheet-submit"
          disabled={disabled}
          onClick={accept}
          aria-keyshortcuts={explicit ? undefined : 'Enter'}
        >
          {action}
          {!explicit && <ReturnKey />}
        </button>
      </div>
    </dialog>
  )
}

function GrantList({
  access,
  changes = false,
  optional = false,
}: {
  access: string[]
  changes?: boolean
  optional?: boolean
}) {
  return access.length ? (
    <>
      <b>{changes ? 'New access requested by this update' : 'This extension requests access to'}</b>
      <ul>
        {access.map((item, i) => (
          <li key={i}>
            <bdi>{permissionLabel(item, optional)}</bdi>
          </li>
        ))}
      </ul>
    </>
  ) : (
    <>This extension requires no special permissions.</>
  )
}

function ReviewDetails({ review }: { review: ExtensionReview }) {
  return (
    <>
      <p className="sheet-profile">
        Profile · <bdi>{review.profile}</bdi>
        {review.directory && (
          <>
            {' '}
            · <bdi>{review.directory}</bdi>
          </>
        )}
      </p>
      {review.limitedSites && (
        <p className="sheet-site-warning">
          {review.action === 'enable'
            ? limitedSitesNotice
            : 'Arc limited which sites this extension could access. It will stay off until you review those limits in Manage Extensions.'}
        </p>
      )}
      <section className="sheet-access" tabIndex={0} aria-label="Requested permissions">
        <div className="sheet-source">
          {review.temporary ? 'Unpacked extension' : 'Chrome Web Store'} ·{' '}
          {review.previousVersion && (
            <>
              <bdi>{review.previousVersion}</bdi> →{' '}
            </>
          )}
          <bdi>{review.version}</bdi>
          <br />
          <bdi>{review.extensionId}</bdi>
        </div>
        {review.nextName && (
          <div>
            New name · <bdi>{review.nextName}</bdi>
          </div>
        )}
        {review.disabled && (
          <div>
            This extension was off in Arc. It will stay off until you enable it in Manage Extensions.
          </div>
        )}
        {review.nativeMessaging && <div>{nativeMessagingNotice}</div>}
        {review.search && (
          <div>
            This extension offers a search engine. Installing it keeps your current search engine.
          </div>
        )}
        {!!review.bindings?.length && <div>Saved Mac shortcuts · {review.bindings.join(', ')}</div>}
        {!!review.globalKeyHints?.length && (
          <div>
            Global in Arc · {review.globalKeyHints.join(', ')}
            <br />
            Review these keys in Keyboard shortcuts after installing. They won’t be enabled in other
            apps.
          </div>
        )}
        {!!review.clearedShortcuts && (
          <div>
            {review.clearedShortcuts === 1
              ? '1 shortcut will stay unassigned.'
              : review.clearedShortcuts + ' shortcuts will stay unassigned.'}
          </div>
        )}
        {review.action === 'request' && (
          <div>
            {review.temporary
              ? 'This unpacked extension loses access when it reloads or Arc quits.'
              : 'You can remove this access in Manage Extensions.'}
          </div>
        )}
        <GrantList
          access={review.access}
          changes={review.action === 'update'}
          optional={review.action === 'request'}
        />
        {review.action === 'request' && review.access.includes('history') && (
          <div>You’ll be asked before any changes to browsing history.</div>
        )}
        {review.action === 'request' &&
          review.access.some((s) => s === 'bookmarks' || s === 'readingList') && (
            <div>Changes require separate approval in Manage Extensions.</div>
          )}
      </section>
    </>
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
  if (sheet.kind === 'profileMove') {
    const many = sheet.count > 1
    const lead = many ? 'Move tabs to ' : 'Move tab to '
    const destination = sheet.name || (sheet.destination === 'profile' ? 'this Profile' : 'this Space')
    return (
      <DialogSheet
        variant="profileMove"
        title={lead + destination + '?'}
        heading={
          <>
            {lead}
            <strong>
              <bdi>{destination}</bdi>
            </strong>
            ?
          </>
        }
        action={many ? 'Move them' : 'Move it'}
        onCancel={() => answer('cancel')}
        disabled={!armed}
        onConfirm={(skip) => answer(skip ? 'suppress' : 'accept')}
      >
        <p>
          {sheet.destination === 'profile' ? (
            <>Each Profile has different browser data</>
          ) : (
            <>
              <strong>
                <bdi>{destination}</bdi>
              </strong>{' '}
              is using a different Profile
            </>
          )}
          , so you might get logged out or lose your progress in {many ? 'these tabs' : 'this tab'}.
          <br />
          <br />
          This can't be undone!
        </p>
      </DialogSheet>
    )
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
        acknowledgeOnly={sheet.mode === 'alert'}
        disabled={!armed}
        onCancel={() => answer('cancel')}
        onConfirm={() => answer('accept')}
      >
        {sheet.message && (
          <p id="site-question" dir="auto">
            {sheet.message}
          </p>
        )}
        {sheet.mode === 'prompt' && (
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
        )}
        {sheet.repeat && (
          <label className="silence-prompts">
            <input ref={silence} type="checkbox" />
            Prevent this page from asking again
          </label>
        )}
      </DialogSheet>
    )
  if (sheet.kind === 'extensionReview') {
    const enable = sheet.action === 'enable'
    const changes = sheet.action === 'update' || sheet.action === 'request'
    const lead = changes ? 'Allow additional access for “' : enable ? 'Turn on “' : 'Add the “'
    const end = changes ? '”?' : enable ? '” without Arc’s site limits?' : '” extension to Arc?'
    const label = {
      request: 'Allow',
      update: 'Update Extension',
      enable: 'Turn On',
      keepOff: 'Add and Keep Off',
      install: 'Add Extension',
    }[sheet.action]
    return (
      <DialogSheet
        variant="install"
        title={lead + sheet.name + end}
        heading={
          <>
            {lead}
            <bdi>{sheet.name}</bdi>
            {end}
          </>
        }
        action={label}
        disabled={!armed}
        onCancel={() => answer('cancel')}
        onConfirm={() => answer('accept')}
        extension={sheet}
      >
        <ReviewDetails review={sheet} />
      </DialogSheet>
    )
  }
  const extension = sheet.kind === 'install' ? sheet : undefined
  const relaunch = sheet.kind === 'quit' && sheet.relaunch
  return (
    <DialogSheet
      variant={sheet.kind}
      showQuitPreference={sheet.kind === 'quit' && !relaunch}
      title={
        extension
          ? 'Add the “' + extension.name + '” extension to Arc?'
          : relaunch
            ? 'Relaunch Arc?'
            : 'Quit Arc?'
      }
      action={
        extension
          ? extension.limitedSites
            ? 'Add and Turn On'
            : 'Add Extension'
          : relaunch
            ? 'Relaunch'
            : 'Quit'
      }
      disabled={!armed}
      onCancel={() => answer('cancel')}
      onConfirm={(suppress) => answer(suppress ? 'suppress' : 'accept')}
      extension={extension}
    >
      {extension?.limitedSites && (
        <p className="sheet-site-warning">
          Adding this extension gives it the requested access without Arc’s site limits.
        </p>
      )}
      {extension?.nativeMessaging && <p>{nativeMessagingNotice}</p>}
      {extension &&
        (extension.access.length ? (
          <section className="sheet-access" tabIndex={0} aria-label="Requested permissions">
            <GrantList access={extension.access} />
          </section>
        ) : (
          !extension.nativeMessaging &&
          !extension.limitedSites && <p>This extension requires no special permissions.</p>
        ))}
    </DialogSheet>
  )
}
