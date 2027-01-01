import { typedLink } from './typedLink'
import { recentSearches, siteCompletion, type SiteVisit } from './siteHistory'
import { maxEnabled } from './max'
import { allowsPageCommand, selectionCommands, sidebarCommand, type PageMenu } from './pageCommands'
import {
  firstKey,
  groupByTitle,
  groupKey,
  letterMask,
  preparedTabs,
  searchFields,
  tabIndex,
} from './tabSearch'
import { folderSearch } from './folderSearch'
import { pageCaption, pageLabel } from './tabTitles'
import { activeBoost } from './boost'
import type {
  CommandBookmark,
  CommandMemory,
  CommandPages,
  ExtensionInfo,
  SearchSuggestion,
} from './bridge'
import { fileHint, localFile } from './localFile'
import { phraseScore } from './commandPhrases'
import { historyPriorities } from './historyPriority'
import { internationalHost, nonASCII, searchText } from './searchTerms'
import { localSites } from './topDomains'
import {
  actionBinding,
  isDocumentEdit,
  commandsById,
  commandBarActions,
  scopeOnlyCommands,
  type Command,
} from './commands'
import { calculate } from './calculator'
import { chatSite, completeAddress, fixedShortcut, matchProfileSite } from './search'
import type { HistoryEntry, ID, Mode, Page, SiteSearch, Space, Workspace } from './types'
import {
  searchProvider,
  searchURL,
  asAddress,
  displayURL,
  hostOf,
  isShareURL,
  navigateTo,
  webURL,
} from './urls'
import {
  activePage,
  MAX_PANES,
  MAX_FAVORITES,
  hasArchive,
  hasPinnedTabs,
  hiddenSpaceHeader,
  profileFor,
  tabById,
  titleOf,
} from './workspace'

type Base = { title: string; subtitle?: string; trailing?: string }
export type Result = Base &
  (
    | { kind: 'extension'; item: ExtensionInfo }
    | {
        kind: 'keyword'
        item: import('./extensionOmnibox').Keyword
        runs: import('./extensionOmnibox').DescriptionRun[]
        content?: string
        deletable?: boolean
      }
    | ({ kind: 'bookmark' } & CommandBookmark)
    | { kind: 'command'; action: Command; pasteChange?: number }
    | { kind: 'protocol'; target: string }
    | { kind: 'space'; id: ID; icon: string }
    | { kind: 'move'; id: ID; icon: string; zone?: 'today' | 'pinned' }
    | { kind: 'tab'; id: ID; page: Page; icon?: string; spaceId: ID }
    | {
        kind: 'history' | 'address' | 'search'
        url: string
        favicon?: string
        chat?: boolean
        siteTerm?: string
        previousURLs?: string[]
        currentTitles?: string[]
      }
    | { kind: 'folder'; id: ID; spaceId: ID; pin: boolean; folderName: string }
    | { kind: 'answer'; value: string }
  )

// Show the address without its scheme or a trailing root slash. The
// field gets the full value on a deliberate keystroke. A row shows both
// ends of a long address, even when its title leaves plenty of room.
export function suggestionAddress(url: string, short = false) {
  if (localFile(url)) return displayURL(url)
  if (isShareURL(url)) return displayURL(url)
  const site = URL.parse(url)
  if (!site || !['http:', 'https:'].includes(site.protocol)) return url
  const host = site.host.replace(/^www\./i, '')
  const path = site.pathname === '/' && !site.search && !site.hash ? '' : site.pathname
  const value = host + path + site.search + site.hash
  if (!short || value.length <= 40) return value
  const chars = Array.from(value)
  return chars.length > 40 ? chars.slice(0, 18).join('') + '…' + chars.slice(-21).join('') : value
}

export function resultPreview(row: Result) {
  if (row.kind === 'protocol') return
  if (row.kind === 'keyword') return row.content
  if (row.kind === 'search' && row.siteTerm) return row.siteTerm
  if (row.kind === 'tab') return suggestionAddress(row.page.url)
  if (row.kind === 'address' && row.currentTitles) return row.url
  if (row.kind === 'history' || row.kind === 'bookmark' || row.kind === 'address')
    return suggestionAddress(row.url)
  if ((row.kind === 'space' || row.kind === 'move') && row.trailing && row.title.endsWith(' '))
    return row.title + row.trailing
  return row.title
}
export function matchScore(needle: string, haystack: string) {
  return scoreText(searchText(needle), searchText(haystack))
}
function scoreText(q: string, hay: string, words?: string[]) {
  if (!q) return 1
  if (hay.startsWith(q)) return hay.length === q.length ? 120 : 90 + Math.min(q.length, 10)
  const at = hay.indexOf(q, 1)
  if (at > 0) {
    // The first occurrence may be inside a word and a later one at its start.
    return hay.charCodeAt(at - 1) === 32 || hay.includes(' ' + q, at) ? 72 : 54
  }
  const tokens = words ?? q.split(/\s+/)
  if (tokens.length > 1) {
    let i = 0
    while (i < tokens.length && hay.includes(tokens[i])) i++
    if (i === tokens.length) return 40
  }
  if (q.length < 3) return 0
  let start = -1
  let next = 0
  for (const char of q) {
    const at = hay.indexOf(char, next)
    if (at < 0) return 0
    if (start < 0) start = at
    next = at + 1
  }
  return Math.max(0, 26 - (next - start - q.length) * 2)
}

function distinctPages(rows: Result[], choice?: string) {
  const keep = new Map<string, Result>()
  const skipped = new Set<Result>()
  for (const row of rows) {
    if (row.kind !== 'history' && row.kind !== 'bookmark' && row.kind !== 'tab') continue
    const host = hostOf(row.kind === 'tab' ? row.page.url : row.url)
    const key = groupKey(host, row.title)
    if (!key) continue
    const previous = keep.get(key)
    // Prefer a live tab over another visit, except for an explicit pick.
    if (!previous) keep.set(key, row)
    else if (
      row.kind === 'tab' &&
      (previous.kind === 'history' || previous.kind === 'bookmark') &&
      previous.url !== choice
    ) {
      skipped.add(previous)
      keep.set(key, row)
    } else skipped.add(row)
  }
  return skipped.size ? rows.filter((row) => !skipped.has(row)) : rows
}

export type ResultMode = 'new' | 'location' | 'actions' | 'move' | 'split' | 'vertical'
export function actionQuery(input: string, mode: ResultMode) {
  if (mode !== 'new' && mode !== 'location') return
  const prefix = /^\/\s+/.exec(input)
  return prefix ? input.slice(prefix[0].length) : undefined
}

