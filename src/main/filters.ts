import { applyRequestRules, watchResponses } from './netRules/controller'
import { appendPolicies, type FramePolicy } from './netRules/policy'
import { promptPolicy } from './sitePrompt'
import { frameReferrerPolicy } from './siteRequests'
import { upgradeRequest } from './secureConnection'
import { mainRequest } from './resubmission'
import { matchVisitRequest } from './visitReferrer'
import { FiltersEngine, Request } from '@ghostery/adblocker'
import type { FeaturesUpdate } from '@ghostery/adblocker-content'
import { app, net, type Session, type WebContents } from 'electron'
import { readFileSync, lstatSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { compileOffThread, downloadRules } from './filterDownload'
import { readReport } from './arcSwitch/receipts'
import type { WindowContext } from './windows'
import { sitePermission } from '../shared/permissions'
import { extensionBlock } from './extensionLimits'
import { applies } from '../shared/contentBlocking'
import { bannerScrollStyles } from './bannerScroll'
import { availableSources, filterSources } from '../shared/filterSources'
import type { Preferences } from '../shared/types'
import type { Requests } from '../shared/bridge'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { pdfAttachment } from '../shared/pdf'
import { webURL } from '../shared/urls'
import type { WorkspaceStore } from './storage'
import { blocksDownloadRedirect } from './extensionDownloadRequest'

const indexes = new Map<string, FiltersEngine | null>()
const directory = () => join(app.getPath('userData'), 'Content Filters')
const path = (name: string) => join(directory(), name + '.bin')
const maxIndex = 64 * 1024 * 1024
function index(name: string) {
  if (indexes.has(name)) return indexes.get(name)
  let engine: FiltersEngine | null = null
  try {
    const file = availableSources.has(name) ? path(name) : join(__dirname, 'filters', name + '.bin')
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.size > maxIndex) throw Error('Invalid filter index')
    engine = FiltersEngine.deserialize(new Uint8Array(readFileSync(file)))
  } catch {
    // A new copy of an optional list can be installed through Settings.
    // One bad or missing file must not disable the other subscriptions.
    console.warn('Unable to open the content filter', name)
  }
  indexes.set(name, engine)
  return engine
}

let updating = false
async function install(id: string) {
  const load =
    process.env.NODE_USE_ENV_PROXY === '1' && process.env.HTTPS_PROXY
      ? globalThis.fetch
      : net.fetch.bind(net)
  const bytes = await compileOffThread(await downloadRules(id, load))
  if (bytes.length > maxIndex) throw Error('List index is too large')
  const engine = FiltersEngine.deserialize(bytes)
  await mkdir(directory(), { recursive: true })
  const temporary = path(id) + '.' + randomUUID() + '.writing'
  try {
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600, flush: true })
    await rename(temporary, path(id))
    indexes.set(id, engine)
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
}

// A regular window can only check the lists on a saved receipt and
// install a missing entry from the fixed catalog. Only Settings can
// replace an existing download or remove a list.
export async function switchFilters(ctx: WindowContext, input: Requests['switchFilters'][0]) {
  const { ticket, install: id } = input
  if (
    ctx.options.mode !== 'browser' ||
    ctx.store !== ctx.shared ||
    ctx.window.isDestroyed() ||
    typeof ticket !== 'string' ||
    !ticket
  )
    throw Error('Open the switch report in a regular window.')
  const saved = readReport(ctx.library, ctx.store.data, ticket)?.blockLists
  if (
    !saved ||
    !Array.isArray(saved.ids) ||
    saved.ids.length > filterSources.length ||
    saved.ids.some((name) => !filterSources.some((s) => s.id === name))
  )
    throw Error('Reopen the switch report to check the list choices.')
  if (updating) throw Error('Another list is being updated.')
  const needed = () =>
    saved.ids.filter((name) => {
      if (
        availableSources.has(name) &&
        !indexes.has(name) &&
        !lstatSync(path(name), { throwIfNoEntry: false })
      )
        return true
      if (index(name)) return false
      if (availableSources.has(name)) return true
      throw Error('A built-in filter is unavailable.')
    })
  if (id !== undefined) {
    if (!availableSources.has(id) || !saved.ids.includes(id)) throw Error('Unknown filter source.')
    if (needed().includes(id)) {
      updating = true
      try {
        await install(id)
      } finally {
        updating = false
      }
    }
  }
  return needed()
}

