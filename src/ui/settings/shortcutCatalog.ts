import {
  commandForBinding,
  keyFor,
  shortcutActions,
  shortcutText,
  type Command,
} from '../../shared/commands'
import type { Preferences } from '../../shared/types'

// Keep the actions from the shortcut editor together. Commands added by
// the rebuild are still assignable, after the familiar alphabetical list.
const descriptions: Record<string, string> = {
  split: 'Adds a new page to your current Split View.',
  close: 'Closes the tab or window that’s in focus.',
  blank: 'Creates a new blank window.',
  capture: 'Capture a part of the page, then save it or add it to an Easel.',
  captureFull: 'Capture full page.',
  portrait: 'Capture in Portrait Mode.',
  pictureInPicture: 'Opens a playing video in a floating window.',
  cast: 'Casts your current tab to an external screen.',
  clearArchive: 'Clears all tabs in the Archive.',
  clearToday: 'Moves all your unpinned tabs to the Archive.',
  removePane: 'Closes the Split View page that’s currently in focus.',
  copy: 'Copies the current URL to your clipboard without any trackers.',
  markdown: 'Copies a clean link with the page title in Markdown format.',
  quote: 'Copies a link to the text you’ve selected on the page.',
  switcher: 'Opens the tab switcher, where you can cycle through recent tabs.',
  reverseSwitcher: 'Cycles backwards through your most recent tabs.',
  cycleForward: 'Cycle forwards through tabs you’ve previously visited.',
  cycleBackward: 'Cycle backwards through tabs you’ve previously visited.',
  focusNextPane: 'Jumps to the next Split View page in your current window.',
  focusPreviousPane: 'Jumps to the previous Split View page in your current window.',
  devMode: 'Toggles developer mode on or off for the current site.',
  devtools: 'Opens the developer tools window.',
  source: 'Opens the page’s source in a new tab.',
  inspect: 'Opens the element inspector.',
  console: 'Opens the JavaScript console.',
  downloads: 'Opens the Downloads section of your Library.',
  fullscreen: 'Makes your current Arc window fill the entire screen.',
  findNext: 'Jumps to the next time your search query appears on the page.',
  findPrev: 'Jumps to the previous time your search query appears on the page.',
  hideArc: 'Hide all Arc windows.',
  hideOthers: 'Hide windows from other apps.',
  minimize: 'Minimizes the current window.',
  pasteMatch: 'Pastes the selected text and matches the current text styling.',
  findReplace: 'Finds text on a page with the option to replace it.',
  escape: 'Exit the current context. Such as closing a Peek window or exiting fullscreen.',
  find: 'Opens a search box to find words on the current page.',
  reveal: 'Reveals the current tab in your Sidebar.',
  forceReload: 'Refreshes the page and clears any local caching.',
  back: 'Goes back to the last page you visited in this tab.',
  forward: 'Goes forward to a page you previously visited in this tab.',
  jumpSelection: 'Jumps to the selected text on a page.',
  library: 'Opens your Library with Downloads, Captures, Easels and more.',
  manageSpaces: 'Opens the Space Manager, where you can rearrange your Spaces.',
  newEasel: 'Creates a new Easel for your images, drawings, and web pages.',
  newFolder: 'Creates a new folder for tabs, Easels, and Notes.',
  incognito: 'Creates a new incognito window.',
  newNote: 'Creates a new note.',
  noteSplit: 'Creates a new Note beside your current page.',
  newSpace: 'Creates a new Space for work, personal tabs, or anything else.',
  newTab: 'Creates a new tab.',
  newWindow: 'Creates a new window.',
  nextTab: 'Jumps to the next tab in your Sidebar.',
  moveHere: 'Opens your current Little Arc tab or Peek in this Space.',
  moveTo: 'Presents the Little Arc “Open In” Menu.',
  pin: 'Adds or removes the current tab from the pinned section of your Sidebar.',
  settings: 'Opens Arc preferences.',
  previousTab: 'Jumps to the previous tab in your Sidebar.',
  print: 'Prints the current page, or saves it as a PDF.',
  reload: 'Refreshes the current page.',
  reopen: 'Reopens the most recently closed tab.',
  resetSpace: 'Resets all your pinned tabs in the current Space.',
  muteAll: 'Mute loaded tabs in this Profile across windows.',
  unmuteAll: 'Unmute loaded tabs in this Profile. Site sound settings still apply.',
  save: 'Save the current page’s HTML, CSS, images, etc.',
  nextSpace: 'Slides to the next Space in your Sidebar.',
  previousSpace: 'Slides to the previous Space in your Sidebar.',
  separate: 'Separates the current page from Split View.',
  archive: 'Opens the Archive, where all your closed tabs live.',
  little: 'Open Little Arc window for quick searches.',
  sidebar: 'Shows or hides your Sidebar from the left edge of your window.',
  toolbar: 'Shows or hides the toolbar at the top of your window.',
  stop: 'Stops loading the current page.',
  findSelection: 'Opens a search box to find the words you’ve highlighted on the current page.',
  zoomIn: 'Increases the magnification of the current website.',
  zoomOut: 'Decreases the magnification of the current website.',
  collapseFolders: 'Collapse all folders in your current space.',
  expandFolders: 'Expand all folders in your current space.',
  duplicate: 'Duplicates selected tabs.',
  rename: 'Rename the current tab.',
  reset: 'Reset tab to original URL.',
  openExtensions: 'Open pinned extensions picker.',
  clearSiteCookies: 'Clear cookies and refresh the current page.',
  network: 'Opens the network inspector developer tool.',
  history: 'Opens your History in a new Today tab.',
  resetZoom: 'Zoom to actual page size.',
  share: 'Share the URL of the current page.',
  gptMessage: 'Compose a ChatGPT message in the Command Bar.',
  joinMeeting: 'Open meeting link for your next event.',
  location:
    'Opens the Command Bar to search the web, navigate to recent tabs, launch an extension, and more.',
  closeWindow: 'Closes the current window.',
}
const extraDescriptions: Record<string, string> = {
  boost: 'Create or edit this website’s colors, type, and CSS.',
  favorite: 'Make this tab available across all Spaces in this Profile.',
  vertical: 'Open a new page below the current one.',
  captureVisible: 'Capture the visible part of this page.',
  clearData: 'Choose a time range and remove browsing data from this Profile.',
  routes: 'Choose where links open inside Arc.',
  replacePin: 'Make the current address the home of this pinned tab.',
}
const positions = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth']
export function description(id: string, prefs: Preferences) {
  const pos = Number(id.split(':')[1])
  const ordinal = positions[pos - 1]
  if (id.startsWith('index:')) {
    if (pos === 9 && !prefs.ninthItem) return 'Jumps to the last item at the bottom of your Sidebar.'
    return (
      'Jumps to the ' +
      ordinal +
      ' item in your Sidebar, ' +
      (prefs.includeFavorites ? 'starting with' : 'after') +
      ' your Favorites at the top.'
    )
  }
  if (id.startsWith('space:'))
    return (
      'Jumps over to your ' +
      pos +
      (['th', 'st', 'nd', 'rd'][pos] ?? 'th') +
      ' Space without needing to swipe.'
    )
  if (id.startsWith('pane:'))
    return 'Jumps to the ' + ordinal + ' Split View page in your current window.'
  return (
    descriptions[commandForBinding(id)] ??
    extraDescriptions[id] ??
    'Click the key above to change this shortcut.'
  )
}
export interface ShortcutAction extends Command {
  detail?: string
  more?: boolean
}
const order = (c: ShortcutAction) => (c.detail ?? c.title).replace(/…$/, 'zz')
export function shortcutCatalog(spaces: { name: string }[]): ShortcutAction[] {
  return shortcutActions
    .map((action) => {
      const { id, title } = action
      if (id === 'network') return { ...action, title: 'Network Inspector', aliases: title }
      if (id === 'moveTo') return { ...action, title: 'Show Little Arc “Open In” Menu', aliases: title }
      if (id.startsWith('space:')) {
        const name = spaces[Number(id.slice(6)) - 1]?.name
        if (name) return { ...action, title: 'Go to “' + name + '”', detail: name, aliases: title }
        return { ...action, more: true }
      }
      return { ...action, more: !id.includes(':') && !(id in descriptions) }
    })
    .sort((a, b) => order(a).localeCompare(order(b), 'en'))
}
export function conflictMessage(key: string, names: string[]) {
  if (!names.length) return
  const labels = names.map((n) => '“' + n + '”')
  const others =
    labels.length <= 2 ? labels.join(' and ') : labels[0] + ' and ' + (labels.length - 1) + ' others'
  return key + ' is already in use by ' + others
}