// The Command Bar keeps one comparison per immutable Space index while
// it is open. Suggestions and history arriving for the same keystroke
// can reuse every score. Typing more text can only reuse exclusions.
export class TabScores {
  readonly leaders = new WeakMap<Workspace, TabLeaders>()
  private results = new WeakMap<
    object,
    { query: string; typed: string | null; score: Float64Array; named: Uint8Array }
  >()
  forSpace(
    index: ReturnType<typeof tabIndex>,
    query: string,
    typed: string | null,
    tokens: string[],
    word: RegExp | undefined,
    letters: number,
  ) {
    const previous = this.results.get(index)
    if (previous && previous.query === query && previous.typed === typed) return previous
    const { rows } = index
    const score = previous?.score ?? new Float64Array(rows.length)
    const named = previous?.named ?? new Uint8Array(rows.length)
    // From three characters on, a longer query still needs every earlier
    // word or the same subsequence with at most twelve gaps. The fuzzy
    // score counts UTF-16 offsets but walks code points, so a surrogate
    // pair could reduce the gap penalty. Start over in that case.
    const narrow =
      previous &&
      previous.query.length >= 3 &&
      query.startsWith(previous.query) &&
      !/[\ud800-\udfff]/.test(query)
    const first = firstKey(index, query, typed, score, named)
    for (let i = first; i < rows.length; i++) {
      const row = rows[i]
      if (row.page.url === typed) {
        score[i] = 140
        named[i] = 0
        continue
      }
      // A Unicode hostname can start matching when a second word
      // or a non-ASCII letter makes its alias eligible. Retry it.
      if (narrow && score[i] === 0 && !row.fields?.alias) continue
      const fields = row.fields ?? searchFields(row)
      if ((fields.letters & letters) !== letters) {
        score[i] = 0
        continue
      }
      const name = row.primary ? row.name : undefined
      const nameScore =
        name && (fields.nameLetters & letters) === letters ? scoreText(query, name, tokens) : 0
      const page =
        nameScore === 120 ? 120 : scorePage(fields, query, tokens, word, name, nameScore, letters)
      const byName = nameScore > 0 && nameScore >= page
      score[i] = byName ? nameScore + (nameScore >= 90 ? 9 : 0) : page
      named[i] = Number(byName)
    }
    const next = { query, typed, score, named }
    this.results.set(index, next)
    return next
  }
}

interface Query {
  maxDisabledByPolicy?: boolean
  comparisons?: TabScores
  data: Workspace
  space: Space
  currentId?: ID
  input: string
  mode: ResultMode
  history: HistoryEntry[]
  bookmarks?: CommandBookmark[]
  searches?: CommandPages['searches']
  recent: ID[]
  switchWeights?: ReadonlyMap<ID, number>
  recentPages?: ReadonlySet<ID>
  mostVisited?: ReadonlyMap<string, number>
  suggestions: SearchSuggestion[]
  extensions?: ExtensionInfo[]
  site?: SiteSearch
  siteVisits?: SiteVisit[]
  actionsOnly: boolean
  mac?: boolean
  windowMode?: Mode
  menu?: PageMenu
  hasLittleWindows?: boolean
  canJoinMeeting?: boolean
  edits?: { undo?: string; redo?: string }
  editor?: import('./commands').CommandEditScope
  fullscreen?: boolean
  promotionTarget?: ID
  littleProfile?: ID
  layout?: { sidebarHidden: boolean; toolbar: boolean; collapsed?: Record<ID, boolean> }
  memory?: CommandMemory
  complete?: boolean
  developer?: boolean
  openingPage?: ID
}

export function resultKey(result: Result) {
  switch (result.kind) {
    case 'extension':
      return 'extension:' + result.item.id
    case 'command':
      return 'action:' + result.action.id
    case 'space':
    case 'move':
      if (result.kind === 'move' && result.zone) return result.zone + ':' + result.id
      return result.kind + ':' + result.id
    case 'folder':
      return (result.pin ? 'pin:' : 'open:') + result.id
    case 'tab':
      return result.page.url
    case 'bookmark':
    case 'history':
    case 'address':
      return result.url
    case 'search':
      return result.chat || result.previousURLs ? '' : 'search'
    default:
      return ''
  }
}

