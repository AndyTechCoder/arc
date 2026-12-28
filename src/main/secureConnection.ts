import type { WebContents } from 'electron'
import type { Profile } from '../shared/types'
import { mayLackHTTPS } from '../shared/networkFailure'
import { secureDestination } from './httpsUpgrade'
import { whenMainCommit, whenMainNavigation } from './windows'

type Upgrade = { original: string; upgraded: string }
type Warning = Upgrade & { code: number; index: number }
type Visit = { original: string; replace?: Warning }
type State = {
  start?: string
  trying?: Upgrade
  warning?: Warning
  once?: Visit & { started: boolean; expires: number }
  visiting?: Visit
  previous?: { original: string; index: number }
}
const states = new WeakMap<WebContents, State>()
const withoutFragment = (url: string) => url.split('#', 1)[0]

// Keep the attempted URL in the main process. A page may move between
// windows while a warning is on screen. Keep the decision tied to its
// document and forget it when that guest starts another navigation.
export function watchSecureConnection(guest: WebContents, forget?: (index: number) => void) {
  if (states.has(guest)) return
  const state: State = {}
  states.set(guest, state)
  whenMainNavigation(guest, (event) => {
    if (event.isSameDocument) return
    const once = state.once
    if (once && !once.started && once.original === event.url) once.started = true
    else delete state.once
    delete state.trying
    delete state.warning
    delete state.visiting
    state.start = event.url.startsWith('http:') ? event.url : undefined
  })
  whenMainCommit(guest, (committed) => {
    const visit = state.visiting
    delete state.visiting
    delete state.previous
    if (visit && committed === visit.original) {
      const history = guest.navigationHistory
      const failed = visit.replace
      // Continuing is a choice about this entry. Don't leave a phantom
      // HTTPS failure between the original page and the new document.
      if (
        failed &&
        failed.index === history.getActiveIndex() - 1 &&
        withoutFragment(history.getEntryAtIndex(failed.index)?.url ?? '') ===
          withoutFragment(failed.upgraded)
      ) {
        if (history.removeEntryAtIndex(failed.index)) forget?.(failed.index)
      }
      state.previous = { original: committed, index: history.getActiveIndex() }
    }
    delete state.start
    delete state.trying
    delete state.once
    delete state.warning
  })
  guest.on('certificate-error', (_e, _url, _error, _certificate, _decision, main) => {
    if (main) delete state.trying
  })
  guest.on('did-fail-load', (_, code, _description, url, main) => {
    if (!main || code === -3) return
    delete state.visiting
    const attempt = state.trying
    delete state.start
    delete state.trying
    delete state.once
    delete state.warning
    if (!attempt || !mayLackHTTPS(code) || withoutFragment(url) !== withoutFragment(attempt.upgraded))
      return
    state.warning = { ...attempt, code, index: guest.navigationHistory.getActiveIndex() }
  })
}

// Called only for a main-frame request, before Chromium sends HTTP data.
// Subresources, incoming HTTPS requests and trust decisions stay in Chromium.
export function upgradeRequest(
  guest: WebContents | null | undefined,
  mode: Profile['httpsFirst'],
  url: string,
  method: string,
) {
  const state = guest && states.get(guest)
  const destination = secureDestination(mode, url, method)
  if (!state) return destination
  const { once, start, trying } = state
  delete state.start
  delete state.once
  if (trying && withoutFragment(trying.upgraded) !== withoutFragment(url)) delete state.trying
  if (!destination) return
  if (
    once?.started &&
    performance.now() < once.expires &&
    withoutFragment(once.original) === withoutFragment(url)
  ) {
    state.visiting = once
    return
  }
  // A network request can omit a fragment that the document needs.
  const original = start && withoutFragment(start) === withoutFragment(url) ? start : url
  state.trying = { original, upgraded: destination }
  return destination
}

// Only a browser history action from the next warning may go back to
// the exact HTTP document the user just chose to visit. A link, reload,
// address entry or a new target on the same origin gets no exception.
export function returningFromWarning(guest: WebContents, index: number) {
  const state = states.get(guest)
  const prior = state?.previous
  const warning = state?.warning
  if (!state || !prior || !warning || prior.index !== index || index !== warning.index - 1) return
  const history = guest.navigationHistory
  if (
    history.getActiveIndex() !== warning.index ||
    history.getEntryAtIndex(index)?.url !== prior.original
  )
    return
  state.once = { original: prior.original, started: false, expires: performance.now() + 10000 }
}

export function httpWarning(guest: WebContents, url: string, code: number, proceed: boolean) {
  const state = states.get(guest)
  const failed = state?.warning
  if (
    !state ||
    !failed ||
    failed.code !== code ||
    guest.isDestroyed() ||
    guest.navigationHistory.getActiveIndex() !== failed.index ||
    withoutFragment(guest.getURL()) !== withoutFragment(failed.upgraded) ||
    withoutFragment(url) !== withoutFragment(failed.upgraded)
  )
    return
  const host = new URL(failed.original).host
  if (proceed) {
    // One explicit visit to the original GET, never a site allowlist.
    // Redirects are evaluated afresh. HSTS still applies normally.
    delete state.warning
    const once = {
      original: failed.original,
      replace: failed,
      started: false,
      expires: performance.now() + 10000,
    }
    state.once = once
    void guest.loadURL(failed.original).catch(() => {
      if (state.once === once) delete state.once
    })
  }
  return host
}
