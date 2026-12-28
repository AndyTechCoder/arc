import { globalShortcut, type Session } from 'electron'
import type { ExtensionInfo, Requests } from '../shared/bridge'
import { accelerator, shortcutText } from '../shared/commands'
import { extensionKeys, namedExtensionCommands } from '../shared/extensionActions'
import { askApplication } from './browserQuestions'
import { whenExtensionUnloads } from './extensionEvents'
import { extensionHost, selectedExtensionProfile } from './extensionHost'
import { storeRootFor } from './extensionPaths'
import { SystemShortcut } from './systemShortcut'
import { broadcast, windows, type WindowContext } from './windows'

type Choice = NonNullable<Requests['extensions'][0]['scope']>
type Approval = {
  id: string
  name: string
  stroke: string
  description: string
  source: string
}

const mac = process.platform === 'darwin'
const profiles = new Map<Session, CommandScopes>()
const recording = () => [...windows.values()].some((win) => win.captureKeys)
const unavailable = 'This shortcut is already in use or unavailable on this computer.'
const changed = 'The extension or shortcut changed. Choose the shortcut again.'
const label = (name: string) =>
  name
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .trim()
    .slice(0, 120)

// Permission is local to this installation. A synced sidebar, a manifest
// suggestion and an imported binding can only specify an in-app shortcut.
class CommandScopes {
  private readonly approved = new Map<string, Approval>()
  private readonly registrations = new Map<string, SystemShortcut>()
  private items: ExtensionInfo[] = []
  private asking = false
  private readonly key: string

  constructor(
    private readonly ses: Session,
    private readonly profileId: string,
    private readonly store: WindowContext['shared'],
    private readonly library: WindowContext['library'],
  ) {
    this.key = 'extension-command-scopes-' + profileId
    const saved = library.get<unknown>(this.key, [])
    if (Array.isArray(saved))
      for (const item of saved) {
        if (
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.stroke === 'string' &&
          typeof item.description === 'string' &&
          typeof item.source === 'string'
        )
          this.approved.set(item.id + ':' + item.name, item)
      }
    whenExtensionUnloads(ses, (ext) => {
      // Electron can still return the outgoing package during this event.
      this.items = this.items.filter((item) => item.id !== ext.id)
      for (const [command, grant] of this.approved) if (grant.id === ext.id) this.release(command)
    })
  }

  private choices() {
    const { settings, profiles } = this.store.data
    const profile = profiles.find((item) => item.id === this.profileId)
    if (!profile) return
    const keys = extensionKeys(this.items, settings.shortcuts, mac, profile.extensionShortcuts)
    const result = new Map<string, Approval>()
    for (const item of this.items) {
      for (const cmd of namedExtensionCommands(item)) {
        const stroke = keys.get(cmd.id)
        if (!stroke) continue
        result.set(cmd.id, {
          id: item.id,
          name: cmd.name,
          stroke,
          description: cmd.description,
          source: storeRootFor(this.ses, item.path) ? 'store' : item.path,
        })
      }
    }
    return result
  }

  private matches(saved: Approval, current?: Approval) {
    return (
      current &&
      current.stroke === saved.stroke &&
      current.source === saved.source &&
      current.description === saved.description
    )
  }

  private run(command: string, grant: Approval) {
    if (
      recording() ||
      this.approved.get(command) !== grant ||
      !this.matches(grant, this.choices()?.get(command))
    )
      return
    const ext = this.ses.extensions.getExtension(grant.id)
    if (
      !ext ||
      !this.items.some(
        (item) => item.path === ext.path && item.id === ext.id && item.version === ext.version,
      ) ||
      !Object.hasOwn(ext.manifest.commands ?? {}, grant.name)
    )
      return
    // Chromium's global command registry has no active tab. Don't grant
    // activeTab, raise a browser window or attach data from a different app.
    extensionHost(this.ses)?.ctx?.router.sendEvent(grant.id, 'commands.onCommand', grant.name)
  }

  // A native menu key equivalent may handle the key instead of the OS
  // listener. Never fall through to a local activeTab grant for this case.
  invoke(id: string, name: string) {
    const command = id + ':' + name
    const grant = this.approved.get(command)
    if (!grant) return false
    if (this.registrations.has(command)) this.run(command, grant)
    return true
  }

