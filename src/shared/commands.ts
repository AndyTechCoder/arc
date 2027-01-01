import { shortcutCode } from './shortcutCode'
export interface Command {
  id: string
  title: string
  key?: string
  aliases?: string
}

const action = (id: string, title: string, key?: string, aliases?: string): Command => ({
  id,
  title,
  key,
  aliases,
})
export const COMMANDS = [
  action('newTab', 'New Tab', 'Mod+T'),
  action('gptMessage', 'New ChatGPT Message…', 'Mod+Alt+G', 'ask gpt'),
  action('location', 'Open Command Bar', 'Mod+L', 'address url location'),
  action('settings', 'Preferences…', 'Mod+,', 'settings'),
  action(
    'browserSettings',
    'More Settings…',
    undefined,
    'browser settings security dns site settings languages arc://settings',
  ),
  action('newWindow', 'New Window', 'Mod+N'),
  action('blank', 'Blank Window', 'Mod+Ctrl+N', 'this window standalone new'),
  action('incognito', 'New Incognito Window', 'Mod+Shift+N', 'private window'),
  action('little', 'New Little Arc Window', 'Mod+Alt+N', 'mini quick lookup'),
  action('moveHere', 'Open Little Arc or Peek in…', 'Mod+O', 'expand'),
  action('moveTo', 'Open in Another Space…', 'Mod+Shift+O'),
  action('closeWindow', 'Close Window', 'Mod+Shift+W'),
  action('stayOnTop', 'Stay On Top', undefined, 'floating window'),
  action('reopen', 'Restore Last Closed Tab', 'Mod+Shift+T', 'undo close reopen'),
  action('close', 'Archive Tab', 'Mod+W', 'close tab'),
  action('clearToday', 'Clear Unpinned Tabs', 'Mod+Shift+K', 'clear today close tabs'),
  action('pin', 'Pin/Unpin Tab', 'Mod+D', 'bookmark'),
  action('joinMeeting', 'Join Meeting', 'Mod+Ctrl+J', 'join next meeting call live calendar'),
  action('favorite', 'Add to Favorites', undefined, 'star favorites'),
  action('reset', 'Reset Tab to Original URL', undefined, 'go home'),
  action('replacePin', 'Replace Pin with Current Page', undefined, 'replace pinned url with current'),
  action('resetSpace', 'Reset All Tabs in This Space'),
  action('duplicate', 'Duplicate Current Tab', undefined, 'duplicate tab'),
  action('rename', 'Rename Current Item', undefined, 'rename tab edit title'),
  action('mute', 'Mute/Unmute Tab'),
  action('muteAll', 'Mute All Tabs', undefined, 'silence all tabs audio sound'),
  action('unmuteAll', 'Unmute All Tabs', undefined, 'restore all tabs audio sound'),
  action('newFolder', 'New Folder…'),
  action('collapseFolders', 'Collapse All Folders'),
  action('expandFolders', 'Expand All Folders'),
  action('collapsePins', 'Collapse Pinned Section'),
  action('expandPins', 'Expand Pinned Section'),
  action('newSpace', 'New Space…'),
  action('editSpace', 'Rename Space'),
  action('theme', 'Edit Theme…', undefined, 'color appearance gradient'),
  action('manageSpaces', 'Manage Spaces…'),
  action('profile', 'Change Profile'),
  action('newProfile', 'New Profile'),
  action('previousSpace', 'Previous Space', 'Mod+Alt+Left'),
  action('nextSpace', 'Next Space', 'Mod+Alt+Right'),
  action('previousTab', 'Previous Tab', 'Mod+Alt+Up'),
  action('nextTab', 'Next Tab', 'Mod+Alt+Down'),
  action('cycleForward', 'Cycle Tab Forward', 'Mod+Ctrl+Right', 'previously visited tabs'),
  action('cycleBackward', 'Cycle Tab Backward', 'Mod+Ctrl+Left', 'previously visited tabs'),
  action('switcher', 'Tab Switcher', 'Ctrl+Tab', 'recent tabs'),
  action('reverseSwitcher', 'Tab Switcher (Backward)', 'Ctrl+Shift+Tab'),
  action('sidebar', 'Show/Hide Sidebar', 'Mod+S'),
  action('toolbar', 'Show/Hide Toolbar', 'Mod+Shift+D'),
  action('reveal', 'Reveal Tab in Sidebar', 'Ctrl+Space', 'focus sidebar reveal current tab'),
  action('split', 'Add Split View', 'Ctrl+Shift+=', 'split horizontal side by side'),
  action('vertical', 'Add Vertical Split View', undefined, 'split stack top bottom'),
  action('splitTop', 'Add Top Split'),
  action('splitLeft', 'Add Left Split'),
  action('splitRight', 'Add Right Split'),
  action('splitBottom', 'Add Bottom Split'),
  action('removePane', 'Close This Split Pane', 'Ctrl+Shift+-', 'remove split'),
  action('focusNextPane', 'Switch to Next Split View', undefined, 'go to next pane'),
  action('focusPreviousPane', 'Switch to Previous Split View', undefined, 'go to previous pane'),
  action('separate', 'Separate Page from Split View'),
  action('unsplit', 'Separate All Split Tabs'),
  action('flip', 'Flip Split View', undefined, 'flip split view rotate split'),
  action('expandPane', 'Expand Current Split', undefined, 'Expand Split View Maximize'),
  action('back', 'Go Back', 'Mod+['),
  action('forward', 'Go Forward', 'Mod+]'),
  action('reload', 'Refresh the Page', 'Mod+R', 'reload'),
  action('forceReload', 'Force Refresh the Page', 'Mod+Shift+R', 'bypass cache'),
  action('clearSiteCache', 'Clear Cache and Refresh'),
  action('clearSiteCookies', 'Clear Cookies and Refresh'),
  action('stop', 'Stop Loading', 'Mod+.'),
  action('find', 'Find in Page…', 'Mod+F'),
  action('findNext', 'Find Next', 'Mod+G'),
  action('findPrev', 'Find Previous', 'Mod+Shift+G'),
  action('findSelection', 'Use Selection to Find'),
  action('jumpSelection', 'Jump to Selection', 'Mod+J'),
  action('zoomIn', 'Zoom In', 'Mod+='),
  action('zoomOut', 'Zoom Out', 'Mod+-'),
  action('resetZoom', 'Zoom to Actual Size', 'Mod+0', 'reset zoom'),
  action('pictureInPicture', 'Open Picture in Picture', undefined, 'pip video picture-in-picture'),
  action('cast', 'Cast', undefined, 'mirror chromecast screen device tv'),
  action('copy', 'Copy URL', 'Mod+Shift+C', 'share clean link'),
  action('markdown', 'Copy URL as Markdown', 'Mod+Alt+Shift+C'),
  action('quote', 'Copy URL as Quote', 'Mod+Ctrl+Shift+C'),
  action('paste', 'Paste URL as New Tab', 'Mod+Alt+V', 'paste and go'),
  action('shareArc', 'Gift Arc to a Friend', undefined, 'share arc rebuilt invite'),
  action('share', 'Share…', undefined, 'current url page link'),
  action('openFile', 'Open File…', undefined, 'local file document pdf'),
  action('print', 'Print…', 'Mod+P'),
  action('save', 'Save Page As…', 'Mod+Shift+S'),
  action('capture', 'Capture…', 'Mod+Shift+2', 'screenshot'),
  action('captureVisible', 'Capture Window', undefined, 'screenshot'),
  action('captureFull', 'Capture Full Page', undefined, 'screenshot scroll'),
  action('portrait', 'Capture in Portrait Mode', undefined, 'screenshot'),
  action('history', 'View History', 'Mod+Y', 'browsing history'),
  action('archive', 'View Archive', undefined, 'closed tabs'),
  action('clearArchive', 'Clear Archive'),
  action('library', 'View Library', 'Mod+Shift+L'),
  action('downloads', 'View Downloads', 'Mod+Shift+J'),
  action('media', 'View Media', undefined, 'screenshots'),
  action('documents', 'View Easels & Notes'),
  action('newNote', 'New Note', 'Ctrl+Shift+N'),
  action('noteSplit', 'New Note in Split View', 'Ctrl+Alt+N'),
  action('newEasel', 'New Easel', 'Ctrl+Shift+E', 'mood board canvas'),
  action('boosts', 'View Boosts'),
  action('shareBoost', 'Share Boost…', undefined, 'copy boost link'),
  action('boost', 'New Boost', undefined, 'edit boost zap style css'),
  action('openExtensions', 'Open Extensions', 'Mod+E', 'pinned picker'),
  action('siteControls', 'Site Control Center', undefined, 'site settings permissions'),
  action('extensions', 'Manage Extensions…'),
  action('addExtension', 'Add Extension…', undefined, 'install extension'),
  action('source', 'View Source', 'Mod+Alt+U'),
  action('devtools', 'Developer Tools', 'Mod+Alt+I', 'inspector console devtools'),
  action('console', 'Toggle Console', 'Mod+Alt+J'),
  action('network', 'Toggle Network Panel', undefined, 'network inspector'),
  action('inspect', 'Inspect Elements', 'Mod+Alt+C'),
  action('devMode', 'Toggle Developer Mode', 'Ctrl+D', 'dev tab'),
  action('clearData', 'Clear Browsing Data…', undefined, 'cookies cache history'),
  action('fullscreen', 'Enter/Exit Full Screen', 'Mod+Ctrl+F'),
  action('shortcuts', 'Essential Keyboard Shortcuts'),
  action(
    'switchArc',
    'Switch from Arc…',
    undefined,
    'move transfer migrate profiles spaces history switch report',
  ),
  action('import', 'Import from Another Browser…', '', 'bookmarks'),
  action('export', 'Export Data…', undefined, 'bookmarks'),
  action('importEasels', 'Import Easels…', undefined, 'restore Arc archive zip boards json'),
  action('exportNotes', 'Export Arc Notes', undefined, 'save notes markdown zip'),
  action('restoreData', 'Restore Data', undefined, 'restore backup sidebar recover pinned tabs'),
  action('checkUpdates', 'Check for Updates…', undefined, 'version download'),
  action('defaultBrowser', 'Set as Default Browser…'),
  action('routes', 'Air Traffic Control…', undefined, 'air traffic controller link routing'),
  action('light', 'Switch to Light Mode'),
  action('dark', 'Switch to Dark Mode'),
  action('auto', 'Switch to Automatic Appearance'),
  action('help', 'Getting Started', undefined, 'welcome guide'),
  action('taskManager', 'Open Task Manager'),
  action('revealData', 'Reveal Arc Data', undefined, 'troubleshooting folder'),
  action('copyInfo', 'Copy Arc Info', undefined, 'troubleshooting version chromium'),
  action('helpCenter', 'Visit Help Center'),
  action('releaseNotes', 'Release Notes'),
  action('contact', 'Contact the Team', undefined, 'report an issue support'),
  action('about', 'About Arc Rebuilt'),
]

