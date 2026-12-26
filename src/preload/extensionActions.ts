import { ipcRenderer } from 'electron'
import { tabAction, type ExtensionAction, type Rect } from '../shared/extensionActions'

// Only the browser shell gets these bindings. Use the same named messages
// as electron-chrome-extensions' browser-action element. Never give a
// renderer an arbitrary channel, partition, message name or webContents.
const partition = (profile: string) => 'persist:arc-' + profile
type Listener = (entries: ExtensionAction[]) => void
type Group = { listeners: Set<Listener>; version: number }
const subscriptions = new Map<string, Group>()
async function state(profileId: string) {
  const result = await ipcRenderer.invoke(
    'crx-msg-remote',
    partition(profileId),
    'browserAction.getState',
  )
  return (result?.actions ?? []) as ExtensionAction[]
}
async function read(profileId: string, group: Group) {
  const version = ++group.version
  const entries = await state(profileId).catch(() => [])
  if (group.version !== version || subscriptions.get(profileId) !== group) return
  for (const receive of group.listeners) receive(entries)
}
ipcRenderer.on('browserAction.update', () => {
  for (const [id, group] of subscriptions) if (group.listeners.size) void read(id, group)
})

export function watchExtensionActions(profileId: string, receive: Listener) {
  let group = subscriptions.get(profileId)
  if (!group) {
    group = { listeners: new Set(), version: 0 }
    subscriptions.set(profileId, group)
    void ipcRenderer
      .invoke('crx-msg-remote', partition(profileId), 'browserAction.addObserver')
      .catch(() => {})
  }
  group.listeners.add(receive)
  void read(profileId, group)
  return () => {
    // One registration per window / Profile. The library removes the
    // observer on window destruction and keeps a listener per registration.
    group.listeners.delete(receive)
  }
}

export async function runExtension(profileId: string, id: string, guestId: number, anchor?: Rect) {
  const item = (await state(profileId)).find((a) => a.id === id)
  if (!item) throw Error('The extension is no longer available.')
  const { popup, enabled } = tabAction(item, guestId)
  if (enabled === false) return
  if (
    await ipcRenderer.invoke('arc:request', 'extensionPanel', {
      op: 'action',
      profileId,
      id,
      tabId: guestId,
    })
  )
    return
  if (popup) {
    await ipcRenderer.invoke('arc:request', 'extensions', {
      profileId,
      id,
      op: 'open',
      tabId: guestId,
      popup,
    })
    return
  }
  await ipcRenderer.invoke('crx-msg-remote', partition(profileId), 'browserAction.activate', {
    eventType: 'click',
    extensionId: id,
    tabId: guestId,
    anchorRect: anchor ?? { x: 40, y: 5, width: 0, height: 0 },
  })
}
