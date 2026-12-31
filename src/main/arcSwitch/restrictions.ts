import type { SwitchContentRule } from '../../shared/arcSwitch'
import type { SitePreferences } from '../../shared/types'
import { dict, type Dict } from '../../shared/arcFormat'
import {
  contentPattern,
  patternLimit,
  type PatternBlocks,
  type TimedSiteBlocks,
} from '../../shared/sitePatterns'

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
  ['keyboard_lock', 'keyboardLock'],
  ['automatic_fullscreen', 'automatic-fullscreen'],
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
  // Chromium on this desktop can deliver precise location only. Never
  // turn a denial of precise access into a prompt for the same access.
  if (precise === 2 && (approximate === 1 || approximate === 3)) return 'precise'
  return approximate === 2 || precise === 2 ? 'partial' : undefined
}

// Time and TimeDelta in Chromium Preferences are decimal strings in
// microseconds. Never restart a lifetime relative to the import time.
// Zero means permanent. An unreadable or session-based block stays out.
function micros(v: unknown): v is string {
  return typeof v === 'string' && /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) < 0x7fff_ffff_ffff_ffffn
}
function chromiumTime(value: string, roundUp = false) {
  const stamp = Number((BigInt(value) + (roundUp ? 999n : 0n)) / 1000n) - 11_644_473_600_000
  return stamp > 0 && stamp <= 8_640_000_000_000_000 ? stamp : undefined
}

function expiration(row: Dict): number | undefined {
  if (row.model !== undefined && row.model !== 0) return
  const unset = (v: unknown) => v === undefined || v === 0 || v === '0'
  if (unset(row.expiration)) return unset(row.lifetime) ? 0 : undefined
  if (!micros(row.expiration) || (!unset(row.lifetime) && !micros(row.lifetime))) return
  // Round up so the block never lapses a fraction of a millisecond early.
  return chromiumTime(row.expiration, true)
}

// Only ordinary content controls can be re-approved during Switch.
// Keep this allowlist independent from the much larger set of blocks.
const reviewable = new Map<string, SwitchContentRule['key']>([
  ['javascript', 'javascript'],
  ['images', 'images'],
  ['sound', 'sound'],
  ['popups', 'popups'],
  ['background_sync', 'background-sync'],
])

// Chromium writes an explicit port, including :443 and :80. Require
// that spelling for a grant. In particular, never turn a trailing dot,
// Unicode lookalike or implicit wildcard into a different allowed site.
function reviewRule(address: string, row: Dict, decisions: Map<string, boolean>) {
  if (!address.endsWith(',*')) return
  const raw = address.slice(0, -2)
  const scope = contentPattern(raw)
  if (!scope || !('origin' in scope)) return
  const { origin } = scope
  const url = new URL(origin)
  const port = url.port || (url.protocol === 'https:' ? '443' : '80')
  const exact = url.protocol + '//' + url.hostname + ':' + port
  // Different spellings of a decision for the same origin are ambiguous,
  // even when encountered in reverse order. Never override a block.
  decisions.set(
    origin,
    !decisions.has(origin) && row.setting === 1 && expiration(row) === 0 && raw === exact,
  )
}

export function readRestrictions(
  profile: Dict,
  site: (origin: string, create?: boolean) => SitePreferences | undefined,
) {
  const defaults = dict(profile.default_content_setting_values)
  const exceptions = dict(dict(profile.content_settings).exceptions)
  const limits = new Set<string>()
  const patterns: PatternBlocks = {}
  const deadlines: TimedSiteBlocks = {}
  const contentRules: Omit<SwitchContentRule, 'id'>[] = []
  let tooManyRules = false
  const now = Date.now()
  let preciseLocationBlocked = false
  let patternCount = 0
  let skipped = 0
  for (const [key, ...names] of rules) {
    const permission = reviewable.get(key)
    const decisions = new Map<string, boolean>()
    const fallback = restriction(key, defaults[key])
    // Chromium requires identical choices for both parts of a default.
    if (fallback === 'block') {
      for (const name of names) limits.add(name)
    } else if (fallback) skipped++
    for (const [address, value] of Object.entries(dict(exceptions[key]))) {
      const row = dict(value)
      if (permission && !tooManyRules) {
        reviewRule(address, row, decisions)
        if (decisions.size > patternLimit) tooManyRules = true
      }
      const action = restriction(key, row.setting)
      if (!action) continue
      // A secondary origin restricts the exception to one embedder.
      // Never replace that restriction with a general site rule.
      const until = expiration(row)
      if (until && until <= now) continue
      const scope =
        action !== 'partial' && until !== undefined && address.endsWith(',*')
          ? contentPattern(address.slice(0, -2))
          : undefined
      if (scope && ('pattern' in scope || until)) {
        const pattern = 'pattern' in scope ? scope.pattern : scope.origin
        if (!patterns[pattern] && !deadlines[pattern]) {
          if (patternCount >= patternLimit) {
            skipped++
            continue
          }
          patternCount++
        }
        if (action === 'precise') preciseLocationBlocked = true
        // Equivalent spellings and old/new guard names can address the
        // same permission. A lasting block wins over any earlier expiry.
        for (const name of names) {
          if (patterns[pattern]?.includes(name)) continue
          if (until) {
            const entry = (deadlines[pattern] ??= {})
            entry[name] = Math.max(entry[name] ?? 0, until)
          } else {
            ;(patterns[pattern] ??= []).push(name)
            if (deadlines[pattern]) {
              delete deadlines[pattern][name]
              if (!Object.keys(deadlines[pattern]).length) delete deadlines[pattern]
            }
          }
        }
        continue
      }
      const target = scope && site(scope.origin)
      if (!target) {
        skipped++
        continue
      }
      if (action === 'precise') preciseLocationBlocked = true
      const permissions = (target.permissions ??= {})
      // Only carry edit times for decisions we actually kept. Several
      // generations of preference keys can describe the same block.
      const modified = micros(row.last_modified) ? chromiumTime(row.last_modified) : undefined
      for (const name of names) {
        permissions[name] = 'deny'
        if (modified && modified <= now) {
          const times = (target.permissionChanges ??= {})
          times[name] = Math.max(times[name] ?? 0, modified)
        }
      }
      if (key === 'sound') target.muted = true
    }
    if (permission && !tooManyRules)
      for (const [origin, eligible] of decisions) {
        if (!eligible) continue
        if (contentRules.length >= patternLimit) {
          tooManyRules = true
          break
        }
        contentRules.push({ origin, key: permission })
      }
  }
  // Permanent, exact-origin blocks are saved with the other site
  // preferences. Reconcile aliases in either order without creating a
  // second site or revealing an older deadline when the block is removed.
  for (const [origin, entry] of Object.entries(deadlines)) {
    const permanent = site(origin, false)?.permissions
    if (!permanent) continue
    for (const name of Object.keys(entry)) if (permanent[name] === 'deny') delete entry[name]
    if (!Object.keys(entry).length) {
      delete deadlines[origin]
      patternCount--
    }
  }
  return {
    limits,
    skipped,
    patterns,
    deadlines,
    patternCount,
    preciseLocationBlocked,
    contentRules: tooManyRules ? [] : contentRules,
    tooManyRules,
  }
}
