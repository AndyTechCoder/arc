import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { extname, isAbsolute } from 'node:path'
import { displayURL, webURL } from '../shared/urls'
import { readPlistString } from './preferenceReader'

export const locationExtensions = ['webloc', 'inetloc', 'url']
export function isWebLocation(path: string) {
  return locationExtensions.includes(extname(path).slice(1).toLowerCase())
}

// Windows Internet Shortcuts can contain shell commands, icon paths and
// other metadata. Only take URL from the InternetShortcut section. Never
// launch the shortcut, fetch its icon or resolve any referenced files.
function internetShortcut(bytes: Buffer) {
  const format =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8'
  const text = new TextDecoder(format, { fatal: true }).decode(bytes)
  let active = false
  let value: string | undefined
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim()
    if (line.startsWith('[')) active = line.toLowerCase() === '[internetshortcut]'
    else if (active && /^url\s*=/i.test(line)) {
      if (value !== undefined) return
      value = line.slice(line.indexOf('=') + 1).trim()
    }
  }
  return value
}

// Read only files actually selected in the chooser, dropped or opened via
// Finder. A shortcut is one web link, never a persistent local file grant.
export async function readWebLocation(path: string) {
  if (!isAbsolute(path) || !isWebLocation(path)) return
  try {
    const before = await lstat(path, { bigint: true })
    if (!before.isFile() || before.nlink !== 1n || !before.size || before.size > 65536n) return
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const current = await handle.stat({ bigint: true })
      if (
        !current.isFile() ||
        current.nlink !== 1n ||
        current.dev !== before.dev ||
        current.ino !== before.ino ||
        current.size !== before.size
      )
        return
      const bytes = Buffer.alloc(Number(current.size))
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) return
        offset += bytesRead
      }
      const after = await handle.stat({ bigint: true })
      if (after.size !== current.size || after.ctimeNs !== current.ctimeNs) return
      const value =
        extname(path).toLowerCase() === '.url' ? internetShortcut(bytes) : readPlistString(bytes, 'URL')
      if (!value || value.length > 8192 || /[\\\u0000-\u0020\u007f\ufffd]/.test(value)) return
      const url = webURL(value)?.href
      if (url) return { url, title: displayURL(url) }
    } finally {
      await handle.close()
    }
  } catch {
    // Surface a generic error, never a source path or parser contents.
  }
  return
}
