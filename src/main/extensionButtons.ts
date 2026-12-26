import type { Extension, Session } from 'electron'
import type { WorkspaceStore } from './storage'
import { extensionPage } from '../shared/extensionPanel'
import { extensionHost, addExtensionMethod, handleBrowserRequest } from './extensionHost'
import { taskDocument } from './guestInfo'
import { fromGuest, type WindowContext } from './windows'

// The host's last selection can lag focus during a split or window move.
// Keep actions and panels bound to the same live document.
export function activeExtensionTab(ses: Session, ctx: WindowContext) {
  const store = extensionHost(ses)?.ctx?.store
  const page = ctx.state.activePageId
  if (!page || !store) return
  const current = store.getActiveTabFromWindow(ctx.window)
  const matches = (guest: Electron.WebContents) =>
    !guest.isDestroyed() && fromGuest(guest) === ctx && taskDocument(guest)?.pageId === page
  if (current && matches(current)) return current
  return [...store.tabs].find(matches)
}

function declares(ext?: Extension | null) {
  return ext?.manifest.manifest_version === 3 && !!ext.manifest.action
}
export function actionEnabled(ses: Session, id: string, tabId?: number) {
  const button = extensionHost(ses)?.api?.browserAction?.actionMap.get(id)
  return (tabId !== undefined ? button?.tabs[tabId]?.enabled : undefined) ?? button?.enabled ?? true
}

// Like a closed tab, a different document starts with the global action.
// Same-document changes and window moves keep their existing overrides.
export function resetActionTab(ses: Session, tab: number) {
  const buttons = extensionHost(ses)?.api?.browserAction
  if (!buttons) return
  let changed = false
  for (const action of buttons.actionMap.values()) {
    if (!action.tabs[tab]) continue
    delete action.tabs[tab]
    changed = true
  }
  if (changed) buttons.onUpdate()
}

function rgba(value: unknown, text = false) {
  if (
    !Array.isArray(value) ||
    value.length < 3 ||
    value.length > 4 ||
    !value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ||
    (text && value[3] === 0)
  )
    throw Error('Invalid color.')
  return [value[0], value[1], value[2], value[3] ?? 255]
}

function popup(id: string, value: unknown) {
  if (value === '') return ''
  const url =
    typeof value === 'string' &&
    value.length <= 8192 &&
    URL.parse(value, 'chrome-extension://' + id + '/')
  if (!url || !extensionPage(id, url)) throw Error('Invalid extension popup.')
  return url.href
}

export function bindExtensionButtons(ses: Session, workspace: WorkspaceStore, profileId: string) {
  const host = extensionHost(ses)
  const buttons = host?.api?.browserAction
  const context = host?.ctx
  if (!buttons || !context) return
  const { router, store } = context
  const pins = () => workspace.data.profiles.find((p) => p.id === profileId)?.pinnedExtensions ?? []
  let previous = new Set(pins())
  workspace.watchProfile(profileId, (profile) => {
    const current = new Set(profile.pinnedExtensions ?? [])
    const before = previous
    previous = current
    for (const id of new Set([...before, ...current])) {
      if (before.has(id) === current.has(id) || !declares(ses.extensions.getExtension(id))) continue
      router.sendEvent(id, 'action.onUserSettingsChanged', { isOnToolbar: current.has(id) })
    }
  })

  function button(ext: Extension) {
    if (!declares(ext)) throw Error('This extension needs a manifest action.')
    const entry = buttons!.getAction(ext.id)
    if (entry.enabled === undefined) entry.enabled = ext.manifest.action.default_state !== 'disabled'
    return entry
  }
  ses.extensions.on('extension-loaded', (_, ext) => {
    if (declares(ext)) {
      button(ext)
      buttons.onUpdate()
    }
  })

  const tab = (id: unknown) => {
    if (id === undefined || id === null) return
    const guest = typeof id === 'number' && Number.isSafeInteger(id) && store.getTabById(id)
    if (
      !guest ||
      guest.isDestroyed() ||
      guest.session !== ses ||
      !store.tabs.has(guest) ||
      !fromGuest(guest)
    )
      throw Error('No such tab in this Profile.')
    return guest.id
  }

  addExtensionMethod(ses, 'browserAction.state', (ext, op, target, value) => {
    const main = button(ext)
    const tabId = tab(target)
    const local = tabId === undefined ? undefined : main.tabs[tabId]
    const enabled = local?.enabled ?? main.enabled
    switch (op) {
      case 'isEnabled':
        return enabled
      case 'getUserSettings':
        return { isOnToolbar: pins().includes(ext.id) }
      case 'getBadgeText':
        return local?.text ?? main.text ?? ''
      case 'getBadgeTextColor':
        return local?.textColor ?? main.textColor ?? [0, 0, 0, 0]
      case 'getBadgeBackgroundColor':
        return local?.color ?? main.color ?? [0, 0, 0, 0]
      case 'getTitle':
        return local?.title ?? main.title ?? ext.name
      case 'getPopup':
        return popup(ext.id, local?.popup ?? main.popup ?? '')
    }
    const row = tabId === undefined ? main : (local ?? {})
    switch (op) {
      case 'enable':
      case 'disable':
        if (enabled === (op === 'enable')) return
        row.enabled = op === 'enable'
        break
      case 'setBadgeText':
        if (value === null || value === undefined) delete row.text
        else if (typeof value === 'string' && value.length <= 8192) row.text = value
        else throw Error('Invalid badge text.')
        break
      case 'setBadgeTextColor':
        row.textColor = rgba(value, true)
        break
      case 'setBadgeBackgroundColor':
        row.color = rgba(value)
        break
      case 'setTitle':
        if (typeof value !== 'string' || value.length > 8192) throw Error('Invalid title.')
        row.title = value
        break
      case 'setPopup':
        row.popup = popup(ext.id, value)
        break
      default:
        throw Error('Unknown action operation.')
    }
    if (tabId !== undefined) main.tabs[tabId] = row
    buttons.onUpdate()
    return undefined
  })

  // Keep the host's supported image paths, size selection and icon
  // protocol. A worker can also provide PNGs rendered on its own canvas.
  handleBrowserRequest(ses, 'browserAction.setIcon', (original, event, details) => {
    tab((details as { tabId?: unknown })?.tabId)
    return original(event, details)
  })
  handleBrowserRequest(ses, 'browserAction.openPopup', (original, event, options) => {
    const id = (event as { extension: Extension }).extension.id
    const winId = (options as { windowId?: number })?.windowId
    const win = typeof winId === 'number' ? store.getWindowById(winId) : store.getCurrentWindow()
    const active = win && !win.isDestroyed() && store.getActiveTabFromWindow(win)
    if (!active || active.isDestroyed() || !actionEnabled(ses, id, active.id))
      throw Error('The extension action is disabled on this tab.')
    const action = buttons.actionMap.get(id)
    if (!(action?.tabs[active.id]?.popup ?? action?.popup)) throw Error('The extension has no popup.')
    return original(event, options)
  })
}
