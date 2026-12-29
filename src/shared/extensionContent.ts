import type { Profile } from './types'
import { contentPattern, patternKeys } from './sitePatterns'
import { popupRule, sitePermission } from './permissions'
import { webURL } from './webURL'

// A site can always be made more restrictive. A neutral rule exempts
// a more specific site from this extension's own broad block. It never
// grants a permission, cancels another extension's block or changes a
// user's choices. Device and private data access still need approval.
export const contentTypes = {
  images: 'images',
  javascript: 'javascript',
  popups: 'popups',
  sound: 'sound',
  location: 'geolocation',
  microphone: 'media:audio',
  camera: 'media:video',
  clipboard: 'clipboard-read',
  notifications: 'notifications',
  automaticDownloads: 'automatic-downloads',
} as const
export type ContentType = keyof typeof contentTypes
export type ContentRules = Record<string, Record<string, boolean>>
export type ContentOwners = Record<string, string[]>
export const maxRules = 2048

export function contentKey(type: unknown) {
  if (typeof type !== 'string' || !Object.hasOwn(contentTypes, type))
    throw Error('Unsupported content setting.')
  return contentTypes[type as ContentType]
}

function pattern(raw: unknown) {
  if (raw === '<all_urls>' || raw === '*://*/*' || raw === '*://*:*/*') return '*'
  if (typeof raw !== 'string' || raw.length > 2048 || raw.includes('[*.]'))
    throw Error('Invalid content setting pattern.')
  // Extension match patterns use *.domain and a literal /* path. Their
  // default ports differ from Chromium's saved website preferences.
  const parts = /^(\*|https?):\/\/(\*\.)?(\[[a-f0-9:.]+\]|[^/:]+)(?::(\*|\d+))?\/\*$/i.exec(raw)
  if (!parts) throw Error('Use an HTTP or HTTPS match pattern ending in /*.')
  const scheme = parts[1].toLowerCase()
  const port = parts[4] ?? (scheme === '*' ? '*' : scheme === 'http' ? '80' : '443')
  const parsed = contentPattern(scheme + '://' + (parts[2] ? '[*.]' : '') + parts[3] + ':' + port)
  if (!parsed) throw Error('Invalid content setting pattern.')
  return 'origin' in parsed ? parsed.origin : parsed.pattern
}

type Options = Record<string, unknown>
export function contentDetails(value: unknown): Options {
  if (!value || Array.isArray(value) || typeof value !== 'object')
    throw Error('Provide content setting details.')
  const options = value as Options
  if (
    (options.scope !== undefined && options.scope !== 'regular') ||
    (options.incognito !== undefined && options.incognito !== false)
  )
    throw Error('Only the regular Profile is available.')
  if (options.resourceIdentifier !== undefined) throw Error('Resource identifiers are unavailable.')
  return options
}

export function contentOrigin(value: unknown) {
  const { primaryUrl, secondaryUrl } = contentDetails(value)
  const origin = typeof primaryUrl === 'string' && webURL(primaryUrl)?.origin
  if (!origin) throw Error('Provide an HTTP or HTTPS primary URL.')
  if (
    secondaryUrl !== undefined &&
    (typeof secondaryUrl !== 'string' || webURL(secondaryUrl)?.origin !== origin)
  )
    throw Error('Only first-party settings are available.')
  return origin
}

export function contentRule(type: ContentType, value: unknown) {
  const { primaryPattern, secondaryPattern, setting } = contentDetails(value)
  const primary = pattern(primaryPattern)
  if (secondaryPattern !== undefined && pattern(secondaryPattern) !== '*')
    throw Error('Separate embedding site patterns are unavailable.')
  const neutral = ['images', 'javascript', 'sound', 'popups'].includes(type) ? 'allow' : 'ask'
  if (setting !== 'block' && setting !== neutral)
    throw Error('This setting supports block or ' + neutral + '. Only the user can grant site access.')
  return { primary, block: setting === 'block' }
}

// Validate a restored layer independently of the extension's version.
// In particular an arbitrary key must never become a permission name.
export function validContentRules(raw: unknown): raw is ContentRules {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  let count = 0
  for (const [key, rules] of Object.entries(raw)) {
    if (
      !Object.values<string>(contentTypes).includes(key) ||
      !rules ||
      typeof rules !== 'object' ||
      Array.isArray(rules)
    )
      return false
    for (const [name, block] of Object.entries(rules)) {
      if (++count > maxRules || typeof block !== 'boolean') return false
      if (name === '*') continue
      const parsed = contentPattern(name)
      if (!parsed || ('pattern' in parsed ? parsed.pattern : parsed.origin) !== name) {
        // A canonical default-port origin has no explicit port. The
        // preference parser interprets an omitted port as a wildcard.
        if (webURL(name)?.origin !== name) return false
      }
    }
  }
  return true
}

export function ruleCount(rules: ContentRules) {
  return Object.values(rules).reduce((sum, group) => sum + Object.keys(group).length, 0)
}
export function editRules(
  rules: ContentRules,
  key: string,
  change?: { primary: string; block: boolean },
) {
  if (!change) {
    if (!rules[key]) return rules
    const next = { ...rules }
    delete next[key]
    return next
  }
  const group = rules[key]
  const { primary, block } = change
  if (group?.[primary] === block) return rules
  if (group?.[primary] === undefined && ruleCount(rules) >= maxRules)
    throw Error('Too many content setting rules. Clear a category before adding more.')
  return { ...rules, [key]: { ...group, [primary]: block } }
}

// One match per category per extension. A second extension does not
// supersede a restriction belonging to the first.
export function contentOwners(
  extensions: Iterable<{ name: string; rules: ContentRules }>,
  origin: string,
) {
  const owners: ContentOwners = {}
  let patterns: string[] | undefined
  for (const { name, rules } of extensions) {
    for (const [key, choices] of Object.entries(rules)) {
      patterns ??= patternKeys(origin)
      const found = patterns.find((pattern) => Object.hasOwn(choices, pattern))
      if (found && choices[found] === true) (owners[key] ??= []).push(name)
    }
  }
  return owners
}
export function contentResult(profile: Profile, origin: string, key: string, owners: ContentOwners) {
  if (owners[key]?.length) return { setting: 'block' }
  if (key === 'popups') return { setting: popupRule(profile, origin) === 'allow' ? 'allow' : 'block' }
  const answer = sitePermission(profile, origin, key)
  return { setting: answer === 'deny' ? 'block' : answer === 'allow' ? 'allow' : 'ask' }
}
