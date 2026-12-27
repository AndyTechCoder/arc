import type { Request } from './match'
import { publicReplacement, type PublicFiles } from './publicFiles'

export type Rewrite = (request: Request) => string | undefined

function single<K extends string>(value: unknown, key: K): value is Record<K, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    Object.hasOwn(value, key)
  )
}

// Chromium compares escaped parameter names, then copies the original
// encoded values. A round trip through URLSearchParams would change the
// spelling of unrelated fields (for example %20 vs + or %2f vs %2F).
function removeFields(input: string, names: ReadonlySet<string>) {
  let changed = false
  const keep: string[] = []
  for (const pair of input.split('&')) {
    if (!pair) continue
    const equals = pair.indexOf('=')
    const key = equals < 0 ? pair : pair.slice(0, equals)
    if (names.has(key)) changed = true
    else keep.push(equals < 0 ? pair + '=' : pair)
  }
  return changed ? keep.join('&') : undefined
}

export function rewriteFor(action: Record<string, unknown>, files?: PublicFiles): Rewrite | undefined {
  if (action.type === 'upgradeScheme' && single(action, 'type')) {
    return (r) => {
      if (!r.url.startsWith('http:')) return
      const url = new URL(r.url)
      url.protocol = 'https:'
      return url.href + r.anchor
    }
  }
  if (
    action.type === 'redirect' &&
    files &&
    Object.keys(action).length === 2 &&
    single(action.redirect, 'extensionPath')
  )
    return publicReplacement(files, action.redirect.extensionPath)
  // Accept only removal. A mixed transform must never silently turn
  // into a different rule by dropping an unsupported change.
  if (
    action.type !== 'redirect' ||
    Object.keys(action).length !== 2 ||
    !single(action.redirect, 'transform')
  )
    return
  const t = action.redirect.transform
  let fields: Set<string> | undefined
  if (single(t, 'queryTransform') && single(t.queryTransform, 'removeParams')) {
    const keys = t.queryTransform.removeParams
    if (!Array.isArray(keys) || !keys.length || keys.length > 1024) return
    fields = new Set()
    for (const key of keys) {
      if (typeof key !== 'string' || !key || key.length > 2048) return
      fields.add(encodeURIComponent(key).replaceAll('%20', '+'))
    }
  } else if (!single(t, 'query') || t.query !== '') return
  return (r) => {
    const at = r.url.indexOf('?')
    if (at < 0) return
    const result = fields ? removeFields(r.url.slice(at + 1), fields) : ''
    if (result === undefined) return
    return r.url.slice(0, at) + (result ? '?' + result : '') + r.anchor
  }
}
