import { Parser } from 'htmlparser2'

export type BoardMetadata = {
  shared?: boolean
  created?: number
  updated?: number
}

// A ZIP may have separate composed and decomposed filenames, while
// Finder can change their spelling on extraction. Compare only the
// final component. Parent paths, case and compatibility forms stay exact.
function keyFor(path: string) {
  const start = path.lastIndexOf('/', path.length - 2) + 1
  return path.slice(0, start) + path.slice(start).normalize('NFC')
}
export function siblingLookup(paths: Iterable<string>) {
  const found = new Map<string, string | undefined>()
  for (const name of paths) {
    const key = keyFor(name)
    if (found.has(key) && found.get(key) !== name) found.set(key, undefined)
    else found.set(key, name)
  }
  return (name: string) => found.get(keyFor(name))
}

// The gallery sorts using numeric UTC timestamps. Only use plausible
// values, leaving a board undated if its original data is ambiguous.
function timestamp(value: string | undefined) {
  if (!value || !/^\d{10}(?:\.\d{1,9}|\d{3})?$/.test(value)) return
  const n = Number(value)
  const time = Math.round(n < 1e10 ? n * 1000 : n)
  return time <= Date.now() ? time : undefined
}

function directory(href?: string) {
  if (!href || href.length > 1024) return
  const match = /^(?:\.\/)?([^/?#\\]+)\/index\.html$/i.exec(href)
  if (!match) return
  try {
    const name = decodeURIComponent(match[1])
    return name && !name.startsWith('.') && !/[\\/:%\x00-\x1f\x7f]/.test(name) ? name : undefined
  } catch {
    return
  }
}

// Arc's collection stores dates and sharing badges on the list rows.
// Match only a direct child folder already discovered independently.
// The importer never opens an address found in gallery markup.
export function galleryMetadata(html: string) {
  const result = new Map<string, BoardMetadata>()
  const seen = new Set<string>()
  if (!html.includes('data-shared') || html.length > 2_000_000) return result
  let row: BoardMetadata | undefined
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === 'li') {
        row = {
          created: timestamp(attrs['data-created']),
          updated: timestamp(attrs['data-edited']),
          shared:
            attrs['data-shared'] === 'true'
              ? true
              : attrs['data-shared'] === 'false'
                ? false
                : undefined,
        }
      } else if (row && name === 'a' && attrs.class?.split(/\s+/).includes('row')) {
        const key = directory(attrs.href)?.normalize('NFC')
        if (!key || seen.size > 2048) return
        if (seen.has(key)) result.delete(key)
        else result.set(key, row)
        seen.add(key)
      }
    },
    onclosetag(name) {
      if (name === 'li') row = undefined
    },
  })
  parser.end(html)
  return result
}
