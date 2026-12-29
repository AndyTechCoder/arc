import { dict, string } from './arcFormat'
import { parsePull } from './pulls'

// Swift enum cases and their associated value can each be boxed. Never
// treat an ambiguous case (e.g. both placeholder and url) as an address.
function value(raw: unknown) {
  const box = dict(raw)
  if (!Object.hasOwn(box, '_0')) return raw
  return Object.keys(box).length === 1 ? box._0 : undefined
}

export function githubSource(folder: unknown) {
  const provider = value(dict(value(folder)).dataSource)
  if (typeof provider === 'string') return provider === 'github'
  const fields = Object.keys(dict(provider))
  const github = dict(provider).github
  return (
    fields.length === 1 &&
    fields[0] === 'github' &&
    !!github &&
    typeof github === 'object' &&
    !Array.isArray(github)
  )
}

export function arcLivePull(raw: unknown, dictionaryKey = false) {
  const id = value(raw)
  const fields = Object.keys(dict(id))
  const url =
    fields.length === 1 && fields[0] === 'url'
      ? string(value(dict(id).url))
      : dictionaryKey
        ? string(id)
        : ''
  if (!url || url.length > 2048) return
  const link = parsePull(url)
  // Parsing normalizes user input, including whitespace, port and path
  // components. A sidebar ID must already be a bare pull request URL.
  if (!link || link.url.toLowerCase() !== url.replace(/\/$/, '').toLowerCase()) return
  return link.url
}
