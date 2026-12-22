export type JsonDisplay = 'device' | 'light' | 'dark' | 'off'
export interface JsonEntry {
  key?: string
  // Keep the original token, including quotes or the collection opener.
  token: string
  children?: JsonEntry[]
}

export function acceptsJson(contentType: string) {
  return /^(?:application\/(?:[\w.-]+\+)?json|text\/(?:json|plain))$/i.test(contentType)
}

// Retain property order, duplicate keys, precise numbers and escaping. Using
// an ordinary object as the display model would lose each of these details.
// Chromium can still display oversized or malformed responses as raw text.
export function readJsonDocument(raw: string, plainText = false): JsonEntry | undefined {
  if (!raw.length || raw.length > 8 * 1024 * 1024) return
  const source = raw.trim()
  if (!source || (plainText && source[0] !== '{' && source[0] !== '[')) return
  let cursor = 0
  let count = 0
  const skip = () => {
    while (cursor < source.length && source.charCodeAt(cursor) <= 32) cursor++
  }
  const quoted = () => {
    const start = cursor++
    while (cursor < source.length) {
      const c = source[cursor++]
      if (c === '"') break
      if (c === '\\') cursor++
    }
    return source.slice(start, cursor)
  }
  const entry = (depth: number, key?: string): JsonEntry => {
    if (depth > 100 || ++count > 120000) throw new RangeError()
    const first = source[cursor]
    if (first === '"') return { key, token: quoted() }
    if (first !== '{' && first !== '[') {
      const start = cursor++
      while (cursor < source.length && !/[\s,\]}]/.test(source[cursor])) cursor++
      return { key, token: source.slice(start, cursor) }
    }
    cursor++
    skip()
    const children: JsonEntry[] = []
    const close = first === '{' ? '}' : ']'
    while (cursor < source.length && source[cursor] !== close) {
      let name: string | undefined
      if (first === '{') {
        name = quoted()
        skip()
        cursor++ // colon
        skip()
      }
      children.push(entry(depth + 1, name))
      skip()
      if (source[cursor] === ',') {
        cursor++
        skip()
      }
    }
    cursor++
    return { key, token: first, children }
  }
  try {
    // Let V8 validate all syntax before indexing tokens. No parsed value is
    // assigned to an object property or sent across a process boundary.
    JSON.parse(raw)
    return entry(0)
  } catch {
    return
  }
}
