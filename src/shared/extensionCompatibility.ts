// Review the saved and fresh manifests independently. A publisher can
// change either list between the last Arc launch and the store download.
export function requestsNativeMessaging(manifest: Record<string, unknown>) {
  return [manifest.permissions, manifest.optional_permissions].some(
    (list) => Array.isArray(list) && list.includes('nativeMessaging'),
  )
}

export const nativeMessagingNotice =
  'Arc Rebuilt doesn’t support native messaging. Features that connect to a companion desktop app may be unavailable.'

export const limitedSitesNotice =
  'Arc limited which sites this extension could access. Arc Rebuilt can’t apply those limits. Turning it on allows the access listed here.'

export function permissionLabel(permission: string) {
  if (permission === 'management')
    return 'management · See installed extensions in this Profile, including disabled ones'
  if (permission === 'declarativeContent')
    return 'declarativeContent · Change the toolbar button on matching pages'
  if (permission === 'tts') return 'tts · Read text aloud with installed voices'
  if (permission === 'notifications') return 'notifications · Show desktop notifications'
  if (permission === 'offscreen') return 'offscreen · Run a hidden extension page in the background'
  if (permission === 'readingList') return 'readingList · Read and change entries in the Reading List'
  if (permission === 'power') return 'power · Keep your computer or display awake'
  if (permission === 'system.display')
    return 'system.display · See connected displays and their arrangement'
  if (permission === 'system.cpu') return 'system.cpu · Read processor details and usage'
  if (permission === 'system.memory') return 'system.memory · Read installed and available memory'
  if (permission === 'system.storage')
    return 'system.storage · See attached storage devices and their capacity'
  if (permission === 'idle') return 'idle · Know when this device is active, idle or locked'
  return permission === 'webNavigation'
    ? 'webNavigation · See the addresses of pages and embedded frames as you browse in this Profile'
    : permission
}

// A runtime grant must be shown in full, including the final host. Do
// not let a long list, a line break or bidirectional formatting hide it.
export function permissionRequest(permissions: readonly string[] = [], origins: readonly string[] = []) {
  if (!Array.isArray(permissions) || !Array.isArray(origins)) return
  const lines: string[] = []
  let length = 0
  for (const list of [permissions, origins]) {
    for (const item of list) {
      if (typeof item !== 'string' || !item.trim() || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(item)) return
      const line = list === permissions ? permissionLabel(item) : item
      length += line.length + (lines.length ? 1 : 0)
      if (length > 3500) return
      lines.push(line)
    }
  }
  return lines.join('\n')
}
