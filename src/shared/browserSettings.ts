import type { PageHistory } from './bridge'

// These pages are drawn by the trusted shell. Resolve each path explicitly.
// Neither a user-supplied host nor a guest's navigation is a WebUI entry point.
export const settingsPages = {
  '': 'Your profile',
  privacy: 'Privacy and security',
  security: 'Security',
  content: 'Site settings',
  'content/all': 'All sites',
  'content/location': 'Location',
  'content/camera': 'Camera',
  'content/microphone': 'Microphone',
  'content/notifications': 'Notifications',
  'content/clipboard': 'Clipboard',
  'content/pointerLock': 'Mouse lock',
  'content/localFonts': 'Fonts on this device',
  'content/midiDevices': 'MIDI devices',
  'content/localNetwork': 'Local network',
  clearBrowserData: 'Delete browsing data',
  performance: 'Performance',
  appearance: 'Appearance',
  search: 'Search engine',
  searchEngines: 'Manage search engines and site search',
  defaultBrowser: 'Default browser',
  onStartup: 'On startup',
  languages: 'Languages',
  downloads: 'Downloads',
  accessibility: 'Accessibility',
  system: 'System',
  help: 'About Arc',
} as const
export type SettingsRoute = keyof typeof settingsPages
const paths = new Map(
  (Object.keys(settingsPages) as SettingsRoute[]).map((route) => [route.toLowerCase(), route]),
)

export function settingsRoute(url: string) {
  const match = /^arc:\/\/settings(?:\/([a-z]+(?:\/[a-z]+)*))?\/?$/i.exec(url)
  if (!match) return
  return paths.get(match[1]?.toLowerCase() ?? '')
}
export function settingsURL(route: SettingsRoute) {
  return 'arc://settings' + (route ? '/' + route : '')
}
export function settingsEntry(route: SettingsRoute) {
  return { url: settingsURL(route), title: route ? 'Settings – ' + settingsPages[route] : 'Settings' }
}

// Keep subpage history per window like Chromium's NavigationController.
// Discard the forward branch when another section is opened after Back.
export function visitSettings(
  history: PageHistory | undefined,
  current: SettingsRoute,
  destination: SettingsRoute,
): PageHistory {
  const entries =
    history?.entries[history.index]?.url === settingsURL(current)
      ? history.entries.slice(0, history.index + 1)
      : [settingsEntry(current)]
  if (current !== destination) entries.push(settingsEntry(destination))
  if (entries.length > 100) entries.shift()
  return { entries, index: entries.length - 1 }
}
