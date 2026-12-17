import { SymbolMark } from '../common/SymbolMark'
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import {
  ArrowRight,
  Calculator,
  Columns2,
  Command,
  Globe,
  Info,
  LockKeyhole,
  LockKeyholeOpen,
  Puzzle,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { SiteSearch } from '../../shared/types'
import { type Result } from '../../shared/ranking'
import { completeAddress, matchSite, siteColor } from '../../shared/search'
import { current, useUI } from '../store'
import { Favicon, FolderIcon } from '../common/Icons'
import { Keys } from '../common/Controls'
import { SuggestionsNotice } from './SuggestionsNotice'
import { runResult } from './run'
import { usePlacement } from './placement'
import { useResults, type Bar } from './useResults'

function ResultIcon({ result: r, size = 15 }: { result?: Result; size?: number }) {
  if (!r) return <Search size={size} strokeWidth={2.35} />
  if (r.kind === 'history' || r.kind === 'address')
    return <Favicon url={r.url} favicon={r.favicon} size={size} />
  if (r.kind === 'tab') return <Favicon {...r.page} icon={r.icon} size={size} />
  if (r.kind === 'space' || r.kind === 'move')
    return r.icon ? (
      <span>
        <SymbolMark icon={r.icon} size={size} />
      </span>
    ) : (
      <Globe size={size} />
    )
  if (r.kind === 'folder') return <FolderIcon size={size + 2} />
  if (r.kind === 'answer') return <Calculator size={size} />
  if (r.kind === 'extension')
    return r.item.icon ? (
      <img src={r.item.icon} width={size} height={size} alt="" />
    ) : (
      <Puzzle size={size} />
    )
  if (r.kind === 'command') {
    if (r.action.id.startsWith('clear')) return <Trash2 size={size} />
    if (r.action.id.toLowerCase().includes('split')) return <Columns2 size={size} />
    return <Command size={size} />
  }
  return <Search size={size} strokeWidth={2.2} />
}

export function CommandBar({ bar }: { bar: Bar }) {
  const state = useUI()
  const { page, profile, space } = current(state)
  const location = bar.mode === 'location'
  const developer = bar.placement === 'developer'
  const compact = bar.placement === 'compact'
  const moving = bar.mode === 'move'
  const split = bar.mode === 'split' || bar.mode === 'vertical'
  const [initial] = useState(() => bar.text ?? (location ? (page?.url ?? '') : ''))
  const [text, setText] = useState(initial)
  const [actions, setActions] = useState(bar.mode === 'actions')
  const [site, setSite] = useState<SiteSearch>()
  const [index, setIndex] = useState(0)
  const [notice, showNotice] = useState(false)
  const [completion, allowCompletion] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const hover = useRef(false)
  const before = useRef('')
  const previousScope = useRef('')
  const selectAll = useRef(location)
  const query = text.trim()
  const scope = site?.name ?? (actions ? 'Actions' : '')
  const { results, forget, remoteEnabled } = useResults(bar, text, actions, completion, site)
  const selected = Math.min(index, Math.max(0, results.length - 1))
  const top = results[selected]
  const siteHint = !scope && !moving ? matchSite(profile.searches, text) : undefined
  const hint = moving ? 'Move to…' : scope ? 'Search…' : 'Search or Enter URL…'
  const placement = usePlacement(split ? 'split' : bar.placement, initial)
  const suffix =
    completion && !scope && selected === 0
      ? completeAddress(
          text,
          top?.kind === 'tab'
            ? top.page.url
            : top?.kind === 'history' || top?.kind === 'address'
              ? top.url
              : undefined,
        )
      : ''
  const showInfo =
    !developer && !siteHint && !scope && !notice && !state.data.settings.suggestionsNoticeDismissed
  useLayoutEffect(() => {
    const field = input.current!
    field.focus()
    if (selectAll.current) {
      field.select()
      selectAll.current = false
    } else if (suffix) field.setSelectionRange(text.length, text.length + suffix.length)
  }, [text, suffix, scope])
  useLayoutEffect(() => {
    panel.current?.querySelector('.result.selected')?.scrollIntoView({ block: 'nearest' })
  }, [selected, notice])
  useLayoutEffect(() => {
    if (previousScope.current === scope) return
    previousScope.current = scope
    if (!state.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const dip = panel.current?.animate([{ scale: 1 }, { scale: 0.99, offset: 0.46 }, { scale: 1 }], {
      duration: 200,
      easing: 'ease-in-out',
    })
    return () => dip?.cancel()
  }, [scope, state.data.settings.animations])
  function change(next: string, complete = false) {
    setText(next)
    setIndex(0)
    hover.current = false
    allowCompletion(complete)
  }
  function enterScope(search?: SiteSearch) {
    before.current = text
    setSite(search)
    setActions(!search)
    change('')
  }
  function leaveScope(restoreInitial = false) {
    setActions(false)
    setSite(undefined)
    selectAll.current = restoreInitial && location
    change(restoreInitial ? initial : before.current)
  }
  function run(result?: Result, background = false, force = false) {
    runResult(bar, result, text, site, actions, background, force)
    if (background) {
      input.current?.focus()
      input.current?.select()
    }
  }
  function step(direction: number) {
    if (results.length) setIndex((selected + direction + results.length) % results.length)
    hover.current = false
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.ctrlKey && ['n', 'p'].includes(e.key))) {
      e.preventDefault()
      step(e.key === 'ArrowDown' || e.key === 'n' ? 1 : -1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(top, e.metaKey || e.ctrlKey, e.shiftKey)
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (siteHint && !e.shiftKey) enterScope(siteHint)
      else if (!scope && !query && !moving && !split && !e.shiftKey) enterScope()
      else step(e.shiftKey ? -1 : 1)
    } else if (e.key === 'Backspace' && !text && scope) {
      e.preventDefault()
      leaveScope()
    } else if (e.key === 'Escape' && scope) {
      e.preventDefault()
      leaveScope(true)
    } else if (e.key === 'Escape' && notice) {
      e.preventDefault()
      showNotice(false)
    } else if (e.key === 'ArrowRight' && input.current?.selectionStart === text.length && top) {
      if (suffix) {
        e.preventDefault()
        change(text + suffix)
        input.current.setSelectionRange(text.length + suffix.length, text.length + suffix.length)
      } else if ('url' in top || top.kind === 'tab') {
        e.preventDefault()
        change(top.kind === 'tab' ? top.page.url : top.kind === 'search' ? top.title : top.url)
      }
    } else if ((e.key === 'ArrowLeft' || e.key === 'Home') && suffix) {
      allowCompletion(false)
    } else if (e.key === 'Backspace' && e.shiftKey && top?.kind === 'history') {
      e.preventDefault()
      forget(top.url)
    }
  }
  const focus = space.theme.accent === '#6341cb' && state.dark ? '#464ddb' : undefined
  const color = site && siteColor(site)
  return (
    <div
      className={'command-layer ' + (bar.placement ?? 'centered')}
      style={{ '--scope-color': color, '--focus': focus } as CSSProperties}
    >
      <div className="command-position" style={placement}>
        {site && <div className="site-haze" />}
        <div
          ref={panel}
          className={'command' + (site ? ' scoped-site' : '') + (notice ? ' show-notice' : '')}
          role="dialog"
          aria-label="Command Bar"
          onMouseDown={(e) => {
            if (e.target !== input.current) e.preventDefault()
          }}
        >
          <div className="command-input">
            {!scope && (
              <div className="command-leading">
                {developer ? (
                  page?.url.startsWith('https:') ? (
                    <LockKeyhole size={15} />
                  ) : (
                    <LockKeyholeOpen size={15} />
                  )
                ) : location && (!text || text === initial) && page ? (
                  <Favicon {...page} size={16} />
                ) : (
                  <ResultIcon result={text ? top : undefined} size={16} />
                )}
              </div>
            )}
            {scope && (
              <button className="scope" aria-label={'Leave ' + scope} onClick={() => leaveScope()}>
                <span className="truncate">{scope}</span>
              </button>
            )}
            <input
              ref={input}
              autoFocus
              aria-label={developer ? 'Developer URL' : hint}
              role="combobox"
              aria-expanded={!!results.length}
              aria-autocomplete="both"
              aria-controls="suggestions"
              aria-activedescendant={results.length ? 'result-' + selected : undefined}
              placeholder={hint}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={text + suffix}
              onChange={(e) => {
                const event = e.nativeEvent as InputEvent
                const value = e.target.value
                change(
                  value,
                  !event.isComposing &&
                    event.inputType === 'insertText' &&
                    e.target.selectionStart === value.length,
                )
              }}
              onMouseUp={(e) => {
                if (
                  suffix &&
                  e.currentTarget.selectionStart === e.currentTarget.selectionEnd &&
                  e.currentTarget.selectionStart! > text.length
                )
                  change(text + suffix)
              }}
              onKeyDown={key}
            />
            {siteHint && (
              <button className="site-hint" onClick={() => enterScope(siteHint)}>
                Search {siteHint.name}
                <kbd>Tab</kbd>
              </button>
            )}
            {showInfo && (
              <button
                className="bar-info"
                aria-label="About Search Suggestions"
                onClick={() => showNotice(true)}
              >
                <Info size={16} strokeWidth={2.4} />
              </button>
            )}
          </div>
          <div
            className="results"
            role="listbox"
            id="suggestions"
            onMouseMove={() => {
              hover.current = true
            }}
          >
            {results.map((result, i) => (
              <div
                key={i}
                className={'result' + (i === selected ? ' selected' : '')}
                role="option"
                id={'result-' + i}
                aria-selected={i === selected}
                onMouseMove={() => {
                  if (hover.current && selected !== i) setIndex(i)
                }}
                onClick={(e) => run(result, e.metaKey || e.ctrlKey)}
              >
                <div className={'result-icon result-' + result.kind}>
                  <ResultIcon result={result} />
                </div>
                <div className="result-main truncate">
                  <strong>{result.title}</strong>
                  {result.subtitle && !compact && <span> — {result.subtitle}</span>}
                  {result.kind === 'move' && !moving && (
                    <span className="move-target">
                      <SymbolMark icon={result.icon} size={12} /> {result.trailing}
                    </span>
                  )}
                </div>
                {result.kind === 'command' ? (
                  <Keys action={result.action.id} />
                ) : result.kind === 'extension' && result.item.shortcut ? (
                  <Keys keys={result.item.shortcut} />
                ) : (
                  result.trailing &&
                  (result.kind !== 'move' || moving) && (
                    <span className="result-trailing">{result.trailing}</span>
                  )
                )}
                {result.kind === 'history' && (
                  <button
                    className="delete-suggestion"
                    aria-label="Forget Suggestion"
                    onClick={(e) => {
                      e.stopPropagation()
                      forget(result.url)
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
                {(i === selected || result.kind === 'tab') && (
                  <div className="result-arrow">
                    <ArrowRight size={18} strokeWidth={2.5} />
                  </div>
                )}
              </div>
            ))}
            {!results.length && !site && (
              <div className="no-result">
                {actions
                  ? 'No matching actions'
                  : moving
                    ? 'No matching Spaces or folders'
                    : 'Enter a search or a web address'}
              </div>
            )}
          </div>
          {notice && <SuggestionsNotice enabled={remoteEnabled} close={() => showNotice(false)} />}
        </div>
      </div>
    </div>
  )
}
