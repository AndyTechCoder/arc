import {
  limitedSitesNotice,
  nativeMessagingNotice,
  permissionLabel,
} from '../../shared/extensionCompatibility'
import { askApplication } from '../browserQuestions'
import { join, dirname } from 'node:path'
import { renameSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import type { SwitchDestination, SwitchResult } from '../../shared/arcSwitch'
import { type WindowContext, broadcast } from '../windows'
import { profileSession } from '../sessions'
import { disabledExtensions, installed } from '../extensions'
import { freshStorePackage } from '../extensionUpdate'
import { managementChange } from '../extensionManagement'
import { disabledEntry } from '../extensionListing'
import { extensionLoaded } from '../extensionLifecycle'
import { manifestAccess, searchOverride, shortcutAccess } from '../extensionAccess'
import { shortcutText } from '../../shared/commands'
import { validExtensionStroke } from '../../shared/extensionActions'
import { dict } from '../../shared/arcFormat'
import { label, regularComponent } from './files'
import { readReport } from './journal'

const active = new Set<string>()
const cancelled: SwitchResult = { stage: 'cancelled' }
const error = (message: string): SwitchResult => ({ stage: 'error', message })

// The package being installed supplies the name and permissions. Never
// rely on the old Profile's cached manifest when authorizing new code.
function packageTitle(manifest: Electron.Extension['manifest'], files: Record<string, Uint8Array>) {
  const name = label(manifest.name, 256)
  const match = /^__MSG_([a-z0-9_@]+)__$/i.exec(name)
  if (!match) return name
  for (const locale of ['en', 'en_US', manifest.default_locale]) {
    if (typeof locale !== 'string' || !regularComponent(locale)) continue
    const bytes = files['_locales/' + locale + '/messages.json']
    if (!bytes || bytes.byteLength > 2 * 1024 * 1024) continue
    try {
      const entries = dict(JSON.parse(new TextDecoder().decode(bytes)))
      const value = Object.entries(entries).find(([key]) => key.toLowerCase() === match[1].toLowerCase())
      const title = label(dict(value?.[1]).message, 256)
      if (title) return title
    } catch {}
  }
  return name
}
const exists = (path: string) =>
  lstat(path).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return false
      throw e
    },
  )

