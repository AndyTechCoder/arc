import { extensionInvoked, whenExtensionUnloads } from './extensionEvents'
import type { Extension, Session, WebContents } from 'electron'
import { panelURL, type ExtensionPanelRequest, type PanelOptions } from '../shared/extensionPanel'
import { actionEnabled, activeExtensionTab } from './extensionButtons'
import { hasOptional } from './extensionPermissions'
import { grantActiveTab } from './extensionTabAccess'
import { addExtensionMethod, extensionHost, selectedExtensionProfile } from './extensionHost'
import { allowsPanel, PanelPreferences, panelId, panelObject } from './extensionPanelOptions'
import { ExtensionPanelView } from './extensionPanelView'
import type { LibraryDB, WorkspaceStore } from './storage'
import { fromGuest, send, whenDestroyed, whenMoved, windows, type WindowContext } from './windows'

type View = ExtensionPanelView
type Entries = Map<number | undefined, View>
const controllers = new WeakMap<Session, Panels>()
const attached = new WeakMap<WindowContext, Set<Panels>>()
const visible = new WeakMap<WindowContext, View>()

export function selectPanel(ctx: WindowContext, focus = false) {
  const sources = attached.get(ctx)
  if (!sources) return
  const old = visible.get(ctx)
  let next: View | undefined
  for (const controller of sources) {
    next = controller.selection(ctx)
    if (next) break
  }
  if (old === next) {
    if (focus) next?.focus()
    return
  }
  old?.hide()
  if (next) {
    visible.set(ctx, next)
    next.show(focus)
  } else {
    visible.delete(ctx)
    send(ctx, 'extensionPanel', null)
  }
}

class Panels {
  private entries = new Map<WindowContext, Entries>()
  private options = new Map<string, PanelPreferences>()
  private watched = new WeakSet<WebContents>()
  private actions = new Map<string, { time: number; ctx: WeakRef<WindowContext>; page?: string }>()
  private actionKey: string