  stop() {
    this.items = []
    for (const command of this.registrations.keys()) this.release(command)
    this.approved.clear()
  }

  private release(command: string) {
    this.registrations.get(command)?.set()
    this.registrations.delete(command)
  }

  private register(command: string, grant: Approval) {
    const key = accelerator(grant.stroke, mac)
    if (!key) return false
    const binding =
      this.registrations.get(command) ??
      new SystemShortcut(globalShortcut, () => this.run(command, grant))
    if (!binding.set(key)) return false
    this.registrations.set(command, binding)
    return true
  }

  private save() {
    this.library.put(this.key, [...this.approved.values()])
    broadcast(this.store, 'extensionsChanged', this.profileId)
  }

  refresh(items = this.items) {
    this.items = items
    if (!this.approved.size) return
    const choices = this.choices()
    const suspended = recording()
    let dirty = false
    for (const [command, grant] of this.approved) {
      const current = choices?.get(command)
      const missing = choices && !items.some((item) => item.id === grant.id)
      // Disabled extensions keep their choice but cannot hold a system key.
      if (missing || suspended) this.release(command)
      if (missing) continue
      if (this.matches(grant, current) && (suspended || this.register(command, grant))) continue
      this.release(command)
      this.approved.delete(command)
      dirty = true
    }
    if (dirty) this.save()
  }

  forget(id: string) {
    let dirty = false
    for (const [command, grant] of this.approved)
      if (grant.id === id) {
        this.release(command)
        this.approved.delete(command)
        dirty = true
      }
    if (dirty) this.save()
  }

  names(id: string) {
    return [...this.approved.values()].filter((item) => item.id === id).map((item) => item.name)
  }

  async change(ctx: WindowContext, id: string, choice: Choice) {
    if (
      !choice ||
      typeof choice.name !== 'string' ||
      typeof choice.global !== 'boolean' ||
      this.asking ||
      !selectedExtensionProfile(ctx, this.profileId) ||
      ctx.store !== this.store
    )
      throw Error(changed)
    const command = id + ':' + choice.name
    if (!choice.global) {
      this.release(command)
      if (this.approved.delete(command)) this.save()
      return
    }
    const grant = this.choices()?.get(command)
    const item = this.items.find((ext) => ext.id === id)
    const profile = this.store.data.profiles.find((p) => p.id === this.profileId)
    if (
      !item ||
      !grant ||
      !profile ||
      grant.stroke !== choice.stroke ||
      recording() ||
      !ctx.window.isFocused()
    )
      throw Error(changed)
    if (this.approved.has(command)) return
    this.asking = true
    try {
      const key = shortcutText(grant.stroke, mac)
      const { response } = await askApplication(ctx.window, {
        type: 'question',
        buttons: ['Cancel', 'Use Global Shortcut'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        message: 'Allow “' + label(item.name) + '” to use ' + key + ' in other apps?',
        detail:
          'While Arc Rebuilt is running, ' +
          key +
          ' will run “' +
          label(grant.description) +
          '” in the ' +
          label(profile.name) +
          ' Profile, even when another app is active. Other apps may no longer receive this shortcut.',
      })
      if (response !== 1) return
      if (
        !selectedExtensionProfile(ctx, this.profileId) ||
        recording() ||
        !this.items.includes(item) ||
        !this.matches(grant, this.choices()?.get(command))
      )
        throw Error(changed)
      if (!this.register(command, grant)) throw Error(unavailable)
      this.approved.set(command, grant)
      try {
        this.save()
      } catch (error) {
        this.approved.delete(command)
        this.release(command)
        throw error
      }
    } finally {
      this.asking = false
    }
  }
}

export function startCommandScopes(ctx: WindowContext, ses: Session, profileId: string) {
  profiles.set(ses, new CommandScopes(ses, profileId, ctx.shared, ctx.library))
}

export const commandScopes = (ses: Session) => profiles.get(ses)

export function stopCommandScopes() {
  for (const profile of profiles.values()) profile.stop()
  profiles.clear()
}

export function syncCommandScopes() {
  for (const profile of profiles.values()) profile.refresh()
}
