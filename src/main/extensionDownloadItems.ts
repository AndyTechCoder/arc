import type { Download } from '../shared/types'
import { openableDownload, runningDownload } from '../shared/downloads'
import { webURL } from '../shared/webURL'

type Item = chrome.downloads.DownloadItem

export function visibleTransfer(d: Download | undefined): d is Download {
  return !!(
    d &&
    !d.imported &&
    !d.arcDownload &&
    d.path &&
    typeof d.mime === 'string' &&
    Number.isFinite(new Date(d.started).getTime()) &&
    (d.finished === undefined || Number.isFinite(new Date(d.finished).getTime())) &&
    webURL(d.source)
  )
}

// Only data already visible in this Profile's download list. Never send
// a local folder, an initiation referrer or the file's access token.
export function describeTransfer(d: Download, id: number): Item {
  const running = runningDownload(d)
  const complete = d.state === 'completed'
  return {
    id,
    url: d.source,
    finalUrl: d.source,
    referrer: '',
    ...(d.requestedBy && { byExtensionId: d.requestedBy.id, byExtensionName: d.requestedBy.name }),
    filename: d.name.replace(/^.*[\\/]/, ''),
    incognito: false,
    danger: openableDownload(d) ? 'safe' : 'file',
    mime: d.mime ?? '',
    startTime: new Date(d.started).toISOString(),
    ...(d.finished === undefined ? {} : { endTime: new Date(d.finished).toISOString() }),
    state: running ? 'in_progress' : complete ? 'complete' : 'interrupted',
    paused: d.state === 'paused',
    canResume: d.state === 'paused',
    ...(running || complete
      ? {}
      : { error: d.state === 'cancelled' ? 'USER_CANCELED' : 'NETWORK_FAILED' }),
    bytesReceived: d.bytes,
    totalBytes: d.size || (complete ? d.bytes : -1),
    fileSize: complete ? d.bytes : -1,
    exists: complete,
  }
}

const changedFields = [
  'url',
  'finalUrl',
  'filename',
  'danger',
  'mime',
  'state',
  'paused',
  'canResume',
  'error',
  'totalBytes',
  'fileSize',
  'exists',
  'endTime',
] as const

// Like Chromium, do not fire onChanged on every progress sample. Clients
// that draw progress can read the current byte count with search({ id }).
export function transferDelta(before: Item, after: Item) {
  const delta: Record<string, unknown> = { id: after.id }
  let changed = false
  for (const key of changedFields) {
    if (before[key] === after[key]) continue
    delta[key] = { previous: before[key], current: after[key] }
    changed = true
  }
  return changed ? delta : undefined
}

const comparable = new Set<string>([
  'id',
  'bytesReceived',
  'startTime',
  'url',
  'finalUrl',
  'filename',
  'mime',
  'state',
  'danger',
  'error',
  'exists',
  'fileSize',
  'totalBytes',
  'paused',
  'endTime',
])
export function iconSize(options: unknown) {
  if (options === undefined) return 32
  if (
    options &&
    typeof options === 'object' &&
    !Array.isArray(options) &&
    Object.keys(options).every((k) => k === 'size')
  ) {
    const { size } = options as chrome.downloads.GetFileIconOptions
    if (size === undefined || size === 32) return 32
    if (size === 16) return 16
  }
  throw Error('Expected icon size 16 or 32.')
}

function invalid(): never {
  throw Error('Unsupported downloads query.')
}

