import type { Extension } from 'electron'
import { extensionFile } from './extensionFile'
import { panelURL } from '../shared/extensionPanel'

function invalid(): never {
  throw Error('Invalid notification options.')
}

export function noticeId(id: unknown) {
  if (typeof id !== 'string' || Buffer.byteLength(id) > 500) return invalid()
  return id
}

const maxIcon = 512 * 1024
// Do not resolve a path through the OS, use a remote image, or open a
// file from another extension. A notification can only supply PNG bytes.
export function noticeImage(ext: Pick<Extension, 'id' | 'path'>, source: unknown) {
  if (typeof source !== 'string') return invalid()
  const data = 'data:image/png;base64,'
  let bytes: Buffer | undefined
  if (source.startsWith(data)) {
    const content = source.slice(data.length)
    if (content.length > Math.ceil(maxIcon / 3) * 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(content))
      return invalid()
    bytes = Buffer.from(content, 'base64')
  } else {
    const prefix = 'chrome-extension://' + ext.id + '/'
    const path = source.startsWith(prefix) ? source.slice(prefix.length) : source
    const page = panelURL(ext.id, path.startsWith('./') ? path.slice(2) : path)
    if (!page || !/\.png$/i.test(page.pathname)) return invalid()
    bytes = extensionFile(ext.path, decodeURIComponent(page.pathname.slice(1)), maxIcon)
  }
  if (
    !bytes ||
    bytes.length < 33 ||
    bytes.length > maxIcon ||
    bytes.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452'
  )
    return invalid()
  for (const index of [16, 20]) {
    const dimension = bytes.readUInt32BE(index)
    if (!dimension || dimension > 1024) return invalid()
  }
  return bytes
}

// Keep just the supported fields. The extension cannot pass an OS
// notification identifier, a raw XML payload, a sound file or reply options.
function line(value: unknown, limit: number) {
  if (typeof value !== 'string' || value.length > limit) return invalid()
  return value.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, ' ').trim()
}

type Fields = Omit<
  chrome.notifications.NotificationOptions<true>,
  'iconUrl' | 'imageUrl' | 'appIconMaskUrl'
>
function fields(input: unknown, prior?: Fields): Fields {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid()
  const {
    type,
    title,
    message,
    buttons,
    contextMessage,
    progress,
    priority = 0,
    silent = false,
    requireInteraction = false,
    items,
    imageUrl,
  } = { ...prior, ...input } as chrome.notifications.NotificationOptions<true>
  if (!['basic', 'image', 'list', 'progress'].includes(type)) return invalid()
  // Chromium omits the image on macOS. Check the template without ever
  // fetching or retaining the optional artwork.
  if (imageUrl !== undefined && (type !== 'image' || typeof imageUrl !== 'string' || !imageUrl))
    return invalid()
  if (type === 'image' && prior?.type !== 'image' && !imageUrl) return invalid()
  if (
    !Number.isInteger(priority) ||
    priority < 0 ||
    priority > 2 ||
    typeof silent !== 'boolean' ||
    typeof requireInteraction !== 'boolean'
  )
    return invalid()
  const result: Fields = {
    type,
    title: line(title, 512),
    message: line(message, 4096),
    priority,
    silent,
    requireInteraction,
  }
  if (contextMessage !== undefined) result.contextMessage = line(contextMessage, 512)
  if (progress !== undefined) {
    if (type !== 'progress' || !Number.isInteger(progress) || progress < 0 || progress > 100)
      return invalid()
    result.progress = progress
  }
  if (buttons !== undefined) {
    if (!Array.isArray(buttons) || buttons.length > 2) return invalid()
    result.buttons = buttons.map((button) => ({ title: line(button?.title, 128) }))
  }
  if (type === 'list') {
    if (!Array.isArray(items) || !items.length || items.length > 64) return invalid()
    result.items = items.map((item) => ({
      title: line(item?.title, 256),
      message: line(item?.message, 512),
    }))
  } else if (items !== undefined) return invalid()
  return result
}

export function noticeContent(input: unknown, prior?: Fields) {
  const values = fields(input, prior)
  const { message, contextMessage, items, progress } = values
  const body = [
    message,
    ...(items ?? []).map((item) => item.title + ' — ' + item.message),
    progress === undefined ? '' : progress + '%',
    contextMessage,
  ]
    .filter(Boolean)
    .join('\n')
  return { values, body }
}
