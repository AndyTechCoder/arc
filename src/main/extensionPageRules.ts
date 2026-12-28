import { nativeImage, type Extension, type Session, type WebContents } from 'electron'
import type { ExtensionAction } from '../shared/extensionActions'
import type { LibraryDB, WorkspaceStore } from './storage'
import { extensionBookmarks } from './extensionBookmarks'
import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import { extensionHost, selectedExtensionProfile, addExtensionMethod } from './extensionHost'
import {
  appendRules,
  compilePageRules,
  manifestPageRules,
  ruleIds,
  type PageRule,
  type PageEffect,
} from './pageRules'
import { windows, fromGuest, whenMainCommit } from './windows'

type Program = ReturnType<typeof compilePageRules> & {
  ext: Extension
  readBookmarks: boolean
  fixed: number
}
type Saved = { path: string; version: string; rules: PageRule[] }
type Tab = {
  watched: string[]
  matching: Set<string>
  resolve: Map<string, ReturnType<Program['select']>>
  effects: Map<string, PageEffect>
  generation: number
}
type Controls = {
  shown: (id: string, tab: number) => boolean
  forget: (id: string) => void
  bookmarks: () => void
}
const controls = new WeakMap<Session, Controls>()
export const extensionPageRules = (ses: Session) => controls.get(ses)

function renderIcon(size: number, rgba: Buffer) {
  // Electron's bitmap is premultiplied BGRA on both Mac architectures.
  const pixels = Buffer.alloc(rgba.length)
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3] / 255
    pixels[i] = Math.round(rgba[i + 2] * alpha)
    pixels[i + 1] = Math.round(rgba[i + 1] * alpha)
    pixels[i + 2] = Math.round(rgba[i] * alpha)
    pixels[i + 3] = rgba[i + 3]
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size }).toDataURL()
}

function declares(ext: Extension) {
  return (
    ext.manifest.manifest_version === 3 &&
    Array.isArray(ext.manifest.permissions) &&
    ext.manifest.permissions.includes('declarativeContent')
  )
}

