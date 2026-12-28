import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronDown, ChevronUp, Search } from 'lucide-react'
import { watchHistorySwipe } from '../../shared/historySwipe'
import { keyFor, shortcutText } from '../../shared/commands'
import { displayColor, toneColor } from '../../shared/gamut'
import { primaryPalette } from '../../shared/colors'
import { documentURL, webURL } from '../../shared/urls'
import { webUIEntry } from '../../shared/webUI'
import { permitsQuote } from '../../shared/quotes'
import { localFile } from '../../shared/localFile'
import type { Space } from '../../shared/types'
import { SymbolMark } from '../common/SymbolMark'
import { Lights, IconButton } from '../common/Controls'
import {
  current,
  isMac,
  present,
  promotionSpace,
  useUI,
  notifyError,
  request,
  update,
  hidePanel,
} from '../store'
import { pageFor } from '../../shared/workspace'
import { addressMenu, QuoteButton, BlockedPopups } from './Toolbar'
import { openBar, promote, guestAction } from './navigation'
import { swipeHistory, windowHistoryPhases } from './historySwipe'
import { closePanel, copyPages } from './actions'
import { openControl } from './site'

function spaceColors({ theme }: Space) {
  const tone = theme.palette ?? primaryPalette(theme.colors[0], theme.extended?.[0])
  return {
    '--space-name-day': toneColor(tone, 'shadedDark'),
    '--space-name-night': toneColor(tone, 'tintedLight'),
    '--space-fill': displayColor(theme.colors[0] ?? '#6d71ff', theme.extended?.[0]),
  } as CSSProperties
}

function ProfileIndicator() {
  const state = useUI()
  const { page, status, profile } = current(state)
  if (!page || !status?.guestId || state.data.profiles.length < 2) return null
  const pageId = page.id
  const guestId = status.guestId
  async function choose(x: number, y: number) {
    const profileId = await request('menu', {
      items: state.data.profiles.map((p) => ({ id: p.id, label: p.name, checked: p.id === profile.id })),
      point: { x, y },
    })
    if (!profileId || profileId === profile.id) return
    const result = await request('littleProfile', { pageId, guestId, profileId })
    if (!result) return
    update((s) => {
      if (s.little?.id !== pageId) return
      hidePanel(s)
      s.find = undefined
      s.options.profileId = profileId
      s.spaceId = s.options.spaceId = s.littleTarget = result.spaceId
      s.little = pageFor(result.url)
    })
  }
  return (
    <button
      className="little-profile"
      aria-label={'Change Profile, ' + profile.name}
      data-tip={'Change Profile • ' + profile.name}
      aria-haspopup="menu"
      onClick={(e) => void choose(e.clientX, e.clientY).catch(notifyError)}
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
        <circle cx="7" cy="7" r="7" fillOpacity=".13" />
        <path
          d="M4.9 4.45v1.65m4.2-1.65v1.65M4.1 8.3c.75 2.61 5.05 2.61 5.8 0"
          strokeWidth="1.25"
          strokeLinecap="round"
          stroke="currentColor"
          fill="none"
        />
      </svg>
      <span className="truncate">{profile.name}</span>
      <ChevronDown size={10} strokeWidth={2.5} />
    </button>
  )
}

function LittleAddress() {
  const s = useUI()
  const { page, status } = current(s)
  const url = page && webURL(page.url)
  const insecure = url?.protocol === 'http:' && status?.hasDocument
  const local = page && localFile(page.url)
  const internal = page && !url && webUIEntry(page.url)
  const label = url
    ? url.hostname.replace(/^www\./i, '')
    : internal
      ? new URL(internal.url).hostname
      : (local?.title ?? page?.title ?? 'Search or Enter URL…')
  const quote = page && status?.highlight && s.data.settings.sharedQuotes && permitsQuote(page.url)
  return (
    <div
      className="little-address"
      onContextMenu={(e) => {
        e.preventDefault()
        void addressMenu(page, false, true)
      }}
    >
      <button
        className="little-location"
        aria-label="Edit URL"
        onClick={() => openBar(page ? 'location' : 'new')}
      >
        {insecure ? (
          <span className="little-insecure" aria-label="Not Secure">
            <svg
              viewBox="0 0 16 16"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.45"
              strokeLinecap="round"
              aria-hidden
            >
              <rect x="2.2" y="7.4" width="11.6" height="7.3" rx="1.35" />
              <path d="M4.75 7.2V4.6a3.25 3.25 0 0 1 6.5 0" />
            </svg>
          </span>
        ) : (
          <Search aria-hidden size={14} strokeWidth={2.2} />
        )}
        <span className="truncate" dir="ltr">
          {label}
        </span>
      </button>
      {quote && <QuoteButton page={page} />}
      {url && page && <BlockedPopups page={page} />}
      {url && <ProfileIndicator />}
      {url && (
        <IconButton
          label="Extensions"
          className={'site-trigger' + (s.panel?.kind === 'site' ? ' active' : '')}
          onClick={() => openControl()}
        >
          <svg
            width="20"
            height="16"
            viewBox="0 0 20 16"
            stroke="currentColor"
            strokeWidth="1.45"
            fill="none"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M1.2 6.2V2.5q0-1.25 1.3-1.25h10q1.3 0 1.3 1.25v3.7a2.65 2.65 0 1 1 0 3.6v3.7q0 1.25-1.3 1.25h-10q-1.3 0-1.3-1.25V9.8a2.65 2.65 0 1 0 0-3.6Z" />
          </svg>
        </IconButton>
      )}
      {page && (internal || documentURL(page.url)) && (
        <IconButton label="Copy URL" action="copy" onClick={() => void copyPages([page])}>
          <svg
            viewBox="0 0 16 16"
            width="16"
            height="16"
            strokeWidth="1.85"
            stroke="currentColor"
            fill="none"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="m6.2 4.1 2-2a4 4 0 0 1 5.7 5.7l-2 2a4 4 0 0 1-5.7 0M9.8 11.9l-2 2a4 4 0 0 1-5.7-5.7l2-2a4 4 0 0 1 5.7 0" />
          </svg>
        </IconButton>
      )}
    </div>
  )
}

