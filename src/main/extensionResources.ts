import { whenExtensionUnloads } from './extensionEvents'
import type { Session } from 'electron'
import { packageAddress, packageId } from '../shared/extensionOptions'
import { panelURL } from '../shared/extensionPanel'
import type { LibraryDB } from './storage'

// Only extension code running under this package's origin can request
// a document. Validate before URL normalization can hide dot segments.
export function packagePage(id: string, input: unknown) {
  if (typeof input !== 'string' || input.length > 4096) return
  const prefix = 'chrome-extension://' + id + '/'
  const path = input.startsWith(prefix) ? input.slice(prefix.length) : input
  const page = panelURL(id, path.startsWith('./') ? path.slice(2) : path)
  if (page && /\.html?$/i.test(page.pathname) && !page.pathname.startsWith('//')) return page
  return undefined
}

type Entry = { address: string; path: string }
const registries = new WeakMap<Session, ExtensionResources>()

export function resources(ses: Session) {
  return registries.get(ses)
}

export function bindResources(ses: Session, library: LibraryDB, profile: string) {
  const registry = new ExtensionResources(library, profile)
  registries.set(ses, registry)
  whenExtensionUnloads(ses, (ext) => registry.cancel(ext.id))
  return registry
}

// An incoming request may carry a fragment or private query, including
// two different routes for the same document. Give each its own handle.
// On restart the handle can restore only the original static document.
export class ExtensionResources {
  private pending = new Map<string, URL>()
  private key: string

  constructor(
    private library: Pick<LibraryDB, 'get' | 'put'>,
    profile: string,
  ) {
    this.key = 'extension-pages-' + profile
  }

  private read() {
    const saved = this.library.get<Entry[]>(this.key, [])
    return Array.isArray(saved) ? saved : []
  }

  request(id: string, input: unknown) {
    const page = packagePage(id, input)
    if (!page) throw Error('This address cannot be opened.')
    const address = packageAddress(id, crypto.randomUUID())
    this.pending.set(address, page)
    return address
  }

  requested(address: string) {
    return this.pending.has(address)
  }

  release(address: string) {
    this.pending.delete(address)
  }

  resolve(address: string) {
    const id = packageId(address)
    if (!id) return
    const requested = this.pending.get(address)
    if (requested) return requested
    const entry = this.read().find((item) => item?.address === address)
    const page = packagePage(id, entry?.path)
    return page && page.pathname === entry?.path ? page : undefined
  }

  opened(address: string) {
    const page = this.pending.get(address)
    if (!page) return
    this.pending.delete(address)
    const entries = this.read().slice(-511)
    entries.push({ address, path: page.pathname })
    this.library.put(this.key, entries)
  }

  cancel(id: string) {
    for (const address of this.pending.keys()) if (packageId(address) === id) this.release(address)
  }

  forget(id: string) {
    this.cancel(id)
    const saved = this.read()
    const keep = saved.filter((item) => packageId(item?.address) !== id)
    if (keep.length !== saved.length) this.library.put(this.key, keep)
  }
}