// The Profile's New documents preference and the individual creation
// actions share destinations. Only an explicit selection visits a service.
export const documentURLs = {
  'Google Doc': 'https://doc.new',
  'Google Sheet': 'https://sheet.new',
  'Google Slides': 'https://slide.new',
  'Figma File': 'https://figma.new',
  'FigJam File': 'https://figjam.new',
  'Google Meet': 'https://meet.new',
  Repl: 'https://replit.com/new',
  'Confluence Page': 'https://make.page',
  'Word Doc': 'https://word.new',
  'Notion Page': 'https://app.notion.com/new',
} as const

export function creationURL(id: string) {
  if (!id.startsWith('create:')) return
  const name = id.slice(7)
  return Object.hasOwn(documentURLs, name) ? documentURLs[name as keyof typeof documentURLs] : undefined
}

// Only the named shortcuts belong in the shortcut editor. The Command
// Bar additionally offers direct routes to each pane and each provider.
const providers: Record<keyof typeof documentURLs, string> = {
  'Google Doc': 'new google docs document docs.new',
  'Google Sheet': 'new google sheets spreadsheet sheets.new',
  'Google Slides': 'new google slide presentation slides.new',
  'Figma File': 'new figma design',
  'FigJam File': 'new fig jam whiteboard',
  'Google Meet': 'new meeting video conference',
  Repl: 'new replit project',
  'Confluence Page': 'new confluence document',
  'Word Doc': 'new microsoft word document',
  'Notion Page': 'new notion document',
}
const hideOthers = action('hideOthers', 'Hide Other Windows', 'Mod+Alt+H')
const pasteMatch = action('pasteMatch', 'Paste and Match Style', 'Mod+Shift+V')
export type CommandEditScope = 'writable' | 'selection'
export type DocumentEdit =
  'copySelection' | 'selectAll' | 'pasteMatch' | 'cutSelection' | 'pasteSelection'
