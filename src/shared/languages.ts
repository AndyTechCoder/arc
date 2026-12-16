import codes from './languages.json'
import type { Preferences } from './types'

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
export function targetLanguage(preferences: Pick<Preferences, 'translateTarget'>, locale?: string) {
  return languageCode(preferences.translateTarget) ?? languageCode(locale) ?? 'en'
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
  code: string
  document: string
  translated?: string
  pending?: string
}
export type TranslationTask =
  | { op: 'begin'; document: string; job: string }
  | { op: 'apply'; document: string; job: string; results: string[] }
  | { op: 'original'; document: string }

export type TranslationBatch = { document: string; job: string; lines: string[]; initial: boolean }
