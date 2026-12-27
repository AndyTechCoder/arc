import { extensionAccess } from '../../shared/extensionActions'
import type { Rewrite } from './redirect'

export type PublicFiles = {
  id: string
  dynamicId?: string
  publicFiles?: { paths: string[]; origins: string[]; dynamic: boolean }[]
}

const types = new Set(['script', 'image', 'media', 'font', 'stylesheet', 'xmlhttprequest', 'object'])

function matches(pattern: string, path: string) {
  const name = pattern.replace(/^\//, '')
  if (name.length > 1024) return false
  if (!name.includes('*')) return name === path
  // Manifest resource globs only use * as a wildcard. Match the first
  // and last pieces against the ends, and the rest in order.
  const pieces = name.split('*')
  const first = pieces.shift()!
  const last = pieces.pop()!
  if (!path.startsWith(first) || !path.endsWith(last)) return false
  let offset = first.length
  for (const piece of pieces) {
    const next = path.indexOf(piece, offset)
    if (next < 0) return false
    offset = next + piece.length
  }
  return offset + last.length <= path.length
}

export function publicReplacement(files: PublicFiles, ref: unknown): Rewrite | undefined {
  if (typeof ref !== 'string' || ref.length > 1024 || !/^\/[a-zA-Z0-9._/-]+$/.test(ref)) return
  const path = ref.slice(1)
  if (path.split('/').some((part) => !part || part === '.' || part === '..')) return
  const entries = files.publicFiles?.filter(({ paths }) => paths.some((item) => matches(item, path)))
  if (!entries?.length || !/^[a-p]{32}$/.test(files.id)) return
  const dynamic = entries.some(({ dynamic }) => dynamic)
  const host = dynamic ? files.dynamicId : files.id
  // Never substitute a public, stable ID when Chromium uses a temporary
  // one. Only the installed extension object can supply this authority.
  if (!host || (dynamic && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(host))) return
  const url = 'chrome-extension://' + host + ref
  const allowed = entries.map((entry) => ({ hosts: entry.origins }))
  return (request) => {
    if (!types.has(request.type) || !request.initiatorURL) return
    const origin = request.initiatorURL
    if (!allowed.some((item) => extensionAccess(item, origin) !== 'none')) return
    // Chromium serves the package, checks the initiator again and applies
    // the site's CSP. The original URL and query never enter the target.
    return url
  }
}
