import { app, type Extension, type Session } from 'electron'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import type { ExtensionInfo } from '../shared/bridge'
import { extensionKeyword } from '../shared/extensionOmnibox'
import { extensionCaller, handleBrowserRequest } from './extensionHost'
import { shortcutText } from '../shared/commands'
import { extensionKeys, namedExtensionCommands, extensionStroke } from '../shared/extensionActions'
import { commandScopes } from './extensionScope'
import type { WindowContext } from './windows'
import { profileFor, spaceById } from '../shared/workspace'
import { manifestAccess, searchOverride } from './extensionAccess'

async function extensionInfo(ext: Extension): Promise<ExtensionInfo> {
  const { manifest, id, name, version, path } = ext
  const action = manifest.action ?? manifest.browser_action
  const popup = action?.default_popup
  const options = manifest.options_ui?.page ?? manifest.options_page
  const result: ExtensionInfo = { id, name, version, path, action: !!action, popup, options }
  Object.assign(result, manifestAccess(manifest))
  result.keyword = extensionKeyword(manifest.omnibox?.keyword)
  result.searchOverride = searchOverride(manifest, app.getLocale())
  if (typeof manifest.description === 'string') result.description = manifest.description
  if (typeof manifest.background?.service_worker === 'string')
    result.worker = manifest.background.service_worker
  const suggested = (manifest.commands?._execute_action ?? manifest.commands?._execute_browser_action)
    ?.suggested_key
  const mac = process.platform === 'darwin'
  const platform = mac ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux'
  result.shortcut = extensionStroke(suggested?.[platform] ?? suggested?.default, mac)
  result.commands = Object.entries(manifest.commands ?? {}).flatMap(([name, cmd]) => {
    if (!name || name.startsWith('_') || name.length > 160 || !cmd || typeof cmd !== 'object') return []
    const command = cmd as { description?: string; suggested_key?: Record<string, string> }
    const keys = command.suggested_key
    return [
      {
        name,
        description: typeof command.description === 'string' ? command.description : name,
        shortcut: extensionStroke(keys?.[platform] ?? keys?.default, mac),
      },
    ]
  })
  const icons = action?.default_icon ?? manifest.icons
  const icon =
    typeof icons === 'string'
      ? icons
      : (icons?.[32] ?? icons?.[48] ?? icons?.[128] ?? icons?.[16] ?? Object.values(icons ?? {})[0])
  if (typeof icon === 'string' && !icon.includes('..') && icon.endsWith('.png')) {
    try {
      result.icon = 'data:image/png;base64,' + (await readFile(join(path, icon))).toString('base64')
    } catch {
      /* An extension is usable without an icon. */
    }
  }
  return result
}

const lists = new WeakMap<Session, Promise<ExtensionInfo[]>>()
const rows = new Map<string, ExtensionInfo[]>()
const empty: ExtensionInfo[] = []
let updated: (() => void) | undefined
export function refreshWhenChanged(refresh: () => void) {
  updated = refresh
}

// Electron fires extension-unloaded while the departing extension can
// still be returned by getAllExtensions. Never cache that final snapshot.
export function enabledExtensions(ses: Session, excluding?: string) {
  const cached = lists.get(ses)
  if (cached) return cached
  const current = Promise.all(
    ses.extensions
      .getAllExtensions()
      .filter((e) => !!e.path && e.id !== excluding)
      .map(extensionInfo),
  ).then((items) => items.sort((a, b) => a.name.localeCompare(b.name)))
  lists.set(ses, current)
  return current
}

export function refreshExtensions(ses: Session, profileId: string, excluding?: string) {
  lists.delete(ses)
  const fresh = enabledExtensions(ses, excluding)
  void fresh.then((items) => {
    if (lists.get(ses) !== fresh) return
    if (items.length) rows.set(profileId, items)
    else rows.delete(profileId)
    commandScopes(ses)?.refresh(items)
    updated?.()
  })
}

export function currentExtensions(ctx?: WindowContext) {
  if (!ctx || ctx.options.mode === 'incognito' || ctx.options.mode === 'settings') return empty
  const { data } = ctx.store
  const profile = profileFor(data, spaceById(data, ctx.state.spaceId), ctx.options)
  return rows.get(profile.id) ?? empty
}

// The native menu belongs to the foreground window. An extension in a
// different Profile can ask for shortcuts before that menu has ever been
// built. Resolve on each request, using the same conflicts as menu dispatch.
export function bindExtensionCommands(ses: Session, store: WindowContext['shared'], profileId: string) {
  handleBrowserRequest(ses, 'commands.getAll', async (_original, event) => {
    const ext = extensionCaller(event)
    const items = await enabledExtensions(ses)
    const { settings, profiles } = store.data
    const profile = profiles.find((p) => p.id === profileId)
    const active = ses.extensions.getExtension(ext.id)
    const item = items.find((v) => v.id === ext.id && v.path === ext.path && v.version === ext.version)
    if (!profile || !item || !active || active.path !== ext.path || active.version !== ext.version)
      throw Error('Extension is no longer available.')
    const mac = process.platform === 'darwin'
    const keys = extensionKeys(items, settings.shortcuts, mac, profile.extensionShortcuts)
    const entry = (id: string, name: string, description: string) => ({
      name,
      description,
      shortcut: shortcutText(keys.get(id) ?? '', mac),
    })
    // Chrome lists the toolbar action first, including its empty shortcut
    // when an action has no explicit _execute_action declaration.
    const action = ext.manifest.action
      ? '_execute_action'
      : ext.manifest.browser_action
        ? '_execute_browser_action'
        : ext.manifest.page_action
          ? '_execute_page_action'
          : undefined
    const named = namedExtensionCommands(item).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )
    return [
      ...(action ? [entry(item.id, action, '')] : []),
      ...named.map((cmd) => entry(cmd.id, cmd.name, cmd.description)),
    ]
  })
}