export function isDocumentEdit(id: string): id is DocumentEdit {
  return (
    id === 'copySelection' ||
    id === 'selectAll' ||
    id === 'pasteMatch' ||
    id === 'cutSelection' ||
    id === 'pasteSelection'
  )
}

const minimize = action('minimize', 'Minimize Window', 'Mod+M')
const hideArc = action('hideArc', 'Hide Arc', 'Mod+H')
// Only surface system and duplicate menu commands after the user
// explicitly enters Actions. An ordinary query must never quit the app.
const actionScope = [
  pasteMatch,
  action('cutSelection', 'Cut', 'Mod+X'),
  action('copySelection', 'Copy', 'Mod+C'),
  action('pasteSelection', 'Paste', 'Mod+V'),
  action('selectAll', 'Select All', 'Mod+A'),
  minimize,
  hideArc,
  action('closeLittle', 'Close Little Arc Windows', undefined, 'close all little arc windows'),
  action('quit', 'Quit Arc', 'Mod+Q', 'quit arc rebuilt'),
  action('toggleSidebar', 'Toggle Sidebar'),
  action('revealCurrentTab', 'Reveal Current Tab'),
]
export const scopeOnlyCommands = new Set(actionScope.map((item) => item.id))
export function actionBinding(id: string) {
  if (id === 'toggleSidebar') return 'sidebar'
  if (id === 'revealCurrentTab') return 'reveal'
  return id
}
export const commandBarActions = [
  ...COMMANDS,
  ...actionScope,
  action('readingList', 'Reading List', undefined, 'show open reading list saved pages read later'),
  action('saveReading', 'Add to Reading List', undefined, 'save current tab for later'),
  hideOthers,
  action('privacy', 'Privacy Policy'),
  ...Object.entries(providers).map(([name, aliases]) =>
    action('create:' + name, 'New ' + name, undefined, aliases),
  ),
  action(
    'settings:Account',
    'Account Preferences',
    undefined,
    'open account preferences account settings',
  ),
  action('settings:General', 'General Preferences', undefined, 'general settings'),
  action('settings:Profiles', 'Profile Preferences', undefined, 'profile settings profiles settings'),
  action(
    'settings:Max',
    'Arc Max Preferences',
    undefined,
    'arc max settings enable ai features 5 second previews',
  ),
  action('settings:Links', 'Link Preferences', undefined, 'link settings links settings'),
  action(
    'settings:Shortcuts',
    'Edit Keyboard Shortcuts',
    undefined,
    'keyboard shortcuts shortcut preferences',
  ),
  action('settings:Icon', 'App Icon Preferences', undefined, 'change app icon dock icon'),
  action('settings:Advanced', 'Advanced Preferences', undefined, 'advanced settings'),
  action('undo', 'Undo', 'Mod+Z'),
  action('redo', 'Redo', 'Mod+Shift+Z'),
  action('manageSearch', 'Manage Search Settings', undefined, 'manage search engines site search'),
  action('managePasswords', 'Manage Passwords', undefined, 'password manager'),
]
export const commandsById = new Map(commandBarActions.map((c) => [c.id, c]))

