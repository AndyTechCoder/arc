import { matchKeyword, type Keyword, type KeywordScope } from '../../shared/extensionOmnibox'
import { useKeyword } from './useKeyword'
import { maxEnabled } from '../../shared/max'
import { SystemSymbol } from '../common/SystemSymbol'
import { SymbolMark } from '../common/SymbolMark'
import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Calculator,
  Compass,
  Globe,
  Info,
  Pin,
  Puzzle,
  Search,
  Star,
  X,
} from 'lucide-react'
import {
  actionBinding,
  commandsById,
  isDocumentEdit,
  keyFor,
  shortcutParts,
} from '../../shared/commands'
import { spring } from '../../shared/spring'
import { primaryPalette } from '../../shared/colors'
import { semanticColor } from '../../shared/gamut'
import { siteColors } from '../../shared/siteTheme'
import { themeStops } from '../../shared/themes'
import type { SiteSearch } from '../../shared/types'
import { asAddress } from '../../shared/urls'
import { actionQuery, resultKey, resultPreview, type Result } from '../../shared/ranking'
import { siteCompletion } from '../../shared/siteHistory'
import { chatSite, completeAddress, editableAddress, matchProfileSite } from '../../shared/search'
import { webURL } from '../../shared/webURL'
import { current, dismiss, get, isMac, pageAddress, request, useUI, update } from '../store'
import { DeveloperInfo } from '../common/ConnectionIcon'
import { Favicon, FolderIcon } from '../common/Icons'
import { Keys } from '../common/Controls'
import { useSiteColor } from './useSiteColor'
import { ChatGlyph } from '../common/ChatGlyph'
import { CommandGlyph } from './CommandGlyph'
import { ResultRows } from './ResultRows'
import { SuggestionsNotice } from './SuggestionsNotice'
import { replacePage } from '../browser/navigation'
import { startInstant } from './instant'
import { runResult } from './run'
import { useResultScroll } from './useResultScroll'
import { useFieldHistory } from './useFieldHistory'
import { useInsertionPoint } from './useInsertionPoint'
import { commandOffset, usePlacement } from './placement'
import { localFile } from '../../shared/localFile'
import { useResults, type Bar } from './useResults'

// Scope changes play only the first tenth of a second of the spring
// and reverse it from there. The animation never reaches its 0.95 goal.
const scopeStep = spring(0.7, 0.9, 1, 0.95)
const scopeDip = Array.from({ length: 13 }, (_, i) => ({ scale: scopeStep((100 * i) / 12)[0] }))

function AddressGlobe() {
  return (
    <span className="command-globe" aria-hidden="true">
      <SystemSymbol name="commandGlobe">
        <Globe size={14} strokeWidth={2.5} />
      </SystemSymbol>
    </span>
  )
}

function ResultIcon({
  result: r,
  size = 15,
  field = false,
}: {
  result?: Result
  size?: number
  field?: boolean
}) {
  if (!r) return <Search size={size} strokeWidth={2.35} />
  if (r.kind === 'search' && r.chat) return <ChatGlyph size={size} />
  if (r.kind === 'bookmark' && !field && !r.favicon)
    return <Star aria-hidden="true" size={size} strokeWidth={2} />
  if ((r.kind === 'history' || (r.kind === 'search' && r.previousURLs)) && !field && !r.favicon)
    return (
      // History uses a small four-o’clock dial. The system clock glyph
      // points left and its silhouette changes with the OS version.
      <svg
        className="history-clock"
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="7" cy="7.09" r="5.79" strokeWidth="1.42" />
        <path d="M7 3.62V7.09L9.32 8.25" strokeWidth="1.36" />
      </svg>
    )
  if (r.kind === 'history' || r.kind === 'bookmark' || r.kind === 'address')
    return <Favicon url={r.url} favicon={r.favicon} size={size} fallback={<AddressGlobe />} />
  if (r.kind === 'tab')
    return <Favicon {...r.page} icon={r.icon} size={size} fallback={<AddressGlobe />} />
  if (r.kind === 'space' || (r.kind === 'folder' && !r.pin))
    return (
      <SystemSymbol name="commandFocus">
        <ArrowRight size={16} strokeWidth={2.25} />
      </SystemSymbol>
    )
  if (r.kind === 'move' && r.zone === 'pinned')
    return (
      <SystemSymbol name="commandPinTo">
        <Pin size={size} fill="currentColor" />
      </SystemSymbol>
    )
  if (r.kind === 'move' && (r.zone || r.title.endsWith(' ')))
    return (
      <SystemSymbol name="commandHelp">
        <Compass size={size} />
      </SystemSymbol>
    )
  if (r.kind === 'move')
    return r.icon ? (
      <span>
        <SymbolMark icon={r.icon} size={size} />
      </span>
    ) : (
      <Globe size={size} />
    )
  if (r.kind === 'folder') return <FolderIcon size={size + 2} />
  if (r.kind === 'protocol') return r.target ? <ArrowUpRight size={size} /> : <Info size={size} />
  if (r.kind === 'answer') return <Calculator size={size} />
  if (r.kind === 'extension' || r.kind === 'keyword')
    return r.item.icon ? (
      <img src={r.item.icon} width={size} height={size} alt="" />
    ) : (
      <Puzzle size={size} />
    )
  if (r.kind === 'command')
    return <CommandGlyph id={r.action.id} title={r.title} size={field ? 13 : size} field={field} />
  if (field) return <Search size={size} strokeWidth={2.2} />
  return (
    <SystemSymbol name="commandGlass">
      <Search size={14} strokeWidth={2.4} />
    </SystemSymbol>
  )
}

