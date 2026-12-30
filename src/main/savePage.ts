import { dialog, type WebContents } from 'electron'
import { createWriteStream } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { pageFilters, pageFormats } from '../shared/pageFormats'
import { localFile } from '../shared/localFile'
import { webURL } from '../shared/urls'
import { uid } from '../shared/workspace'
import { appKit } from './appKit'
import { downloadsDirectory } from './downloads'
import { saveDirectory } from './saveDirectory'
import { readDocument } from './fileReader'
import { viewedPDF } from './savePDF'
import { pageName, pageFormat, saveArchive, saveDocumentCopy } from './pageArchive'
import { broadcast, fromGuest, send, type WindowContext } from './windows'

const saving = new WeakSet<WindowContext>()

async function choose(ctx: WindowContext, defaultPath: string, key: string) {
  const win = ctx.window
  const saved = ctx.library.get<number>(key, 0)
  const index = Number.isInteger(saved) && pageFormats[saved] ? saved : 0
  if (appKit) {
    const selection = await appKit.savePagePanel(win.getNativeWindowHandle(), defaultPath, index)
    if (!selection || !pageFormats[selection.index]) return
    return { path: selection.path, format: pageFormat(selection.path, pageFormats[selection.index]) }
  }
  const preferred = pageFilters[index]
  const reply = await dialog.showSaveDialog(win, {
    defaultPath: defaultPath.replace(/\.html$/i, '.' + preferred.extensions[0]),
    filters: [preferred, ...pageFilters.filter((f) => f !== preferred)],
  })
  if (!reply.canceled && reply.filePath)
    return { path: reply.filePath, format: pageFormat(reply.filePath) }
  return
}

async function copyDocument(
  ctx: WindowContext,
  guest: WebContents,
  profileId: string,
  url: string,
  directory: string,
  current: () => boolean,
) {
  const address = localFile(url)
  if (!address) return
  const source = ctx.library.document(profileId, address.id)
  if (!source) return
  const pdf = address.title.toLowerCase().endsWith('.pdf')
    ? await viewedPDF(guest, url, current)
    : undefined
  const active = pdf?.current ?? current
  if (!active()) return
  const { canceled, filePath: path } = await dialog.showSaveDialog(ctx.window, {
    defaultPath: join(directory, address.title),
    filters: [{ name: 'Original Format', extensions: [extname(address.title).slice(1)] }],
  })
  if (canceled || !path || !active() || resolve(path) === resolve(source.path)) return

  // Preserve the original file grant even for filled PDFs. Only the viewer
  // can serialize form edits, but its cached copy grants no file access.
  const result = await saveDocumentCopy(
    path,
    address.title,
    async (output) => {
      const chosen = ctx.library.document(profileId, address.id)
      if (chosen?.identity !== source.identity) throw Error('Choose the original file again.')
      const response = await readDocument(
        new Request(address.url, { method: pdf ? 'HEAD' : 'GET' }),
        chosen,
      )
      if (!response.ok) throw Error('Choose the original file again.')
      if (pdf) return pdf.write(output)
      if (!response.body) throw Error('Choose the original file again.')
      await pipeline(
        Readable.fromWeb(response.body as ReadableStream<Uint8Array>),
        createWriteStream(output, { flags: 'wx', mode: 0o600 }),
      )
    },
    active,
    source.identity,
  )
  return { path, bytes: result.bytes, manifest: result.manifest, fileVersion: result.fileVersion }
}

async function archive(
  ctx: WindowContext,
  guest: WebContents,
  profileId: string,
  url: string,
  directory: string,
  current: () => boolean,
) {
  const remote = webURL(url)
  if (!remote) return copyDocument(ctx, guest, profileId, url, directory, current)
  const pdf = await viewedPDF(guest, url, current)
  if (!current()) return
  if (pdf) {
    const { canceled, filePath: path } = await dialog.showSaveDialog(ctx.window, {
      defaultPath: join(directory, pdf.name),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    })
    if (canceled || !path || !pdf.current()) return
    const result = await saveDocumentCopy(path, pdf.name, pdf.write, pdf.current)
    return { path, bytes: result.bytes, manifest: result.manifest, fileVersion: result.fileVersion }
  }
  const key = 'webpage-format-' + profileId
  const name = pageName(guest.getTitle(), remote.hostname)
  const choice = await choose(ctx, join(directory, name), key)
  if (!choice || !current()) return
  const { path, format } = choice
  if (!format) throw Error('Choose a webpage format and its matching extension.')
  const result = await saveArchive(path, format, (file, type) => guest.savePage(file, type), current)
  if (ctx.options.mode !== 'incognito' && !ctx.window.isDestroyed())
    ctx.library.put(key, pageFormats.indexOf(format))
  return { path, bytes: result.bytes, manifest: result.manifest, fileVersion: result.fileVersion }
}

// Keep the dialog bound to one live document even when the new page
// happens to have the very same URL as the one that opened the sheet.
export async function savePage(ctx: WindowContext, guest: WebContents, profileId: string) {
  if (saving.has(ctx) || guest.isDestroyed() || ctx.window.isDestroyed()) return
  const url = guest.getURL()
  const frame = guest.mainFrame
  let replaced = false
  const changed = () => {
    replaced = true
  }
  const current = () =>
    !replaced &&
    !ctx.window.isDestroyed() &&
    !guest.isDestroyed() &&
    !frame.isDestroyed() &&
    guest.mainFrame === frame &&
    guest.getURL() === url &&
    fromGuest(guest) === ctx &&
    ctx.store.data.profiles.some((p) => p.id === profileId)
  saving.add(ctx)
  guest.on('did-navigate', changed)
  guest.on('render-process-gone', changed)
  try {
    const folder = saveDirectory(ctx, profileId, downloadsDirectory(ctx, profileId))
    const saved = await archive(ctx, guest, profileId, url, folder.directory, current)
    if (!saved || ctx.window.isDestroyed()) return
    const { path, bytes } = saved
    folder.remember(dirname(path))
    const data = {
      id: uid(),
      profileId,
      name: basename(path),
      path,
      source: url,
      bytes,
      fileVersion: saved.fileVersion,
      size: bytes,
      state: 'completed' as const,
      started: Date.now(),
    }
    ctx.library.saveDownload(data, saved.manifest)
    broadcast(ctx.store, 'download', data)
    send(ctx, 'downloadStarted', { id: data.id, profileId })
  } finally {
    saving.delete(ctx)
    guest.off('did-navigate', changed)
    guest.off('render-process-gone', changed)
  }
}
