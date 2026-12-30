import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Popover } from '../common/Controls'
import { SystemSymbol } from '../common/SystemSymbol'
import { current, dismiss, useUI, type Anchor } from '../store'
import { execute } from './actions'
import { useActionIcons } from './ExtensionIcon'
import { extensionMenu } from './extensionMenu'
import { orderedExtensions, pinExtension, runExtension } from './site'
import { useExtensions } from './Utility'
import './developerExtensions.css'

const width = 250
const inset = 6

// Pinning changes the position of the puzzle piece while the menu stays
// open. The flexible address field also resizes as a split divider moves.
function menuPosition(rect?: Anchor) {
  const x = rect ? rect.x + rect.width / 2 : innerWidth - 57
  const below = rect ? rect.y + rect.height + 16 : 60
  const above = (rect?.y ?? 16) - 16
  const left = Math.min(Math.max(inset, x - width / 2), innerWidth - width - inset)
  return { x: left, tip: x - left, below, above, bottom: innerHeight - 10 }
}

function menuKey(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey) return
  const root = event.currentTarget
  const key = event.key
  if (key === 'Escape') {
    event.preventDefault()
    dismiss()
    document.querySelector<HTMLElement>('.page-frame.active .dev-toolbar .ext-menu')?.focus()
    return
  }
  const tab = key === 'Tab'
  const pin = key === 'ArrowRight' || key === 'ArrowLeft'
  if (!tab && !pin && !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return
  event.preventDefault()
  const active = document.activeElement
  const row = active?.closest('.developer-extension')
  if (pin) {
    row
      ?.querySelector<HTMLElement>(key === 'ArrowRight' ? '.developer-pin' : '.developer-action')
      ?.focus()
    return
  }
  const buttons = [
    ...root.querySelectorAll<HTMLButtonElement>(tab ? 'button' : 'button:not(.developer-pin)'),
  ]
  if (!buttons.length) return
  const selected = tab ? active : (row?.querySelector('.developer-action') ?? active)
  const index = buttons.findIndex((b) => b === selected)
  const back = key === 'ArrowUp' || (tab && event.shiftKey)
  const next =
    key === 'Home'
      ? 0
      : key === 'End'
        ? buttons.length - 1
        : index < 0
          ? back
            ? buttons.length - 1
            : 0
          : (index + (back ? -1 : 1) + buttons.length) % buttons.length
  buttons[next].focus()
}

export function DeveloperExtensions() {
  const state = useUI()
  const { profile, status, page } = current(state)
  const tabId = status?.guestId
  const incognito = state.options.mode === 'incognito'
  const { items } = useExtensions(profile.id, !incognito)
  const icon = useActionIcons(profile.id, !!items.length, tabId)
  const menu = useRef<HTMLDivElement>(null)
  const [position, move] = useState(() => menuPosition(state.anchor))
  useLayoutEffect(() => {
    const trigger = document.querySelector<HTMLElement>('.page-frame.active .dev-toolbar .ext-menu')
    const toolbar = trigger?.closest('.dev-toolbar')
    if (!trigger || !toolbar) return dismiss()
    const measure = () => {
      if (!trigger.getClientRects().length) return dismiss()
      move(menuPosition(trigger.getBoundingClientRect()))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(toolbar)
    observer.observe(trigger)
    const field = toolbar.querySelector('.dev-field')
    if (field) observer.observe(field)
    window.addEventListener('resize', measure)
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [page?.id])

  const height = incognito ? 56 : 96 + (items.length ? items.length * 40 + 17 : 0)
  // A lower split may have more space above its toolbar. Keep the two
  // footer actions in place and let only the list of extensions scroll.
  const { x, tip, above, below, bottom } = position
  const up = height > bottom - below && above - 8 > bottom - below
  const room = up ? above - 8 : bottom - below
  const visibleHeight = Math.min(height, Math.max(153, room))
  const y = up ? above - visibleHeight : below
  return (
    <Popover
      className="developer-extensions"
      width={width}
      height={visibleHeight}
      point={{ x, y }}
      inset={inset}
      focusOnOpen={menu}
    >
      <div
        ref={menu}
        role="dialog"
        aria-label="Extensions"
        aria-modal="true"
        tabIndex={-1}
        onKeyDown={menuKey}
        className={'developer-extension-list' + (up ? ' above' : '')}
        style={{
          maxHeight: visibleHeight,
          transformOrigin: tip + 'px ' + (up ? visibleHeight + 6 : -6) + 'px',
        }}
      >
        {room >= visibleHeight && (
          <i className="developer-extension-tip" aria-hidden style={{ left: tip }} />
        )}
        {incognito ? (
          <p>Extensions are off in Incognito.</p>
        ) : (
          <>
            {!!items.length && (
              <>
                <div className="developer-extension-scroll">
                  {orderedExtensions(profile, items).map((item) => {
                    const pinned = !!profile.pinnedExtensions?.includes(item.id)
                    return (
                      <div
                        className="developer-extension"
                        key={item.id}
                        onContextMenu={(e) => extensionMenu(e, profile.id, item, tabId)}
                      >
                        <button
                          className="developer-action"
                          aria-disabled={icon.disabled(item)}
                          data-tip={icon.hint(item) ?? item.name}
                          onClick={(e) =>
                            !icon.disabled(item) &&
                            runExtension(profile.id, item, e.currentTarget, tabId)
                          }
                        >
                          {icon(item, 24)}
                          <span className="truncate">{item.name}</span>
                        </button>
                        <button
                          className="developer-pin"
                          data-tip={pinned ? 'Unpin' : 'Pin'}
                          aria-pressed={pinned}
                          aria-label={(pinned ? 'Unpin ' : 'Pin ') + item.name}
                          onClick={() => pinExtension(profile.id, item.id)}
                        >
                          <SystemSymbol name={pinned ? 'extensionPin' : 'commandPin'}>
                            <svg
                              width="10"
                              height="15"
                              viewBox="0 0 10 15"
                              fill={pinned ? 'currentColor' : 'none'}
                              stroke="currentColor"
                            >
                              <path
                                d="M1 1Q1 .5 2 .5H8Q9 .5 9 1V2L7.5 3V6L9.5 8V9.5H.5V8L2.5 6V3L1 2ZM5 9.5v5"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </SystemSymbol>
                        </button>
                      </div>
                    )
                  })}
                </div>
                <div className="developer-extension-rule" aria-hidden />
              </>
            )}
            <button className="developer-extension-link" onClick={() => execute('addExtension')}>
              Add Extension…
            </button>
            <button className="developer-extension-link" onClick={() => execute('extensions')}>
              Manage Extensions…
            </button>
          </>
        )}
      </div>
    </Popover>
  )
}