export function LittleToolbar() {
  const state = useUI()
  const space = promotionSpace(state)
  const bar = useRef<HTMLDivElement>(null)
  const id = state.little?.id
  const back = id && (state.awake[id]?.back || !!state.webUIHistory[id]?.index)
  useEffect(() => {
    if (!bar.current || !id) return
    return watchHistorySwipe(
      bar.current,
      () => true,
      (distance, released) => swipeHistory(id, distance, released),
      windowHistoryPhases,
    )
  }, [id])
  const shortcut = shortcutText(keyFor('moveHere', state.data.settings.shortcuts, isMac()), isMac())
  return (
    <div className="little-toolbar" ref={bar}>
      <Lights custom />
      {back && (
        <IconButton
          className="little-back"
          label="Back"
          action="back"
          data-tip="Go Back"
          onClick={() => void guestAction('pageBack', state.little)}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden fill="none">
            <path
              d="M8.25 2 3.75 6l4.5 4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </IconButton>
      )}
      <LittleAddress />
      <div className="open-in" style={spaceColors(space)}>
        <button onClick={() => promote()} disabled={!id} data-shortcut={shortcut || undefined}>
          Open in <strong className="truncate">{space.name}</strong>
        </button>
        {state.data.spaces.length > 1 && (
          <button
            aria-label="Choose Space"
            data-tip="More Spaces"
            disabled={!id}
            aria-expanded={state.panel?.kind === 'openIn'}
            onClick={() => present({ kind: 'openIn' })}
          >
            <ChevronDown size={15} strokeWidth={2.6} />
          </button>
        )}
      </div>
    </div>
  )
}

export function OpenIn() {
  const state = useUI()
  const chosen = promotionSpace(state)
  const [query, search] = useState('')
  const [index, select] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const rows = [chosen, ...state.data.spaces.filter((v) => v.id !== chosen.id)].filter((v) =>
    v.name.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()),
  )
  const picked = Math.min(index, rows.length - 1)
  useLayoutEffect(() => {
    field.current?.focus()
  }, [])
  function step(delta: number) {
    if (!rows.length) return
    const next = Math.min(rows.length - 1, Math.max(0, picked + delta))
    select(next)
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <div
      className="dismiss-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePanel()
      }}
    >
      <div className="open-in-menu" role="dialog" aria-label="Open in Space">
        <div className="space-search">
          <Search size={15} strokeWidth={2.4} />
          <input
            ref={field}
            placeholder="Search Spaces..."
            aria-label="Search Spaces"
            value={query}
            spellCheck={false}
            aria-activedescendant={picked < 0 ? undefined : 'open-in-' + picked}
            onChange={(e) => {
              search(e.currentTarget.value)
              select(0)
              if (list.current) list.current.scrollTop = 0
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                step(e.key === 'ArrowDown' ? 1 : -1)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (rows[picked]) promote(rows[picked].id)
              }
            }}
          />
          <button aria-label="Close Space Menu" onClick={closePanel}>
            <ChevronUp size={15} strokeWidth={2.6} />
          </button>
        </div>
        <div ref={list} className="space-matches">
          {rows.map((space, i) => (
            <button
              key={space.id}
              id={'open-in-' + i}
              className={i === picked ? 'highlight' : ''}
              aria-current={space.id === chosen.id}
              onPointerMove={() => select(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => promote(space.id)}
            >
              <span className="little-space-tile" style={spaceColors(space)}>
                {space.icon ? <SymbolMark icon={space.icon} size={15} /> : '•'}
              </span>
              <span className="truncate">{space.name}</span>
            </button>
          ))}
          {!rows.length && (
            <div className="empty-matches" role="status">
              No results
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
