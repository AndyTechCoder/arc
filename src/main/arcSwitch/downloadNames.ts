import { extname } from 'node:path'
import { regularComponent } from '../../shared/arcProfile'

// A saved name participates only in equality. Candidate paths must come
// from a file picker or a directory entry inside the chosen folder.
export function downloadKey(name: string) {
  if (!regularComponent(name) || name.startsWith('.') || name.trim() !== name) return
  return name.normalize('NFC')
}

// A changed extension can change the application that opens a download.
// Even with an exact checksum, don't reconnect it as another file type.
export function sameDownloadType(name: string, other: string) {
  const suffix = extname(name)
  return (
    /^[.][a-z0-9][a-z0-9_-]{0,20}$/i.test(suffix) &&
    suffix.toLowerCase() === extname(other).toLowerCase()
  )
}
