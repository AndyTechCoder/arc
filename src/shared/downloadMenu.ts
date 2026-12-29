import type { NativeMenuItem } from './bridge'
import { runningDownload, openableDownload } from './downloads'
import type { Download } from './types'
import { webURL } from './urls'

const kinds: [RegExp, string][] = [
  [/^(?:avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i, 'Image'],
  [/^(?:dmg|iso|sparseimage)$/i, 'Disk Image'],
  [/^pdf$/i, 'PDF'],
  [/^(?:avi|m4v|mkv|mov|mp4|mpeg|webm)$/i, 'Movie'],
  [/^(?:aac|aiff?|flac|m4a|mp3|ogg|wav)$/i, 'Audio'],
  [/^zip$/i, 'Zip Archive'],
  [/^(?:7z|bz2?|gz|rar|tar|tgz|xz|zst)$/i, 'Archive'],
]

export function downloadKind(name: string, systemKind?: string) {
  const ext = name.match(/\.([\w+-]{1,24})$/)?.[1]
  if (!ext) return 'File'
  // macOS checks UTType conformance first. The desktop fallback covers
  // common types and leaves unknown extensions in their original case.
  return (systemKind ?? kinds.find(([test]) => test.test(ext))?.[1]) || ext
}

export function downloadItems(data: Download, mac: boolean, systemKind?: string): NativeMenuItem[] {
  const show = { label: mac ? 'Show in Finder' : 'Show in Folder', id: 'show' }
  const hide = { label: 'Hide from Arc', id: 'remove' }
  const link = webURL(data.source)
  if (data.state === 'blocked')
    return [
      { label: 'Download insecure file…', id: 'review' },
      { label: 'Discard', id: 'cancel' },
    ]
  if (runningDownload(data))
    return [
      ...(data.path ? [show, {}] : []),
      data.state === 'paused' ? { label: 'Resume', id: 'resume' } : { label: 'Pause', id: 'pause' },
      { label: 'Cancel Download', id: 'cancel' },
    ]
  const disconnect = { label: 'Disconnect File', id: 'disconnect' }
  if (data.state !== 'completed' || !data.path || data.imported)
    return [
      ...(data.imported && !data.path && data.bytes > 0
        ? [{ label: 'Locate Download…', id: 'locate' }]
        : []),
      ...(data.arcDownload?.linked ? [disconnect] : []),
      ...(link ? [{ label: 'Copy Download Link', id: 'link' }, {}] : []),
      hide,
    ]
  const kind = downloadKind(data.name, systemKind)
  return [
    ...(!data.arcDownload?.linked || openableDownload(data)
      ? [{ label: 'Open ' + kind, id: 'open' }]
      : []),
    { label: mac ? 'Copy ' + kind : 'Copy File Path', id: 'copy', optionId: link ? 'link' : undefined },
    show,
    {},
    hide,
    data.arcDownload?.linked
      ? disconnect
      : { label: 'Move to Trash', id: 'trash', disabled: !data.fileVersion },
  ]
}
