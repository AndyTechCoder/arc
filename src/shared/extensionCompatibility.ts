// Review the saved and fresh manifests independently. A publisher can
// change either list between the last Arc launch and the store download.
export function requestsNativeMessaging(manifest: Record<string, unknown>) {
  return [manifest.permissions, manifest.optional_permissions].some(
    (list) => Array.isArray(list) && list.includes('nativeMessaging'),
  )
}

export const nativeMessagingNotice =
  'Arc Rebuilt doesn’t support native messaging. Features that connect to a companion desktop app may be unavailable.'

export function permissionLabel(permission: string) {
  if (permission === 'management')
    return 'management · See installed extensions in this Profile, including disabled ones'
  if (permission === 'notifications') return 'notifications · Show desktop notifications'
  if (permission === 'idle') return 'idle · Know when this device is active, idle or locked'
  return permission === 'webNavigation'
    ? 'webNavigation · See the addresses of pages and embedded frames as you browse in this Profile'
    : permission
}
