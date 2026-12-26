// Extra names for supported actions in the Mac menu. Keep the phrases
// separate so a query cannot match across the end of one and the start
// of another. These names do not change titles, shortcuts or availability.
const phrases: Record<string, string[]> = {
  newWindow: ['create window', 'copy window', 'duplicate window'],
  blank: ['create window'],
  incognito: ['create incognito window', 'new private window'],
  little: ['quick lookup', 'mini window', 'floating window'],
  closeWindow: ['exit window'],
  close: ['exit tab', 'unload', 'deselect', 'close'],
  reopen: ['reopen closed tab'],
  clearToday: ['clear tabs', 'clear today', 'close unpinned tabs'],
  pin: ['save'],
  expandPins: ['expand pinned tabs', 'show pinned tabs', 'pinned'],
  collapsePins: ['collapse pinned tabs', 'hide pinned tabs', 'pinned'],
  newSpace: ['create new space'],
  manageSpaces: ['organize', 'space management', 'toggle space manager', 'view spaces'],
  theme: ['edit space theme'],
  previousSpace: ['focus previous space'],
  nextSpace: ['focus next space'],
  switcher: ['toggle tabs', 'switch tabs', 'recent tabs'],
  reverseSwitcher: ['toggle tabs', 'switch tabs', 'recent tabs'],
  sidebar: ['toggle sidebar'],
  toolbar: ['toggle toolbar', 'show toolbar', 'hide toolbar'],
  reveal: ['show tab in sidebar', 'reveal in sidebar', 'go to current tab'],
  split: ['new split view', 'create split view pane'],
  removePane: ['close split view'],
  separate: ['separate from split view', 'separate tab'],
  expandPane: ['expand split view', 'maximize'],
  back: ['navigate back'],
  forward: ['navigate forward'],
  reload: ['reload page'],
  forceReload: ['force reload', 'force refresh'],
  findSelection: ['find selection', 'find selected'],
  jumpSelection: ['jump to selected'],
  copy: ['copy link'],
  markdown: ['copy link as markdown', 'copy markdown'],
  quote: ['copy quote', 'copy link to highlight'],
  shareArc: ['refer', 'refer a friend', 'referral', 'gift arc', 'invite'],
  print: ['print page'],
  save: ['save file'],
  capture: ['snapshot', 'cut out'],
  captureFull: ['full page capture', 'capture entire page', 'screenshot full page'],
  portrait: ['screenshot in portrait mode', 'capture portrait', 'portrait mode'],
  history: ['show history'],
  clearArchive: ['delete archive'],
  media: ['captures', 'videos'],
  newNote: ['create note', 'scratchpad'],
  noteSplit: ['create note in split view', 'note split', 'scratchpad split'],
  newEasel: ['mood board'],
  boost: ['create boost', 'boost the current page', 'extension'],
  extensions: ['plugins', 'chrome extensions'],
  addExtension: [
    'install extensions',
    'extension store',
    'plugins',
    'chrome extensions',
    'chrome store',
  ],
  devtools: ['debug tools', 'devtools'],
  console: ['javascript console', 'js console'],
  devMode: ['enable developer mode', 'disable developer mode'],
  fullscreen: ['toggle full screen', 'enter full screen', 'exit full screen'],
  import: [
    'import bookmarks',
    'import settings',
    'import logins',
    'import passwords',
    'transfer bookmarks',
    'transfer settings',
    'transfer logins',
    'transfer passwords',
  ],
  exportNotes: ['export notes', 'backup notes', 'download notes'],
  light: ['light mode', 'switch light mode'],
  dark: ['dark mode', 'switch dark mode', 'night mode'],
  auto: ['automatic mode', 'switch automatic mode'],
  help: ['welcome to arc'],
  taskManager: ['cpu', 'memory', 'ram'],
  helpCenter: ['question', 'inquiry', 'resources'],
  releaseNotes: ['changelog', 'whats new', "what's new", 'arc updates'],
  contact: ['feedback', 'idea', 'send feedback', 'report bug', 'bug', 'feature request', 'question'],
}

// A single generic word like "memory" or "unload" should also find
// its action, without displacing a normal web search. Explicit Actions
// mode and exact multiword names may rank ahead of a prefix match.
export function phraseScore(id: string, query: string, actionsOnly: boolean) {
  if (query.length < 3) return 0
  const names = phrases[id]
  if (!names) return 0
  if (names.includes(query)) return actionsOnly || query.includes(' ') ? 108 : 76
  return names.some((name) => name.startsWith(query)) ? 78 : 0
}
