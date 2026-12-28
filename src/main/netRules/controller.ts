import { whenExtensionLoads, whenExtensionUnloads } from '../extensionEvents'
import type {
  Extension,
  Session,
  OnBeforeRequestListenerDetails,
  OnHeadersReceivedListenerDetails,
} from 'electron'
import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import { addExtensionMethod } from '../extensionHost'
import { launches } from '../guestInfo'
import type { WindowContext } from '../windows'
import type { Resource } from './lists'
import type { FramePolicy } from './policy'
import type { RequestFacts } from './match'
import type { Work, Reply, Instruction } from './messages'
import { RuleBadges, type BadgeSource } from './badges'
import { changeLists, declarations, skipRules, type Selection } from './config'

type NetworkResult = Electron.CallbackResponse & { policies?: FramePolicy[] }
type NetworkDetails = OnBeforeRequestListenerDetails | OnHeadersReceivedListenerDetails
const active = new WeakMap<Session, Controller>()
const observers = new WeakMap<Session, (watch: boolean) => void>()
export function watchResponses(ses: Session, watch: (active: boolean) => void) {
  observers.set(ses, watch)
  watch(!!active.get(ses)?.headers.size)
}
const resources: Record<string, string> = {
  mainFrame: 'main_frame',
  subFrame: 'sub_frame',
  xhr: 'xmlhttprequest',
  cspReport: 'csp_report',
  webSocket: 'websocket',
}
type Source = BadgeSource & {
  key: number
  version: string
  path: string
  sets: Resource[]
  size: number
  busy: number
  initial?: Promise<boolean>
  headers?: [string, boolean][]
  editsFrames?: boolean
}
const website = (url: string) => {
  const site = URL.parse(url)
  return (
    site &&
    /^(?:https?|wss?):$/.test(site.protocol) &&
    site.hostname !== 'chromewebstore.google.com' &&
    site.hostname !== 'chrome.google.com'
  )
}

// Electron's own webRequest listener takes precedence over Chromium's
// extension proxy. Keep the built-in checks in place. The local matcher
// can restrict a page further but cannot relax a browser or site policy.
class Controller {
  readonly badges: RuleBadges
  readonly headers = new Map<string, boolean>()
  private updateHeaders() {
    const watched = this.headers.size > 0
    this.headers.clear()
    for (const source of this.sources.values())
      for (const [name, value] of source.headers ?? [])
        this.headers.set(name, value || !!this.headers.get(name))
    if (watched !== !!this.headers.size) observers.get(this.ses)?.(!!this.headers.size)
  }
  private worker?: Worker
  private sources = new Map<string, Source>()
  private sequence = 0
  private pending = new Map<number, (value?: Reply) => void>()
  constructor(
    private ses: Session,
    private ctx: WindowContext,
    private profile: string,
  ) {
    this.badges = new RuleBadges(ses, profile, this.sources)
    whenExtensionLoads(ses, (ext) => this.load(ext))
    whenExtensionUnloads(ses, (ext) => this.drop(ext.id))
    addExtensionMethod(ses, 'arc.requestRules', (ext, op, input) => this.update(ext, op, input))
  }
  private start() {
    const worker = (this.worker = new Worker(join(__dirname, 'network-rules.cjs'), {
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    }))
    worker.on('message', (r: Reply) => this.pending.get(r.sequence)?.(r))
    const ended = () => {
      if (worker === this.worker) this.stop()
    }
    worker.on('error', ended)
    worker.on('exit', ended)
    worker.unref()
    return worker
  }
  private stop() {
    const worker = this.worker
    this.worker = undefined
    for (const resolve of this.pending.values()) resolve()
    for (const source of this.sources.values()) {
      source.size = 0
      source.headers = undefined
      source.editsFrames = false
    }
    this.updateHeaders()
    if (worker) void worker.terminate()
  }
  private ask(task: Work) {
    return new Promise<Reply | undefined>((resolve) => {
      const sequence = ++this.sequence
      const worker = this.worker
      if (!worker || this.pending.size >= 4096) return resolve(undefined)
      const done = (result?: Reply) => {
        this.pending.delete(sequence)
        clearTimeout(timeout)
        resolve(result)
      }
      const timeout = setTimeout(() => done(), 'instruction' in task ? 15000 : 1500).unref()
      this.pending.set(sequence, done)
      try {
        worker.postMessage({ sequence, task })
      } catch {
        done()
      }
    })
  }
  private pref(id: string) {
    return 'extension-rules-' + this.profile + '-' + id
  }
  private async send(source: Source, instruction: Instruction) {
    source.busy++
    const result = await this.ask({ key: source.key, instruction })
    source.busy--
    if (result?.size !== undefined) {
      source.size = result.size
      source.headers = result.headers
      source.editsFrames = result.editsFrames
      this.updateHeaders()
    }
    return result?.size !== undefined
  }
  private load(ext: Extension) {
    const storage = this.ses.getStoragePath()
    if (!storage || !/^[a-p]{32}$/.test(ext.id)) return
    const { version, path, id } = ext
    const saved = this.ctx.library.get<Selection | null>(this.pref(id), null)
    const lists = declarations(
      ext.manifest,
      saved?.version === version && saved.path === path ? saved : undefined,
    )
    if (!lists) return
    if (this.sources.has(id)) this.drop(id)
    const source: Source = {
      key: ++this.sequence,
      version,
      path,
      sets: lists.sets,
      size: 0,
      busy: 0,
      displayCount: saved?.displayCount === true,
    }
    this.sources.set(id, source)
    try {
      if (!this.worker) this.start()
      source.initial = this.send(source, {
        op: 'load',
        info: { ...lists, storage, id, dynamicId: ext.dynamicId, root: path },
      })
    } catch {
      this.sources.delete(id)
    }
  }
  async ready() {
    await Promise.all([...this.sources.values()].map((s) => s.initial))
  }
  private drop(id: string) {
    const source = this.sources.get(id)
    if (!source) return
    this.sources.delete(id)
    this.updateHeaders()
    if (!this.sources.size) this.stop()
    else void this.send(source, { op: 'drop' })
  }
  forget(id: string) {
    this.drop(id)
    this.ctx.library.put(this.pref(id), null)
  }
  private async update(ext: Extension, op: unknown, input: unknown) {
    const source = this.sources.get(ext.id)
    if (
      !source ||
      source.version !== ext.version ||
      source.path !== ext.path ||
      !this.ses.extensions.getExtension(ext.id) ||
      !this.ctx.shared.data.profiles.some((p) => p.id === this.profile)
    )
      throw Error('This extension cannot change network rules.')
    const { path, version, sets } = source
    const save = () => {
      const lists = sets.map(({ id, enabled, disabled }) => ({ id, enabled, disabled }))
      this.ctx.library.put(this.pref(ext.id), {
        path,
        version,
        lists,
        displayCount: source.displayCount,
      })
    }
    if (op === 'badge') {
      if (this.badges.update(ext, source, input)) save()
      return
    }
    if (op === 'enabled') return sets.filter((s) => s.enabled).map((s) => s.id)
    let instruction: Instruction
    if (op === 'select' || op === 'skip') {
      if (op === 'select') changeLists(sets, input)
      else skipRules(sets, input)
      save()
      instruction = { op: 'static', sets }
    } else if (op === 'dynamic') instruction = { op }
    else if (op === 'session' && Array.isArray(input) && input.length <= 5000)
      instruction = { op, rules: input }
    else throw Error('Invalid network rule change.')
    if (!(await this.send(source, instruction))) throw Error('Network rules are unavailable.')
    return undefined
  }
  private enabled(key: number) {
    for (const source of this.sources.values()) if (source.key === key) return source
    return undefined
  }

