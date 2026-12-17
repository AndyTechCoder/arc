import { app } from 'electron'
import { resolverChoice, resolverOptions, type ResolverChoice } from '../shared/dns'
import type { LibraryDB } from './storage'
import { send, windows, type WindowContext } from './windows'

// Chromium's resolver is process-wide. In particular, do not let a Sidebar
// import, a pinned URL, or a private session choose a DNS provider.
const key = 'secure-dns'
let active: ResolverChoice = { mode: 'automatic' }

export function startResolver(library: LibraryDB) {
  const saved = resolverChoice(library.get(key, active))
  if (!saved || saved.mode === 'automatic') return
  app.configureHostResolver(resolverOptions(saved))
  active = saved
}

export function secureDNS(ctx: WindowContext, value?: ResolverChoice) {
  if (ctx.options.mode !== 'browser') throw Error('Open Settings in a regular window.')
  if (value === undefined) return active
  const next = resolverChoice(value)
  if (!next) throw Error('Enter a valid HTTPS address for your DNS provider.')
  // Do not echo a custom template (which can contain a private path) in logs.
  try {
    app.configureHostResolver(resolverOptions(next))
  } catch {
    throw Error('Chromium could not use this DNS configuration.')
  }
  try {
    ctx.library.put(key, next)
  } catch {
    app.configureHostResolver(resolverOptions(active))
    throw Error('Could not save your DNS preference.')
  }
  active = next
  for (const win of windows.values())
    if (win.options.mode === 'browser') send(win, 'resolverChanged', next)
  return next
}
