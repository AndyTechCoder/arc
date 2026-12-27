// Header changes are additive, limited to independent frame restrictions.
// The main process appends them without handing the worker the original
// policies, cookies or credentials.
export type FramePolicy = {
  header: 'content-security-policy' | 'permissions-policy'
  value: string
}

const directives = new Set([
  'default-src',
  'script-src',
  'script-src-elem',
  'script-src-attr',
  'style-src',
  'style-src-elem',
  'style-src-attr',
  'font-src',
  'img-src',
  'connect-src',
  'object-src',
  'child-src',
  'frame-src',
  'worker-src',
  'media-src',
  'manifest-src',
  'sandbox',
  'form-action',
  'base-uri',
  'frame-ancestors',
  'upgrade-insecure-requests',
  'block-all-mixed-content',
])

function restrictsContent(value: string) {
  // A comma can introduce a second policy with its own reporting endpoint.
  if (value.includes(',')) return false
  const entries = value
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
  return (
    entries.length > 0 && entries.every((entry) => directives.has(entry.split(' ', 1)[0].toLowerCase()))
  )
}

export function additionalPolicies(action: Record<string, unknown>) {
  const ops = action.responseHeaders
  if (
    action.type !== 'modifyHeaders' ||
    Object.keys(action).length !== 2 ||
    !Array.isArray(ops) ||
    !ops.length ||
    ops.length > 32
  )
    return
  const policies: FramePolicy[] = []
  for (const op of ops) {
    if (
      !op ||
      typeof op.header !== 'string' ||
      typeof op.value !== 'string' ||
      op.operation !== 'append' ||
      Object.keys(op).length !== 3 ||
      !/^[\x20-\x7e]{1,2048}$/.test(op.value)
    )
      return
    const header = op.header.toLowerCase()
    const value = op.value.trim()
    if (header === 'content-security-policy' && restrictsContent(value)) policies.push({ header, value })
    else if (header === 'permissions-policy' && /^[a-z][a-z0-9-]{0,62}=\(\)$/.test(value))
      policies.push({ header, value })
    else return
  }
  return policies
}

export function appendPolicies(headers: Record<string, string[]>, additions: readonly FramePolicy[]) {
  const names = new Map(Object.keys(headers).map((name) => [name.toLowerCase(), name]))
  const merged = { ...headers }
  let bytes = 0
  for (const { header, value } of additions) {
    const name = names.get(header) ?? header
    // A Permissions-Policy header supersedes Feature-Policy in Chromium.
    // Preserve a site's standalone legacy policy in that case.
    if (header === 'permissions-policy' && !names.has(header) && names.has('feature-policy')) continue
    const prior = merged[name] ?? []
    if (prior.includes(value)) continue
    const amount = name.length + value.length + 4
    if (bytes + amount > 32768) break
    bytes += amount
    merged[name] = [...prior, value]
  }
  return bytes ? merged : headers
}