export function bindPageRules(
  ses: Session,
  library: LibraryDB,
  workspace: WorkspaceStore,
  profile: string,
) {
  const host = extensionHost(ses)
  const buttons = host?.api?.browserAction
  const context = host?.ctx
  const state = context?.router.handlers.get('browserAction.getState')
  if (!buttons || !context || !state?.allowRemote || state.extensionContext || controls.has(ses)) return
  const { store } = context
  const pages = new WeakMap<WebContents, Tab>()
  const programs = new Map<string, Program>()
  const key = (id: string) => 'extension-page-rules-' + profile + '-' + id
  const liveProfile = () => workspace.data.profiles.some((p) => p.id === profile)
  let generation = 0
  let stopWatching: (() => void) | undefined
  let pending = false

  const notify = () => {
    if (pending) return
    pending = true
    queueMicrotask(() => {
      pending = false
      buttons.onUpdate()
    })
  }
  function evaluate(page: Tab) {
    const before = page.effects
    const effects = new Map<string, PageEffect>()
    for (const [id, resolve] of page.resolve) {
      const effect = resolve(page.matching)
      if (effect.show || effect.icon) effects.set(id, effect)
    }
    page.effects = effects
    if (
      before.size !== effects.size ||
      [...effects].some(([id, b]) => {
        const a = before.get(id)
        return a?.show !== b.show || a?.icon !== b.icon
      })
    )
      notify()
  }
  function watch(guest: WebContents, page: Tab, force = false) {
    if (guest.isDestroyed()) return
    const wanted = new Set<string>()
    page.resolve.clear()
    if (
      programs.size &&
      store.tabs.has(guest) &&
      fromGuest(guest) &&
      liveProfile() &&
      !guest.isCrashed()
    ) {
      const address = guest.getURL()
      const url = address.length <= 16384 && URL.parse(address)
      if (url && (url.protocol === 'https:' || url.protocol === 'http:')) {
        url.username = url.password = url.hash = ''
        let bookmarked: boolean | undefined
        for (const [id, program] of programs) {
          if (program.readBookmarks && bookmarked === undefined)
            bookmarked = library.bookmarks.forProfile(profile).hasURL(address)
          page.resolve.set(
            id,
            program.select(url, program.readBookmarks ? bookmarked : undefined, wanted),
          )
        }
      }
    }
    if (force || wanted.size !== page.watched.length || page.watched.some((s) => !wanted.has(s))) {
      const changed = page.watched.length || wanted.size
      page.watched = [...wanted]
      page.matching.clear()
      page.generation = ++generation
      if (changed && !guest.isCrashed()) guest.send('arc:page-selectors', page.generation, page.watched)
    }
    evaluate(page)
  }
  function attach(guest: WebContents) {
    if (guest.isDestroyed() || guest.session !== ses) return
    const prior = pages.get(guest)
    if (prior) return watch(guest, prior)
    if (!programs.size) return
    const page: Tab = {
      generation: 0,
      watched: [],
      matching: new Set(),
      resolve: new Map(),
      effects: new Map(),
    }
    pages.set(guest, page)
    whenMainCommit(guest, () => watch(guest, page, true))
    guest.on('did-navigate-in-page', (_, _url, main) => {
      if (main) watch(guest, page)
    })
    guest.on('dom-ready', () => {
      if (page.watched.length) watch(guest, page, true)
    })
    guest.on('render-process-gone', () => watch(guest, page, true))
    guest.ipc.on('arc:matched-selectors', (event, token: unknown, ids: unknown) => {
      if (
        guest.isDestroyed() ||
        event.senderFrame !== guest.mainFrame ||
        token !== page.generation ||
        !Array.isArray(ids) ||
        ids.length > page.watched.length ||
        !ids.every((n) => Number.isInteger(n) && n >= 0 && n < page.watched.length)
      )
        return
      page.matching = new Set(ids.map((n) => page.watched[n]))
      evaluate(page)
    })
    watch(guest, page)
  }

  function refresh() {
    let observing = false
    for (const program of programs.values()) {
      program.readBookmarks = program.observesBookmarks && !!extensionBookmarks(ses)?.read(program.ext)
      observing ||= program.readBookmarks
    }
    if (observing)
      stopWatching ??= library.bookmarks.forProfile(profile).watch(() => {
        for (const tab of store.tabs) {
          const page = pages.get(tab)
          if (page) watch(tab, page)
        }
      })
    else {
      stopWatching?.()
      stopWatching = undefined
    }
    for (const guest of store.tabs) attach(guest)
  }
  function replace(ext: Extension, rules: PageRule[], fixed: number, save = true) {
    if (rules.length && !ext.manifest.action) throw Error('A manifest action is required.')
    const made = compilePageRules(rules, ext.manifest.permissions.includes('bookmarks'), renderIcon)
    let total = made.selectors.size
    for (const [id, p] of programs) if (id !== ext.id) total += p.selectors.size
    if (total > 512) throw Error('Too many page selectors in this Profile.')
    if (save)
      library.put(
        key(ext.id),
        rules.length > fixed
          ? { path: ext.path, version: ext.version, rules: rules.slice(fixed) }
          : null,
      )
    if (rules.length) programs.set(ext.id, { ...made, ext, fixed, readBookmarks: false })
    else programs.delete(ext.id)
    refresh()
  }
  function unload(id: string) {
    if (programs.delete(id)) refresh()
  }
  whenExtensionUnloads(ses, (ext) => unload(ext.id))
  whenExtensionLoads(ses, (ext) => {
    if (!liveProfile()) return
    let saved: Saved | null = null
    try {
      saved = library.get<Saved | null>(key(ext.id), null)
      if (saved && (!declares(ext) || saved.path !== ext.path || saved.version !== ext.version)) {
        library.put(key(ext.id), null)
        saved = null
      }
    } catch {
      // Unreadable local rules do not disable the bundled rules.
    }
    if (!declares(ext) || (!saved && !ext.manifest.event_rules)) return
    try {
      const initial = manifestPageRules(ext.manifest.event_rules)
      if (saved) {
        try {
          replace(ext, appendRules(initial, saved.rules), initial.length, false)
          return
        } catch {
          // A developer reload can introduce an ID conflict without
          // changing the manifest version. Keep the package's rules.
        }
      }
      replace(ext, initial, initial.length, false)
    } catch {
      unload(ext.id)
    }
  })
  store.on('tab-added', attach)
  addExtensionMethod(ses, 'arc.pageRules', (ext, op, value) => {
    const live = ses.extensions.getExtension(ext.id)
    if (
      !liveProfile() ||
      !live ||
      !declares(live) ||
      live.path !== ext.path ||
      live.version !== ext.version
    )
      throw Error('This API requires the declarativeContent permission.')
    const { rules: saved = [], fixed = 0 } = programs.get(ext.id) ?? {}
    if (op === 'add') {
      const all = appendRules(saved, value)
      replace(ext, all, fixed)
      return all.slice(saved.length)
    }
    const ids = ruleIds(value)
    if (op === 'get') return ids ? saved.filter((rule) => ids.has(rule.id)) : saved
    if (op !== 'remove') throw Error('Unknown page rule operation.')
    const base = saved.slice(0, fixed)
    if (ids && base.some((r) => ids.has(r.id))) throw Error('Cannot remove manifest rules.')
    replace(ext, ids ? saved.filter((rule) => !ids.has(rule.id)) : base, fixed)
    return undefined
  })

  // Only the owning browser window gets the effects. In particular,
  // action.isEnabled and programmatic openPopup ignore page matches.
  const original = state.callback
  state.callback = (event, ...args) => {
    const result = original(event, ...args) as { actions?: ExtensionAction[] }
    if (!programs.size || !result?.actions || event.type !== 'frame' || event.extension) return result
    const ctx = windows.get(event.sender.id)
    if (!ctx || !selectedExtensionProfile(ctx, profile)) return result
    for (const guest of store.tabs) {
      const effects = pages.get(guest)?.effects
      if (!effects?.size || guest.isDestroyed() || fromGuest(guest) !== ctx) continue
      for (const action of result.actions) {
        const effect = effects.get(action.id)
        if (!effect) continue
        const local = (action.tabs[guest.id] ??= {})
        if (effect.show) local.enabled ??= true
        if (effect.icon && !local.iconModified && !action.iconModified) local.ruleIcon = effect.icon
      }
    }
    return result
  }
  controls.set(ses, {
    shown(id, tab) {
      const guest = store.getTabById(tab)
      return !!guest && !!pages.get(guest)?.effects.get(id)?.show
    },
    forget(id) {
      unload(id)
      library.put(key(id), null)
    },
    bookmarks() {
      if (programs.size) refresh()
    },
  })
}
