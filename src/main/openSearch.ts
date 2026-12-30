import { SEARCH_TEMPLATE_LIMIT, searchOrigin } from '../shared/urls'

// Resolve the standard OpenSearch fields used by Chromium for a reviewed URL.
// The resulting shortcut is an ordinary HTTPS GET. Keep the entire
// authority literal, even for a locale or an optional numeric field.
export function searchTemplate(raw: unknown, locale?: string) {
  if (typeof raw !== 'string' || raw.length > SEARCH_TEMPLATE_LIMIT) return
  const authority = /^https:\/\/([^/?#\\]+)/i.exec(raw)?.[1]
  if (!authority || /[{}@]|%s/.test(authority)) return
  let terms = 0
  const template = raw.replace(
    /%s|\{(searchTerms|inputEncoding|outputEncoding|language|count|startIndex|startPage)(\?)?\}/g,
    (field, name, optional) => {
      if (field === '%s' || name === 'searchTerms') {
        terms++
        return '%s'
      }
      if (name === 'inputEncoding') return 'UTF-8'
      if (name === 'language')
        return locale && locale.length <= 64 && /^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(locale)
          ? locale
          : field
      if (optional) return ''
      if (name === 'outputEncoding') return 'UTF-8'
      return name === 'count' ? '10' : '1'
    },
  )
  // Removing an optional value must not join two fragments into another
  // search slot. Leave unsupported and vendor-specific expressions out.
  if (!terms || /[{}]/.test(template) || template.split('%s').length !== terms + 1) return
  const origin = searchOrigin(template)
  if (!origin?.startsWith('https://')) return
  return { origin, template }
}