// The menu and the Command Bar place a few keycaps on different
// rows. Read the actual binding so a customized shortcut follows it.
function ActionKeys({ id }: { id: string }) {
  const keys = useUI((s) => s.data.settings.shortcuts)
  if (id === 'settings' || id === 'reveal') return null
  if (id === 'quit') return isMac() ? <kbd>⌘Q</kbd> : null
  if (id === 'newFolder' && isMac() && !Object.hasOwn(keys, id)) return null
  const binding = id === 'settings:General' ? 'settings' : actionBinding(id)
  // Arc uses a decorative heart here. It has no keyboard equivalent.
  if (id === 'defaultBrowser' && isMac() && !Object.hasOwn(keys, id))
    return <kbd aria-hidden="true">⌘♡</kbd>
  const stroke =
    (isDocumentEdit(id) && id !== 'pasteMatch') || id === 'undo' || id === 'redo'
      ? (commandsById.get(id)?.key ?? '')
      : keyFor(binding, keys, isMac())
  const mac = isMac()
  const parts = shortcutParts(stroke, mac)
  if (!parts.length) return null
  const text = parts.join(mac ? '' : '+')
  const space = mac && stroke.endsWith('+Space')
  return (
    <kbd data-chord={(mac && parts.length > 2) || undefined} aria-label={space ? text : undefined}>
      {space ? text.replace(/Space$/, '␣') : text}
    </kbd>
  )
}

function identity(result: Result) {
  if (result.kind === 'keyword') return 'keyword:' + (result.content ?? '')
  return (
    result.kind +
    ':' +
    (result.kind === 'search' ? result.url : result.kind === 'tab' ? result.page.id : resultKey(result))
  )
}

function selectFromStart(field: HTMLInputElement) {
  // Native selection reveals its end. On a long address the origin would
  // be off screen even before the field's first paint. Keep the usual
  // selection direction for the next arrow key or Shift gesture.
  field.select()
  field.scrollLeft = 0
}