// The application menu describes both toggle states in one title. The bar
// names only the action a press would perform, in the current window.
const regularOnly = new Set([
  'newProfile',
  'switchArc',
  'managePasswords',
  'manageSearch',
  'importEasels',
  'exportNotes',
  'restoreData',
  'joinMeeting',
  'newEasel',
  'manageSpaces',
  'boosts',
  'boost',
  'shareBoost',
  'archive',
  'clearArchive',
  'import',
  'newNote',
  'noteSplit',
  'pin',
  'favorite',
  'newFolder',
  'expandFolders',
  'collapseFolders',
  'expandPins',
  'collapsePins',
  'newSpace',
  'editSpace',
  'previousSpace',
  'nextSpace',
  'profile',
  'theme',
  'resetSpace',
])
const incognitoDisabled = new Set([
  'openExtensions',
  'extensions',
  'addExtension',
  'moveTo',
  'little',
  'blank',
])
const littleDisabled = new Set([
  'sidebar',
  'toolbar',
  'clearToday',
  'previousTab',
  'nextTab',
  'switcher',
  'reverseSwitcher',
  'cycleBackward',
  'cycleForward',
  'reopen',
])
const tabOnly = new Set([
  'rename',
  'reveal',
  'reset',
  'mute',
  'duplicate',
  'favorite',
  'pin',
  'replacePin',
  'noteSplit',
  'split',
  'vertical',
  'splitLeft',
  'splitRight',
  'splitTop',
  'splitBottom',
])
const pageRequired = new Set([
  'close',
  'copy',
  'markdown',
  'quote',
  'share',
  'moveTo',
  'siteControls',
  'captureVisible',
])
const splitRequired = new Set([
  'focusNextPane',
  'focusPreviousPane',
  'removePane',
  'separate',
  'unsplit',
  'flip',
  'expandPane',
])
// The Mac menu gives a few commands a small, fixed preference. Use the
// individual Action IDs. Toggle Sidebar and Reveal Current Tab also have
// separate rows for the current state and the bound keyboard shortcut.
const commandPreference = new Map([
  ['shortcuts', 0.1],
  ['exportNotes', 1.5],
  ['revealData', 0.1],
  ['copyInfo', 0.1],
  ['shareArc', 1.3],
  ['noteSplit', 0.9],
  ['toggleSidebar', 0.5],
  ['revealCurrentTab', 0.5],
])
const startingActions = ['close', 'closeWindow', 'sidebar', 'nextTab', 'reopen']
const splitActions = ['split', 'splitTop', 'splitLeft', 'splitRight', 'splitBottom']
// The same operation can have different names in the Command Bar,
// app menu and shortcut editor. Keep the underlying action ID stable for
// saved picks and custom bindings. Both spellings should find the row.
const barTitles: Readonly<Record<string, string>> = {
  'settings:Icon': 'Open App Icon',
  'settings:General': 'Open General Preferences',
  'settings:Advanced': 'Open Advanced Preferences',
  'settings:Profiles': 'Open Profile Preferences',
  'create:Figma File': 'New Figma Document',
  console: 'JavaScript Console',
  network: 'Network Inspector',
  defaultBrowser: 'Set as Default Browser',
  downloads: 'View Downloads…',
  archive: 'View Archive…',
  media: 'View Media…',
  boosts: 'View Boosts…',
  clearToday: 'Clear Today',
  collapsePins: 'Collapse Pinned Tabs',
  expandPins: 'Expand Pinned Tabs',
  save: 'Save Page As',
  routes: 'Air Traffic Control',
  shareArc: 'Share Arc',
  share: 'Share URL',
}
function actionTitle(args: Query, action: Command) {
  const id = actionBinding(action.id)
  const tab = tabById(args.data, args.currentId)
  if (id === 'undo' || id === 'redo') {
    const label = args.edits?.[id]
    if (!label || args.menu?.easel) return
    return action.title + ' ' + label
  }
  if (args.menu && !allowsPageCommand(id, args.menu)) return
  if (id === 'newTab' || id === 'location' || (id === 'gptMessage' && !maxEnabled(args, 'chatGPT')))
    return
  if (
    !args.menu &&
    (id === 'clearSiteCache' ||
      id === 'clearSiteCookies' ||
      ((id === 'cast' || id === 'pictureInPicture') && args.windowMode !== 'little')) &&
    (!tab || !/^https?:/.test(activePage(tab).url))
  )
    return
  if (
    id === 'shareBoost' &&
    (!tab ||
      !args.data.settings.boosts ||
      !activeBoost(args.data, args.space.profileId, activePage(tab).url))
  )
    return
  const mode = args.windowMode ?? 'browser'
  const little = mode === 'little'
  const peek = !!args.menu?.peek
  if ((id === 'readingList' || id === 'saveReading') && mode !== 'browser' && mode !== 'blank') return
  if (id === 'cutSelection' && args.editor !== 'selection') return
  if (id === 'pasteSelection' && !args.editor) return
  if ((id === 'saveReading' || isDocumentEdit(id)) && (peek || !tab || !webURL(activePage(tab).url)))
    return
  if (mode !== 'browser' && regularOnly.has(id)) return
  if (mode === 'incognito' && incognitoDisabled.has(id)) return
  if (mode === 'blank' && id === 'moveTo') return
  if (little && littleDisabled.has(id)) return
  if (args.menu?.selection) {
    if (
      id === 'close' ||
      id === 'pin' ||
      id === 'copy' ||
      id === 'markdown' ||
      id === 'quote' ||
      id === 'newFolder'
    ) {
      const row = selectionCommands(args.menu, !!tab)[id]
      return row.enabled ? row.title : undefined
    }
    if (id === 'duplicate' && !peek) return 'Duplicate Selection'
  }
  if ((!tab || peek) && tabOnly.has(id)) return
  if (!tab && !(little && args.promotionTarget) && pageRequired.has(id)) return
  if (splitRequired.has(id) && (peek || !tab || tab.pages.length < 2)) return
  if (
    tab &&
    tab.pages.length >= MAX_PANES &&
    (splitActions.includes(id) || id === 'vertical' || id === 'noteSplit')
  )
    return
  if (id === 'closeLittle' && !args.hasLittleWindows) return
  if (id === 'joinMeeting' && !args.canJoinMeeting) return
  if (id === 'clearToday' && !args.space.today.length) return
  if (id === 'clearArchive' && !hasArchive(args.data, args.space.profileId)) return
  if (id === 'moveTo' && args.data.spaces.length === 1 && !args.space.pinned.length) return
  if (id === 'boost' && (!args.data.settings.boosts || (args.menu && !args.menu.web))) return
  if (id === 'captureVisible' && args.menu && !(args.menu.web || args.menu.file)) return
  if ((id === 'hideOthers' || id === 'hideArc') && !args.mac) return
  if (id === 'settings') return 'Settings'
  if (id === 'close' && tab && activePage(tab).home) return 'Close Tab'
  if (id === 'resetSpace')
    return hasPinnedTabs(args.data, args.space) ? 'Reset all tabs in this Space' : undefined
  if (id === 'rename') return 'Rename Current Tab…'
  if (id === 'favorite' && tab) {
    const saved = profileFor(args.data, args.space).favorites
    if (saved.includes(tab.id)) return 'Unfavorite Tab'
    if (saved.length >= MAX_FAVORITES) return
    return 'Favorite Tab'
  }
  if (id === 'flip' && tab)
    return tab.axis === 'horizontal'
      ? 'Convert to Vertical Split View'
      : 'Convert to Horizontal Split View'
  if (id === 'fullscreen') return args.fullscreen ? 'Exit Full Screen' : 'Enter Full Screen'
  if (id === 'expandPins' || id === 'collapsePins') {
    if (hiddenSpaceHeader(args.data, args.space)) return
    const collapsed = args.layout?.collapsed?.[args.space.id] ?? args.space.collapsed
    if (!args.space.pinned.length || (id === 'expandPins') !== collapsed) return
  }
  if (action.id === 'toggleSidebar') return action.title
  if (id === 'sidebar') return sidebarCommand(!!args.layout?.sidebarHidden, args.menu?.mediaSidebar)
  if (id === 'toolbar') {
    if ((tab && tab.pages.length > 1) || (args.fullscreen && args.layout?.sidebarHidden)) return
    return args.layout?.toolbar ? 'Hide Toolbar' : 'Show Toolbar'
  }
  if (id === 'moveHere') {
    if (!args.promotionTarget) return
    const target = args.data.spaces.find((v) => v.id === args.promotionTarget) ?? args.space
    return 'Open in ' + target.name
  }
  if (id === 'pin' && tab) return activePage(tab).home ? 'Unpin Tab' : 'Pin Tab'
  if (id === 'replacePin') {
    if (!tab || tab.pages.length !== 1 || (args.windowMode && args.windowMode !== 'browser')) return
    const page = activePage(tab)
    if (!page.home || page.home.url === page.url) return
  }
  if (id === 'reset' && tab && !activePage(tab).home) return
  if (id === 'mute' && tab) return activePage(tab).muted ? 'Unmute Tab' : 'Mute Tab'
  return barTitles[id] ?? action.title
}

// An open tab can lead for a single word anywhere in its title, including
// after punctuation. Build this once per query. Only letters, marks and
// numbers can reach the pattern. JS \b would split accented words.
function titleWord(q: string) {
  if (!/^[\p{L}\p{M}\p{N}]{2,128}$/u.test(q)) return
  const edge = '[^\\p{L}\\p{M}\\p{N}_]'
  return new RegExp('(?:^|' + edge + ')' + q + '(?:$|' + edge + ')', 'u')
}

// Keep a multi-word page title below the literal search (84) even with
// the tab and switch bonuses. Within that band an exact match still
// beats a prefix. A saved pick is applied afterwards.
function phraseRank(score: number) {
  return score > 72 ? 72 + (score - 72) / 24 : score
}

// A visit can match a word in its title and another in its address.
// Keep those results below an uninterrupted phrase in either field.
function acrossFields(tokens: string[], title: string, url: string, alias?: string) {
  if (tokens.length < 2) return 0
  for (const token of tokens)
    if (!title.includes(token) && !url.includes(token) && !alias?.includes(token)) return 0
  return 40
}

function scorePage(
  fields: ReturnType<typeof searchFields>,
  q: string,
  tokens: string[],
  word: RegExp | undefined,
  name: string | undefined,
  nameScore: number,
  letters: number,
) {
  const { label, title: original, display, alias, url } = fields
  // A name prefix outranks every partial page match. Only a
  // whole-field match can take the row away from the tab name.
  if (nameScore >= 90) {
    if (label === q || original === q || display === q || (alias === q && nonASCII.test(q))) return 120
    return url === q ? Math.max(nameScore, 120 * 0.76) : nameScore
  }
  let title = 0
  if ((fields.titleLetters & letters) === letters) {
    title = label === name ? nameScore : scoreText(q, label, tokens)
    if (original) title = Math.max(title, original === name ? nameScore : scoreText(q, original, tokens))
  }
  // A prefix gets the same score in every field. Only a whole-field
  // match can beat it, including a weighted one-character URL.
  if (title >= 90) {
    if (title === 120 || display === q || (alias === q && nonASCII.test(q))) return 120
    return url === q ? Math.max(title, 120 * 0.76) : title
  }
  if (word && (title === 54 || title === 72) && (word.test(label) || (original && word.test(original))))
    title = title === 72 ? 86 : 85
  // A phrase can span title and address. Even when an address
  // cannot match on its own, keep the cross-field fallback.
  if ((fields.addressLetters & letters) === letters)
    title = Math.max(
      title,
      scoreText(q, display, tokens),
      scoreText(q, url, tokens) * 0.76,
      alias && nonASCII.test(q) ? scoreText(q, alias, tokens) : 0,
    )
  return title < 40 && tokens.length > 1
    ? Math.max(title, acrossFields(tokens, original || label, url, alias))
    : title
}