// Indexed actions are keyboard targets but don't need twenty-two extra
// results in every Command Bar search.
function numbered(prefix: string, title: string, modifier: string, count = 9) {
  return Array.from({ length: count }, (_, i) =>
    action(prefix + ':' + (i + 1), title + ' ' + (i + 1), modifier + '+' + (i + 1)),
  )
}
function alternate(command: string, key?: string) {
  const title = commandsById.get(command)!.title
  return action('alternate:' + command, title + ' (Alternate)', key)
}
export function commandForBinding(id: string) {
  return id.startsWith('alternate:') ? id.slice('alternate:'.length) : id
}
// Keep the defaults in one place. A saved per-binding priority (including
// an imported one) is consulted before this table in both the editor and
// the guest key handler. The arrow alternates double as text navigation.
const sharedWithPage = new Set([
  'escape',
  'sidebar',
  'toolbar',
  'split',
  'removePane',
  'devtools',
  'inspect',
  'pin',
  'print',
  'source',
  'joinMeeting',
  'devMode',
  'reveal',
])
const pageFirst = new Set([
  'settings',
  'nextSpace',
  'previousSpace',
  'blank',
  'console',
  'library',
  'clearToday',
  'history',
  'captureFull',
  'portrait',
  'alternate:back',
  'alternate:forward',
])
export function defaultPriorityFor(id: string, mac: boolean) {
  if (sharedWithPage.has(id)) return 'both'
  if (
    pageFirst.has(id) ||
    id.startsWith('space:') ||
    id.startsWith('index:') ||
    (mac && id === 'fullscreen')
  )
    return 'web'
  return 'browser'
}

