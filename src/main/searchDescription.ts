import { SaxesParser } from 'saxes'
import { webURL } from '../shared/webURL'
import { searchTemplate } from './openSearch'
import { DESCRIPTION_LIMIT } from '../shared/searchDiscovery'

const namespaces = new Set([
  '',
  'http://a9.com/-/spec/opensearch/1.1/',
  'http://a9.com/-/spec/opensearch/1.0/',
  'http://www.mozilla.org/2006/browser/search/',
])
const parameterNamespace = 'http://a9.com/-/spec/opensearch/extensions/parameters/1.0/'

// Only advertise the HTML results page. Never follow links to icons,
// suggestion endpoints, updates or other resources from the description.
export function readDescription(source: unknown, origin: string, locale: string) {
  if (
    typeof source !== 'string' ||
    source.length > DESCRIPTION_LIMIT ||
    /<!DOCTYPE|<!ENTITY/i.test(source)
  )
    return
  const parser = new SaxesParser({ xmlns: true })
  let depth = 0
  let root = ''
  let name = ''
  let field = ''
  let value = ''
  let encoding = ''
  let template = ''
  let results = false
  let nodes = 0
  const params: string[] = []
  function invalid(): never {
    throw Error('Unsupported search description')
  }
  function text(data: string) {
    if (field && depth === 2) value += data
  }
  parser.on('doctype', invalid)
  parser.on('text', text)
  parser.on('cdata', text)
  parser.on('xmldecl', (decl) => {
    if (decl.encoding && !/^utf-?8$/i.test(decl.encoding)) invalid()
  })
  parser.on('opentag', (tag) => {
    if (++depth > 12 || ++nodes > 256) invalid()
    const { local, uri, attributes } = tag
    if (depth === 1) {
      if (!namespaces.has(uri) || !['OpenSearchDescription', 'SearchPlugin'].includes(local)) invalid()
      root = uri
      return
    }
    const attr = (key: string) => attributes[key]?.value ?? ''
    if (depth === 2 && uri === root) {
      if (local === 'ShortName' || local === 'InputEncoding') {
        field = local
        value = ''
      } else if (
        local === 'Url' &&
        !template &&
        attr('type').trim().toLowerCase() === 'text/html' &&
        (!attr('rel') || attr('rel').split(/\s+/).includes('results')) &&
        (!attr('method') || attr('method').toUpperCase() === 'GET')
      ) {
        template = attr('template')
        if (!template || /[\s\p{Cc}\p{Cf}\\]/u.test(template)) invalid()
        results = true
      }
    } else if (depth === 3 && results) {
      // Do not silently drop conditional or vendor-specific parameters.
      if (
        local !== 'Param' ||
        (uri !== root && uri !== parameterNamespace) ||
        !/^[a-z0-9._~-]+$/i.test(attr('name')) ||
        attributes.value === undefined ||
        /[&#\s\p{Cc}\p{Cf}\\]/u.test(attr('value')) ||
        attr('condition')
      )
        invalid()
      params.push(attr('name') + '=' + attr('value'))
    } else if (field || results) invalid()
  })
  parser.on('closetag', () => {
    if (depth === 2) {
      if (field === 'ShortName' && !name) name = value.trim().replace(/\s+/g, ' ')
      if (field === 'InputEncoding' && !encoding) encoding = value.trim()
      results = false
      field = ''
    }
    depth--
  })
  try {
    parser.write(source).close()
  } catch {
    return
  }
  if (
    !name ||
    name.length > 80 ||
    /[\p{Cc}\p{Cf}]/u.test(name) ||
    !template ||
    (encoding && !/^utf-?8$/i.test(encoding))
  )
    return
  if (params.length) {
    const at = template.indexOf('#')
    const head = at < 0 ? template : template.slice(0, at)
    const separator = !head.includes('?') ? '?' : /[?&]$/.test(head) ? '' : '&'
    template = head + separator + params.join('&') + template.slice(head.length)
  }
  if (template.includes('%s')) return
  const link = searchTemplate(template, locale)
  if (!link || link.origin !== origin || link.template.split('%s').length !== 2) return
  // Check again after URL normalization. Neither the XML nor any declared
  // keyword can override the address the user visited.
  if (webURL(link.template)?.origin !== origin) return
  return { name, template: link.template }
}