interface Candidate {
  score: number
  item: Result
  group?: string
}

interface TabLeaders {
  space: Space
  currentId?: ID
  query: string
  typed: string | null
  phrase: boolean
  split: boolean
  recent: ID[]
  weights: Map<ID, number>
  recentPages: Set<ID>
  choice?: string
  matches: TabMatches[]
  best: Candidate[]
}

interface TabMatches {
  index: ReturnType<typeof tabIndex>
  ranks: Float64Array
  named?: Uint8Array
  target: Space
  here: boolean
}

function tabCandidate({ index, named, ranks, here, target }: TabMatches, i: number, split: boolean) {
  const { tab, page } = index.rows[i]
  const multiple = tab.pages.length > 1
  const asRow = !multiple || !named || !!named[i]
  const title = asRow ? titleOf(tab) : pageLabel(page)
  return {
    score: ranks[i],
    group: groupKey(pageCaption(page).host, title),
    item: {
      kind: 'tab',
      id: tab.id,
      page,
      title,
      spaceId: target.id,
      icon: asRow ? tab.icon : page.pane?.icon,
      subtitle: multiple && !here ? target.name : undefined,
      trailing:
        split && multiple
          ? 'Add to Split'
          : multiple
            ? 'Switch to Split View'
            : here
              ? 'Switch to Tab'
              : target.name,
    },
  } satisfies Candidate
}

// A title-grouped visit can bring a tab below the cutoff into consideration.
// Keep the first matching pane in sidebar order, including across Spaces.
// The index covers both split and pane titles. The query decides which one
// is displayed, so verify that title before accepting a match.
function includeTitleMatches(
  best: Candidate[],
  matches: TabMatches[],
  groups: Set<string>,
  split: boolean,
) {
  for (const match of matches) {
    if (!groups.size) break
    const { index, ranks } = match
    const prepared = preparedTabs(index)
    const extras: { at: number; entry: ReturnType<typeof tabCandidate> }[] = []
    const consider = (at: number, key?: string) => {
      if (!ranks[at]) return false
      const entry = tabCandidate(match, at, split)
      const group = entry.group
      if (!group || (key && key !== group) || !groups.delete(group)) return false
      extras.push({ at, entry })
      return true
    }
    if (prepared) {
      for (const key of groups) {
        const offsets = prepared.groups.get(key)
        if (typeof offsets === 'number') consider(offsets, key)
        else offsets?.some((at) => consider(at, key))
      }
      extras.sort((a, b) => a.at - b.at)
    } else {
      for (let i = 0; groups.size && i < ranks.length; i++) {
        if (ranks[i] && groupByTitle.has(pageCaption(index.rows[i].page).host)) consider(i)
      }
    }
    for (const { entry } of extras) {
      const { id, page } = entry.item
      if (!best.some(({ item }) => item.kind === 'tab' && item.id === id && item.page === page))
        best.push(entry)
    }
  }
  return best
}

// A short history response only needs a few URL lookups. A larger one
// takes one pass over the matching links, without allocating a set of
// the entire sidebar. Repeated addresses can have different scores.
function markTabURLs(matches: TabMatches[], needed: Set<string>, used: Set<string>) {
  for (const { index, ranks } of matches) {
    const { urls } = index
    const positions = preparedTabs(index)?.positions
    if (positions && needed.size <= urls.length) {
      for (const url of needed) {
        const at = positions.get(url)
        if (typeof at === 'number' ? ranks[at] : at?.some((i) => ranks[i])) used.add(url)
      }
    } else if (needed.size > 8) {
      for (let i = 0; i < ranks.length; i++) {
        if (ranks[i] && needed.has(urls[i])) used.add(urls[i])
      }
    } else
      for (const url of needed) {
        if (used.has(url)) continue
        for (let i = urls.indexOf(url); i >= 0; i = urls.indexOf(url, i + 1)) {
          if (ranks[i]) {
            used.add(url)
            break
          }
        }
      }
  }
}

// Only a few rows get a recent-tab bonus. Look those up by offset instead
// of looking up every tab in the recent list. Work on a private copy:
// extending the query reuses its unweighted text scores.
function tabRanks(
  index: ReturnType<typeof tabIndex>,
  comparisons: ReturnType<TabScores['forSpace']> | undefined,
  here: boolean,
  currentId: ID | undefined,
  splitCapacity: number | undefined,
  phrase: boolean,
  recency: ReadonlyMap<ID, number>,
  recentPages?: ReadonlySet<ID>,
  weights?: ReadonlyMap<ID, number>,
  choice?: string,
) {
  const { rows, offsets, favorites, urls } = index
  const ranks = comparisons ? comparisons.score.slice() : new Float64Array(index.initial)
  if (comparisons) {
    for (let i = 0; i < ranks.length; i++) {
      if (!ranks[i]) continue
      // Arc gives equal boosts to Favorites and recent navigations.
      // Apply both inside the phrase cap, before learned choices.
      if (i < favorites) ranks[i] += 3
      if (recentPages?.has(rows[i].page.id)) ranks[i] += 3
      if (
        phrase &&
        i >= favorites &&
        !comparisons.named[i] &&
        rows[i].tab.pages.length === 1 &&
        /^https?:/i.test(urls[i])
      )
        ranks[i] = phraseRank(ranks[i])
      ranks[i] += 5
    }
    if (weights)
      for (const [id, bonus] of weights) {
        const first = offsets.get(id)
        if (first === undefined) continue
        const end = first + rows[first].tab.pages.length
        for (let i = first; i < end; i++) if (ranks[i]) ranks[i] += bonus
      }
    if (choice)
      for (let i = urls.indexOf(choice); i >= 0; i = urls.indexOf(choice, i + 1))
        if (ranks[i]) ranks[i] += 155
  } else {
    for (const [id, rank] of recency) {
      const first = offsets.get(id)
      if (first === undefined) continue
      const end = first + rows[first].tab.pages.length
      for (let i = first; i < end; i++) if (rows[i].primary) ranks[i] = rank
    }
  }
  if (!here) {
    ranks.fill(0, 0, favorites)
    // An ordinary pin in another Space must not take over a visit
    // from this Profile's history. A Split View is a distinct target.
    for (let i = favorites; i < index.pinnedEnd; i++) {
      if (ranks[i] && rows[i].tab.pages.length === 1) ranks[i] = 0
    }
  }
  if (splitCapacity !== undefined) {
    for (let i = 0; i < rows.length; i++)
      if (ranks[i] && rows[i].tab.pages.length > splitCapacity) ranks[i] = 0
  }
  const current = currentId ? offsets.get(currentId) : undefined
  if (current !== undefined) {
    const end = current + rows[current].tab.pages.length
    for (let i = current; i < end; i++) if (rows[i].primary || splitCapacity !== undefined) ranks[i] = 0
  }
  return ranks
}

