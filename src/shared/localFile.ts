// A tab may remember the opaque reference to one user-selected document.
// No part of this address can be used to derive a filesystem location.
const scheme = 'arc-file://'
const name =
  /^arc-file:\/\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\/([^/?#\\]+)(?:#.*)?$/
export function fileAddress(id: string, filename: string) {
  return scheme + id + '/' + encodeURIComponent(filename)
}
export function localFile(input: string) {
  if (!input.startsWith(scheme)) return
  const found = name.exec(input)
  if (!found) return
  try {
    const title = decodeURIComponent(found[2])
    if (!title || title.startsWith('.') || /[/\\\u0000-\u001f\u007f]/.test(title)) return
    const url = fileAddress(found[1], title)
    return input.split('#', 1)[0] === url ? { id: found[1], title, url } : undefined
  } catch {
    return
  }
}
export function filePartition(url: string, profileId: string, incognito: boolean) {
  const file = localFile(url)
  return file && 'document-' + (incognito ? 'private-' : '') + profileId + '-' + file.id
}

// A path typed in the Command Bar can suggest a starting point for a
// native picker. It must not become a search or an automatic grant.
export function fileHint(input: string) {
  return /^(?:file:|arc-file:|~?\/(?!\/)|[a-z]:[\\/]|\\\\)/i.test(input.trim())
}