// Search in spoken names, physical keys, and the visible symbols, including
// modifier orders that differ between a Mac menu and a key-down event.
const keyNames: Record<string, string> = {
  esc: 'escape',
  '⎋': 'escape',
  cmd: 'command',
  '⌘': 'command',
  ctrl: 'control',
  '⌃': 'control',
  alt: 'option',
  '⌥': 'option',
  '⇧': 'shift',
  return: 'enter',
  '↵': 'enter',
  '⇥': 'tab',
  '←': 'left',
  '→': 'right',
  '↑': 'up',
  '↓': 'down',
}
function tokens(s: string) {
  return s
    .toLowerCase()
    .replace(/([⌘⌃⌥⇧↵⇥←→↑↓⎋])/g, ' $1 ')
    .split(/[+\s]+/)
    .filter(Boolean)
    .map((t) => keyNames[t] ?? t)
    .sort()
    .join(' ')
}
export function matches(c: Command, shortcut: string, query: string, mac: boolean) {
  const term = query.trim().toLowerCase()
  if (!term || c.title.toLowerCase().includes(term) || c.aliases?.toLowerCase().includes(term))
    return true
  if (!shortcut) return false
  const visible = shortcutText(shortcut, mac).toLowerCase()
  if (visible === term) return true
  const keys = tokens(term)
  if (!keys) return false
  const combo = tokens(shortcut.replace('Mod', mac ? 'command' : 'control'))
  if (keys === combo) return true
  return !keys.includes(' ') && keys.length > 1 && combo.split(' ').includes(keys)
}

