import { app, shell, dialog, session, type Session } from 'electron'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { filePartition, localFile } from '../shared/localFile'
import { fileExtensions, readDocument, selectFile, type ChosenFile } from './fileReader'
import { selectedPath } from './finderReference'
import { offlinePage } from './offlinePage'
import { isWebLocation, locationExtensions, readWebLocation } from './webLocation'
import type { WindowContext } from './windows'

function profile(ctx: WindowContext) {
  return (
    (ctx.options.mode === 'little' ? ctx.options.profileId : undefined) ??
    ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)?.profileId ??
    ctx.store.data.profiles[0]?.id
  )
}

function initialPath(text: string) {
  try {
    if (typeof text !== 'string' || text.length > 4096 || /[\u0000-\u001f\u007f]/.test(text)) return
    let path = text.trim()
    if (/^file:/i.test(path)) {
      const url = new URL(path)
      if (url.hostname || url.search || url.hash) return
      path = fileURLToPath(url)
    } else if (path.startsWith('~/')) path = join(app.getPath('home'), path.slice(2))
    // Do not contact network shares based on text pasted into the bar.
    if (isAbsolute(path) && !/^[\\/]{2}/.test(path) && !path.includes('\0')) return path
  } catch {
    return
  }
  return
}

// Only the native chooser, Finder and a real shell drop call this function.
// An address, a synced tab or a website request cannot create a file grant.
export async function grantFiles(
  ctx: WindowContext,
  paths: string[],
  all = false,
  owner = profile(ctx),
) {
  if (
    !owner ||
    ctx.options.mode === 'settings' ||
    !paths.length ||
    paths.length > 32 ||
    profile(ctx) !== owner
  )
    return []
  const results = await Promise.all(
    paths.map(async (input) => {
      const path = selectedPath(input)
      if (!path) return
      if (isWebLocation(path)) {
        const address = await readWebLocation(path)
        return address ? { address, file: undefined } : undefined
      }
      return selectFile(path).catch(() => undefined)
    }),
  )
  const valid = results.filter((item) => item !== undefined)
  // A sidebar drop is one edit. Check the entire selection before
  // remembering any documents, including in mixed link/file drops.
  if ((all && valid.length !== paths.length) || ctx.window.isDestroyed() || profile(ctx) !== owner)
    return []
  ctx.library.rememberDocuments(
    owner,
    valid.flatMap((item) => (item.file ? [item.file] : [])),
  )
  return valid.map((item) => item.address)
}
export async function grantFile(ctx: WindowContext, path: string, owner = profile(ctx)) {
  return (await grantFiles(ctx, [path], true, owner))[0]
}
export async function chooseDocument(ctx: WindowContext, hint: string) {
  if (ctx.options.mode === 'settings') return null
  const owner = profile(ctx)
  const result = await dialog.showOpenDialog(ctx.window, {
    title: 'Open File',
    filters: [{ name: 'Browser Documents', extensions: [...fileExtensions, ...locationExtensions] }],
    defaultPath: initialPath(hint),
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths.length || ctx.window.isDestroyed()) return null
  const file = await grantFile(ctx, result.filePaths[0], owner)
  if (!file) throw Error('Choose a supported document in the current Profile.')
  return file
}
export function documentLocation(ctx: WindowContext, url: string, profileId = profile(ctx)) {
  const item = localFile(url)
  if (!item) return null
  const file = ctx.library.document(profileId, item.id)
  if (!file) return null
  return pathToFileURL(file.path).href
}

export function revealDocument(ctx: WindowContext, url: string) {
  const address = documentLocation(ctx, url)
  if (address) shell.showItemInFolder(fileURLToPath(address))
}

const initialized = new WeakSet<Session>()
export function documentSession(ctx: WindowContext, profileId: string, url: string) {
  const key = filePartition(url, profileId, ctx.options.mode === 'incognito')
  const address = localFile(url)
  if (!key || !address || !ctx.store.data.profiles.some((p) => p.id === profileId))
    throw Error('Unknown document')
  const ses = session.fromPartition(key, { cache: false })
  if (initialized.has(ses)) return ses
  initialized.add(ses)
  const library = ctx.library
  ses.setSpellCheckerEnabled(false)
  ses.setPermissionCheckHandler(() => false)
  ses.setPermissionRequestHandler((_guest, _name, done) => done(false))
  ses.setDevicePermissionHandler(() => false)
  ses.setDisplayMediaRequestHandler((_req, done) => done({}))
  ses.on('will-download', (event) => event.preventDefault())
  const chosen = () => library.document(profileId, address.id)
  const saved = (file: ChosenFile) => library.savedResources(profileId, file)
  const file = chosen()
  const complete = file && /\.html?$/i.test(address.title) && !!saved(file)
  const archive =
    complete || /\.mht(?:ml)?$/i.test(address.title)
      ? offlinePage(ses, address.id, address.url, chosen, complete ? saved : undefined)
      : undefined
  ses.protocol.handle('arc-file', async (req) => {
    try {
      if (archive) return await archive.read(req)
      if (localFile(req.url)?.url !== address.url) return Response.error()
      const result = await readDocument(req, library.document(profileId, address.id))
      return result.status === 404 ? Response.error() : result
    } catch {
      return Response.error()
    }
  })
  // Each local page has its own ephemeral partition. No other selected
  // document, ambient network credentials, browser profile or site scripts.
  const pdf = address.title.toLowerCase().endsWith('.pdf')
  const viewer = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'
  ses.webRequest.onBeforeRequest((req, done) => {
    const allowed =
      localFile(req.url)?.url === address.url ||
      (req.resourceType !== 'mainFrame' && !!archive?.accepts(req.url)) ||
      /^(?:blob:|data:|about:blank)/.test(req.url) ||
      (pdf &&
        (req.url.startsWith(viewer) ||
          (req.url.startsWith('chrome://resources/') && req.frame?.url.startsWith(viewer))))
    done({ cancel: !allowed })
  })
  return ses
}