export const shortcutActions = [
  ...COMMANDS,
  alternate('back', 'Mod+Left'),
  alternate('forward', 'Mod+Right'),
  alternate('devtools', 'Mod+F12'),
  alternate('location'),
  action('escape', 'Exit', 'Escape'),
  minimize,
  hideArc,
  hideOthers,
  pasteMatch,
  action('findReplace', 'Find and Replace', 'Mod+Alt+F'),
  ...numbered('index', 'Go to Sidebar Item', 'Mod'),
  ...numbered('space', 'Go to Space', 'Ctrl'),
  ...numbered('pane', 'Go to Split View Page', 'Ctrl+Shift', 4),
]
export const shortcutIndex = new Map(shortcutActions.map((c) => [c.id, c]))
// A Mac can distinguish the Command and Control keys. On Linux both
// map to Control. Leave an unavailable combination open for assignment.
const otherDefaults = new Map([
  ['alternate:devtools', 'F12'],
  ['cycleBackward', 'Mod+Alt+Shift+Left'],
  ['cycleForward', 'Mod+Alt+Shift+Right'],
  ['hideArc', ''],
  ['hideOthers', ''],
  ['jumpSelection', ''],
  ['joinMeeting', ''],
  ['blank', ''],
  ['quote', ''],
  ['fullscreen', 'F11'],
  ['capture', 'Mod+Alt+Shift+2'],
  ['newFolder', 'Mod+Alt+Shift+N'],
  ['newNote', ''],
  ['noteSplit', ''],
  ['devMode', ''],
])
export function keyFor(id: string, custom: Record<string, string> = {}, mac = true) {
  if (Object.hasOwn(custom, id)) return custom[id]
  if (!mac) {
    if (id.startsWith('space:')) return 'Alt+' + id.slice(6)
    if (otherDefaults.has(id)) return otherDefaults.get(id)!
  }
  return shortcutIndex.get(id)?.key ?? ''
}

const keypad = new Map<string, string>([
  ...Array.from('0123456789', (n) => ['Numpad' + n, n] as const),
  ['NumpadAdd', '+'],
  ['NumpadSubtract', '-'],
  ['NumpadMultiply', '*'],
  ['NumpadDivide', '/'],
  ['NumpadDecimal', '.'],
  ['NumpadEqual', '='],
  ['NumpadEnter', 'Enter'],
])
export function keypadCode(key: string) {
  if (key === ',') return 'NumpadDecimal'
  for (const [code, glyph] of keypad) if (key === glyph) return code
  return undefined
}
const symbols: Record<string, string> = {
  Mod: '⌘',
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Left: '←',
  Up: '↑',
  Down: '↓',
  Right: '→',
  Tab: '⇥',
  Enter: '↵',
  Space: 'Space',
  Backspace: '⌫',
  Escape: '⎋',
}
export function modifierParts(parts: string[], mac: boolean) {
  if (mac)
    return ['Ctrl', 'Alt', 'Shift', 'Mod']
      .filter((part) => parts.includes(part))
      .map((part) => symbols[part])
  return parts.map((part) => (part === 'Mod' ? 'Ctrl' : part))
}
// Hold the primary modifier through a Recent Tabs gesture. Chromium can
// discard a paired key-up after we intercept the function key itself.
// A bare binding has no independent modifier, so it switches on press.
export function switcherModifier(binding: string, mac: boolean) {
  if (binding.includes('Ctrl+')) return 'Control'
  if (binding.includes('Mod+')) return mac ? 'Meta' : 'Control'
  if (binding.includes('Alt+')) return 'Alt'
  if (binding.includes('Shift+')) return 'Shift'
  return undefined
}

