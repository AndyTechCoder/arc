import type { Extension, Session } from 'electron'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import type { ExtensionInfo } from '../shared/bridge'
import { extensionStroke } from '../shared/extensionActions'
import type { WindowContext } from './windows'
import { profileFor, spaceById } from '../shared/workspace'

export function manifestAccess(manifest: Extension['manifest']) {
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []
  const permissions = strings(manifest.permissions)
  const origins = (s: string) => s === '<all_urls>' || s.includes('://')
  const access = permissions.filter((s) => !origins(s))
  const scripts: { matches?: string[] }[] = Array.isArray(manifest.content_scripts)
    ? manifest.content_scripts
    : []
  const hosts = [
    ...new Set([
      ...permissions.filter(origins),
      ...strings(manifest.host_permissions),
      ...scripts.flatMap((s) => strings(s?.matches)),
    ]),
  ].sort()
  return { permissions: access, hosts }
}

async function extensionInfo(ext: Extension): Promise<ExtensionInfo> {
  const { manifest, id, name, version, path } = ext
  const action = manifest.action ?? manifest.browser_action
  const popup = action?.default_popup
  const options = manifest.options_page ?? manifest.options_ui?.page
  const result: ExtensionInfo = { id, name, version, path, action: !!action, popup, options }
  Object.assign(result, manifestAccess(manifest))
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
    updated?.()
  })
}

export function currentExtensions(ctx?: WindowContext) {
  if (!ctx || ctx.options.mode === 'incognito' || ctx.options.mode === 'settings') return empty
  const { data } = ctx.store
  const profile = profileFor(data, spaceById(data, ctx.state.spaceId), ctx.options)
  return rows.get(profile.id) ?? empty
}
