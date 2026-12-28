import type { Extension, Session, WebContents } from 'electron'
import type { ExtensionAction } from '../../shared/extensionActions'
import { extensionHost, selectedExtensionProfile } from '../extensionHost'
import { hasActiveTabGrant } from '../extensionTabAccess'
import { fromGuest, whenMainCommit, whenMainNavigation, windows } from '../windows'

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export type BadgeSource = { displayCount: boolean }
type Counts = WeakMap<BadgeSource, number>
type Page = { current: Counts; pending?: Counts }

const limit = 2147483647
const hidden = '<<declarativeNetRequestActionCount>>'
function increment(counts: Counts, source: BadgeSource, change: number) {
  const prior = counts.get(source) ?? 0
  const next = Math.max(0, Math.min(prior + change, limit))
  if (next === prior) return false
  counts.set(source, next)
  return true
}

// A package can display its rule activity without learning how often
// rules fired. Keep the numbers out of the host's public action map.
// Only the browser's own toolbar gets the rendered per-tab label.
export class RuleBadges {
  private pages = new WeakMap<WebContents, Page>()
  private timer?: NodeJS.Timeout
  constructor(
    private ses: Session,
    profile: string,
    private sources: ReadonlyMap<string, BadgeSource>,
  ) {
    const host = extensionHost(ses)?.ctx
    const state = host?.router.handlers.get('browserAction.getState')
    if (!host || !state?.allowRemote || state.extensionContext) return
    const original = state.callback
    state.callback = (event, ...args) => {
      const result = original(event, ...args) as { actions?: ExtensionAction[] }
      if (!result?.actions || event.type !== 'frame' || event.extension) return result
      const ctx = windows.get(event.sender.id)
      if (!ctx || !selectedExtensionProfile(ctx, profile)) return result
      // The pinned extension host creates a new, serializable copy on
      // every call. Never write these values back to the extension.
      for (const action of result.actions) {
        const source = this.sources.get(action.id)
        if (!source?.displayCount) continue
        for (const guest of host.store.tabs) {
          if (guest.isDestroyed() || fromGuest(guest) !== ctx) continue
          const text = this.label(guest, source, action.tabs[guest.id]?.text)
          if (text) (action.tabs[guest.id] ??= {}).text = text
        }
      }
      return result
    }
  }

  private notify() {
    // Coalesce bursts of blocked resources into one toolbar repaint.
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      extensionHost(this.ses)?.api?.browserAction?.onUpdate()
    }, 32).unref()
  }

  private page(guest: WebContents) {
    const known = this.pages.get(guest)
    if (known) return known
    const page: Page = { current: new WeakMap() }
    this.pages.set(guest, page)
    whenMainNavigation(guest, (event) => {
      if (!event.isSameDocument) delete page.pending
    })
    whenMainCommit(guest, () => {
      // Top-level redirects and response policies belong to the next
      // document only if it commits. Same-document moves keep the count.
      page.current = page.pending ?? new WeakMap()
      delete page.pending
      if ([...this.sources.values()].some((s) => s.displayCount)) this.notify()
    })
    return page
  }

  // Capture the document before asking the matcher. A delayed response
  // cannot add to a new page or a reloaded extension. No URLs are kept.
  request(guest: WebContents, main: boolean) {
    const page = this.page(guest)
    const counts = main ? (page.pending ??= new WeakMap()) : page.current
    return (source: BadgeSource, by = 1) => {
      if (
        !guest.isDestroyed() &&
        increment(counts, source, by) &&
        source.displayCount &&
        counts === page.current
      )
        this.notify()
    }
  }

  private label(guest: WebContents, source: BadgeSource, explicit?: string) {
    if (explicit !== undefined) return
    const count = this.pages.get(guest)?.current.get(source)
    return count ? String(count) : undefined
  }

  // A tab-specific badge (including an empty string) always wins.
  // Mask a zero just like a positive count to avoid a one-bit leak.
  read(ext: Extension, tabId?: number) {
    const source = this.sources.get(ext.id)
    if (!source?.displayCount) return
    const guest = tabId === undefined ? undefined : extensionHost(this.ses)?.ctx?.store.getTabById(tabId)
    const permissions = ext.manifest.permissions
    const feedback = Array.isArray(permissions) && permissions.includes('declarativeNetRequestFeedback')
    if (!feedback && (!guest || !hasActiveTabGrant(ext, guest))) return hidden
    return guest ? this.label(guest, source) : undefined
  }

  update(ext: Extension, source: BadgeSource, input: unknown) {
    if (
      !record(input) ||
      Object.keys(input).some((k) => k !== 'tabUpdate' && k !== 'displayActionCountAsBadgeText')
    )
      throw Error('Invalid extension action options.')
    const { displayActionCountAsBadgeText: show, tabUpdate: edit } = input
    if (show !== undefined && typeof show !== 'boolean')
      throw Error('Expected a boolean badge preference.')
    const buttons = extensionHost(this.ses)
    if (edit !== undefined) {
      if (!(show ?? source.displayCount))
        throw Error('Cannot increment action count unless displaying action count as badge text.')
      if (
        !record(edit) ||
        Object.keys(edit).some((k) => k !== 'tabId' && k !== 'increment') ||
        typeof edit.increment !== 'number' ||
        !Number.isInteger(edit.increment) ||
        edit.increment < -limit - 1 ||
        edit.increment > limit ||
        typeof edit.tabId !== 'number' ||
        !Number.isSafeInteger(edit.tabId)
      )
        throw Error('Invalid badge adjustment.')
      const store = buttons?.ctx?.store
      const guest = store?.getTabById(edit.tabId)
      if (
        !guest ||
        guest.isDestroyed() ||
        guest.session !== this.ses ||
        !store?.tabs.has(guest) ||
        !fromGuest(guest)
      )
        throw Error('No such tab in this Profile.')
      if (increment(this.page(guest).current, source, edit.increment)) this.notify()
    }
    if (show === undefined || show === source.displayCount) return false
    source.displayCount = show
    if (show) {
      // Enabling the preference replaces old tab overrides. Subsequent
      // action.setBadgeText calls override the number until cleared.
      const action = buttons?.api?.browserAction?.actionMap.get(ext.id)
      if (action && buttons?.ctx)
        for (const guest of buttons.ctx.store.tabs) {
          const row = action.tabs[guest.id]
          if (row && this.pages.has(guest)) delete row.text
        }
    }
    this.notify()
    return true
  }
}
