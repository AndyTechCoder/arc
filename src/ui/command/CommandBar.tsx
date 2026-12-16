import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, ArrowUpRight, Columns2, Command, Globe, Info, Search, X } from 'lucide-react'
import type { HistoryEntry, SiteSearch } from '../../shared/types'
import { matches, type Result } from '../../shared/ranking'
import { asAddress, navigateTo } from '../../shared/urls'
import { current, present, request, useUI, type Panel } from '../store'
import { Favicon, FolderIcon } from '../common/Icons'
import { IconButton, Keys } from '../common/Controls'
import { closePanel, execute } from '../browser/actions'
import { focusSpace, focusTab, joinTabs, moveTo, openURL, promote } from '../browser/navigation'

function ResultIcon({ result: r, size = 15 }: { result?: Result; size?: number }) {
  if (!r) return <Search size={size} strokeWidth={2.35} />
  if (r.kind === 'history' || r.kind === 'address')
    return <Favicon url={r.url} favicon={r.favicon} size={size} />
  if (r.kind === 'tab') return <Favicon {...r.page} icon={r.icon} size={size} />
  if (r.kind === 'space' || r.kind === 'move')
    return r.icon ? <span>{r.icon}</span> : <Globe size={size} />
  if (r.kind === 'folder') return <FolderIcon size={size + 2} />
  if (r.kind === 'command') return <Command size={size} />
  return <Search size={size} strokeWidth={2.2} />
}