  apply(details: NetworkDetails, done: (result: NetworkResult) => void) {
    const guest = details.webContents
    if (
      !this.worker ||
      !guest ||
      guest.isDestroyed() ||
      !launches.has(guest) ||
      ![...this.sources.values()].some((s) => s.size || s.busy) ||
      !website(details.url)
    )
      return false
    const type = resources[details.resourceType] ?? details.resourceType
    const top = type === 'main_frame' ? details.url : guest.getURL()
    if (!website(top)) return false
    const tab = guest.id
    const request: RequestFacts = {
      url: details.url,
      method: details.method,
      type,
      tab,
      top,
      initiator: details.initiatorOrigin ?? details.referrer,
    }
    if ('statusCode' in details) {
      const frame = type === 'main_frame' || type === 'sub_frame'
      if (
        !details.responseHeaders ||
        (!this.headers.size && !(frame && [...this.sources.values()].some((s) => s.editsFrames)))
      )
        return false
      const headers: Record<string, string[]> = {}
      for (const [key, values] of Object.entries(details.responseHeaders)) {
        const name = key.toLowerCase()
        const need = this.headers.get(name)
        if (need !== undefined) headers[name] = need ? values : []
      }
      request.headers = headers
    }
    const frames: RequestFacts[] = []
    if (type !== 'main_frame') {
      frames.push({ url: top, type: 'main_frame', method: 'GET', tab })
      try {
        let frame = details.frame
        if (type === 'sub_frame') frame = frame?.parent
        while (frame?.parent && frames.length < 16) {
          frames.push({
            url: frame.url,
            top,
            initiator: frame.parent.origin,
            type: 'sub_frame',
            method: 'GET',
            tab,
          })
          frame = frame.parent
        }
      } catch {
        /* a navigating frame may already have gone away */
      }
    }
    const credit = this.badges.request(guest, type === 'main_frame')
    void this.ask({ request, frames }).then((reply) => {
      // A late decision from a disabled or reloaded package expires with it.
      // Credit the winning action only, never a suppressed or allowed rule.
      if (reply?.blocked)
        for (let i = reply.blocked.length - 1; i >= 0; i--) {
          const source = this.enabled(reply.blocked[i])
          if (!source) continue
          credit(source)
          return done({ cancel: true })
        }
      if (reply?.additions && 'statusCode' in details) {
        const policies = reply.additions.flatMap((entry) => {
          const source = this.enabled(entry.key)
          if (!source) return []
          credit(source, entry.count)
          return entry.policies
        })
        return done({ policies })
      }
      // A block in any package takes priority over an upgrade or redirect.
      // Otherwise prefer the most recently loaded matching package.
      if (reply?.redirects)
        for (let i = reply.redirects.length - 1; i >= 0; i--) {
          const redirect = reply.redirects[i]
          const source = this.enabled(redirect.key)
          if (!source) continue
          credit(source)
          return done({ redirectURL: redirect.url })
        }
      done({})
    })
    return true
  }
}

export function bindRequestRules(ses: Session, ctx: WindowContext, profile: string) {
  active.set(ses, new Controller(ses, ctx, profile))
}
export function actionCountText(ses: Session, ext: Extension, tabId?: number) {
  return active.get(ses)?.badges.read(ext, tabId)
}
export function initialRequestRules(ses: Session) {
  return active.get(ses)?.ready()
}

export function forgetRequestRules(ses: Session, id: string) {
  active.get(ses)?.forget(id)
}
export function applyRequestRules(
  ses: Session,
  details: NetworkDetails,
  done: (result: NetworkResult) => void,
) {
  return active.get(ses)?.apply(details, done)
}