  constructor(
    private ses: Session,
    private profile: string,
    private library: LibraryDB,
    private store: WorkspaceStore,
  ) {
    this.actionKey = 'panel-action-' + profile
    whenExtensionUnloads(ses, ({ id }) => this.reset(id))
    extensionHost(ses)?.ctx?.store.on('active-tab-changed', () => {
      for (const ctx of this.entries.keys()) selectPanel(ctx)
    })
  }
  private allowed(ext?: Extension | null) {
    return !!ext && allowsPanel(ext, hasOptional(this.ses, ext, 'sidePanel'))
  }
  private reset(id: string) {
    // Drop both global and tab-local pages, including hidden ones. Forget
    // pending gestures before selecting any remaining extension's panel.
    this.options.delete(id)
    this.actions.delete(id)
    for (const [ctx, entries] of this.entries)
      for (const view of [...entries.values()]) if (view.heading.id === id) this.close(ctx, view)
  }
  private profileWindow(ctx: WindowContext) {
    return ctx.library === this.library && selectedExtensionProfile(ctx, this.profile)
  }
  private active(ctx: WindowContext) {
    return activeExtensionTab(this.ses, ctx)
  }
  private tab(tabId: number) {
    const tab = extensionHost(this.ses)?.ctx?.store.getTabById(tabId)
    if (!tab || tab.isDestroyed() || tab.session !== this.ses || !fromGuest(tab))
      throw Error('No such tab in this Profile.')
    return tab
  }
  private watch(tab: WebContents) {
    if (this.watched.has(tab)) return
    this.watched.add(tab)
    const id = tab.id
    const remove = () => {
      for (const [ctx, entries] of this.entries) {
        const panel = entries.get(id)
        if (panel) this.close(ctx, panel)
      }
    }
    whenMoved(tab, (target) => {
      for (const [source, entries] of this.entries) {
        const panel = entries.get(id)
        if (!panel || target === source) continue
        if (
          source.shared !== target.shared ||
          target.library !== this.library ||
          target.window.isDestroyed() ||
          (target.options.mode !== 'browser' &&
            !(target.options.mode === 'blank' && target.options.profileId === this.profile))
        )
          return this.close(source, panel)
        // The global panel belongs to its window. Only the tab-specific
        // page goes with the live tab and its extension ID stays unchanged.
        entries.delete(id)
        selectPanel(source)
        this.event(panel, 'onClosed')
        panel.move(target)
        this.attach(target).set(id, panel)
        selectPanel(target)
        this.event(panel, 'onOpened')
        return
      }
    })
    whenDestroyed(tab, () => {
      remove()
      for (const pref of this.options.values()) pref.forget(id)
    })
  }
  private settings(ext: Extension) {
    const current = this.ses.extensions.getExtension(ext.id)
    if (
      !this.allowed(ext) ||
      !current ||
      current.path !== ext.path ||
      current.version !== ext.version ||
      !this.allowed(current)
    )
      throw Error('This extension requires the sidePanel permission.')
    let pref = this.options.get(ext.id)
    if (!pref) {
      pref = new PanelPreferences(ext.id, ext.manifest.side_panel?.default_path)
      this.options.set(ext.id, pref)
    }
    return pref
  }
  available(ctx: WindowContext, id: string, tabId: number) {
    const ext = this.ses.extensions.getExtension(id)
    if (!ext || !this.allowed(ext) || !this.profileWindow(ctx) || this.active(ctx)?.id !== tabId) return
    const pref = this.settings(ext).read(tabId)
    return pref.enabled && pref.path ? ext : undefined
  }
  selection(ctx: WindowContext) {
    if (!this.profileWindow(ctx)) return
    const entries = this.entries.get(ctx)
    if (!entries?.size) return
    const id = this.active(ctx)?.id
    const chosen = entries.get(id) ?? entries.get(undefined)
    if (!chosen || !this.allowed(this.ses.extensions.getExtension(chosen.heading.id))) return
    const options = this.options.get(chosen.heading.id)?.read(id)
    // An override disables or replaces the global page on just this tab.
    if (!options?.enabled || options.tabId !== chosen.heading.tabId) return
    return chosen
  }
  private event(view: View, type: 'onOpened' | 'onClosed') {
    const id = view.heading.id
    if (this.allowed(this.ses.extensions.getExtension(id)))
      extensionHost(this.ses)?.ctx?.router.sendEvent(id, 'sidePanel.' + type, { ...view.event })
  }
  private attach(ctx: WindowContext) {
    let entries = this.entries.get(ctx)
    if (entries) return entries
    entries = new Map()
    this.entries.set(ctx, entries)
    const group = attached.get(ctx) ?? new Set<Panels>()
    attached.set(ctx, group)
    group.add(this)
    ctx.window.once('closed', () => {
      group.delete(this)
      for (const [id, note] of this.actions) if (note.ctx.deref() === ctx) this.actions.delete(id)
      const list = this.entries.get(ctx)
      this.entries.delete(ctx)
      for (const view of list?.values() ?? []) {
        view.destroy()
        this.event(view, 'onClosed')
      }
    })
    return entries
  }
  private open(ctx: WindowContext, ext: Extension, options: PanelOptions, focus: boolean) {
    const { path, tabId } = options
    const url = panelURL(ext.id, path)
    if (!this.profileWindow(ctx) || !options.enabled || !path || !url)
      throw Error('No enabled side panel for this target.')
    if (tabId !== undefined) this.watch(this.tab(tabId))
    const entries = this.attach(ctx)
    const old = entries.get(tabId)
    if (old?.heading.id === ext.id && old.event.path === path) {
      selectPanel(ctx, focus)
      return
    }
    const panel: View = new ExtensionPanelView({
      ctx,
      profileId: this.profile,
      session: this.ses,
      extension: ext,
      path,
      url,
      tabId,
      gesture: (owner) => this.gesture(owner, ext.id),
      close: (owner, view) => this.close(owner, view),
    })
    entries.set(tabId, panel)
    if (old) {
      old.destroy()
      this.event(old, 'onClosed')
    }
    selectPanel(ctx, focus)
    this.event(panel, 'onOpened')
  }
  close(ctx: WindowContext, view: View) {
    const entries = this.entries.get(ctx)
    if (!entries || entries.get(view.heading.tabId) !== view) return
    entries.delete(view.heading.tabId)
    view.destroy()
    this.event(view, 'onClosed')
    selectPanel(ctx)
  }
  gesture(ctx: WindowContext, id: string) {
    if (!this.profileWindow(ctx)) return
    extensionInvoked(this.ses, ctx, id)
    if (!this.allowed(this.ses.extensions.getExtension(id))) return
    this.actions.set(id, {
      time: performance.now(),
      ctx: new WeakRef(ctx),
      page: ctx.state.activePageId,
    })
  }
  private consume(ctx: WindowContext, id: string) {
    const last = this.actions.get(id)
    this.actions.delete(id)
    return (
      !!last &&
      last.ctx.deref() === ctx &&
      last.page === ctx.state.activePageId &&
      performance.now() - last.time <= 5000
    )
  }
  forget(id: string) {
    this.reset(id)
    const entries = this.library.get<Record<string, boolean>>(this.actionKey, {})
    if (!Object.hasOwn(entries, id)) return
    delete entries[id]
    this.library.put(this.actionKey, entries)
  }
  private behavior(id: string) {
    return this.library.get<Record<string, boolean>>(this.actionKey, {})[id] === true
  }
  action(ctx: WindowContext, id: string, tabId: number, direct = false) {
    if (!direct && !actionEnabled(this.ses, id, tabId)) return true
    const tab = this.profileWindow(ctx) && this.active(ctx)
    if (!direct && tab && tab.id === tabId) {
      grantActiveTab(id, tab)
      this.gesture(ctx, id)
    }
    if (!this.allowed(this.ses.extensions.getExtension(id))) return false
    const ext = this.available(ctx, id, tabId)
    if (!ext || !(direct || this.behavior(id))) return false
    this.actions.delete(id)
    const current = visible.get(ctx)
    if (current?.heading.id === id) {
      if (!direct) this.close(ctx, current)
      else current.focus()
    } else {
      const options = this.settings(ext).read(tabId)
      const specific = this.entries.get(ctx)?.get(tabId)
      if (specific && options.tabId === undefined) this.close(ctx, specific)
      this.open(ctx, ext, options, true)
    }
    return true
  }
  private target(raw: unknown) {
    const target = panelObject(raw)
    const tabId = panelId(target.tabId)
    const windowId = target.windowId === -2 ? -2 : panelId(target.windowId)
    if (tabId === undefined && windowId === undefined) throw Error('A tabId or windowId is required.')
    const ctx =
      tabId === undefined
        ? [...windows.values()].find(
            (c) =>
              this.profileWindow(c) &&
              (windowId === -2 ? c.window.isFocused() : c.window.id === windowId),
          )
        : fromGuest(this.tab(tabId))
    if (
      !ctx ||
      !this.profileWindow(ctx) ||
      (windowId !== undefined &&
        (windowId === -2 ? !ctx.window.isFocused() : ctx.window.id !== windowId))
    )
      throw Error('No matching browser window.')
    return { ctx, tabId }
  }
  bind() {
    const method = (
      name: string,
      run: (ext: Extension, options: PanelPreferences, arg: unknown) => unknown,
    ) =>
      addExtensionMethod(this.ses, 'sidePanel.' + name, (ext, arg) => run(ext, this.settings(ext), arg))
    method('getLayout', () => {
      const owner = this.store.data.profiles.find((p) => p.id === this.profile)
      return { side: owner?.sidePanelRight === false ? 'left' : 'right' }
    })
    method('getOptions', (_ext, pref, arg) => {
      const tabId = panelId(panelObject(arg).tabId)
      if (tabId !== undefined) this.tab(tabId)
      return pref.read(tabId)
    })
    method('setOptions', (ext, pref, arg) => {
      const tabId = panelId(panelObject(arg).tabId)
      if (tabId !== undefined) this.watch(this.tab(tabId))
      const options = pref.write(arg)
      for (const [ctx, entries] of this.entries) {
        const panel = entries.get(tabId)
        if (panel?.heading.id === ext.id) {
          if (!options.enabled || !options.path) this.close(ctx, panel)
          else if (panel.event.path !== options.path) {
            if (this.profileWindow(ctx)) this.open(ctx, ext, options, false)
            else this.close(ctx, panel)
          }
        }
        selectPanel(ctx)
      }
    })
    method('getPanelBehavior', (ext) => ({ openPanelOnActionClick: this.behavior(ext.id) }))
    method('setPanelBehavior', (ext, _pref, arg) => {
      const flag = panelObject(arg).openPanelOnActionClick
      if (flag === undefined) return
      if (typeof flag !== 'boolean') throw Error('Expected openPanelOnActionClick to be a boolean.')
      const entries = this.library.get<Record<string, boolean>>(this.actionKey, {})
      if (flag) entries[ext.id] = true
      else delete entries[ext.id]
      this.library.put(this.actionKey, entries)
    })
    method('open', (ext, pref, arg) => {
      const { ctx, tabId } = this.target(arg)
      if ((tabId !== undefined && this.active(ctx)?.id !== tabId) || !this.consume(ctx, ext.id))
        throw Error('Opening a side panel requires a user action for this extension.')
      this.open(ctx, ext, pref.read(tabId), true)
    })
    method('close', (ext, _pref, arg) => {
      const { ctx, tabId } = this.target(arg)
      const panel = this.entries.get(ctx)?.get(tabId)
      if (panel?.heading.id !== ext.id) throw Error('No matching side panel is open.')
      this.close(ctx, panel)
    })
  }
}

export function bindExtensionPanels(
  ses: Session,
  library: LibraryDB,
  profileId: string,
  store: WorkspaceStore,
) {
  const panels = new Panels(ses, profileId, library, store)
  controllers.set(ses, panels)
  panels.bind()
}

export const panelController = (ses: Session) => controllers.get(ses)

export function controlExtensionPanel(ctx: WindowContext, input: ExtensionPanelRequest) {
  if (!('key' in input)) return false
  const view = visible.get(ctx)
  if (!view || view.heading.key !== input.key || !selectedExtensionProfile(ctx, view.heading.profileId))
    return false
  switch (input.op) {
    case 'layout':
      if (!Number.isFinite(input.width) || input.width < 0 || typeof input.covered !== 'boolean')
        return false
      if (input.left !== undefined && (!Number.isSafeInteger(input.left) || input.left < 10))
        return false
      view.layout({ width: input.width, covered: input.covered, left: input.left })
      break
    case 'hide':
      view.layout()
      break
    case 'focus':
      view.focus()
      break
    case 'close':
      for (const source of attached.get(ctx) ?? []) source.close(ctx, view)
      break
    default:
      return false
  }
  return true
}
