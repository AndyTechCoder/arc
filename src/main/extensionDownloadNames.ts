import type { Extension, Session } from 'electron'
import { randomUUID } from 'node:crypto'
import type { Download } from '../shared/types'
import { webURL } from '../shared/webURL'
import { describeTransfer, filenameSuggestion, transferDelta } from './extensionDownloadItems'
import { extensionLabel } from './extensionAccess'
import { addExtensionMethod, extensionHost } from './extensionHost'
import { whenExtensionLoads } from './extensionEvents'
import type { LibraryDB } from './storage'

type Choice = NonNullable<ReturnType<typeof filenameSuggestion>> & {
  manager: string
  current: () => boolean
}
export type Naming = {
  choice: Promise<Choice | undefined>
  cancel: () => void
  published: () => void
}
type Begin = (row: Download, cancel: () => void) => Naming | undefined
type Prepare = (library: LibraryDB, profile: string) => Begin | undefined

const providers = new WeakMap<Session, Prepare>()
const event = 'downloads.onDeterminingFilename'

// Only the current Profile's ordinary web downloads can reach this hook.
// In particular an extension must never rename another manager's approved
// destination or override a name already chosen by the user.
export function filenameListener(ses: Session, library: LibraryDB, profile: string, url: string) {
  const prepare = providers.get(ses)
  return prepare && webURL(url) ? prepare(library, profile) : undefined
}

export function bindDownloadNames(
  ses: Session,
  library: LibraryDB,
  profile: string,
  allowed: () => Extension[],
  access: (ext: Extension) => { current: () => boolean },
) {
  const router = extensionHost(ses)!.ctx!.router
  // A listener can disappear between checking its permission and dispatch.
  // Never let a closed options window cancel or strand the user's download.
  function notify(id: string, name: string, ...args: unknown[]) {
    try {
      router.sendEvent(id, name, ...args)
      return true
    } catch {
      return false
    }
  }
  // Previews live only until the first regular download notification.
  // Keep the ID searchable without persisting an unapproved destination.
  const pending = new Map<
    number,
    {
      item: chrome.downloads.DownloadItem
      recipients: Map<string, () => boolean>
      cancel: () => void
    }
  >()
  const requests = new Map<string, Map<string, (result?: unknown) => void>>()
  const order = new Map<string, number>()
  let sequence = 0
  for (const ext of ses.extensions.getAllExtensions()) order.set(ext.id, ++sequence)
  whenExtensionLoads(ses, (ext) => order.set(ext.id, ++sequence))
  const subscribed = (id: string) =>
    router.listeners.get(event)?.some((entry) => entry.extensionId === id)
  addExtensionMethod(ses, 'downloads.suggestFilename', (ext, key, value) => {
    if (typeof key === 'string') requests.get(key)?.get(ext.id)?.(value)
  })

  providers.set(ses, (db, id) => {
    if (db !== library || id !== profile || !router.listeners.get(event)?.length) return
    const managers = allowed()
      .filter((ext) => subscribed(ext.id))
      .map((ext) => ({
        ext,
        current: access(ext).current,
        order: order.get(ext.id) ?? 0,
      }))
    if (!managers.length) return
    return (row, stop) => {
      // Consent to multiple downloads can take time. Recheck the grant
      // and the listener before sending the source URL or original name.
      const interested = managers.filter(({ ext, current }) => current() && subscribed(ext.id))
      if (!interested.length) return
      const id = library.downloadNumber(row.id)
      const original = row.name
      const proposal = {
        ...describeTransfer(
          { ...row, path: original, state: 'progressing', finished: undefined, bytes: 0 },
          id,
        ),
        exists: true,
      }
      const item = { ...proposal, filename: '' }
      const recipients = new Map(allowed().map((ext) => [ext.id, access(ext).current]))
      pending.set(id, { item, recipients, cancel: stop })
      const token = randomUUID()
      const replies = new Map<string, (result?: unknown) => void>()
      requests.set(token, replies)
      let ready: (choice?: Choice) => void
      const choice = new Promise<Choice | undefined>((resolve) => {
        ready = resolve
      })
      const candidates: (Choice & { order: number })[] = []
      const settle = () => {
        if (!requests.delete(token)) return
        clearTimeout(timer)
        // The latest manager wins regardless of callback arrival order.
        ready(candidates.filter((value) => value.current()).sort((a, b) => b.order - a.order)[0])
      }
      const timer = setTimeout(settle, 15_000)
      timer.unref()
      for (const { ext, current, order } of interested) {
        replies.set(ext.id, (value) => {
          if (!replies.delete(ext.id)) return
          const suggestion = current() && filenameSuggestion(original, value)
          if (suggestion)
            candidates.push({
              ...suggestion,
              current,
              order,
              manager: extensionLabel(ext.name) || 'Extension',
            })
          if (!replies.size) settle()
        })
      }
      for (const [target, current] of recipients)
        if (current()) notify(target, 'downloads.onCreated', item)
      for (const { ext } of interested)
        if (!notify(ext.id, event, token, proposal)) replies.get(ext.id)?.()
      return {
        choice,
        published: () => {
          pending.delete(id)
        },
        cancel() {
          settle()
          if (!pending.delete(id)) return
          const delta = transferDelta(item, {
            ...item,
            state: 'interrupted',
            error: row.state === 'interrupted' ? 'NETWORK_FAILED' : 'USER_CANCELED',
            exists: false,
            endTime: new Date().toISOString(),
          })
          for (const [target, current] of recipients)
            if (current()) notify(target, 'downloads.onChanged', delta)
          library.forgetDownload(row.id)
        },
      }
    }
  })
  return {
    pending,
    revoke(id: string) {
      for (const replies of requests.values()) replies.get(id)?.()
    },
  }
}
