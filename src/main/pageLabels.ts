import catalogue from '../../assets/page-menu/labels.json'
import { languageName } from '../shared/languages'

export type PageCaption = keyof typeof catalogue.labels

// Match Chromium's Mac locale families, independently of the web
// page's language and the Profile's Accept-Language preference.
export function pageMenuLocale(locale: string) {
  try {
    const tag = new Intl.Locale(locale.replaceAll('_', '-'))
    const { language, region } = tag
    if (language === 'zh') return tag.maximize().script === 'Hant' ? 'zh-TW' : 'zh-CN'
    if (language === 'es' && region && region !== 'ES') return 'es-419'
    if (language === 'pt') return !region || region === 'BR' ? 'pt-BR' : 'pt-PT'
    if (language === 'no') return 'nb'
    if (language === 'en') return region === 'GB' ? 'en-GB' : 'en'
    if (catalogue.locales.includes(language)) return language
  } catch {
    // A missing locale can be reported while Electron is starting.
  }
  return 'en'
}

export function pageLabels(locale: string) {
  const language = pageMenuLocale(locale)
  const index = catalogue.locales.indexOf(language)
  return {
    text(key: PageCaption, ...values: string[]) {
      const format = catalogue.labels[key][index] ?? key
      // Replace once. A selection can itself include a placeholder
      // or a menu mnemonic, and some languages reverse the arguments.
      return format.replace(/\$([12])/g, (_, n) => (values[Number(n) - 1] ?? '').replaceAll('&', '&&'))
    },
    language(code: string) {
      if (language === 'en') return languageName(code)
      return new Intl.DisplayNames(language, { type: 'language' }).of(code) ?? languageName(code)
    },
  }
}
