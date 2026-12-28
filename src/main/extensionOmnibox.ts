import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import type { Extension, Session } from 'electron'
import { randomUUID } from 'node:crypto'
import { activeExtensionTab } from './extensionButtons'
import { grantActiveTab } from './extensionTabAccess'
import {
  descriptionRuns,
  extensionKeyword,
  keywordSuggestions,
  keywordText,
  type DescriptionRun,
  type KeywordInput,
  type KeywordSuggestion,
} from '../shared/extensionOmnibox'
import { addExtensionMethod, extensionHost, selectedExtensionProfile } from './extensionHost'
import type { LibraryDB } from './storage'
import { send, type WindowContext } from './windows'

type Start = Extract<KeywordInput, { op: 'start' }>
type Saved = Pick<Start, 'path' | 'version' | 'keyword'> & { runs: DescriptionRun[] }
type Flow = {
  ctx: WindowContext
  start: Start
  text: string
  revision: number
  pending?: string
  rows: KeywordSuggestion[]
  accept: (event: Exclude<KeywordInput, Start>) => boolean
  stop: (notify?: boolean) => void
}

const sessions = new WeakMap<
  Session,
  { open: (ctx: WindowContext, input: Start) => boolean; forget: (id: string) => void }
>()
const windows = new WeakMap<WindowContext, Flow>()

export function keywordInput(
  ctx: WindowContext,
  input: KeywordInput,
  profileSession: (ctx: WindowContext, profileId: string) => Session,
) {
  if (typeof input?.key !== 'string' || input.key.length !== 36) return false
  const flow = windows.get(ctx)
  if (input.op !== 'start') return !!(flow && flow.start.key === input.key && flow.accept(input))
  if (!selectedExtensionProfile(ctx, input.profileId)) return false
  const session = sessions.get(profileSession(ctx, input.profileId))
  if (!session) return false
  flow?.stop()
  return session.open(ctx, input)
}

export function forgetKeyword(ses: Session, id: string) {
  sessions.get(ses)?.forget(id)
}

function matches(
  ext: Extension | null | undefined,
  address: Pick<Start, 'path' | 'version' | 'keyword'>,
) {
  return (
    !!ext &&
    !!address.keyword &&
    address.version === ext.version &&
    address.path === ext.path &&
    extensionKeyword(ext.manifest.omnibox?.keyword) === address.keyword
  )
}