// Only the first five (or fifteen) distinct tabs can survive the final
// ranking. Preserve stable ties and an extra representative per matching
// history group. A low-scoring open document can still supersede a recent
// visit to another URL with the same title, even below the visible cutoff.
function bestTabs(
  args: Query,
  query: string,
  typed: string | null,
  used: Set<string>,
  needed: Set<string>,
  phrase: boolean,
  saved: CommandBookmark[],
) {
  const { data, space, currentId, mode, history, memory, recent } = args
  if (args.windowMode === 'little') return []
  const active = tabById(data, currentId)
  const split = mode === 'split' || mode === 'vertical'
  const q = searchText(query),
    tokens = q.split(/\s+/)
  const word = titleWord(q)
  const letters = letterMask(q)
  const weights = args.switchWeights?.size ? args.switchWeights : undefined
  const recentPages = args.recentPages?.size ? args.recentPages : undefined
  const choice = memory?.choice
  const recency = new Map(recent.map((id, i) => [id, 70 - i]))
  const limit = q ? 15 : 5
  const best: Candidate[] = []
  const historyGroups = new Set<string>()
  for (const row of saved.length ? [...history, ...saved] : history) {
    const key = groupKey(hostOf(row.url), row.title || displayURL(row.url))
    if (key) historyGroups.add(key)
  }
  // Store the leaders before adding any extra title matches. A new
  // History reply can then reconsider only its own titles. Changes to
  // pane eligibility, weights or a saved pick still require a full pass.
  const reuse =
    args.comparisons && Object.isFrozen(data) && Object.isFrozen(space)
      ? args.comparisons.leaders
      : undefined
  const previous = reuse?.get(data)
  if (
    previous &&
    previous.space === space &&
    previous.currentId === currentId &&
    previous.query === q &&
    previous.typed === typed &&
    previous.phrase === phrase &&
    previous.split === split &&
    (q
      ? previous.choice === memory?.choice &&
        previous.recentPages.size === (recentPages?.size ?? 0) &&
        [...previous.recentPages].every((id) => recentPages?.has(id)) &&
        previous.weights.size === (args.switchWeights?.size ?? 0) &&
        [...previous.weights].every(([id, w]) => args.switchWeights?.get(id) === w)
      : recent.length === previous.recent.length && recent.every((id, i) => previous.recent[i] === id))
  ) {
    markTabURLs(previous.matches, needed, used)
    const leaders = previous.best.map((row) => ({ ...row, item: { ...row.item } }))
    return includeTitleMatches(leaders, previous.matches, historyGroups, split)
  }
  const scores = args.comparisons ?? new TabScores()
  const collected: TabMatches[] = []
  const splitCapacity = split ? MAX_PANES - (active?.pages.length ?? 1) : undefined
  for (const target of [
    space,
    ...data.spaces.filter((s) => s.id !== space.id && s.profileId === space.profileId && !split),
  ]) {
    const here = target.id === space.id
    // Favorites are shared by the Profile and have already been visited
    // in the current Space. Each live pane can be a distinct switch target.
    const index = tabIndex(data, target)
    const { rows, favorites } = index
    const comparisons = q ? scores.forSpace(index, q, typed, tokens, word, letters) : undefined
    const ranks = tabRanks(
      index,
      comparisons,
      here,
      currentId,
      splitCapacity,
      phrase,
      recency,
      recentPages,
      weights,
      choice,
    )
    // forSpace reuses the named buffer on the next query, even when a
    // different workspace shares this Space. Keep the saved choice intact.
    const named = reuse ? comparisons?.named.slice() : comparisons?.named
    const match = { index, ranks, named, target, here }
    collected.push(match)
    for (let i = here ? 0 : favorites; i < rows.length; i++) {
      const rank = ranks[i]
      if (!rank) continue
      if (best.length >= limit && rank <= best[limit - 1].score) continue
      const entry = tabCandidate(match, i, split)
      const { group } = entry
      if (group) {
        const old = best.findIndex((row) => row.group === group)
        if (old >= 0) {
          if (best[old].score >= rank) continue
          best.splice(old, 1)
        }
      }
      let at = best.length
      while (at > 0 && best[at - 1].score < rank) at--
      best.splice(at, 0, entry)
      if (best.length > limit) best.pop()
    }
  }
  markTabURLs(collected, needed, used)
  // A nearly empty active Space can still search a large Profile.
  if (reuse && collected.reduce((sum, { ranks }) => sum + ranks.length, 0) >= 256) {
    reuse.set(data, {
      space,
      currentId,
      query: q,
      typed,
      phrase,
      split,
      recent: q ? [] : recent.slice(),
      weights: new Map(args.switchWeights),
      recentPages: new Set(recentPages),
      choice: memory?.choice,
      matches: collected,
      best: best.map((row) => ({ ...row, item: { ...row.item } })),
    })
  }
  return includeTitleMatches(best, collected, historyGroups, split)
}

// Arc's SearchNullStateProvider supplies local destinations for otherwise
// empty slots. Building these rows must not fetch their pages or favicons.
const startingPages = [
  ['The Browser Company', 'https://www.youtube.com/c/TheBrowserCompany'],
  [
    'Air Traffic Control',
    'https://resources.arc.net/hc/en-us/articles/19228064149143-Spaces-Distinct-Browsing-Areas',
  ],
  [
    'Tips for Organizing',
    'https://resources.arc.net/hc/en-us/categories/16435255982103-Features',
    'resources.arc.net/…5255982103-features',
  ],
  ['Help Center', 'https://resources.arc.net/'],
] as const

function initialResults(args: Query, rows: Result[]) {
  const { data, currentId, mode, openingPage } = args
  const tab = tabById(data, currentId)
  const result: Result[] = []
  const seen = new Set<string>()
  if (mode === 'location' && tab && openingPage && activePage(tab).id === openingPage) {
    // The title describes the row, while Return and Copy still target the
    // selected pane's literal address. The field keeps its original value.
    const page = activePage(tab)
    const currentTitles = tab.name ? [tab.name] : tab.pages.map(pageLabel)
    result.push({
      kind: 'address',
      title: currentTitles.join(' / '),
      currentTitles,
      url: page.url,
      favicon: page.favicon,
    })
    for (const pane of tab.pages) seen.add(pane.url)
  }
  for (const row of rows) {
    const url = row.kind === 'tab' ? row.page.url : row.kind === 'history' ? row.url : undefined
    if (url && seen.has(url)) continue
    if (url) seen.add(url)
    result.push(row)
    if (result.length === 5) return result
  }
  const action = commandsById.get('contact')!
  const title = actionTitle(args, action)
  if (title) result.push({ kind: 'command', action, title })
  for (const [title, url, display] of startingPages) {
    if (result.length >= 5) break
    if (!seen.has(url))
      result.push({
        kind: 'address',
        url,
        title,
        subtitle: display ?? suggestionAddress(url, true).toLowerCase(),
      })
  }
  return result
}

