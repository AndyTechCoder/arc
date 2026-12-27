import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { keyFor, shortcutText } from '../../shared/commands'
import { webURL } from '../../shared/urls'
import { execute } from '../browser/actions'
import {
  AddSpaceIcon,
  BoostBrushIcon,
  CreateTabIcon,
  CreateFolderIcon,
  CreateSplitIcon,
  EaselIcon,
} from '../common/Icons'
import { current, dismiss, get, isMac, useUI } from '../store'

const rows = [
  ['newSpace', 'New Space', <AddSpaceIcon size={24} />],
  ['newFolder', 'New Folder', <CreateFolderIcon size={24} />],
  null,
  ['newEasel', 'New Easel', <EaselIcon size={24} viewBox="-0.6 -0.6 21.2 21.2" strokeWidth="1.56" />],
  ['boost', 'New Boost', <BoostBrushIcon size={24} sparkle />],
  null,
  ['split', 'New Split', <CreateSplitIcon size={24} />],
  ['newTab', 'New Tab', <CreateTabIcon size={24} />],
] as const

function label(id: string, shortcuts: Record<string, string>) {
  if (!(id in shortcuts) && !['newEasel', 'split', 'newTab'].includes(id)) return ''
  const combo = keyFor(id, shortcuts)
  if (!isMac() && id === 'split' && combo === 'Ctrl+Shift+=') return 'Ctrl++'
  return shortcutText(combo, isMac())
}

export function CreationMenu() {
  const state = useUI()
  const { tab, page } = current(state)
  const [picked, setPicked] = useState(rows.length - 1)
  const [closing, close] = useState(false)
  const timer = useRef(0)
  const container = useRef<HTMLDivElement>(null)
  const anchor = state.anchor
  const [position, setPosition] = useState(anchor)
  useLayoutEffect(() => {
    container.current?.focus({ preventScroll: true })
    const resize = () => {
      const target = document.querySelector('.sidebar .plus-btn')
      if (target) setPosition(target.getBoundingClientRect())
    }
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      clearTimeout(timer.current)
    }
  }, [])
  useEffect(() => {
    if (!state.focused) dismiss()
  }, [state.focused])
  const center = (position?.x ?? 188) + (position?.width ?? 32) / 2
  // At the left window inset the pointer has room for a short straight
  // triangle. Near the rounded right corner the larger tail bends inward.
  const left = Math.max(6, center - 197.5)
  const short = center - left <= 194
  const tip = Math.min(194, center - left)
  const bottom = (position ? innerHeight - position.y : 41) + 10 + (short ? 6 : 12)
  const systemDark =
    state.data.settings.appearance === 'auto' ? state.dark : state.data.settings.appearance === 'dark'
  function disabled(id: string) {
    if (id === 'boost') return !webURL(page?.url ?? '')
    if (id === 'split') return !tab || tab.pages.length >= 4
    return false
  }
  function finish(id?: string) {
    if (closing || (id && disabled(id))) return
    const commit = () => {
      if (get().panel?.kind !== 'plus') return
      dismiss()
      if (id) execute(id)
      else document.querySelector<HTMLElement>('.sidebar .plus-btn')?.focus({ preventScroll: true })
    }
    if (!state.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      commit()
      return
    }
    close(true)
    timer.current = window.setTimeout(commit, 70)
  }
  function key(e: KeyboardEvent) {
    if (e.metaKey || e.altKey || e.ctrlKey) return
    if (!['ArrowUp', 'ArrowDown', 'Enter', 'Escape', ' ', 'Tab', 'End', 'Home'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') return finish()
    if (e.key === 'Enter' || e.key === ' ') return finish(rows[picked]?.[0])
    if (e.key === 'Home') return setPicked(0)
    if (e.key === 'End') return setPicked(rows.length - 1)
    const offset = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1
    for (let i = 1; i <= rows.length; i++) {
      const index = (picked + i * offset + rows.length) % rows.length
      const item = rows[index]
      if (item && !disabled(item[0])) return setPicked(index)
    }
  }
  return (
    <div
      className="dismiss-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) finish()
      }}
    >
      <div
        ref={container}
        className={'plus-menu' + (systemDark ? ' menu-dark' : '') + (closing ? ' closing' : '')}
        role="menu"
        tabIndex={-1}
        aria-label="Create"
        aria-activedescendant={'create-' + rows[picked]?.[0]}
        onKeyDown={key}
        style={{ left, bottom, '--tip-x': tip + 'px' } as CSSProperties}
      >
        {short ? (
          <svg width="12" height="6" className="plus-tail short" viewBox="0 0 12 6" aria-hidden>
            <path fill="currentColor" d="M0 0 6 6 12 0Z" />
          </svg>
        ) : (
          <svg width="26" height="12" className="plus-tail" viewBox="0 0 26 12" aria-hidden>
            <path fill="currentColor" d="M0-1C6-1 10.1 11.75 13 11.75S20-1 26-1Z" />
          </svg>
        )}
        {rows.map((row, i) => {
          if (!row) return <hr key={i} />
          const [id, name, icon] = row
          const shortcut = label(id, state.data.settings.shortcuts)
          return (
            <button
              className={'creation-row' + (picked === i ? ' chosen' : '')}
              role="menuitem"
              tabIndex={-1}
              id={'create-' + id}
              key={id}
              disabled={disabled(id)}
              aria-label={name}
              onPointerEnter={() => setPicked(i)}
              onPointerMove={() => {
                if (picked !== i) setPicked(i)
              }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => finish(id)}
            >
              {icon}
              {name}
              {shortcut && <kbd>{shortcut}</kbd>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