export function bindExtensionOmnibox(ses: Session, library: LibraryDB, profileId: string) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const active = new Set<Flow>()
  const key = 'extension-omnibox-' + profileId
  const defaults = () => library.get<Record<string, Saved>>(key, {})
  const forget = (id: string) => {
    const rows = defaults()
    if (!Object.hasOwn(rows, id)) return
    delete rows[id]
    library.put(key, rows)
  }
  const live = (flow: Flow) =>
    selectedExtensionProfile(flow.ctx, profileId) &&
    matches(ses.extensions.getExtension(flow.start.id), flow.start)

  // A suggestion callback only has the opaque ticket for its individual
  // edit. The Profile, window, package identity and search stay here.
  addExtensionMethod(ses, 'omnibox.sendSuggestions', (ext, ticket, values) => {
    if (typeof ticket !== 'string') return
    const flow = [...active].find((f) => f.start.id === ext.id && f.pending === ticket)
    if (!flow || !live(flow) || !matches(ext, flow.start)) return
    flow.pending = undefined
    flow.rows = keywordSuggestions(values)
    send(flow.ctx, 'keywordUpdate', {
      key: flow.start.key,
      revision: flow.revision,
      op: 'suggest',
      suggestions: flow.rows,
    })
  })
  addExtensionMethod(ses, 'omnibox.setDefaultSuggestion', (ext, value) => {
    const keyword = extensionKeyword(ext.manifest.omnibox?.keyword)
    const description = (value as { description: unknown } | null)?.description
    const runs = descriptionRuns(description)
    if (!keyword || !matches(ses.extensions.getExtension(ext.id), { ...ext, keyword }) || !runs)
      throw Error('A declared keyword and a valid omnibox description are required.')
    const { path, version } = ext
    library.put(key, { ...defaults(), [ext.id]: { keyword, path, version, runs } })
    for (const flow of active)
      if (flow.start.id === ext.id && live(flow))
        send(flow.ctx, 'keywordUpdate', { key: flow.start.key, op: 'default', runs })
  })

  function open(ctx: WindowContext, start: Start) {
    const { id, key } = start
    if (!router || start.profileId !== profileId || !matches(ses.extensions.getExtension(id), start))
      return false
    // The host remembers worker listeners across sleeps. After a reload
    // a departing worker can subscribe before Chromium has a usable
    // registration for its replacement. Check both before handing off any
    // events. Never retry a send or replay an edit to a second worker.
    const subscribed = () =>
      ['onInputChanged', 'onInputEntered'].some((name) =>
        router.listeners
          .get('omnibox.' + name)
          ?.some((listener) => listener.type === 'service-worker' && listener.extensionId === id),
      )
    const worker = ses.extensions.getExtension(id)?.manifest.background?.service_worker
    let pending: { name: string; args: unknown[] }[] | undefined = worker ? [] : undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    const discard = () => {
      clearTimeout(retry)
      pending = undefined
    }
    const event = (name: string, ...args: unknown[]) => {
      if (!pending) return router.sendEvent(id, 'omnibox.' + name, ...args)
      if (name === 'onInputCancelled') return discard()
      if (pending.length >= 64 && name === 'onInputChanged') pending.splice(2, 1)
      pending.push({ name, args })
    }
    function wake() {
      if (!pending) return
      const end = Date.now() + 3200
      const scope = 'chrome-extension://' + id + '/'
      let ready: Electron.ServiceWorkerMain | undefined
      const check = async () => {
        if (!pending || view.isDestroyed() || !live(flow)) return discard()
        if (!ready || ready.isDestroyed())
          ready = await ses.serviceWorkers.startWorkerForScope(scope).catch(() => undefined)
        if (!pending || view.isDestroyed() || !live(flow)) return discard()
        if ((!ready || ready.isDestroyed() || !subscribed()) && Date.now() < end) {
          retry = setTimeout(check, 32)
          return
        }
        const buffered = pending
        discard()
        for (const entry of buffered) event(entry.name, ...entry.args)
      }
      void check()
    }
    const view = ctx.window.webContents
    const disconnected = () => stop()
    function stop(notify = true, submitted = false) {
      if (!active.delete(flow)) return
      windows.delete(ctx)
      view.off('destroyed', disconnected)
      view.off('render-process-gone', disconnected)
      view.off('did-start-navigation', disconnected)
      if (notify && matches(ses.extensions.getExtension(id), start)) event('onInputCancelled')
      if (!submitted) discard()
    }
    const flow: Flow = {
      ctx,
      start,
      stop,
      revision: 0,
      rows: [],
      text: '',
      accept(input) {
        if (input.op === 'cancel') {
          stop()
          return true
        }
        if (!live(flow)) {
          stop()
          return false
        }
        if (input.op === 'change') {
          if (!keywordText(input.text) || input.revision !== flow.revision + 1) return false
          flow.text = input.text
          flow.revision = input.revision
          flow.rows = []
          flow.pending = randomUUID()
          event('onInputChanged', input.text, flow.pending)
          return true
        }
        if (input.revision !== flow.revision) return false
        if (input.op === 'delete') {
          const found = flow.rows.find((row) => row.content === input.content && row.deletable)
          if (!found) return false
          flow.rows = flow.rows.filter((row) => row !== found)
          event('onDeleteSuggestion', found.content)
          return true
        }
        if (
          input.op !== 'enter' ||
          !['currentTab', 'newForegroundTab', 'newBackgroundTab'].includes(input.disposition)
        )
          return false
        // Only accept the user's actual field or one of the current
        // extension's live suggestions. Never route either as a URL.
        const content =
          input.content === undefined
            ? flow.text
            : flow.rows.find((row) => row.content === input.content)?.content
        if (!content?.trim()) return false
        const tab = activeExtensionTab(ses, flow.ctx)
        if (tab) grantActiveTab(flow.start.id, tab)
        stop(false, true)
        event('onInputEntered', content, input.disposition)
        return true
      },
    }
    active.add(flow)
    windows.set(ctx, flow)
    view.once('destroyed', disconnected)
    view.once('render-process-gone', disconnected)
    view.once('did-start-navigation', disconnected)
    const saved = defaults()[id]
    if (saved && matches(ses.extensions.getExtension(id), saved))
      send(ctx, 'keywordUpdate', { key, op: 'default', runs: saved.runs })
    event('onInputStarted')
    wake()
    return true
  }
  whenExtensionUnloads(ses, (ext) => {
    for (const flow of active) {
      if (flow.start.id !== ext.id) continue
      flow.stop(false)
      send(flow.ctx, 'keywordUpdate', { op: 'end', key: flow.start.key })
    }
  })
  whenExtensionLoads(ses, (ext) => {
    const saved = defaults()[ext.id]
    if (saved && !matches(ext, saved)) forget(ext.id)
  })
  sessions.set(ses, { open, forget })
}
