import { dialog } from 'electron'
import { open, lstat, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { MAX_ARCHIVE, MAX_IMAGE, MAX_JSON, namedPictures, type EaselInput } from '../shared/easelArchive'
import type { WindowContext } from './windows'

async function readRegular(path: string, max: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > max)
      throw Error('Choose a smaller Easel archive or a single easel.json file.')
    const bytes = new Uint8Array(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw Error('The file changed during import.')
      offset += bytesRead
    }
    return bytes
  } finally {
    await file.close()
  }
}

export async function openEasels(ctx: WindowContext): Promise<EaselInput | null> {
  if (ctx.options.mode !== 'browser') return null
  const selection = await dialog.showOpenDialog(ctx.window, {
    title: 'Import Easels',
    buttonLabel: 'Import',
    filters: [{ name: 'Arc Easels', extensions: ['zip', 'json'] }],
    properties: ['openFile'],
  })
  const path = selection.filePaths[0]
  if (selection.canceled || !path) return null
  const zip = /\.zip$/i.test(path)
  if (!zip && !/\.json$/i.test(path)) throw Error('Choose an Arc Easels ZIP or easel.json.')
  const data = await readRegular(path, zip ? MAX_ARCHIVE : MAX_JSON)
  if (zip) return { name: basename(path), zip, data }
  const dir = dirname(path)
  const name = basename(path).toLowerCase() === 'easel.json' ? basename(dir) : basename(path)
  const result: EaselInput = { name, zip, data, images: [] }
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(data))
  } catch {
    throw Error('This file doesn’t contain a readable Easel.')
  }
  const pictures = namedPictures(raw)
  if (!pictures.size) return result
  const folder = join(dir, 'images')
  if (!(await lstat(folder).catch(() => undefined))?.isDirectory()) return result
  if ((await realpath(folder)) !== join(await realpath(dir), 'images')) return result
  let budget = MAX_ARCHIVE - data.byteLength
  for (const key of pictures) {
    const file = join(dir, key)
    const stat = await lstat(file).catch(() => undefined)
    if (!stat?.isFile() || stat.size > MAX_IMAGE || stat.nlink !== 1) continue
    if (stat.size > budget) throw Error('Too many pictures in this Easel.')
    const image = await readRegular(file, Math.min(MAX_IMAGE, budget)).catch(() => undefined)
    if (!image) continue
    budget -= image.byteLength
    result.images!.push([key, image])
  }
  return result
}