export function CommandBar({ bar }: { bar: Extract<Panel, { kind: 'bar' }> }) {
  const state = useUI()
  const { page, profile, space, tab } = current(state)
  const location = bar.mode === 'location'
  const moving = bar.mode === 'move'
  const split = bar.mode === 'split' || bar.mode === 'vertical'
  const initial = bar.text ?? (location ? (page?.url ?? '') : '')
  const [text, setText] = useState(initial)
  const [actions, setActions] = useState(bar.mode === 'actions')
  const [site, setSite] = useState<SiteSearch>()
  const [index, setIndex] = useState(0)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [help, setHelp] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const hover = useRef(false)
  const siteHint = profile.searches.find(
    (s) => s.keyword.toLowerCase() === text.toLowerCase() || s.name.toLowerCase() === text.toLowerCase(),
  )
  const query = text.trim()
  useEffect(() => {
    const el = input.current!
    el.focus()
    if (location) el.select()
    else el.setSelectionRange(text.length, text.length)
  }, [])
  useEffect(() => {
    let canceled = false
    setSuggestions([])
    if (actions || site || moving) return
    void request('history', { profileId: profile.id, query, limit: 15, ranked: !!query }).then(
      (list) => {
        if (!canceled) setHistory(list)
      },
    )
    const timer = setTimeout(() => {
      if (
        query.length >= 2 &&
        !asAddress(query) &&
        (current(state).profile.suggest ?? state.data.settings.suggest)
      )
        void request('suggestion', { profileId: profile.id, query }).then((items) => {
          if (!canceled) setSuggestions(items)
        })
    }, 175)
    return () => {
      canceled = true
      clearTimeout(timer)
    }
  }, [query, actions, site, profile.id, moving])
  const results = useMemo(
    () =>
      matches({
        data: state.data,
        space,
        input: text,
        mode: bar.mode,
        history,
        recent: state.mru,
        suggestions,
        site,
        actionsOnly: actions,
        currentId: tab?.id,
      }),
    [state.data, space, text, bar.mode, history, state.mru, suggestions, site, actions, tab?.id],
  )
  const selected = Math.min(index, Math.max(0, results.length - 1))
  const top = results[selected]
  const changingSite = !!(siteHint && !actions && !site)
  const hint = moving
    ? 'Move to…'
    : split
      ? 'Search or Enter URL to Split…'
      : actions
        ? 'Search Arc Actions…'
        : site
          ? 'Search ' + site.name + '…'
          : 'Search or Enter URL…'
  function change(next: string) {
    setText(next)
    setIndex(0)
    hover.current = false
    setHelp(false)
  }
  function run(result: Result | undefined, background = false, force = false) {
    if (force || !result) {
      if (!actions && !moving) {
        const url = navigateTo(text, profile, site)
        if (url)
          openURL(url, {
            replace: location,
            background,
            destination: bar.destination,
            axis: split ? (bar.mode === 'vertical' ? 'vertical' : 'horizontal') : undefined,
          })
      }
      return
    }
    switch (result.kind) {
      case 'command':
        present()
        execute(result.action.id)
        break
      case 'space':
        focusSpace(result.id)
        break
      case 'move':
      case 'folder': {
        const spaceId = result.kind === 'move' ? result.id : space.id
        if (state.little || state.peek) promote(spaceId)
        else if (tab)
          moveTo([tab.id], {
            spaceId,
            zone: result.kind === 'move' && !page?.home ? 'today' : 'pinned',
            folderId: result.kind === 'folder' ? result.id : undefined,
          })
        break
      }
      case 'tab':
        if (split && tab)
          joinTabs(tab.id, result.id, bar.mode === 'vertical' ? 'vertical' : 'horizontal')
        else if (bar.destination)
          openURL(result.page.url, { destination: bar.destination, title: result.title, background })
        else if (state.little) openURL(result.page.url, { title: result.title })
        else focusTab(result.id, undefined, result.spaceId)
        break
      case 'address':
      case 'history':
      case 'search':
        openURL(result.url, {
          replace: location && !background,
          background,
          title: result.kind === 'history' ? result.title : '',
          destination: bar.destination,
          axis: split ? (bar.mode === 'vertical' ? 'vertical' : 'horizontal') : undefined,
        })
    }
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.ctrlKey && ['n', 'p'].includes(e.key))) {
      e.preventDefault()
      if (results.length)
        setIndex(
          (selected + (e.key === 'ArrowDown' || e.key === 'n' ? 1 : -1) + results.length) %
            results.length,
        )
      hover.current = false
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(top, e.metaKey || e.ctrlKey, e.shiftKey)
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (changingSite) {
        setSite(siteHint)
        change('')
      } else if (!site && !query && !moving && !split) {
        setActions(!actions)
        change('')
      } else if (results.length)
        setIndex((selected + (e.shiftKey ? -1 : 1) + results.length) % results.length)
    } else if (e.key === 'Backspace' && !text && (actions || site)) {
      setActions(false)
      setSite(undefined)
      e.preventDefault()
    } else if (
      e.key === 'ArrowRight' &&
      input.current?.selectionStart === text.length &&
      top &&
      ('url' in top || top.kind === 'tab')
    ) {
      change(top.kind === 'tab' ? top.page.url : top.kind === 'search' ? top.title : top.url)
    }
  }
  return (
    <div
      className="command-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePanel()
      }}
    >
      <div
        className="command"
        role="dialog"
        aria-label="Command Bar"
        onMouseDown={(e) => {
          if (e.target !== input.current) e.preventDefault()
        }}
      >
        <div className="command-input">
          <div className="command-leading">
            {split ? (
              <Columns2 size={17} />
            ) : actions ? (
              <Command size={16} />
            ) : (
              <ResultIcon result={text ? top : undefined} size={16} />
            )}
          </div>
          {(site || actions) && (
            <button
              className="scope"
              onClick={() => {
                setSite(undefined)
                setActions(false)
                change('')
              }}
            >
              {site?.name ?? 'Actions'}
              <X size={11} />
            </button>
          )}
          <input
            ref={input}
            autoFocus
            aria-label={hint}
            role="combobox"
            aria-expanded={!!results.length}
            aria-autocomplete="list"
            aria-controls="suggestions"
            aria-activedescendant={'result-' + selected}
            placeholder={hint}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={text}
            onChange={(e) => change(e.target.value)}
            onKeyDown={key}
          />
          {changingSite && (
            <button
              className="site-hint"
              onClick={() => {
                setSite(siteHint)
                change('')
              }}
            >
              Search {siteHint?.name}
              <kbd>Tab</kbd>
            </button>
          )}
          <IconButton label="Command Bar Help" className="bar-info" onClick={() => setHelp(!help)}>
            <Info size={16} strokeWidth={2.4} />
          </IconButton>
        </div>
        {help ? (
          <div className="bar-help">
            <b>Type an address or search the web</b>
            <p>
              Use ↑ and ↓ to switch suggestions, then press Return to open one. Press Tab in an empty
              Command Bar to find actions.
            </p>
            <button onClick={() => execute('shortcuts')}>
              Essential Keyboard Shortcuts <ArrowUpRight size={13} />
            </button>
          </div>
        ) : (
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
                  {result.subtitle && <span> — {result.subtitle}</span>}
                </div>
                {result.kind === 'command' ? (
                  <Keys action={result.action.id} />
                ) : (
                  result.trailing && <span className="result-trailing">{result.trailing}</span>
                )}
                {result.kind === 'history' && (
                  <button
                    className="delete-suggestion"
                    aria-label="Forget Suggestion"
                    onClick={(e) => {
                      e.stopPropagation()
                      void request('forget', { profileId: profile.id, url: result.url })
                      setHistory(history.filter((h) => h.url !== result.url))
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
            {!results.length && (
              <div className="no-result">
                {actions
                  ? 'No matching actions'
                  : moving
                    ? 'No matching Spaces or folders'
                    : 'Enter a search or a web address'}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
