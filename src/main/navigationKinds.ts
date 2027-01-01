import type { WebContents } from 'electron'
import type { VisitAttribution, VisitKind } from '../shared/historyImport'
import { webURL } from '../shared/webURL'

type Position = { index: number; count: number; url?: string }
type Entry = {
  url: string
  kind: VisitKind
  clientRedirect?: boolean
  child?: { frame: number; url: string }
}
export type NavigationIntent = {
  intent?: VisitKind | 'client_redirect'
  push?: boolean
}
type Navigation = NavigationIntent & {
  committed: boolean
  redirected?: boolean
  urlAt?: (index: number) => string | undefined
}

const intents = new WeakMap<WebContents, Entry>()

export function addressIntent(tab: WebContents, url: string, kind?: VisitKind) {
  intents.delete(tab)
  if (kind !== 'typed' && kind !== 'generated' && kind !== 'keyword' && kind !== 'auto_bookmark')
    return undefined
  const target = webURL(url)
  if (!target) return undefined
  const entry = { url: target.href, kind }
  intents.set(tab, entry)
  // A beforeunload veto can prevent even did-start-navigation. A previous
  // request settling late must not cancel the next address in the same tab.
  return () => {
    if (intents.get(tab) === entry) intents.delete(tab)
  }
}

// Claim the intent only at the start of the corresponding main-frame
// navigation. The eventual commit may be on another host after a 302.
export function takeAddressIntent(tab: WebContents, url: string) {
  const hint = intents.get(tab)
  intents.delete(tab)
  return hint && hint.url === webURL(url)?.href ? hint.kind : undefined
}

export const liveKinds = new WeakMap<WebContents, NavigationKinds>()

// Chromium reports the original kind again on history traversal, but a
// reload replaces that kind and a redirect applies only to its own trip.
// Mirror the active tab's observed entries in memory, never the Sidebar.
export class NavigationKinds {
  private entries: (Entry | undefined)[] = []
  private lastClientRedirect = false
  private evicted = false
  private recent?: { transition: VisitKind; attribution?: VisitAttribution }
  constructor(private previous: Position) {}

  // A restored Chromium stack loads its selected document as a reload
  // and uses reload + forward_back for the other saved entries. Seed
  // their positions from the already validated, Profile-local snapshot.
  restore(entries: readonly { url: string }[], index: number) {
    this.forget()
    if (!entries[index]) return
    this.entries = entries.map(({ url }) => ({ url, kind: 'reload' }))
    this.previous = { index, count: entries.length, url: entries[index].url }
  }

  // Page titles and favicons can arrive after another navigation. Only
  // associate a counted visit with the currently committed address.
  visit(url: string) {
    return url === this.previous.url ? this.recent : undefined
  }

  // Both the visit kind and the saved paragraph belong to a slot, even
  // if all of the entries surrounding it have the exact same address.
  takeEviction() {
    const evicted = this.evicted
    this.evicted = false
    return evicted
  }

  forget(index?: number) {
    this.evicted = false
    if (index === undefined || index === this.previous.index) this.recent = undefined
    if (index === undefined) {
      this.entries = []
      this.lastClientRedirect = false
      this.previous = { index: -1, count: 0 }
    } else if (index === this.previous.index) {
      // Deleting a visit leaves the current document open.
      this.entries[index] = undefined
      this.lastClientRedirect = false
    } else if (index >= 0 && index < this.previous.count) {
      this.entries.splice(index, 1)
      this.previous = {
        ...this.previous,
        count: this.previous.count - 1,
        index: this.previous.index - Number(index < this.previous.index),
      }
    }
  }

  // Child frames share the top page's session history. Chrome calls a
  // navigation manual when it appends a slot, even for script navigation.
  // Initial loads, replacements and traversals are automatic. No child
  // URL becomes a counted visit or changes the address bar attribution.
  child(current: Position, frame: number, url: string) {
    const { index, count } = current
    const previous = this.previous
    if (
      previous.index < 0 ||
      !current.url ||
      current.url !== previous.url ||
      index < 0 ||
      index >= count
    )
      return 'auto_subframe'
    const slot = this.entries[index]
    const recorded = slot?.child
    // A branch after Back can replace the last forward item without
    // changing the length. Remember which frame and URL added the slot.
    const manual =
      index > previous.index &&
      index === count - 1 &&
      (previous.count !== count ||
        !slot ||
        slot.url !== current.url ||
        (!!recorded && (recorded.frame !== frame || recorded.url !== url)))
    if (manual) {
      const parent = this.entries[previous.index] ?? { url: current.url, kind: 'link' }
      this.entries.length = count
      this.entries[index] = { ...parent, child: { frame, url } }
    } else if (index === previous.index && slot && recorded?.frame === frame) {
      slot.child = { frame, url }
    }
    this.previous = current
    return manual ? 'manual_subframe' : 'auto_subframe'
  }

  update(current: Position, { committed, redirected, intent, push, urlAt }: Navigation) {
    const { index, count, url } = current
    const previous = this.previous
    const valid = index >= 0 && index < count
    this.evicted = false
    // A site can push the same path that is already in Forward. The
    // length, position and every address can agree with a traversal.
    // The Navigation API also distinguishes pushes from replacements
    // at Chromium's entry limit when the index stops increasing.
    if (
      valid &&
      index > 0 &&
      index === count - 1 &&
      index === previous.index &&
      count === previous.count &&
      previous.url
    ) {
      const changed = previous.url !== url
      this.evicted = push
        ? !committed || changed
        : changed && this.entries[index - 1]?.url !== previous.url && urlAt?.(index - 1) === previous.url
      if (this.evicted) this.entries.shift()
    }

    const existing = this.entries[index]
    const traversal =
      valid &&
      !intent &&
      !push &&
      previous.index >= 0 &&
      previous.count === count &&
      previous.index !== index &&
      (!existing || existing.url === url)
    const reload = valid && committed && !!url && previous.url === url && previous.index === index
    const action = intent === 'client_redirect' ? 'link' : intent
    const kind = action ?? (traversal ? (existing?.kind ?? 'link') : reload ? 'reload' : 'link')

    const clientRedirect = traversal
      ? !!existing?.clientRedirect
      : intent === 'client_redirect' || (!committed && !intent && this.lastClientRedirect)

    // A new page after Back discards the forward branch, even if the
    // resulting list has exactly as many entries as the preceding one.
    if (valid) {
      this.entries.length = !traversal && index > previous.index ? index + 1 : count
      // replaceState and fragment replacements emit a new event but keep
      // the original visit type if we return to that slot later.
      const replace = !committed && !push && index === previous.index && existing
      this.entries[index] = url
        ? replace
          ? { ...existing, url }
          : { url, kind, clientRedirect }
        : undefined
      this.previous = current
      this.lastClientRedirect = clientRedirect
      // The History API reports the original kind again on Back or
      // Forward. Autocomplete and Top Sites count only direct choices.
      const indirect = traversal || redirected || clientRedirect
      const attribution = indirect
        ? { indirect: true, typedCredit: kind === 'typed' ? false : undefined }
        : undefined
      this.recent = { transition: kind, attribution }
    } else this.forget()

    const qualifiers: string[] = []
    if (clientRedirect) qualifiers.push('client_redirect')
    if (redirected) qualifiers.push('server_redirect')
    if (traversal) qualifiers.push('forward_back')
    if (kind === 'typed' || kind === 'generated' || kind === 'keyword')
      qualifiers.push('from_address_bar')
    return { transitionType: kind, transitionQualifiers: qualifiers }
  }
}