// Shortcuts shows key and word matches first. A short sequence of
// letters can also find a title across words, e.g. “esc” in Next Space.
// Keep this second pass out of modifier combinations and searches for
// physical keys, where unrelated actions would make the results noisy.
export function findShortcuts(
  catalog: ShortcutAction[],
  custom: Record<string, string>,
  query: string,
  mac: boolean,
) {
  const found: ShortcutAction[] = []
  const related: ShortcutAction[] = []
  const term = query.trim().toLowerCase()
  const letters =
    /^\p{L}{3,}$/u.test(term) && !/^(?:cmd|command|ctrl|control|alt|option|shift)$/.test(term)
  function ordered(title: string) {
    const name = title.toLowerCase()
    let position = -1
    for (const char of term) {
      position = name.indexOf(char, position + 1)
      if (position === -1) return false
    }
    return true
  }
  for (const item of catalog) {
    if (!mac && (item.id === 'hideArc' || item.id === 'hideOthers')) continue
    if (matches(item, keyFor(item.id, custom, mac), term, mac)) found.push(item)
    // Arc lists Archive Tab amongst the matches for “esc”. Also look
    // under the name for what ⌘W does with multiple tabs selected.
    else if (letters && (ordered(item.title) || (item.id === 'close' && ordered('Close Selected Tabs'))))
      related.push(item)
  }
  return found.concat(related)
}
