import { detectAll } from 'tinyld/light'
import { languageCode } from './languages'

// The highlighted passage can be in a different language from the page.
// Prefer a confident result from the actual words, with the displayed
// document language as the fallback for a short or ambiguous fragment.
export function selectionLanguage(text: string, displayed?: string) {
  const sample = text.slice(0, 3500)
  if (/\p{L}/u.test(sample)) {
    const [first, second] = detectAll(sample)
    if (first && first.accuracy > 0.08 && (!second || first.accuracy > second.accuracy * 1.6)) {
      const language = languageCode(first.lang)
      if (language === 'zh-Hans' && languageCode(displayed) === 'zh-Hant') return 'zh-Hant'
      if (language) return language
    }
  }
  return languageCode(displayed)
}
