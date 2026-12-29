import { hasOptional } from './extensionPermissions'
import { whenExtensionUnloads } from './extensionEvents'
import { Notification, nativeImage, type Extension, type Session } from 'electron'
import { extensionCaller, extensionHost, handleBrowserRequest } from './extensionHost'
import { noticeContent, noticeId, noticeImage } from './extensionNotice'
import { extensionLabel } from './extensionAccess'
import type { LibraryDB } from './storage'

type Reminder = {
  values: ReturnType<typeof noticeContent>['values']
  native: Notification
  icon: Electron.NativeImage
}
type Controls = {
  enabled: (id: string) => boolean
  change: (id: string, allow: boolean) => void
  forget: (id: string) => void
  permissionsChanged: (id: string) => void
}
const controls = new WeakMap<Session, Controls>()
export const extensionNotifications = (ses: Session) => controls.get(ses)

export function bindExtensionNotifications(ses: Session, library: LibraryDB, profileId: string) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const key = 'extension-notifications-' + profileId
  let muted = new Set(library.get<string[]>(key, []))
  const registry = new Map<string, Map<string, Reminder>>()
  // Access to the API and the Profile's mute choice have independent
  // lifetimes. Revoking a grant must not forget a mute copied from Arc.
  function allowed(ext: Extension | null) {
    if (!ext) return false
    const list = ext.manifest.permissions
    return (
      (Array.isArray(list) && list.includes('notifications')) || hasOptional(ses, ext, 'notifications')
    )
  }
  const enabled = (id: string) => !muted.has(id)
  const permission = (id: string) => (enabled(id) && Notification.isSupported() ? 'granted' : 'denied')
  const send = (owner: string, event: string, ...args: unknown[]) => {
    if (allowed(ses.extensions.getExtension(owner)))
      router.sendEvent(owner, 'notifications.' + event, ...args)
  }
  function dismiss(owner: string) {
    const notes = registry.get(owner)
    if (!notes) return
    registry.delete(owner)
    for (const entry of notes.values()) entry.native.close()
  }
  function allow(owner: string, value: boolean) {
    const next = new Set(muted)
    if (value) next.delete(owner)
    else next.add(owner)
    library.put(key, [...next])
    muted = next
  }
  controls.set(ses, {
    enabled,
    change(id, value) {
      if (!allowed(ses.extensions.getExtension(id)))
        throw Error('This extension does not request notifications.')
      if (enabled(id) === value) return
      allow(id, value)
      if (!value) dismiss(id)
      send(id, 'onPermissionLevelChanged', permission(id))
    },
    permissionsChanged(id) {
      if (!allowed(ses.extensions.getExtension(id))) dismiss(id)
    },
    forget(id) {
      dismiss(id)
      if (muted.has(id)) allow(id, true)
    },
  })
  whenExtensionUnloads(ses, (ext) => dismiss(ext.id))

  function display(ext: Extension, id: string, raw: unknown, update = false) {
    const owner = ext.id
    const list = registry.get(owner) ?? new Map<string, Reminder>()
    const previous = list.get(id)
    if (update && !previous) return false
    if (!previous && list.size >= 50) throw Error('Too many active notifications.')
    const { values, body } = noticeContent(raw, update ? previous?.values : undefined)
    const { iconUrl } = raw as chrome.notifications.NotificationOptions
    let icon = update ? previous?.icon : undefined
    if (iconUrl !== undefined) {
      const image = nativeImage.createFromBuffer(noticeImage(ext, iconUrl))
      if (image.isEmpty()) throw Error('Invalid notification icon.')
      const { width, height } = image.getSize()
      icon =
        Math.max(width, height) <= 128
          ? image
          : image.resize(width >= height ? { width: 128 } : { height: 128 })
    }
    if (!icon) throw Error('A notification requires an icon.')
    const name = extensionLabel(ext.name) || owner
    const mac = process.platform === 'darwin'
    const native = new Notification({
      // The OS sees its own unique identifiers. Two Profiles or extensions
      // can use the same local id without replacing each other's alerts.
      title: mac ? values.title : name + ' — ' + values.title,
      subtitle: mac ? name : undefined,
      body,
      icon,
      silent: values.silent,
      timeoutType: values.requireInteraction ? 'never' : 'default',
      urgency: values.priority === 2 ? 'critical' : 'normal',
      actions: values.buttons?.map((button) => ({ type: 'button', text: button.title })),
    })
    const current = () => registry.get(owner)?.get(id)?.native === native
    let pending = true
    let unavailable = false
    const finish = (user: boolean) => {
      if (pending) {
        unavailable = true
        return
      }
      if (!current()) return
      list.delete(id)
      send(owner, 'onClosed', id, user)
    }
    native.on('click', () => {
      if (current()) send(owner, 'onClicked', id)
    })
    native.on('action', (event, index) => {
      const which = event.actionIndex ?? index
      if (current() && Number.isInteger(which) && which >= 0 && which < (values.buttons?.length ?? 0))
        send(owner, 'onButtonClicked', id, which)
    })
    native.once('close', (event) =>
      finish(event.reason !== 'applicationHidden' && event.reason !== 'timedOut'),
    )
    native.once('failed', () => finish(false))

    // A native presenter can throw or signal failure inside show().
    // Keep the old reminder live until the replacement is accepted.
    try {
      native.show()
    } catch {
      unavailable = true
    }
    pending = false
    if (unavailable) throw Error('Couldn’t show this notification.')
    // Invalidate the old instance before dismissing it. Its close event
    // can arrive either synchronously or after the replacement is visible.
    list.set(id, { native, values, icon })
    registry.set(owner, list)
    previous?.native.close()
    return true
  }

  for (const name of ['create', 'getAll', 'getPermissionLevel', 'update', 'clear'] as const) {
    handleBrowserRequest(ses, 'notifications.' + name, (_original, caller, first, second) => {
      const ext = extensionCaller(caller)
      const owner = ext.id
      const installed = ses.extensions.getExtension(owner)
      if (
        !installed ||
        installed.path !== ext.path ||
        installed.version !== ext.version ||
        !allowed(installed)
      )
        throw Error('Notifications permission is required.')
      if (name === 'getPermissionLevel') return permission(owner)
      const list = registry.get(owner)
      if (name === 'getAll') return Object.fromEntries([...(list?.keys() ?? [])].map((id) => [id, true]))
      if (name === 'clear') {
        const id = noticeId(first)
        const entry = list?.get(id)
        if (!entry) return false
        list?.delete(id)
        entry.native.close()
        send(owner, 'onClosed', id, false)
        return true
      }
      if (permission(owner) !== 'granted') throw Error('Notifications are turned off.')
      if (name === 'update') return display(ext, noticeId(first), second, true)
      // Support create(options), create('', options) and an explicitly
      // omitted optional ID. An empty identifier gets a fresh UUID.
      const hasId = typeof first === 'string' || (first == null && second !== undefined)
      const id = hasId && first ? noticeId(first) : crypto.randomUUID()
      display(ext, id, hasId ? second : first)
      return id
    })
  }
}