export function matches(args: Query): Result[] {
  if (args.site === chatSite && args.maxDisabledByPolicy) return []
  const { data, space, currentId, input, mode, history, suggestions, site, memory } = args
  const profile = profileFor(
    data,
    space,
    args.windowMode === 'little' ? { mode: 'little', profileId: args.littleProfile } : undefined,
  )
  const actionText = !site ? actionQuery(input, mode) : undefined
  const actionsOnly = args.actionsOnly || actionText !== undefined
  const q = (actionText ?? input).trim()
  if (fileHint(q) && !actionsOnly && mode !== 'move') {
    const action = commandsById.get('openFile')!
    return [{ kind: 'command', action, title: action.title, trailing: 'Choose File' }]
  }
  if (/^arc:\/\/share\//i.test(q)) {
    if (!isShareURL(q) || actionsOnly || mode === 'move') return []
    return [{ kind: 'address', url: q, title: displayURL(q), trailing: 'Open in Arc Rebuilt' }]
  }
  if (!site && !actionsOnly && mode !== 'move') {
    const link = typedLink(profile, args.windowMode, q)
    if (link) {
      const target = link.target
      if (link.type === 'unsupported')
        return [{ kind: 'protocol', target, title: 'This link can’t be opened' }]
      if (link.type === 'web')
        return [{ kind: 'protocol', target, title: 'Open ' + link.label + ' link', trailing: target }]
      return [{ kind: 'protocol', target, title: 'Open ' + link.label + ' link', trailing: 'Open App' }]
    }
  }
  const options: Array<{ score: number; item: Result }> = []
  const add = (score: number, item: Result) => {
    if (score <= 0) return
    if (q && memory?.choice && memory.choice === resultKey(item)) score += 155
    options.push({ score, item })
  }
  const ranked = () => options.sort((a, b) => b.score - a.score).map(({ item }) => item)
  const split = mode === 'split' || mode === 'vertical'
  const moving = mode === 'move'
  const active = tabById(data, currentId)
  const pinned = active && activePage(active).home
  const destination = folderSearch(q, moving)
  const browser = (args.windowMode ?? 'browser') === 'browser'
  const allSpaces = actionsOnly && browser && !q && !moving
  if (!site && !split && (q || moving || allSpaces) && args.windowMode !== 'blank') {
    for (const target of data.spaces) {
      if (moving) {
        add(matchScore(q, target.name), {
          kind: 'move',
          id: target.id,
          icon: target.icon,
          title: target.name,
          trailing: 'Move to Space',
        })
      } else if (target.id !== space.id && args.windowMode !== 'little') {
        const focusTitle = 'Focus on '
        const byName = matchScore(q, target.name)
        const byAction = /^focus\b/i.test(q) ? matchScore(q, focusTitle + target.name) : 0
        const focusScore = Math.max(byName, byAction)
        add(allSpaces ? 0.5 : !actionsOnly && q.length < 2 ? Math.min(58, focusScore) : focusScore, {
          kind: 'space',
          id: target.id,
          icon: target.icon,
          title: focusTitle,
          trailing: target.name,
        })
        if (active) {
          const moveTitle = 'Move to ' + (pinned ? 'Pinned' : 'Today') + ' in '
          const score = Math.max(
            matchScore(q, moveTitle + target.name),
            matchScore(q, 'move to ' + target.name),
          )
          if (score >= 40)
            add(score + 2, {
              kind: 'move',
              id: target.id,
              icon: target.icon,
              title: moveTitle,
              trailing: target.name,
            })
        }
      }
      // In Actions a named pin target and a generic Move are separate
      // choices. A plain Move follows the current tab's pinned state.
      if (browser && active && !moving && !args.menu?.peek && !args.menu?.selection) {
        const unpin = target.id === space.id && pinned
        const title = unpin ? 'Move to Today in ' : 'Pin to '
        const requested = unpin ? /^move(?:\s|$)/i.test(q) : destination.pin && !destination.empty
        const score = allSpaces ? 0.5 : requested ? matchScore(q, title + target.name) : 0
        if (allSpaces || score >= 40)
          add(score, {
            kind: 'move',
            zone: unpin ? 'today' : 'pinned',
            id: target.id,
            icon: target.icon,
            title,
            trailing: target.name,
          })
      }
      if (allSpaces || args.windowMode === 'little') continue
      if (destination.pin && !active) continue
      for (const folder of tabIndex(data, target).folders) {
        const score = destination.score(folder) || (moving ? matchScore(q, folder.name) : 0)
        if (!score) continue
        const base = {
          id: folder.id,
          spaceId: target.id,
          kind: 'folder' as const,
          folderName: folder.name,
        }
        if (!moving && !destination.pin)
          add(score + 1, { ...base, pin: false, title: 'Open ' + folder.path })
        if ((moving || active) && !destination.open)
          add(score, {
            ...base,
            pin: true,
            title: moving ? folder.path : 'Pin to ' + folder.path,
            trailing: moving ? 'Move to Folder' : undefined,
          })
      }
    }
  }
  if (moving) return ranked()
  const pinTarget = (item: Result) =>
    (item.kind === 'folder' && item.pin) || (item.kind === 'move' && item.zone === 'pinned')
  if (destination.pin && options.some(({ item }) => pinTarget(item))) {
    // The full folder list is scrollable. Keep a plain search available,
    // with an unfiltered “Pin to” always starting on that search.
    const url = !actionsOnly && navigateTo(q, profile)
    if (url) add(84, { kind: 'search', url, title: q, trailing: searchProvider(profile)?.name })
    const targets = ranked().filter((row) => pinTarget(row) || row.kind === 'search')
    if (destination.empty && url) {
      const index = targets.findIndex((row) => row.kind === 'search')
      if (index > 0) targets.unshift(...targets.splice(index, 1))
    }
    return targets
  }
  const sites = !site && !actionsOnly && args.complete !== false ? localSites(q) : []
  if (!site && !split && (actionsOnly || q)) {
    const completingKeyword =
      sites.length > 0 && matchProfileSite(profile, q)?.keyword.toLowerCase() === sites[0].host
    const learned = (id: string) => {
      const count = memory?.usage[id] ?? 0
      // Arc gives a typed match its usage boost after the second run.
      // The unfiltered Actions picker still shows the last command, and
      // an explicit choice for this exact query is applied separately.
      if (q && count < 2) return 0
      const weight = Math.log2(1 + count) + (memory?.activity?.[id] ?? 0)
      return q ? 3 + Math.min(3, weight / 4) : weight
    }
    if (args.windowMode !== 'incognito') {
      for (const item of args.extensions ?? []) {
        if (!item.action && !item.options) continue
        const title = 'Extension: ' + item.name
        const weight = learned('extension:' + item.id)
        const match = Math.max(matchScore(q, item.name), matchScore(q, title) * 0.95)
        if (!match) continue
        const score = q ? match + weight : weight ? 10 + weight : 1
        add(!actionsOnly && q.length < 3 ? Math.min(score, 58) : score, {
          kind: 'extension',
          item,
          title,
        })
      }
    }
    const phrase = q.toLowerCase()
    for (const action of commandBarActions) {
      if (!actionsOnly && scopeOnlyCommands.has(action.id)) continue
      const title = actionTitle(args, action)
      if (!title) continue
      if (
        (action.id === 'clearSiteCache' || action.id === 'clearSiteCookies') &&
        q &&
        !title.toLowerCase().startsWith(q.toLowerCase())
      )
        continue
      if (
        (action.id === 'undo' || action.id === 'redo') &&
        q &&
        !action.id.startsWith(q.toLowerCase()) &&
        !q.toLowerCase().startsWith(action.id + ' ')
      )
        continue
      const weight = learned(action.id)
      const aliases =
        action.id === 'favorite'
          ? title === 'Unfavorite Tab'
            ? 'remove from favorites'
            : 'add to favorites star'
          : (action.aliases ?? '')
      const trigger = q ? phraseScore(action.id, phrase, actionsOnly) : 0
      let score = q
        ? Math.max(
            matchScore(q, title),
            barTitles[action.id] ? matchScore(q, action.title) : 0,
            matchScore(q, aliases) * 0.9,
            trigger,
          )
        : 1
      if (!score) continue
      if (q) {
        // A prefix that covers more of a title is a closer match. The
        // small menu preference resolves near ties without making a
        // short query like “copy” prefer Copy Arc Info over Copy URL.
        if (title.toLowerCase().startsWith(phrase))
          score += phrase.length / title.length + (trigger ? 0.25 : 0)
        score += (commandPreference.get(action.id) ?? 0) / 16
      }
      // Typing “history” offers View History above the literal search.
      if (q && title.toLowerCase() === 'view ' + q.toLowerCase()) score = 112
      if (q && action.id === 'clearSiteCache') score += 1
      if (phrase === 'new' && action.id === 'split') score = 94
      // Service names alone are usually navigation requests. Typing
      // "New…" or entering Actions makes document creation intentional.
      if (action.id.startsWith('create:') && !actionsOnly && !/^new\b/i.test(q))
        score = Math.min(score, 76)
      // A partial preferences command should not interrupt an active
      // shortcut's inline host, e.g. li → lin → link → linkedin.com.
      // Keep explicitly picked, learned and fully typed commands ahead.
      if (completingKeyword && !weight && action.id.startsWith('settings:') && score < 120)
        score = Math.min(score, 77)
      const priority = startingActions.indexOf(action.id)
      if (!q) score += weight ? 9 + weight : priority < 0 ? 0 : 5 - priority
      else if (/^spl(?:i|it)?$/i.test(q) && splitActions.includes(action.id))
        score = 100 - splitActions.indexOf(action.id)
      else if (q) score += weight
      // The default result of a short web query must not accidentally
      // execute a command like Close Window, Clear Archive or Quit.
      if (!actionsOnly && q.length < 3) score = Math.min(score, 58)
      add(score, { kind: 'command', title, action })
    }
  }
  if (actionsOnly) return ranked()
  const shortcut = !site && fixedShortcut(profile.searches, q)
  const device = !site && !shortcut ? memory?.device : undefined
  const typed = device ?? (q ? navigateTo(q, profile, site) : null)
  if (site) {
    const literal: Result[] = typed
      ? [{ kind: 'search', url: typed, title: q, trailing: site.name }]
      : []
    if (!args.siteVisits || site === chatSite || site.inactive || args.windowMode === 'incognito')
      return literal
    const previous: (Result & { kind: 'search' })[] = []
    const prefix = searchText(q)
    let exact = false
    for (const entry of recentSearches(args.siteVisits, q)) {
      if (searchText(entry.term) === prefix) {
        exact = true
        continue
      }
      const url = navigateTo(entry.term, profile, site)
      if (!url || !webURL(url)) continue
      previous.push({
        kind: 'search',
        title: q ? entry.term : entry.title,
        siteTerm: entry.term,
        url,
        trailing: site.name,
      })
    }
    // A selected suffix is safe to accept with Return. If the user
    // deletes it or pastes a literal, preserve that explicit edit.
    return exact ||
      args.complete === false ||
      input !== q ||
      (q && !siteCompletion(q, previous[0]?.siteTerm))
      ? [...literal, ...previous]
      : [...previous, ...literal]
  }
  const address = device ?? asAddress(q)
  const used = new Set<string>()
  const regular = !args.windowMode || args.windowMode === 'browser' || args.windowMode === 'blank'
  const saved = q && regular ? (args.bookmarks ?? []) : []
  const provider = typed && !address ? searchProvider(profile) : undefined
  const previous =
    regular && provider && args.searches?.template === provider.template ? args.searches.visits : []
  const needed = new Set(history.map((row) => row.url))
  for (const entry of previous) for (const url of entry.urls) needed.add(url)
  for (const row of saved) needed.add(row.url)
  for (const item of suggestions) if (typeof item !== 'string' && 'url' in item) needed.add(item.url)
  if (typed) needed.add(typed)
  for (const { host, url } of sites) {
    needed.add(url)
    needed.add('https://www.' + host + '/')
  }
  const phrase = !split && !!typed && !address && /\s/.test(q)
  options.push(...bestTabs(args, q, typed, used, needed, phrase, saved))
  const historyQuery = searchText(q)
  const international = nonASCII.test(historyQuery)
  const historyTokens = historyQuery.split(/\s+/)
  function pageScore(row: CommandBookmark | HistoryEntry) {
    const title = searchText(row.title)
    const url = searchText(row.url)
    const alias = international ? internationalHost(row.url) : ''
    return Math.max(
      scoreText(historyQuery, searchText(displayURL(row.url)), historyTokens),
      scoreText(historyQuery, title, historyTokens),
      scoreText(historyQuery, url, historyTokens) * 0.8,
      alias ? scoreText(historyQuery, alias, historyTokens) : 0,
      acrossFields(historyTokens, title, url, alias),
    )
  }
  for (const row of saved) {
    if (used.has(row.url) || typed === row.url) continue
    const score = pageScore(row)
    if (!score) continue
    used.add(row.url)
    add((phrase ? phraseRank(score) : score) + 1, {
      kind: 'bookmark',
      ...row,
      title: row.title || displayURL(row.url),
      subtitle: suggestionAddress(row.url, true),
      trailing: 'Bookmark',
    })
  }
  // A previous search can have a page title unrelated to its query. Only
  // offer the term under the same template, below the literal search. Use
  // the active provider to rebuild the URL and skip duplicate suggestions.
  const offered = new Set<string>()
  let exactSearch: string[] | undefined
  for (const entry of previous) {
    const key = searchText(entry.term)
    if (!key.startsWith(historyQuery) || entry.urls.some((url) => used.has(url)) || offered.has(key))
      continue
    const url = searchURL(entry.term, profile)
    if (!url || used.has(url)) continue
    offered.add(key)
    for (const address of entry.urls) used.add(address)
    used.add(url)
    if (key === historyQuery) {
      exactSearch = entry.urls
      continue
    }
    add(80 - offered.size, {
      kind: 'search',
      title: entry.term,
      url,
      previousURLs: entry.urls,
      trailing: provider?.name,
    })
  }
  const visits = q
    ? historyPriorities(history, Date.now(), args.mostVisited)
    : history.map((row) => ({ row, bonus: Math.min(7, row.visits) }))
  for (const [i, { row, bonus }] of visits.entries()) {
    if (used.has(row.url) || typed === row.url) continue
    used.add(row.url)
    const score = q ? pageScore(row) : 42 - i
    if (score)
      add((phrase ? phraseRank(score) : score) - 3 + bonus, {
        kind: 'history',
        title: row.title || displayURL(row.url),
        subtitle: suggestionAddress(row.url, true),
        url: row.url,
        favicon: row.favicon,
      })
  }
  const answer = calculate(q)
  if (answer) add(180, { kind: 'answer', value: answer, title: answer, subtitle: q, trailing: 'Copy' })
  // Root visits and live tabs win over a generic host. Keep the original
  // URL intact, even when the root was visited on the www subdomain.
  for (const [i, site] of sites.entries()) {
    if (used.has(site.url) || used.has('https://www.' + site.host + '/')) continue
    used.add(site.url)
    add(i ? 81 - i : 87, {
      kind: 'address',
      url: site.url,
      title: site.title ?? site.host,
      subtitle: site.title ? site.host : undefined,
      trailing: 'Go to URL',
    })
  }
  if (typed && address === typed && (!used.has(typed) || split || mode === 'location')) {
    const visit = device && history.find((item) => item.url === device)
    add(
      150,
      visit
        ? {
            kind: 'history',
            url: typed,
            title: visit.title || q,
            subtitle: suggestionAddress(typed, true),
            favicon: visit.favicon,
          }
        : { kind: 'address', url: typed, title: q, trailing: 'Go to URL' },
    )
  } else if (typed && !address) {
    add(84, {
      kind: 'search',
      url: typed,
      title: q,
      trailing: provider?.name,
      ...(exactSearch && { previousURLs: exactSearch }),
    })
    for (const [i, word] of suggestions.entries()) {
      if (typeof word !== 'string') {
        if ('calculator' in word) {
          // A late answer must not take Return away from the typed
          // search or replace a local calculation.
          if (!answer && !provider?.site && profile.engine === 'Google')
            add(83, {
              kind: 'answer',
              value: word.calculator,
              title: word.calculator,
              subtitle: 'Google Calculator',
              trailing: 'Copy',
            })
          continue
        }
        const { url, title } = word
        if (used.has(url) || !webURL(url)) continue
        used.add(url)
        add(64 - i, {
          kind: 'address',
          title: suggestionAddress(url),
          url,
          subtitle: title,
          trailing: 'Go to URL',
        })
        continue
      }
      const key = searchText(word)
      if (key === historyQuery || offered.has(key)) continue
      offered.add(key)
      const url = searchURL(word, profile)
      if (url) add(64 - i, { kind: 'search', title: word, url, trailing: provider?.name })
    }
  }
  const result = distinctPages(ranked(), memory?.choice)
  if (shortcut) {
    // An exact keyword outranks a remembered result. Avoid showing a
    // second row for the very same URL in history or the open tabs.
    const duplicate = result.findIndex((r) =>
      r.kind === 'tab'
        ? r.page.url === shortcut.url
        : (r.kind === 'history' || r.kind === 'bookmark' || r.kind === 'address') &&
          r.url === shortcut.url,
    )
    if (duplicate >= 0) result.splice(duplicate, 1)
    result.unshift({
      kind: 'address',
      ...shortcut,
      subtitle: suggestionAddress(shortcut.url, true),
      trailing: 'Go to URL',
    })
  } else if (device) {
    // An earlier pick for this word may be a search or a visit with
    // extra parameters. An exact device address takes precedence.
    const index = result.findIndex((row) => resultKey(row) === device)
    if (index > 0) result.unshift(...result.splice(index, 1))
  }
  // A Space prefix can outrank a page title. Preserve explicit picks,
  // inline addresses, and actions the user named directly.
  const first = result[0]
  if (
    first &&
    q.length >= 2 &&
    !address &&
    memory?.choice !== resultKey(first) &&
    (first.kind === 'history' ||
      first.kind === 'bookmark' ||
      first.kind === 'tab' ||
      first.kind === 'search' ||
      first.kind === 'folder')
  ) {
    const url =
      first.kind === 'tab'
        ? first.page.url
        : first.kind === 'history' || first.kind === 'bookmark'
          ? first.url
          : undefined
    if (args.complete === false || !completeAddress(q, url)) {
      const focus = result.findIndex(
        (r) => r.kind === 'space' && r.trailing?.toLowerCase().startsWith(q.toLowerCase()),
      )
      if (focus > 0) result.unshift(...result.splice(focus, 1))
    }
  }
  // A run of previously visited pages can fill all the visible rows.
  // Reserve one for a named command. Keep live tabs, explicit picks and
  // inline addresses selected, with the typed search directly below.
  const lead = result[0]
  if (
    !split &&
    q.length >= 3 &&
    !address &&
    (lead?.kind === 'history' || lead?.kind === 'bookmark' || lead?.kind === 'tab')
  ) {
    const prefix = q.toLowerCase()
    const index = result.findIndex((r) =>
      r.kind === 'extension'
        ? r.item.name.toLowerCase().startsWith(prefix)
        : r.kind === 'command' &&
          (r.title.toLowerCase().startsWith(prefix) || (prefix === 'new' && r.action.id === 'split')),
    )
    if (index > 0) {
      const keep =
        lead.kind === 'tab' ||
        memory?.choice === resultKey(lead) ||
        lead.title.toLowerCase() === prefix ||
        (args.complete !== false && completeAddress(q, lead.url))
      result.splice(keep ? 1 : 0, 0, ...result.splice(index, 1))
    }
  }
  // Developer Mode offers Search for a literal URL. Add it after ranking,
  // so past search choices can never send an address to the provider by
  // default. Only selecting the second row will open its generated URL.
  if (
    args.developer &&
    mode === 'location' &&
    first?.kind === 'address' &&
    first.url === address &&
    webURL(q)
  ) {
    const url = searchURL(q, profile)
    if (url && url !== address) {
      result[0] = { ...first, trailing: undefined }
      result.splice(1, 0, { kind: 'search', title: q, url, trailing: searchProvider(profile)?.name })
    }
  }
  // A single-label name can still be searched explicitly. Never turn
  // a previous choice of that search into an automatic provider request.
  if (device && !asAddress(q)) {
    const url = searchURL(q, profile)
    if (url && url !== device) {
      const duplicate = result.findIndex((row) => resultKey(row) === url)
      if (duplicate >= 0) result.splice(duplicate, 1)
      result.splice(1, 0, { kind: 'search', title: q, url, trailing: searchProvider(profile)?.name })
    }
  }
  const whatYouTyped = result.findIndex((r) => r.kind === 'search' && r.title === q)
  if (whatYouTyped > 1) result.splice(1, 0, ...result.splice(whatYouTyped, 1))
  // Include a local Ask row after the query and first suggestion. Never
  // select it by default, promote it via history, or treat URLs as prompts.
  if (
    maxEnabled(args, 'chatGPT') &&
    whatYouTyped !== -1 &&
    !answer &&
    !address &&
    !/^(?:\w+:|\/)|[@\\]/.test(q) &&
    (q.includes(' ') || /[?？]$/.test(q))
  ) {
    const url = navigateTo(q, profile, chatSite)
    if (url) result.splice(2, 0, { kind: 'search', chat: true, title: q, url, trailing: 'Ask ChatGPT' })
  }
  if (!q && !split) {
    if ((mode === 'location' || mode === 'new') && args.windowMode !== 'little')
      return initialResults(args, result)
    for (const id of [
      'newSpace',
      'newFolder',
      'split',
      'library',
      'shortcuts',
      'settings',
      'help',
      'history',
    ]) {
      if (result.length >= 5) break
      const action = commandsById.get(id)!
      const title = actionTitle(args, action)
      if (title) result.push({ kind: 'command', title, action })
    }
  }
  return result.slice(0, q ? 15 : 5)
}