export function shortcutParts(keys: string, mac: boolean) {
  if (!keys) return []
  const parts = keys.split('+')
  if (!mac && parts.includes('Ctrl') && parts.includes('Mod')) return []
  const key = parts.pop()!
  const label = keypad.has(key) ? 'Num ' + keypad.get(key) : mac ? (symbols[key] ?? key) : key
  return [...modifierParts(parts, mac), label]
}

export function shortcutText(keys: string, mac: boolean) {
  return shortcutParts(keys, mac).join(mac ? '' : '+')
}

export function accelerator(key: string, mac: boolean) {
  // Electron's Cocoa menu converts keypad keys to ordinary key equivalents
  // without NSNumericPadKeyMask. Leave them to the window and page handlers.
  if (!key || key.includes('Numpad') || (!mac && key.includes('Mod+') && key.includes('Ctrl+')))
    return undefined
  return key.replace('Mod+', 'CommandOrControl+')
}

type Stroke = {
  code: string
  key: string
  alt: boolean
  meta: boolean
  control: boolean
  shift: boolean
}
const punctuation: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  Period: '.',
  Comma: ',',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Slash: '/',
  Backslash: '\\',
  Space: ' ',
}
export function modifiers(input: Pick<Stroke, 'control' | 'meta' | 'alt' | 'shift'>, mac: boolean) {
  return [
    (mac ? input.meta : input.control) && 'Mod',
    mac && input.control && 'Ctrl',
    input.alt && 'Alt',
    input.shift && 'Shift',
  ].filter((v): v is string => !!v)
}

export function keyStroke(input: Stroke, mac: boolean, custom?: 'record' | Record<string, string>) {
  const { key } = input
  const code = shortcutCode(input)
  if (['Control', 'Meta', 'Shift', 'Alt', 'AltGraph'].includes(key)) return ''
  const held = modifiers(input, mac)
  // Respect Num Lock. A keypad navigation event (End, Clear, etc.)
  // still travels through the usual navigation path. Without an explicit
  // binding, keep the same digit/Enter fallback as on the main keyboard.
  if (custom && held.length && code.startsWith('Numpad') && keypadCode(key) === code) {
    const value = [...held, code].join('+')
    if (custom === 'record' || bindingFor(value, custom, mac)) return value
  }
  const plain =
    punctuation[code] ??
    (/^(?:Key[A-Z]|Digit\d|Arrow\w+)$/.test(code) ? code.replace(/^(Key|Digit|Arrow)/, '') : key)
  return [...held, plain === ' ' ? 'Space' : plain.length === 1 ? plain.toUpperCase() : plain]
    .filter(Boolean)
    .join('+')
}

export function actionFor(stroke: string, custom: Record<string, string>, mac: boolean) {
  const id = bindingFor(stroke, custom, mac)
  return id ? commandForBinding(id) : undefined
}
export function bindingFor(stroke: string, custom: Record<string, string>, mac: boolean) {
  if (!stroke) return
  const normalized = normalizeStroke(stroke, mac)
  // Preserve both rows while a conflict is visible. Dispatch one explicit
  // assignment, in saved order, ahead of the built-in key.
  for (const id of Object.keys(custom))
    if (shortcutIndex.has(id) && normalizeStroke(custom[id], mac) === normalized) return id
  const defaultId = (mac ? macDefaults : desktopDefaults).get(normalized)
  if (defaultId && !Object.hasOwn(custom, defaultId)) return defaultId
  const fallback = (
    {
      ...(mac ? { F12: 'devtools', 'Ctrl+`': 'reverseSwitcher' } : {}),
      F11: 'fullscreen',
      F5: 'reload',
      ...(!mac ? { 'Alt+Left': 'back', 'Alt+Right': 'forward' } : {}),
      'Mod+Shift+=': 'zoomIn',
      'Mod+Shift+-': 'zoomOut',
      'Mod+Shift+Left': 'previousTab',
      'Mod+Shift+Right': 'nextTab',
      'Mod+Shift+[': 'previousTab',
      'Mod+Shift+]': 'nextTab',
      ...(!mac
        ? {
            'Mod+H': 'history',
            'Mod+J': 'downloads',
            'Mod+Shift+I': 'devtools',
            'Mod+Alt+E': 'newEasel',
          }
        : {}),
    } as Record<string, string>
  )[stroke]
  return fallback && !Object.hasOwn(custom, fallback) ? fallback : undefined
}