export function CommandBar({ bar }: { bar: Bar }) {
  const state = useUI()
  const { page, profile, space, tab } = current(state)
  const location = bar.mode === 'location'
  const developer = bar.placement === 'developer'
  const compact = bar.placement === 'compact'
  const moving = bar.mode === 'move'
  const split = bar.mode === 'split' || bar.mode === 'vertical'
  const [initial] = useState(() => {
    if (developer && state.developerDraft !== undefined) return state.developerDraft
    if (bar.text !== undefined) return actionQuery(bar.text, bar.mode) ?? bar.text
    if (!location || !page) return ''
    const file = localFile(page.url)
    return file ? (state.awake[page.id]?.fileURL ?? 'file:' + file.title) : pageAddress(page, state)
  })
  const [text, setText] = useState(initial)
  // Rank local matches while the IME is open. Keep the last committed
  // input for the extension session until a candidate is accepted.
  const [beforeComposition, hold] = useState<string>()
  const [actions, setActions] = useState(
    bar.mode === 'actions' || actionQuery(bar.text ?? '', bar.mode) !== undefined,
  )
  const [site, setSite] = useState<SiteSearch | undefined>(bar.compose ? chatSite : undefined)
  const chat = site === chatSite
  // If the policy changes while composing, never turn a private message
  // into an ordinary web search or suggestion request.
  const permitted = maxEnabled(state, 'chatGPT')
  useLayoutEffect(() => {
    if (chat && !permitted) dismiss()
  }, [chat, permitted])
  const [index, setIndex] = useState(0)
  const [picked, pick] = useState<string>()
  const [notice, showNotice] = useState(false)
  const [completion, allowCompletion] = useState(
    bar.developerEdit?.inputType === 'insertText' && bar.developerEdit.start === initial.length,
  )
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [hovered, hover] = useState<number>()
  const pointer = useRef<{ x: number; y: number }>(undefined)
  useLayoutEffect(() => {
    setIndex(0)
    pick(undefined)
    hover(undefined)
    input.current?.focus({ preventScroll: true })
  }, [space.id])
  const before = useRef('')
  const previousScope = useRef('')
  const transfer = useRef<{ start: number; end: number } | undefined>(bar.developerEdit)
  const selectAll = useRef(location && !transfer.current)
  const query = text.trim()
  const [keyword, setKeyword] = useState<KeywordScope>()
  const scope = keyword?.name ?? site?.name ?? (actions ? 'Actions' : '')
  const {
    results: standardResults,
    forget,
    remoteEnabled,
    extensions,
    fixed,
    unavailable,
    destination,
    waitForDevice,
  } = useResults(bar, text, actions, completion, site, !!keyword, beforeComposition !== undefined)
  const extension = useKeyword(profile.id, keyword, text, beforeComposition ?? text)
  const results = keyword ? extension.results : standardResults
  // A late history or network response may move an explicitly chosen
  // result. Follow that result without running a new query for its preview.
  const match = picked ? results.findIndex((row) => identity(row) === picked) : -1
  const selected = match >= 0 ? match : Math.min(index, Math.max(0, results.length - 1))
  const top = results[selected]
  // Copy the same web destination Return would open, including a root's
  // scheme and trailing slash. The field itself can hold just a prefix.
  const address =
    top?.kind === 'tab'
      ? top.page.url
      : top?.kind === 'history' || top?.kind === 'bookmark' || top?.kind === 'address'
        ? top.url
        : undefined
  const copyURL = address && (text.trim() || picked) ? webURL(address)?.href : undefined
  useLayoutEffect(() => {
    if (get().panel !== bar || bar.copyURL === copyURL) return
    update((s) => {
      if (s.panel?.kind === 'bar') s.panel.copyURL = copyURL
    })
  }, [bar, copyURL])
  const preview = match >= 0 && top && !moving ? resultPreview(top) : undefined
  const shortcut =
    !scope && !moving && !preview && beforeComposition === undefined
      ? matchProfileSite(profile, text, permitted)
      : undefined
  // A Profile's exact Site Search always owns its shortcut. Unlike a
  // site, an extension must never capture a prefix or the next word.
  const keywordHint =
    beforeComposition === undefined &&
    !fixed &&
    !scope &&
    !moving &&
    !split &&
    !preview &&
    !notice &&
    (state.options.mode === 'browser' || state.options.mode === 'blank') &&
    (!shortcut || (shortcut !== chatSite && shortcut.keyword.toLowerCase() !== text.toLowerCase()))
      ? matchKeyword(extensions, text)
      : undefined
  const siteHint = keywordHint ? undefined : shortcut
  const hint = moving
    ? 'Move to…'
    : chat
      ? 'Send a Message…'
      : scope
        ? 'Search…'
        : 'Search or Enter URL…'
  const editPane = location && !bar.placement && !state.peek && tab && tab.pages.length > 1
  const placement = usePlacement(split ? 'split' : editPane ? 'pane' : bar.placement, initial)
  const siteTerm = site && top?.kind === 'search' ? top.siteTerm : undefined
  const siteSuffix = siteCompletion(text, siteTerm)
  const suffix =
    completion && preview === undefined && site && selected === 0
      ? siteSuffix
      : completion && preview === undefined && !scope && !fixed && selected === 0
        ? completeAddress(text, address)
        : ''
  const value = preview ?? text + suffix
  // A partial keyword still offers Tab. Only let Space take a whole
  // shortcut or its inline completion so a word like “a” can start a query.
  const spaceHint = !!(
    profile.siteSearchSpace &&
    siteHint &&
    siteHint !== chatSite &&
    [text, value].some(
      (v) =>
        v.toLowerCase().replace(/^www\./, '') === siteHint.keyword.toLowerCase().replace(/^www\./, ''),
    )
  )
  const list = useResultScroll(
    selected,
    results.length,
    notice,
    text,
    state.data.settings.animations,
    actions,
  )
  const littleSearch = state.options.mode === 'little' && !state.little
  const newTab = bar.mode === 'new' && !bar.placement && !scope && !littleSearch
  const showInfo =
    state.options.mode !== 'incognito' &&
    !littleSearch &&
    !developer &&
    !siteHint &&
    !keywordHint &&
    !scope &&
    !notice &&
    !state.data.settings.suggestionsNoticeDismissed
  useLayoutEffect(() => {
    // A newly shown WebContentsView can advance to the first window
    // button *after* React has focused the field. Keep initial native
    // focus in the open dialog, without resetting a URL selection.
    const restore = () => {
      const field = input.current
      const dialog = panel.current
      if (
        !field ||
        !dialog ||
        dialog.contains(document.activeElement) ||
        document.querySelector('dialog:modal') ||
        !document.hasFocus()
      )
        return
      field.focus({ preventScroll: true })
    }
    const check = () => queueMicrotask(restore)
    window.addEventListener('focus', check)
    document.addEventListener('focusin', check)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('focusin', check)
    }
  }, [])
  useLayoutEffect(() => {
    const field = input.current!
    field.focus()
    const edit = transfer.current
    transfer.current = undefined
    if (edit && !suffix) {
      field.setSelectionRange(edit.start, edit.end)
    } else if (selectAll.current) {
      selectFromStart(field)
      selectAll.current = false
    } else if (preview !== undefined || suffix) {
      // Anchor the highlight at the end of the suggestion. Extending to the
      // start of the line should include both the typed text and the tail.
      const tail = text.length > 0 && value.toLowerCase().startsWith(text.toLowerCase())
      field.setSelectionRange(tail ? text.length : value.length, value.length, 'backward')
    }
  }, [text, suffix, scope, preview, value])
  const point = useInsertionPoint(input, value, scope)
  useLayoutEffect(() => {
    if (previousScope.current === scope) return
    previousScope.current = scope
    if (!state.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const dip = panel.current?.animate(scopeDip, {
      duration: 100,
      direction: 'alternate',
      iterations: 2,
    })
    return () => dip?.cancel()
  }, [scope, state.data.settings.animations])
  function change(next: string, complete = false) {
    if (developer)
      update((s) => {
        // Retain only what was typed, never the selected row, completion
        // tail or the contents of a scoped search.
        if (s.panel?.kind === 'bar' && s.panel.placement === 'developer')
          s.developerDraft = scope || next === page?.url ? undefined : next
      })
    setText(next)
    pick(undefined)
    setIndex(0)
    hover(undefined)
    allowCompletion(complete)
  }
  function accept(label: string, start = label.length, end = start) {
    const next = editableAddress(label, address)
    const offset = next.length - label.length
    transfer.current = { start: start + offset, end: end + offset }
    change(next)
  }
  const undo = useFieldHistory(
    input,
    preview ?? text,
    preview === undefined && completion,
    scope,
    change,
    bar.developerEdit,
  )
  function enterKeyword(item: Keyword) {
    before.current = text
    setKeyword({ ...item, key: crypto.randomUUID(), profileId: profile.id })
    change('')
  }
  function enterScope(search?: SiteSearch) {
    before.current = text
    setSite(search)
    setActions(!search)
    change('')
  }
  function leaveScope(restoreInitial = false) {
    setKeyword(undefined)
    setActions(false)
    setSite(undefined)
    selectAll.current = restoreInitial && location
    change(restoreInitial ? initial : before.current)
  }
  function run(result?: Result, background = false, force = false, device = destination) {
    // Pointer selection keeps focus on the field. Until the input method
    // commits, a worker still has the previous request and its revision.
    if (beforeComposition !== undefined) return
    if (developer && !background)
      update((s) => {
        s.developerDraft = undefined
      })
    if (keyword) {
      const disposition = background ? 'newBackgroundTab' : location ? 'currentTab' : 'newForegroundTab'
      if (
        !extension.enter(disposition, !force && result?.kind === 'keyword' ? result.content : undefined)
      )
        return
      if (!background) {
        dismiss()
        return
      }
      // A background submission ends the Chrome keyword session.
      // Keep the bar open, without re-sending the previous search.
      setKeyword({ ...keyword, key: crypto.randomUUID() })
      change('')
    } else {
      // Return accepts the address shown in the field. Inline completion
      // omits queries and fragments. Never route those hidden values to
      // another Profile on the strength of the displayed prefix.
      const completed = result === top && suffix && address && !/[?#]/.test(address)
      const resolved = completed ? address : device
      runResult(bar, result, text, site, actions, background, force, resolved)
    }
    if (background && input.current) {
      input.current.focus()
      selectFromStart(input.current)
    }
  }
  function step(direction: number) {
    if (results.length) {
      const next = (selected + direction + results.length) % results.length
      setIndex(next)
      pick(identity(results[next]))
    }
    hover(undefined)
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
    // A modified arrow belongs to native text navigation or an assigned
    // shortcut such as ⌥⌘→. Only bare arrows accept an inline completion.
    if (/^Arrow(?:Left|Right)$/.test(e.key) && (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)) return
    if ((isMac() ? e.metaKey : e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      undo(e.shiftKey)
    } else if (
      e.key === 'ArrowDown' ||
      e.key === 'ArrowUp' ||
      (e.ctrlKey && ['n', 'p'].includes(e.key))
    ) {
      e.preventDefault()
      step(e.key === 'ArrowDown' || e.key === 'n' ? 1 : -1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      // The visible file URL is only a label for this tab's existing
      // grant. Return can refresh that grant, but typing a different path
      // or explicitly choosing Open File still goes to the system picker.
      if (
        location &&
        !picked &&
        !scope &&
        !e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        page &&
        localFile(page.url) &&
        value === initial &&
        state.awake[page.id]?.fileURL === value
      ) {
        void replacePage(page.id, page.url)
        return
      }
      if (
        e.shiftKey &&
        !scope &&
        bar.mode === 'new' &&
        !bar.destination &&
        state.options.mode === 'browser' &&
        maxEnabled(state, 'instantLinks')
      ) {
        if (e.metaKey || e.ctrlKey) return
        if (top?.kind === 'search' && !top.chat) startInstant(top.title, e.altKey)
        else run(top)
        return
      }
      const background = e.metaKey || e.ctrlKey
      if (
        !scope &&
        !moving &&
        !picked &&
        !fixed &&
        !e.shiftKey &&
        ((top?.kind === 'search' && !top.chat && top.title === query) ||
          (top?.kind === 'address' && top.url === asAddress(query))) &&
        waitForDevice((device) => {
          if (
            !input.current?.isConnected ||
            current().profile.id !== profile.id ||
            current().space.id !== space.id
          )
            return
          run(device ? { kind: 'address', title: query, url: device } : top, background, false, device)
        })
      )
        return
      run(top, background, e.shiftKey)
    } else if (
      e.key === ' ' &&
      spaceHint &&
      siteHint &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey &&
      e.currentTarget.selectionStart === text.length &&
      e.currentTarget.selectionEnd === value.length
    ) {
      e.preventDefault()
      enterScope(siteHint)
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (keywordHint && !e.shiftKey) enterKeyword(keywordHint)
      else if (siteHint && !e.shiftKey) enterScope(siteHint)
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
    } else if (
      e.key === 'ArrowRight' &&
      preview !== undefined &&
      input.current?.selectionEnd === value.length
    ) {
      e.preventDefault()
      accept(value)
    } else if (e.key === 'ArrowRight' && input.current?.selectionStart === text.length && top) {
      if (suffix) {
        e.preventDefault()
        accept(value)
      } else if ('url' in top || top.kind === 'tab') {
        e.preventDefault()
        change(
          top.kind === 'tab'
            ? top.page.url
            : top.kind === 'search'
              ? (top.siteTerm ?? top.title)
              : top.url,
        )
      }
    } else if ((e.key === 'ArrowLeft' || (e.key === 'Home' && !e.shiftKey)) && suffix) {
      allowCompletion(false)
    } else if (e.key === 'Backspace' && (isMac() ? e.metaKey : e.ctrlKey) && e.altKey && !e.shiftKey) {
      e.preventDefault()
      if (top && !e.repeat) remove(top, selected)
    }
  }
  function remove(row: Result, i: number) {
    if (row.kind === 'history') forget(row.url)
    else if (row.kind === 'search' && row.previousURLs) forget(row.previousURLs)
    else if (row.kind === 'keyword' && row.content && row.deletable) extension.forget(row.content)
    else return
    pick(undefined)
    hover(undefined)
    setIndex(Math.max(0, Math.min(i < selected ? selected - 1 : selected, results.length - 2)))
    allowCompletion(false)
    input.current?.focus()
  }
  // The bar follows the browser appearance, including in a Space with
  // a fixed light or dark sidebar. Arc uses separate palette entries for
  // the field selection and the highlighted row.
  const appearance = state.data.settings.appearance
  const dark = appearance === 'auto' ? state.dark : appearance === 'dark'
  const { theme } = themeStops(space.theme, dark)
  const tones = siteColors(
    theme.palette ?? primaryPalette(theme.colors[0], theme.extended?.[0]),
    dark,
    'css',
  )
  const standard = !theme.colors.length || (theme.accent === '#1f2aff' && !theme.palette)
  const lilac = !theme.palette && theme.accent === '#6341cb'
  const darkFocus = littleSearch ? '#4247d0' : '#464ddb'
  const focus = standard || lilac ? (dark ? darkFocus : lilac ? '#b29de2' : '#8989fb') : tones.focus
  const hue = useSiteColor(profile.id, site ?? siteHint)
  const color = chat && dark ? '#64ab9c' : site && hue
  return (
    <div
      className={'command-layer ' + (bar.placement ?? 'centered') + (dark ? ' bar-dark' : '')}
      data-new-tab={newTab || undefined}
      style={
        {
          '--command-offset': commandOffset + 'px',
          '--scope-color': color,
          '--focus': semanticColor(theme, dark, 'focus') ?? focus,
          '--field-selection': semanticColor(theme, dark, 'subtitle') ?? tones.subtitle,
          '--info-fill': semanticColor(theme, dark, 'backgroundExtra') ?? tones.backgroundExtra,
        } as CSSProperties
      }
    >
      <div className="command-position" style={placement}>
        {scope && state.data.settings.animations && <div className="site-haze" />}
        <div
          ref={panel}
          className={
            'command' +
            (site || keyword ? ' scoped-site' : '') +
            (siteSuffix && (suffix || preview) ? ' site-completion' : '') +
            (littleSearch && text ? ' has-query' : '') +
            (chat ? ' compose-message' : '') +
            (notice ? ' show-notice' : '')
          }
          role="dialog"
          aria-label="Command Bar"
          onMouseDown={(e) => {
            if (e.target !== input.current) e.preventDefault()
          }}
        >
          <div className="command-input">
            <div
              className={
                'command-leading' +
                (value && top?.kind === 'command' && !developer && !chat ? ' command-symbol' : '')
              }
            >
              {keyword ? (
                keyword.icon ? (
                  <img src={keyword.icon} width={16} height={16} alt="" />
                ) : (
                  <Puzzle size={15} />
                )
              ) : (actions || newTab) && !value ? (
                <SystemSymbol name="commandGlass">
                  <Search size={14} strokeWidth={2.4} />
                </SystemSymbol>
              ) : site ? (
                <Search size={14} strokeWidth={2.4} />
              ) : developer ? (
                <DeveloperInfo />
              ) : location && (!value || value === initial) && page ? (
                <Favicon {...page} size={16} fallback={<AddressGlobe />} />
              ) : (
                <ResultIcon
                  result={value ? top : undefined}
                  size={littleSearch && (!value || top?.kind === 'search') ? 15 : 16}
                  field={!littleSearch || top?.kind !== 'history'}
                />
              )}
            </div>
            {scope && (
              <button
                className="scope"
                data-actions={actions || undefined}
                aria-label={'Leave ' + scope}
                onClick={() => leaveScope()}
              >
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
              value={value}
              onCompositionStart={() => hold(text)}
              onCompositionEnd={() => hold(undefined)}
              onCopy={(e) => {
                // A keyboard preview abbreviates its URL. Only a selection
                // of that entire preview stands for the underlying link.
                const field = e.currentTarget
                if (
                  !copyURL ||
                  preview === undefined ||
                  field.selectionStart !== 0 ||
                  field.selectionEnd !== preview.length
                )
                  return
                e.clipboardData.setData('text/plain', copyURL)
                e.preventDefault()
              }}
              onChange={(e) => {
                const event = e.nativeEvent as InputEvent
                const entered = e.target.value
                // Native text navigation can put the caret after the
                // suggested suffix without an explicit acceptance key.
                // Keep the address when a path is appended there, too.
                if (
                  address &&
                  (suffix || preview !== undefined) &&
                  !event.isComposing &&
                  entered.startsWith(value) &&
                  entered.length > value.length
                ) {
                  accept(entered)
                  return
                }
                // Slash + Space applies on paste as well as typing. Treat it
                // as a scope before completion, file routing or history lookup.
                const actionText =
                  !scope && !event.isComposing ? actionQuery(entered, bar.mode) : undefined
                if (actionText !== undefined) {
                  before.current = ''
                  setActions(true)
                  change(actionText)
                  return
                }
                change(
                  entered,
                  !event.isComposing &&
                    event.inputType === 'insertText' &&
                    e.target.selectionStart === entered.length,
                )
              }}
              onMouseUp={(e) => {
                const { selectionStart, selectionEnd } = e.currentTarget
                if (
                  preview !== undefined ||
                  (suffix && selectionStart === selectionEnd && selectionStart! > text.length)
                )
                  accept(value, selectionStart ?? undefined, selectionEnd ?? undefined)
              }}
              onKeyDown={key}
            />
            {!compact && !developer && <span hidden aria-hidden className="command-caret" ref={point} />}
            {keywordHint && (
              <button
                className="site-hint extension-hint"
                onClick={() => enterKeyword(keywordHint)}
                aria-label={'Search with extension ' + keywordHint.name}
                title={'Send what you type next to ' + keywordHint.name}
              >
                <Puzzle size={14} />
                <b className="truncate">{keywordHint.name}</b>
                <kbd>Tab</kbd>
              </button>
            )}
            {siteHint && (
              <button className="site-hint" onClick={() => enterScope(siteHint)}>
                {siteHint === chatSite ? 'Ask' : 'Search'} {siteHint.name}
                <kbd>Tab</kbd>
                {spaceHint && (
                  <>
                    <span>or</span>
                    <kbd>Space</kbd>
                  </>
                )}
              </button>
            )}
            {littleSearch && (
              <button
                className="little-search-close"
                aria-label="Close Little Arc"
                onClick={() => void request('window', 'close')}
              >
                <X size={16} strokeWidth={1.8} />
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
            ref={list}
            className="results"
            role="listbox"
            id="suggestions"
            onMouseLeave={() => hover(undefined)}
          >
            <ResultRows list={list} results={results} selected={selected}>
              {(result, i) => (
                <div
                  key={i}
                  className={
                    'result' + (i === selected ? ' selected' : '') + (i === hovered ? ' hovered' : '')
                  }
                  role="option"
                  aria-setsize={results.length}
                  aria-posinset={i + 1}
                  id={'result-' + i}
                  aria-selected={i === selected}
                  aria-description={
                    result.kind === 'search' && result.trailing && !result.chat
                      ? 'Search ' + result.trailing
                      : undefined
                  }
                  onMouseMove={(e) => {
                    // AppKit sometimes reports zero deltas on the first
                    // event entering a window. An actual position change
                    // still counts. Ignore rows moving under a resting mouse.
                    const last = pointer.current
                    pointer.current = { x: e.clientX, y: e.clientY }
                    if (
                      (!last ||
                        e.clientX !== last.x ||
                        e.clientY !== last.y ||
                        e.movementX ||
                        e.movementY) &&
                      hovered !== i
                    )
                      hover(i)
                  }}
                  onClick={(e) => run(result, e.metaKey || e.ctrlKey)}
                >
                  <div
                    className={
                      'result-icon result-' +
                      result.kind +
                      (result.kind === 'move' && !moving ? ' result-destination' : '') +
                      (result.kind === 'address' && result.currentTitles ? ' current-address' : '')
                    }
                  >
                    <ResultIcon result={result} />
                  </div>
                  <div
                    className={
                      'result-main truncate' +
                      (result.kind === 'space' ||
                      ((result.kind === 'move' || result.kind === 'folder') && !moving)
                        ? ' target-row'
                        : '')
                    }
                  >
                    {result.kind === 'address' &&
                    result.currentTitles &&
                    result.currentTitles.length > 1 ? (
                      <strong className="current-titles" aria-label={result.title}>
                        {result.currentTitles.map((label, j) => (
                          <Fragment key={j}>
                            {j > 0 && <span className="pane-separator" aria-hidden="true" />}
                            <bdi className="truncate">{label}</bdi>
                          </Fragment>
                        ))}
                      </strong>
                    ) : result.kind === 'keyword' && result.runs.length ? (
                      <strong>
                        {result.runs.map((run, i) => (
                          <span
                            key={i}
                            className={
                              (run.match ? 'keyword-match ' : '') +
                              (run.dim ? 'keyword-dim ' : '') +
                              (run.url ? 'keyword-url' : '')
                            }
                          >
                            {run.text}
                          </span>
                        ))}
                      </strong>
                    ) : result.kind === 'folder' && result.folderName && !moving ? (
                      <>
                        <strong>{result.title.slice(0, -result.folderName.length)}</strong>
                        <span className="move-target">
                          <strong className="truncate">{result.folderName}</strong>
                        </span>
                      </>
                    ) : (
                      <strong>{result.title}</strong>
                    )}
                    {result.subtitle && !compact && (
                      <span className="result-detail"> — {result.subtitle}</span>
                    )}
                    {(result.kind === 'space' || (result.kind === 'move' && !moving)) && (
                      <span className="move-target">
                        {result.kind === 'move' && result.zone && !result.icon && (
                          <i aria-hidden className="target-dot" />
                        )}
                        {result.icon && (
                          <span className="target-glyph" aria-hidden>
                            <SymbolMark icon={result.icon} size={13} />
                          </span>
                        )}
                        <strong className="truncate">{result.trailing}</strong>
                      </span>
                    )}
                  </div>
                  {result.kind === 'command' ? (
                    <ActionKeys id={result.action.id} />
                  ) : result.kind === 'move' && result.zone && result.id === space.id ? (
                    <ActionKeys id="pin" />
                  ) : result.kind === 'extension' && result.item.shortcut ? (
                    <Keys keys={result.item.shortcut} />
                  ) : (
                    result.trailing &&
                    (result.kind !== 'search' || result.chat) &&
                    result.kind !== 'space' &&
                    (result.kind !== 'move' || moving) && (
                      <span className="result-trailing">{result.trailing}</span>
                    )
                  )}
                  {(result.kind === 'history' ||
                    (result.kind === 'search' && result.previousURLs) ||
                    (result.kind === 'keyword' && result.deletable)) && (
                    <button
                      className="delete-suggestion"
                      aria-label="Delete Suggestion"
                      data-tip="Delete Suggestion"
                      data-tip-cursor=""
                      data-tip-keys="Mod+Alt+Backspace"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation()
                        remove(result, i)
                      }}
                    >
                      <SystemSymbol name="commandRemove">
                        <X size={16} strokeWidth={1.9} />
                      </SystemSymbol>
                    </button>
                  )}
                  {(result.kind === 'tab' || (result.kind === 'search' && result.chat)) && (
                    <div className="result-arrow">
                      {newTab && result.kind === 'tab' ? (
                        <svg
                          width="24"
                          height="24"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.85"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M6.56 12.5H17.5M12.06 7L17.5 12.5 12.06 18" />
                        </svg>
                      ) : (
                        <SystemSymbol name="commandSwitch">
                          <ArrowRight size={18} strokeWidth={2.5} />
                        </SystemSymbol>
                      )}
                    </div>
                  )}
                </div>
              )}
            </ResultRows>
            {unavailable && (
              <div className="no-result" role="status">
                This Site Search changed. Press Esc to choose another.
              </div>
            )}
            {!results.length && !site && !keyword && (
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