export function downloadFilter(raw: unknown) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) invalid()
  const filters: ((item: Item) => boolean)[] = []
  let limit = 1000
  let id: number | undefined
  let order: { property: keyof Item; direction: number }[] = []
  for (const [field, value] of Object.entries(raw)) {
    if (value === undefined) continue
    if (field === 'limit') {
      if (!Number.isSafeInteger(value) || value < 0) invalid()
      limit = value || 1000
    } else if (field === 'id') {
      if (!Number.isSafeInteger(value) || value <= 0) invalid()
      id = value
      filters.push((item) => item.id === value)
    } else if (field === 'query' || field === 'orderBy') {
      if (
        !Array.isArray(value) ||
        value.length > 32 ||
        value.some((term) => typeof term !== 'string' || term.length > 2048)
      )
        invalid()
      if (field === 'orderBy') {
        order = value.map((entry: string) => {
          const property = entry.replace(/^-/, '')
          if (!comparable.has(property)) invalid()
          return { property: property as keyof Item, direction: entry.startsWith('-') ? -1 : 1 }
        })
      } else {
        const terms = value.map((term: string) => term.toLowerCase())
        filters.push((item) => {
          const text = (item.filename + '\n' + item.url).toLowerCase()
          return terms.every((term) =>
            term.startsWith('-') ? !text.includes(term.slice(1)) : text.includes(term),
          )
        })
      }
    } else if (field === 'totalBytesGreater' || field === 'totalBytesLess') {
      if (!Number.isFinite(value)) invalid()
      filters.push((item) =>
        field === 'totalBytesGreater' ? item.totalBytes > value : item.totalBytes < value,
      )
    } else if (['startedBefore', 'startedAfter', 'endedBefore', 'endedAfter'].includes(field)) {
      if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) invalid()
      const at = Date.parse(value)
      filters.push((item) => {
        const time = field.startsWith('started') ? item.startTime : item.endTime
        return !!time && (field.endsWith('Before') ? Date.parse(time) < at : Date.parse(time) > at)
      })
    } else if (comparable.has(field)) {
      filters.push((item) => item[field as keyof Item] === value)
    } else {
      // No JavaScript regular expressions from extensions on the browser
      // event loop. Never silently broaden an unsupported constraint.
      invalid()
    }
  }
  return {
    id,
    select(items: Item[]) {
      const result = items.filter((item) => filters.every((filter) => filter(item)))
      if (order.length)
        result.sort((a, b) => {
          for (const { property, direction } of order) {
            const x = a[property] ?? ''
            const y = b[property] ?? ''
            if (x !== y) return (x < y ? -1 : 1) * direction
          }
          return 0
        })
      return result.slice(0, limit)
    },
  }
}

// A requested filename is one visible component. Do not let an extension
// choose a directory, disguise the suffix with bidi controls, or pass
// text to the Save panel that a filesystem would silently truncate.
function visibleName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() === value &&
    !!value &&
    !/^[.]|[.]$|[\\/:*?"<>|\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) &&
    value.isWellFormed() &&
    Buffer.byteLength(value) <= 220
  )
}

export function extensionDownload(raw: unknown) {
  function unsupported(): never {
    throw Error('Choose an HTTPS link and a plain filename for this download.')
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) unsupported()
  const { url, filename, method, saveAs, conflictAction } = raw as Record<string, unknown>
  if (
    Object.keys(raw).some(
      (key) => !['url', 'filename', 'method', 'saveAs', 'conflictAction'].includes(key),
    ) ||
    typeof url !== 'string' ||
    url.length > 16_384 ||
    /[\p{Cc}\\]/u.test(url) ||
    (filename !== undefined && !visibleName(filename)) ||
    (saveAs !== undefined && typeof saveAs !== 'boolean') ||
    (method !== undefined && method !== 'GET') ||
    (conflictAction !== undefined && conflictAction !== 'uniquify' && conflictAction !== 'prompt')
  )
    unsupported()
  const address = webURL(url)
  if (
    !address ||
    (address.protocol !== 'https:' && !['127.0.0.1', '[::1]', 'localhost'].includes(address.hostname))
  )
    unsupported()
  address.hash = ''
  let suggested
  try {
    suggested = decodeURIComponent(address.pathname.split('/').pop() ?? '')
  } catch {
    /* use the default name */
  }
  return { address, name: filename ?? (visibleName(suggested) ? suggested : 'Download') }
}

// A manager may change the visible stem of a document, image or media
// file. It cannot change the type, select a directory, hide the file
// or authorize replacement. "overwrite" needs the same native approval
// as "prompt", even when automatic saving is enabled in the Profile.
export function filenameSuggestion(original: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const { filename, conflictAction } = value as Record<string, unknown>
  if (
    !visibleName(original) ||
    !openableDownload({ path: original }) ||
    !visibleName(filename) ||
    !visibleName(filename.normalize('NFKC')) ||
    !filename.endsWith(original.slice(original.lastIndexOf('.'))) ||
    filename.slice(0, filename.lastIndexOf('.')).trimEnd().endsWith('.') ||
    Object.keys(value).some((key) => key !== 'filename' && key !== 'conflictAction') ||
    (conflictAction !== undefined &&
      !['uniquify', 'prompt', 'overwrite'].some((action) => action === conflictAction))
  )
    return
  return { filename, prompt: conflictAction === 'prompt' || conflictAction === 'overwrite' }
}
