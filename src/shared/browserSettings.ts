// These pages are drawn by the trusted shell. Resolve each path explicitly.
// Neither a user-supplied host nor a guest's navigation is a WebUI entry point.
export const settingsPages = {
  '': 'You and Google',
  googleServices: 'Google services',
  importData: 'Import bookmarks and settings',
  manageProfile: 'Customize profile',
  autofill: 'Autofill and passwords',
  passwords: 'Password Manager',
  payments: 'Payment methods',
  addresses: 'Addresses and more',
  privacy: 'Privacy and security',
  safetyCheck: 'Safety Check',
  cookies: 'Third-party cookies & site data',
  security: 'Security',
  content: 'Site settings',
  handlers: 'Protocol handlers',
  'content/all': 'All sites',
  'content/zoomLevels': 'Zoom levels',
  'content/pdfDocuments': 'PDF documents',
  'content/location': 'Location',
  'content/camera': 'Camera',
  'content/microphone': 'Microphone',
  'content/sensors': 'Motion sensors',
  'content/notifications': 'Notifications',
  'content/storageAccess': 'Embedded content',
  'content/javascript': 'JavaScript',
  'content/images': 'Images',
  'content/popups': 'Pop-ups',
  'content/automaticDownloads': 'Automatic downloads',
  'content/backgroundSync': 'Background sync',
  'content/sound': 'Sound',
  'content/screenWakeLock': 'Screen wake lock',
  'content/persistentStorage': 'Persistent storage',
  'content/clipboard': 'Clipboard',
  'content/pointerLock': 'Mouse lock',
  'content/keyboardLock': 'Keyboard override',
  'content/automaticFullScreen': 'Automatic full screen',
  'content/localFonts': 'Fonts on this device',
  'content/midiDevices': 'MIDI devices',
  'content/idleDetection': 'Your device use',
  'content/windowManagement': 'Window management',
  'content/usbDevices': 'USB devices',
  'content/hidDevices': 'HID devices',
  'content/serialPorts': 'Serial ports',
  'content/bluetoothDevices': 'Bluetooth devices',
  'content/localNetwork': 'Local network',
  'content/loopbackNetwork': 'Apps on device',
  clearBrowserData: 'Delete browsing data',
  performance: 'Performance',
  ai: 'AI innovations',
  appearance: 'Appearance',
  'appearance/options': 'More Appearance settings',
  fonts: 'Fonts',
  search: 'Search engine',
  searchEngines: 'Manage search engines and site search',
  defaultBrowser: 'Default browser',
  onStartup: 'On startup',
  languages: 'Languages',
  editDictionary: 'Customize spell check',
  downloads: 'Downloads',
  'downloads/options': 'More Downloads settings',
  accessibility: 'Accessibility',
  system: 'System',
  reset: 'Reset settings',
  resetProfileSettings: 'Restore settings to their original defaults',
  help: 'About Arc',
  'help/options': 'More About settings',
} as const
export type SettingsRoute = keyof typeof settingsPages
const paths = new Map(
  (Object.keys(settingsPages) as SettingsRoute[]).map((route) => [route.toLowerCase(), route]),
)

// Chromium returns to People when a signed-out Profile opens the old
// account or sync setup pages. This browser has no Chrome sync account.
for (const path of ['people', 'account', 'syncsetup']) paths.set(path, '')

// A site detail page is a child of All sites. Its only argument is a
// canonical web origin. It cannot set preferences by navigation.
export function siteSettingsOrigin(url: string) {
  if (url.length > 4096) return
  const match = /^arc:\/\/settings\/content\/siteDetails\?site=([^&#?\s]+)$/i.exec(url)
  if (!match) return
  let value: string
  try {
    value = decodeURIComponent(match[1])
  } catch {
    return
  }
  const parsed = URL.parse(value)
  if (parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.origin === value)
    return parsed.origin
  return undefined
}

export function siteSettingsEntry(origin: string) {
  const url = 'arc://settings/content/siteDetails?site=' + encodeURIComponent(origin)
  if (siteSettingsOrigin(url) !== origin) throw new Error('Invalid settings origin')
  return { url, title: 'Settings – ' + new URL(origin).host }
}

export function settingsRoute(url: string) {
  if (/^arc:\/\/password-manager(?:\/passwords)?\/?$/i.test(url)) return 'passwords' as const
  // Without a site argument Arc has no detail to show. Use the site picker.
  if (/^arc:\/\/settings\/content\/siteDetails\/?$/i.test(url)) return 'content/all' as const
  if (siteSettingsOrigin(url)) return 'content/all' as const
  const match = /^arc:\/\/settings(?:\/([a-z]+(?:\/[a-z]+)*))?\/?$/i.exec(url)
  if (!match) return
  return paths.get(match[1]?.toLowerCase() ?? '')
}
export function settingsURL(route: SettingsRoute) {
  if (route === 'passwords') return 'arc://password-manager/passwords'
  return 'arc://settings' + (route ? '/' + route : '')
}
export function settingsEntry(route: SettingsRoute) {
  return {
    url: settingsURL(route),
    title:
      route === 'passwords'
        ? settingsPages[route]
        : route
          ? 'Settings – ' + settingsPages[route]
          : 'Settings',
  }
}
