import codes from './languages.json' with { type: 'json' }
import type { Preferences, Profile } from './types'

const names = new Intl.DisplayNames('en', { type: 'language' })
export const languageName = (code: string) => (codes.includes(code) ? (names.of(code) ?? code) : '')
export const languages = codes
  .slice()
  .sort((a, b) => languageName(a).localeCompare(languageName(b), 'en'))

export function languageCode(value: string | undefined) {
  if (!value || value.length > 50) return
  try {
    const tag = new Intl.Locale(value.trim().replaceAll('_', '-'))
    if (tag.language === 'zh') return tag.maximize().script === 'Hant' ? 'zh-Hant' : 'zh-Hans'
    if (tag.language === 'no') return 'nb'
    if (tag.language === 'fil') return 'tl'
    if (codes.includes(tag.language)) return tag.language
  } catch {
    /* Malformed language attributes are common. */
  }
  return undefined
}
// Limit selection work to a single bounded, explicit text request. Longer
// selections use the page translator, which streams batches from the guest.
export const maxSelectionText = 5000

export type TranslationRules = {
  disabled?: boolean
  target?: string
  never?: string[]
  sites?: string[]
  // A blank target follows the Profile's current choice. Imported pairs
  // keep their explicit destination and wait for approval in Languages.
  automatic?: Record<string, string>
  suggestions?: Record<string, string>
}
export function targetLanguage(
  preferences: Pick<Preferences, 'translateTarget'>,
  locale?: string,
  profile?: Pick<Profile, 'translation'>,
) {
  return (
    languageCode(profile?.translation?.target ?? preferences.translateTarget) ??
    languageCode(locale) ??
    'en'
  )
}
export function translationPolicy(
  prefs: Pick<Preferences, 'translateNeverHosts' | 'translateTarget'>,
  profile: Pick<Profile, 'translation'>,
  code: string,
  host: string,
  locale?: string,
) {
  const rules = profile.translation
  if (
    !host ||
    !codes.includes(code) ||
    rules?.disabled ||
    rules?.never?.includes(code) ||
    rules?.sites?.includes(host) ||
    prefs.translateNeverHosts.includes(host)
  )
    return
  const to = rules?.automatic?.[code]
  const target = to || targetLanguage(prefs, locale, profile)
  if (target !== code && codes.includes(target)) return { target, automatic: to !== undefined }
  return undefined
}

export function setTranslationRule(
  profile: Pick<Profile, 'translation'>,
  code: string,
  rule: 'automatic' | 'never' | 'ask',
  target = '',
) {
  if (!codes.includes(code) || (target && (!codes.includes(target) || code === target))) return
  const prefs = (profile.translation ??= {})
  delete prefs.automatic?.[code]
  delete prefs.suggestions?.[code]
  if (prefs.never) prefs.never = prefs.never.filter((value) => value !== code)
  if (rule === 'automatic') (prefs.automatic ??= {})[code] = target
  if (rule === 'never') (prefs.never ??= []).push(code)
}

export function resetTranslationRules(profile: Pick<Profile, 'translation'>) {
  if (profile.translation) {
    delete profile.translation.never
    delete profile.translation.sites
    delete profile.translation.automatic
    delete profile.translation.suggestions
  }
}
export function translationRoute(from: string, to: string) {
  if (from === to || !codes.includes(from) || !codes.includes(to)) return []
  return from === 'en' || to === 'en'
    ? [{ from, to }]
    : [
        { from, to: 'en' },
        { from: 'en', to },
      ]
}
export interface TranslationPack {
  model: Uint8Array
  shortlist: Uint8Array
  vocabs: Uint8Array[]
}
export interface PageLanguage {
  // Resolved by the browser for the current Profile, never by the page.
  offers?: { allowed: boolean; checking?: true }
  code: string
  document: string
  translated?: string
  pending?: string
  checked?: boolean
}
export type TranslationTask =
  | { op: 'begin'; document: string; job: string; from: string }
  | { op: 'apply'; document: string; job: string; results: string[] }
  | { op: 'original'; document: string }

export type TranslationBatch = {
  document: string
  job: string
  lines: string[]
  inline?: number[]
  initial: boolean
  more: boolean
}
