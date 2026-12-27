import type { SitePreferences } from '../../shared/types'
import { dict, type Dict } from '../../shared/arcFormat'
import { contentPattern, patternLimit, type PatternBlocks } from '../../shared/sitePatterns'

// Chromium's WebsiteSettingsInfo replaces hyphens with underscores in
// preference names. A device guard says whether a site may *ask*. Never
// read a chooser's device grants, host policies or auto-selected devices.
const rules: [string, ...string[]][] = [
  ['notifications', 'notifications'],
  ['media_stream_camera', 'media:video'],
  ['media_stream_mic', 'media:audio'],
  ['geolocation', 'geolocation'],
  ['geolocation_with_options', 'geolocation'],
  ['javascript', 'javascript'],
  ['images', 'images'],
  ['sound', 'sound'],
  ['popups', 'popups'],
  ['automatic_downloads', 'automatic-downloads'],
  ['clipboard', 'clipboard-read'],
  ['background_sync', 'background-sync'],
  ['durable_storage', 'persistent-storage'],
  ['pointer_lock', 'pointerLock'],
  ['local_fonts', 'local-fonts'],
  ['idle_detection', 'idle-detection'],
  // Chromium kept the old preference name when the API was renamed.
  ['window_placement', 'window-management'],
  ['midi_sysex', 'midi'],
  ['sensors', 'sensors'],
  ['bluetooth_guard', 'bluetooth'],
  ['hid_guard', 'hid'],
  ['serial_guard', 'serial'],
  ['usb_guard', 'usb'],
  // The earlier setting covered both destinations. A newer decision
  // about other devices must not change access to apps on this Mac.
  ['local_network_access', 'local-network', 'loopback-network'],
  ['local_network', 'local-network'],
  ['loopback_network', 'loopback-network'],
]

function restriction(key: string, value: unknown) {
  if (key !== 'geolocation_with_options') return value === 2 ? 'block' : undefined
  const { approximate, precise } = dict(value)
  if (approximate === 2 && precise === 2) return 'block'
  // This app has a single location switch. A block of only precise
  // location can't be represented by the combined control.
  return approximate === 2 || precise === 2 ? 'partial' : undefined
}

function lasting(rule: Dict) {
  const unset = (v: unknown) => v === undefined || v === 0 || v === '0'
  return (rule.model === undefined || rule.model === 0) && unset(rule.expiration) && unset(rule.lifetime)
}

export function readRestrictions(profile: Dict, site: (origin: string) => SitePreferences | undefined) {
  const defaults = dict(profile.default_content_setting_values)
  const exceptions = dict(dict(profile.content_settings).exceptions)
  const limits = new Set<string>()
  const patterns: PatternBlocks = {}
  let patternCount = 0
  let skipped = 0
  for (const [key, ...names] of rules) {
    const fallback = restriction(key, defaults[key])
    if (fallback === 'block') for (const name of names) limits.add(name)
    if (fallback === 'partial') skipped++
    for (const [address, value] of Object.entries(dict(exceptions[key]))) {
      const row = dict(value)
      const action = restriction(key, row.setting)
      if (!action) continue
      // A secondary origin restricts the exception to one embedder.
      // Never replace that restriction with a general site rule.
      const scope =
        action === 'block' && lasting(row) && address.endsWith(',*')
          ? contentPattern(address.slice(0, -2))
          : undefined
      if (scope && 'pattern' in scope) {
        if (!patterns[scope.pattern]) {
          if (patternCount >= patternLimit) {
            skipped++
            continue
          }
          patterns[scope.pattern] = []
          patternCount++
        }
        const keys = patterns[scope.pattern]
        for (const name of names) if (!keys.includes(name)) keys.push(name)
        continue
      }
      const target = scope && site(scope.origin)
      if (!target) {
        skipped++
        continue
      }
      const permissions = (target.permissions ??= {})
      for (const name of names) permissions[name] = 'deny'
      if (key === 'sound') target.muted = true
    }
  }
  return { limits, skipped, patterns, patternCount }
}