export async function filterStorage(ctx: WindowContext, input: Requests['filterStorage'][0]) {
  if (ctx.options.mode !== 'settings') throw Error('Open Settings to manage content filters.')
  if (input.op !== 'list') {
    const { id, op } = input
    if (!availableSources.has(id)) throw Error('Unknown list')
    if (updating) throw Error('Another list is being updated')
    updating = true
    try {
      if (op === 'install') await install(id)
      else if (op === 'remove') {
        if (ctx.store.data.settings.filterLists?.[id])
          throw Error('Turn off this list before removing it.')
        await unlink(path(id)).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
        })
        indexes.delete(id)
      }
    } finally {
      updating = false
    }
  }
  const dates: Record<string, number> = {}
  await Promise.all(
    Array.from(availableSources.keys(), async (id) => {
      if (indexes.get(id) === null) return
      const stat = await lstat(path(id)).catch(() => undefined)
      if (stat?.isFile() && stat.size && stat.size <= maxIndex) dates[id] = stat.mtimeMs
    }),
  )
  return dates
}

// Requests share the same preferences object until an edit is committed.
// Keep exceptions per Profile and cache only the selected list identifiers.
const enabled = new WeakMap<Preferences, { all: string[]; cookies: string[] }>()
function active(store: WorkspaceStore, profileId: string, origin?: string) {
  const { profiles, settings } = store.data
  let names = enabled.get(settings)
  if (!names) {
    const selected = filterSources.filter((s) => applies(settings, s, true))
    names = {
      all: selected.map((s) => s.id),
      cookies: selected.filter((s) => s.category === 'cookies').map((s) => s.id),
    }
    enabled.set(settings, names)
  }
  const profile = profiles.find((p) => p.id === profileId)
  const exception =
    profile?.useExtensionBlocker || (origin && profile?.sites[origin]?.blockAds === false)
  const lists: FiltersEngine[] = []
  for (const name of exception ? names.cookies : names.all) {
    const engine = index(name)
    if (engine) lists.push(engine)
  }
  return lists
}