// Compare the actual key combination, independent of the order its modifiers
// appear in a menu. Ctrl is the standard primary key outside macOS.
export function normalizeStroke(stroke: string, mac: boolean) {
  if (!stroke) return ''
  const parts = stroke.split('+')
  const key = parts.pop()!
  const order = ['Mod', 'Ctrl', 'Alt', 'Shift']
  if (!mac && parts.includes('Ctrl') && !parts.includes('Mod')) parts[parts.indexOf('Ctrl')] = 'Mod'
  return [...order.filter((k) => parts.includes(k)), key].join('+')
}

function defaultKeys(mac: boolean) {
  const defaults = new Map<string, string>()
  for (const { id } of shortcutActions) {
    const key = normalizeStroke(keyFor(id, {}, mac), mac)
    if (key) defaults.set(key, id)
  }
  return defaults
}
const macDefaults = defaultKeys(true)
const desktopDefaults = defaultKeys(false)

// A hidden menu accelerator can claim a key before the page sees it.
export function menuShortcut(id: string, custom: Record<string, string>, mac: boolean) {
  const key = keyFor(id, custom, mac)
  return key && bindingFor(key, custom, mac) === id ? accelerator(key, mac) : undefined
}

// A losing key in the shortcut editor must never be shown as an exit
// route. A user can also remove Exit while keeping the fullscreen toggle.
export function exitShortcut(custom: Record<string, string>, mac: boolean) {
  const key = keyFor('escape', custom, mac)
  return key && bindingFor(key, custom, mac) === 'escape' ? key : undefined
}

// A global Little Arc shortcut must also be the winning in-browser
// assignment. A bare function key can still be used inside the browser.
export function canBindLittle(key: string, mac: boolean) {
  return (
    !!key &&
    validShortcut(key) &&
    /^(Mod|Ctrl|Alt)\+/.test(key) &&
    !(mac && key === 'Mod+Q') &&
    !!accelerator(key, mac)
  )
}

export function littleShortcut(custom: Record<string, string>, mac: boolean) {
  const key = keyFor('little', custom, mac)
  return canBindLittle(key, mac) && menuShortcut('little', custom, mac) ? key : undefined
}

export function shortcutConflicts(custom: Record<string, string>, mac: boolean) {
  const rows = new Map<string, string[]>()
  const result = new Map<string, string[]>()
  for (const { id } of shortcutActions) {
    const stroke = normalizeStroke(keyFor(id, custom, mac), mac)
    if (!stroke) continue
    const group = rows.get(stroke) ?? []
    group.push(id)
    rows.set(stroke, group)
  }
  for (const ids of rows.values()) {
    if (ids.length < 2) continue
    for (const id of ids)
      result.set(
        id,
        ids.filter((other) => other !== id),
      )
  }
  return result
}

export function matchingShortcut(
  id: string,
  stroke: string,
  custom: Record<string, string>,
  mac: boolean,
) {
  const normalized = normalizeStroke(stroke, mac)
  if (!normalized) return
  return shortcutActions.find(
    (c) => c.id !== id && normalizeStroke(keyFor(c.id, custom, mac), mac) === normalized,
  )
}

export function validShortcut(stroke: string) {
  const keys = stroke.split('+')
  const key = keys.pop()!
  if (
    new Set(keys).size !== keys.length ||
    !keys.every((k) => ['Mod', 'Ctrl', 'Alt', 'Shift'].includes(k))
  )
    return false
  return (
    stroke === 'Shift+Escape' ||
    /^F(?:[1-9]|1\d|2[0-4])$/.test(key) ||
    (/^(Mod|Ctrl|Alt)\+/.test(stroke) &&
      (keypad.has(key) ||
        /^(?:[A-Z0-9]|[-=.,[\]\/;'\\\x60]|Space|Tab|Escape|Enter|Backspace|Up|Down|Left|Right|Delete|Home|End|PageDown|PageUp)$/.test(
          key,
        )))
  )
}
