import { allowsPageCommand, type PageMenu } from './pageCommands'
import { pageLabel } from './tabTitles'
import { activeBoost } from './boost'
import type { ExtensionInfo } from './bridge'
import { fileHint, localFile } from './localFile'
import { commandsById, commandBarActions, type Command } from './commands'
import { calculate } from './calculator'
import { chatSite, completeAddress, popularAddress } from './search'
import type { HistoryEntry, ID, Mode, Page, SiteSearch, Space, Workspace } from './types'
import { asAddress, displayURL, hostOf, isShareURL, navigateTo } from './urls'
import { activePage, MAX_PANES, MAX_FAVORITES, profileFor, tabById, tabsIn, titleOf } from './workspace'

type Base = { title: string; subtitle?: string; trailing?: string }
export type Result = Base &
  (
    | { kind: 'extension'; item: ExtensionInfo }
    | { kind: 'command'; action: Command }
    | { kind: 'space' | 'move'; id: ID; icon: string }
    | { kind: 'tab'; id: ID; page: Page; icon?: string; spaceId: ID }
    | { kind: 'history' | 'address' | 'search'; url: string; favicon?: string; chat?: boolean }
    | { kind: 'folder'; id: ID; spaceId: ID; pin: boolean }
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
  if (row.kind === 'tab') return suggestionAddress(row.page.url)
  if (row.kind === 'history' || row.kind === 'address') return suggestionAddress(row.url)
  if ((row.kind === 'space' || row.kind === 'move') && row.trailing && row.title.endsWith(' '))
    return row.title + row.trailing
  return row.title
}
export function matchScore(needle: string, haystack: string) {
  const hay = haystack.toLowerCase()
  const q = needle.toLowerCase()
  if (!q) return 1
  if (hay === q) return 120
  if (hay.startsWith(q)) return 90 + Math.min(q.length, 10)
  if (hay.includes(' ' + q)) return 72
  if (hay.includes(q)) return 54
  const tokens = q.split(/\s+/)
  if (tokens.length > 1 && tokens.every((w) => hay.includes(w))) return 40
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

// Arc 1.177 groups repeat visits to the same named item on these hosts
// even when its path changes (e.g. a Figma document at different nodes).
const groupByTitle = new Set([
  'figma.com',
  'maps.google.com',
  'notion.so',
  'app.notion.com',
  'zoom.us',
  'opentable.com',
  'zillow.com',
  'github.com',
  'app.mode.com',
  'console.cloud.google.com',
])

function distinctPages(rows: Result[], choice?: string) {
  const keep = new Map<string, Result>()
  const skipped = new Set<Result>()
  for (const row of rows) {
    if (row.kind !== 'history' && row.kind !== 'tab') continue
    const host = hostOf(row.kind === 'tab' ? row.page.url : row.url)
    if (!row.title || !groupByTitle.has(host)) continue
    const key = host + '\n' + row.title.trim().toLowerCase()
    const previous = keep.get(key)
    // Prefer a live tab over another visit, except for an explicit pick.
    if (!previous) keep.set(key, row)
    else if (row.kind === 'tab' && previous.kind === 'history' && previous.url !== choice) {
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

interface Query {
  data: Workspace
  space: Space
  currentId?: ID
  input: string
  mode: ResultMode
  history: HistoryEntry[]
  recent: ID[]
  suggestions: string[]
  extensions?: ExtensionInfo[]
  site?: SiteSearch
  actionsOnly: boolean
  windowMode?: Mode
  menu?: PageMenu
  edits?: { undo?: string; redo?: string }
  fullscreen?: boolean
  promotionTarget?: ID
  littleProfile?: ID
  layout?: { sidebarHidden: boolean; toolbar: boolean; collapsed?: Record<ID, boolean> }
  memory?: { choice?: string; usage: Record<string, number> }
  complete?: boolean
}

export function resultKey(result: Result) {
  switch (result.kind) {
    case 'extension':
      return 'extension:' + result.item.id
    case 'command':
      return 'action:' + result.action.id
    case 'space':
    case 'move':
      return result.kind + ':' + result.id
    case 'folder':
      return (result.pin ? 'pin:' : 'open:') + result.id
    case 'tab':
      return result.page.url
    case 'history':
    case 'address':
      return result.url
    case 'search':
      return result.chat ? '' : 'search'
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
const startingActions = ['close', 'closeWindow', 'sidebar', 'nextTab', 'reopen']
const splitActions = ['split', 'splitTop', 'splitLeft', 'splitRight', 'splitBottom']
function actionTitle(args: Query, action: Command) {
  const { id } = action
  const tab = tabById(args.data, args.currentId)
  if (id === 'undo' || id === 'redo') {
    const label = args.edits?.[id]
    if (!label || args.menu?.easel) return
    return action.title + ' ' + label
  }
  if (args.menu && !allowsPageCommand(id, args.menu, args.windowMode === 'little')) return
  if (id === 'newTab' || id === 'location' || (id === 'gptMessage' && !args.data.settings.chatGPT))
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
  if (mode !== 'browser' && regularOnly.has(id)) return
  if (mode === 'incognito' && incognitoDisabled.has(id)) return
  if (mode === 'blank' && id === 'moveTo') return
  if (little && littleDisabled.has(id)) return
  if ((!tab || peek) && tabOnly.has(id)) return
  if (!tab && !(little && args.promotionTarget) && pageRequired.has(id)) return
  if (splitRequired.has(id) && (peek || !tab || tab.pages.length < 2)) return
  if (
    tab &&
    tab.pages.length >= MAX_PANES &&
    (splitActions.includes(id) || id === 'vertical' || id === 'noteSplit')
  )
    return
  if (id === 'clearToday' && !args.space.today.length) return
  if (id === 'clearArchive' && !args.data.archive.length) return
  if (id === 'moveTo' && args.data.spaces.length === 1 && !args.space.pinned.length) return
  if (id === 'boost' && (!args.data.settings.boosts || (args.menu && !args.menu.web))) return
  if (id === 'captureVisible' && args.menu && !(args.menu.web || args.menu.file)) return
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
    const collapsed = args.layout?.collapsed?.[args.space.id] ?? args.space.collapsed
    if (!args.space.pinned.length || (id === 'expandPins') !== collapsed) return
  }
  if (id === 'sidebar') return args.layout?.sidebarHidden ? 'Show Sidebar' : 'Hide Sidebar'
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
  return action.title
}

function folders(data: Workspace, space: Space) {
  const targets: { id: ID; name: string; path: string }[] = []
  function visit(ids: ID[], prefix: string) {
    for (const id of ids) {
      const folder = data.items[id]
      if (folder?.kind !== 'folder') continue
      const path = prefix + ' / ' + folder.name
      targets.push({ id, name: folder.name, path })
      visit(folder.children, path)
    }
  }
  visit(space.pinned, space.name)
  return targets
}
export function matches(args: Query): Result[] {
  const { data, space, currentId, input, mode, history, recent, suggestions, site, memory } = args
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
  if (!site && !split && (q || moving) && args.windowMode !== 'blank') {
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
        add(!actionsOnly && q.length < 2 ? Math.min(58, focusScore) : focusScore, {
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
      if (args.windowMode === 'little') continue
      for (const folder of folders(data, target)) {
        const match = q.replace(/^(?:open|pin to) +/i, '')
        const score = matchScore(match, folder.name)
        if (score < 40 && !moving) continue
        const base = { id: folder.id, spaceId: target.id, kind: 'folder' as const }
        if (!moving && !/^pin to /i.test(q))
          add(score + 1, { ...base, pin: false, title: 'Open ' + folder.path })
        if ((moving || active) && !/^open /i.test(q))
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
  if (!site && !split && (actionsOnly || q)) {
    if (args.windowMode !== 'incognito') {
      for (const item of args.extensions ?? []) {
        if (!item.action && !item.options) continue
        const title = 'Extension: ' + item.name
        const count = memory?.usage['extension:' + item.id] ?? 0
        const match = Math.max(matchScore(q, item.name), matchScore(q, title) * 0.95)
        if (!match) continue
        const score = q ? match + Math.min(6, Math.log2(1 + count)) : count ? 11 + Math.log2(count) : 1
        add(!actionsOnly && q.length < 3 ? Math.min(score, 58) : score, {
          kind: 'extension',
          item,
          title,
        })
      }
    }
    for (const action of commandBarActions) {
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
      const count = memory?.usage[action.id] ?? 0
      const aliases =
        action.id === 'favorite'
          ? title === 'Unfavorite Tab'
            ? 'remove from favorites'
            : 'add to favorites star'
          : (action.aliases ?? '')
      let score = q ? Math.max(matchScore(q, title), matchScore(q, aliases) * 0.9) : 1
      if (!score) continue
      // Typing “history” offers View History above the literal search.
      if (q && title.toLowerCase() === 'view ' + q.toLowerCase()) score = 112
      if (q && action.id === 'clearSiteCache') score += 1
      // Service names alone are usually navigation requests. Typing
      // "New…" or entering Actions makes document creation intentional.
      if (action.id.startsWith('create:') && !actionsOnly && !/^new\b/i.test(q))
        score = Math.min(score, 76)
      const priority = startingActions.indexOf(action.id)
      if (!q) score += count ? 10 + Math.log2(count) : priority < 0 ? 0 : 5 - priority
      else if (/^spl(?:i|it)?$/i.test(q) && splitActions.includes(action.id))
        score = 100 - splitActions.indexOf(action.id)
      else if (q) score += Math.min(6, Math.log2(1 + count))
      // The default result of a short web query must not accidentally
      // execute a command like Close Window, Clear Archive or Quit.
      if (!actionsOnly && q.length < 3) score = Math.min(score, 58)
      add(score, { kind: 'command', title, action })
    }
  }
  if (actionsOnly) return ranked()
  const typed = q ? navigateTo(q, profile, site) : null
  if (site) return typed ? [{ kind: 'search', url: typed, title: q, trailing: site.name }] : []
  const address = asAddress(q)
  const used = new Set<string>()
  const recency = new Map(recent.map((id, i) => [id, 70 - i]))
  if (args.windowMode !== 'little')
    for (const target of [
      space,
      ...data.spaces.filter((s) => s.id !== space.id && s.profileId === profile.id && !split),
    ]) {
      const here = target.id === space.id
      // Favorites are shared by the Profile and have already been visited
      // in this Space. Each live pane can be a distinct switch target.
      for (const id of tabsIn(data, target, false, here)) {
        const tab = tabById(data, id)!
        const multiple = tab.pages.length > 1
        if (id === currentId && (!q || !multiple || split)) continue
        if (split && (active?.pages.length ?? 1) + tab.pages.length > MAX_PANES) continue
        const selected = activePage(tab)
        const name = q && tab.name && id !== currentId ? matchScore(q, tab.name) : 0
        for (const page of tab.pages) {
          const primary = page === selected
          if (primary ? id === currentId : !q) continue
          const label = pageLabel(page)
          const pageScore = q
            ? Math.max(
                matchScore(q, label),
                label === page.title ? 0 : matchScore(q, page.title),
                matchScore(q, displayURL(page.url)),
                matchScore(q, page.url) * 0.76,
                typed === page.url ? 140 : 0,
              )
            : (recency.get(id) ?? (tab.sleeping ? 8 : 19))
          const byName = primary && name > 0 && name >= pageScore
          const score = byName ? name + (name >= 90 ? 9 : 0) : pageScore
          if (!score) continue
          used.add(page.url)
          add(score + (q ? 5 : 0), {
            kind: 'tab',
            id,
            page,
            icon: !multiple || byName || !q ? tab.icon : undefined,
            title: !multiple || byName || !q ? titleOf(tab) : label,
            subtitle: multiple && !here ? target.name : undefined,
            spaceId: target.id,
            trailing: split
              ? 'Add to Split'
              : multiple
                ? 'Switch to Split View'
                : here
                  ? 'Switch to Tab'
                  : target.name,
          })
        }
      }
    }
  for (const [i, row] of history.entries()) {
    if (used.has(row.url) || typed === row.url) continue
    used.add(row.url)
    const score = q
      ? Math.max(
          matchScore(q, displayURL(row.url)),
          matchScore(q, row.title),
          matchScore(q, row.url) * 0.8,
        )
      : 42 - i
    if (score)
      add(score - 3 + Math.min(7, row.visits), {
        kind: 'history',
        title: row.title || displayURL(row.url),
        subtitle: suggestionAddress(row.url, true),
        url: row.url,
        favicon: row.favicon,
      })
  }
  const answer = calculate(q)
  if (answer) add(180, { kind: 'answer', value: answer, title: answer, subtitle: q, trailing: 'Copy' })
  const domain = args.complete === false ? undefined : popularAddress(q)
  // Root visits and live tabs win over a generic host. Keep the original
  // URL intact, even when the root was visited on the www subdomain.
  if (domain && !used.has(domain.url) && !used.has('https://www.' + domain.host + '/'))
    add(87, { kind: 'address', url: domain.url, title: domain.host, trailing: 'Go to URL' })
  if (typed && address === typed && (!used.has(typed) || split || mode === 'location'))
    add(150, { kind: 'address', url: typed, title: q, trailing: 'Go to URL' })
  else if (typed && !address) {
    add(84, { kind: 'search', url: typed, title: q, trailing: profile.engine })
    for (const [i, word] of suggestions.entries()) {
      if (word.toLowerCase() === q.toLowerCase()) continue
      const url = navigateTo(word, profile)
      if (url) add(64 - i, { kind: 'search', title: word, url })
    }
  }
  const result = distinctPages(ranked(), memory?.choice)
  // A Space prefix can outrank a page title. Preserve explicit picks,
  // inline addresses, and actions the user named directly.
  const first = result[0]
  if (
    first &&
    q.length >= 2 &&
    !address &&
    memory?.choice !== resultKey(first) &&
    (first.kind === 'history' ||
      first.kind === 'tab' ||
      first.kind === 'search' ||
      first.kind === 'folder')
  ) {
    const url = first.kind === 'tab' ? first.page.url : first.kind === 'history' ? first.url : undefined
    if (args.complete === false || !completeAddress(q, url)) {
      const focus = result.findIndex(
        (r) => r.kind === 'space' && r.trailing?.toLowerCase().startsWith(q.toLowerCase()),
      )
      if (focus > 0) result.unshift(...result.splice(focus, 1))
    }
  }
  const whatYouTyped = result.findIndex((r) => r.kind === 'search' && r.title === q)
  if (whatYouTyped > 1) result.splice(1, 0, ...result.splice(whatYouTyped, 1))
  // Include a local Ask row after the query and first suggestion. Never
  // select it by default, promote it via history, or treat URLs as prompts.
  if (
    data.settings.chatGPT &&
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