export function installBlocker(
  ses: Session,
  store: WorkspaceStore,
  profileId: string,
  favicon?: (request: Electron.OnBeforeRequestListenerDetails) => string | undefined,
) {
  // Add a separate, restrictive policy to page responses. Keep the
  // server's own directives and policy reports intact. An image or
  // script preference takes effect at the next document navigation.
  const framePolicy = (
    request: Electron.OnHeadersReceivedListenerDetails,
    callback: (value: Electron.HeadersReceivedResponse) => void,
    policies?: FramePolicy[],
  ) => {
    if (request.resourceType !== 'mainFrame' && request.resourceType !== 'subFrame') return callback({})
    const headersIn = frameReferrerPolicy(
      ses,
      policies?.length && request.responseHeaders
        ? appendPolicies(request.responseHeaders, policies)
        : request.responseHeaders,
    )
    const respond = (headers = headersIn) =>
      callback(headers === request.responseHeaders ? {} : { responseHeaders: headers })
    if (request.resourceType === 'mainFrame' && request.webContents)
      promptPolicy(request.webContents, request.url, headersIn)
    const profile = store.data.profiles.find((p) => p.id === profileId)
    if (!profile || !headersIn) return respond()
    const guest = request.webContents
    const top =
      request.resourceType === 'subFrame' && guest && !guest.isDestroyed()
        ? webURL(guest.getURL())?.origin
        : undefined
    const origin = top ?? webURL(request.url)?.origin
    if (!origin) return respond()
    const blocked = (key: string) =>
      extensionBlock(ses, origin, key) || sitePermission(profile, origin, key) === 'deny'
    const policy = []
    if (blocked('javascript')) policy.push("script-src 'none'", "worker-src 'none'")
    if (blocked('images')) policy.push("img-src 'none'")
    // Never turn a hidden frame, resource fetch or preview into a download.
    const attachment =
      profile.downloadPDFs === true && request.resourceType === 'mainFrame' && request.method !== 'HEAD'
        ? pdfAttachment(headersIn, request.statusCode)
        : undefined
    if (!policy.length) return respond(attachment)
    const headers = attachment ?? headersIn
    const name =
      Object.keys(headers).find((k) => k.toLowerCase() === 'content-security-policy') ??
      'Content-Security-Policy'
    callback({
      responseHeaders: { ...headers, [name]: [...(headers[name] ?? []), policy.join('; ')] },
    })
  }
  watchResponses(ses, (watch) => {
    const urls = ['http://*/*', 'https://*/*']
    ses.webRequest.onHeadersReceived(
      watch ? { urls } : { urls, types: ['mainFrame', 'subFrame'] },
      (request, callback) => {
        if (
          applyRequestRules(ses, request, ({ cancel, policies }) =>
            cancel ? callback({ cancel: true }) : framePolicy(request, callback, policies),
          )
        )
          return
        framePolicy(request, callback)
      },
    )
  })
  ses.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*', 'chrome-extension://*/_favicon*'] },
    (request, callback) => {
      if (request.url.startsWith('chrome-extension:')) {
        if (!/^chrome-extension:\/\/[^/]+\/_favicon\/?(?:[?#]|$)/.test(request.url)) return callback({})
        const redirectURL = favicon?.(request)
        return callback(redirectURL ? { redirectURL } : { cancel: true })
      }
      if (blocksDownloadRedirect(request.webContents, request.url)) return callback({ cancel: true })
      if (request.resourceType === 'mainFrame') {
        if (request.webContents && !request.webContents.isDestroyed()) {
          mainRequest(request.webContents, request.method)
          matchVisitRequest(request.webContents, profileId, request.url, request.referrer, request.id)
        }
        const mode = store.data.profiles.find((p) => p.id === profileId)?.httpsFirst
        const redirectURL = upgradeRequest(request.webContents, mode, request.url, request.method)
        if (redirectURL) return callback({ redirectURL })
        if (!applyRequestRules(ses, request, callback)) callback({})
        return
      }
      let cancel = false
      try {
        const contents = request.webContents
        const site = (contents && !contents.isDestroyed() && contents.getURL()) || request.referrer
        const lists = active(store, profileId, webURL(site)?.origin)
        if (lists.length) {
          const check = Request.fromRawDetails({
            url: request.url,
            sourceUrl: webURL(request.referrer)?.href ?? site,
            type: request.resourceType,
          })
          cancel = lists.some((engine) => engine.match(check).match)
        }
      } catch (error) {
        // A bad index must not strand Chromium's network callback.
        console.warn('Could not apply request filters', error)
      }
      if (cancel || !applyRequestRules(ses, request, callback)) callback({ cancel })
    },
  )
}

// Only return local CSS to the isolated preload of the original document.
// Never execute scriptlets, redirects or HTML rewrites from subscriptions.
export function applyPageFilters(guest: WebContents, store: WorkspaceStore, profileId: string) {
  guest.ipc.handle('arc:page-filters', (event, features?: FeaturesUpdate) => {
    if (guest.isDestroyed() || !event.senderFrame || event.senderFrame !== guest.mainFrame) return null
    const page = webURL(event.senderFrame.url)
    if (!page || isIP(page.hostname.replace(/^\[|\]$/g, ''))) return null
    const lists = active(store, profileId, page.origin)
    if (!lists.length) return null
    const url = page.href
    const { hostname, domain } = Request.fromRawDetails({ url, type: 'mainFrame' })
    const css = lists.map((engine) => {
      const { styles } = engine.getCosmeticsFilters({
        url,
        hostname,
        domain,
        classes: features?.classes,
        ids: features?.ids,
        hrefs: features?.hrefs,
        getBaseRules: !features,
        getRulesFromHostname: !features,
        getRulesFromDOM: !!features,
        getExtendedRules: false,
        getInjectionRules: false,
      })
      return engine === indexes.get('fanboy') || engine === indexes.get('adguard')
        ? bannerScrollStyles(styles)
        : styles
    })
    return css.filter(Boolean).join('\n')
  })
}