export async function reviewExtension(
  ctx: WindowContext,
  ticket: string,
  dest: SwitchDestination,
  id: string,
): Promise<SwitchResult> {
  const item = dest.extensions.find((e) => e.id === id && e.store)
  if (!item || !/^[a-p]{32}$/.test(id))
    return error('This item needs to be installed manually in Manage Extensions.')
  const key = dest.id + '/' + id
  if (active.has(key)) return error('This extension is already being reviewed.')
  active.add(key)
  try {
    const ses = profileSession(ctx, dest.id)
    const api = ses.extensions
    const live = () =>
      !ctx.window.isDestroyed() &&
      readReport(ctx.library, ctx.store.data, ticket)?.id === ticket &&
      ctx.store.data.profiles.some((p) => p.id === dest.id)
    const inactive = () => disabledExtensions(ctx, dest.id).some((e) => e.id === id)
    await installed(ses)
    if (!live()) return cancelled
    if (inactive()) return error('This extension is disabled. Enable it in Manage Extensions.')
    const current = api.getExtension(id)
    if (current) return { stage: 'installed', name: current.name }
    const next = await freshStorePackage(id)
    if (!next) return error('The Chrome Web Store has no compatible package for this extension.')
    if (!live() || !ctx.window.isFocused() || api.getExtension(id) || inactive()) return cancelled
    const title = packageTitle(next.manifest, next.files)
    const accessInfo = manifestAccess(next.manifest)
    const { permissions, hosts } = accessInfo
    const access = [...new Set([...shortcutAccess(next.manifest), ...permissions, ...hosts])]
    const shortcuts = ctx.store.data.profiles.find((p) => p.id === dest.id)?.extensionShortcuts
    const bindings = Object.entries(shortcuts ?? {})
      .filter(
        ([key, value]) => (key === id || key.startsWith(id + ':')) && validExtensionStroke(value, true),
      )
      .map(([, value]) => shortcutText(value, true))
    // Electron cannot install a store package with Chromium’s user-selected
    // site restrictions. Stage it without running any code, even if it
    // was enabled in Arc. Manage Extensions reviews the difference again.
    const keepOff = !item.enabled || item.limitedSites
    const detail = [
      'Profile: ' + label(dest.name) + ' · ' + label(dest.directory),
      'Chrome Web Store · ' + id + ' · ' + next.manifest.version,
      ...(item.enabled
        ? []
        : ['This extension was off in Arc. It will stay off until you enable it in Manage Extensions.']),
      ...(item.limitedSites
        ? [limitedSitesNotice, 'This copy will stay off until you review it in Manage Extensions.']
        : []),
      ...(accessInfo.nativeMessaging ? [nativeMessagingNotice] : []),
      ...(searchOverride(next.manifest)
        ? ['This extension offers a search engine. Installing it keeps your current search engine.']
        : []),
      ...(bindings.length ? ['Saved Mac shortcuts · ' + bindings.join(', ')] : []),
      '',
      access.length
        ? 'This extension requests access to:'
        : 'No additional site or API access declared.',
      ...access.map((p) => '• ' + permissionLabel(label(p, 512))),
    ].join('\n')
    if (!title || access.some((p) => !p || label(p, 512) !== p) || detail.length > 3500)
      return error(
        'Review the full permissions on the Chrome Web Store before installing this extension.',
      )
    const choice = await askApplication(ctx.window, {
      type: 'question',
      message: 'Add “' + title + '” to Arc Rebuilt?',
      detail,
      buttons: ['Cancel', keepOff ? 'Add and Keep Off' : 'Add Extension'],
      cancelId: 0,
      defaultId: 0,
    })
    if (choice.response !== 1 || !live() || api.getExtension(id) || inactive()) return cancelled
    const storage = await realpath(ses.getStoragePath()!)
    const store = join(storage, 'Web Store Extensions')
    await mkdir(store, { recursive: true })
    const directory = join(store, id)
    if ((await realpath(store)) !== store || (await exists(directory)))
      return error('A local copy already exists. Review it in Manage Extensions.')
    // Publish a complete, verified version in one rename. An interrupted
    // write in the scratch directory is never discoverable by the loader.
    const stage = await mkdtemp(join(storage, '.arc-install-'))
    const version = next.manifest.version + '_0'
    try {
      for (const [file, bytes] of Object.entries(next.files)) {
        const out = join(stage, version, file)
        await mkdir(dirname(out), { recursive: true })
        await writeFile(out, bytes, { flag: 'wx', mode: 0o600 })
      }
      if ((await exists(directory)) || !live() || api.getExtension(id) || inactive()) return cancelled
      if (keepOff) {
        // Persist the disabled entry before making a package discoverable.
        // Never start the extension, even briefly, to read its metadata.
        // No event can interleave the state change and atomic rename.
        const disabled = disabledExtensions(ctx, dest.id)
        const key = 'disabled-extensions-' + dest.id
        const off = {
          id,
          name: title,
          version: next.manifest.version,
          path: join(directory, version),
          ...accessInfo,
          disabled: true,
          pendingInstall: true,
          ...(item.limitedSites && { limitedSites: true }),
        }
        ctx.library.put(key, [...disabled, disabledEntry(off, next.manifest)])
        try {
          renameSync(stage, directory)
        } catch (e) {
          ctx.library.put(key, disabled)
          throw e
        }
        broadcast(ctx.shared, 'extensionsChanged', dest.id)
        managementChange(ses, 'onInstalled', id)
        return { stage: 'installed', name: title, disabled: true }
      }
      renameSync(stage, directory)
      try {
        if (!live() || inactive()) throw Error()
        const loaded = await api.loadExtension(join(directory, version))
        if (loaded.id !== id || loaded.version !== next.manifest.version || !live()) {
          api.removeExtension(loaded.id)
          throw Error()
        }
        extensionLoaded(ses, loaded, 'install')
        return { stage: 'installed', name: label(loaded.name) || title }
      } catch {
        await rm(directory, { recursive: true, force: true })
        return error(
          'This version could not be loaded. Check the Chrome Web Store for compatible versions.',
        )
      }
    } finally {
      await rm(stage, { recursive: true, force: true }).catch(() => {})
    }
  } catch {
    return error(
      'Couldn’t download and verify this extension. Check your connection or visit its Chrome Web Store page.',
    )
  } finally {
    active.delete(key)
  }
}
