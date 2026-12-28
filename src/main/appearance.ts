import { nativeTheme, systemPreferences } from 'electron'
import { appKit } from './appKit'
import type { Events } from '../shared/bridge'

// Arc can use dark content on a light desktop. Electron's themeSource
// overrides shouldUseDarkColors as well as the CSS media query, so keep
// the system appearance separate for the sidebar material.
export function appearance(): Events['appearance'] {
  const dark = nativeTheme.shouldUseDarkColors
  let systemDark = dark
  let legacyScrollers = false
  let macOSMajor: number | undefined
  let accent: string | undefined
  if (process.platform === 'darwin') {
    macOSMajor = Number.parseInt(process.getSystemVersion(), 10)
    legacyScrollers =
      appKit?.legacyScrollers?.() ??
      systemPreferences.getUserDefault('AppleShowScrollBars', 'string') === 'Always'
    if (nativeTheme.themeSource !== 'system')
      systemDark = systemPreferences.getUserDefault('AppleInterfaceStyle', 'string') === 'Dark'
    const color = systemPreferences.getAccentColor().replace(/^#/, '')
    if (/^[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(color)) accent = '#' + color.slice(0, 6)
  }
  return { dark, systemDark, accent, legacyScrollers, macOSMajor }
}

export function observeAppearance(changed: (value: Events['appearance']) => void) {
  const refresh = () => changed(appearance())
  nativeTheme.on('updated', refresh)
  if (process.platform !== 'darwin') return
  systemPreferences.subscribeLocalNotification('NSSystemColorsDidChangeNotification', refresh)
  systemPreferences.subscribeLocalNotification('NSPreferredScrollerStyleDidChangeNotification', refresh)
  systemPreferences.subscribeNotification('AppleInterfaceThemeChangedNotification', refresh)
}
