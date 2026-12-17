import { constants, type Stats } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { dict } from '../../shared/arcFormat'
import { merge, readReplica, validDevice, type Replica } from './records'
import { maxFileBytes, newDevice, seal, unseal } from './seal'

const name = 'Arc Rebuilt Sync'
const header = 'Sidebar.arc'
const pattern = /^device-([a-f0-9]{32})\.arc$/
export type Destination = { folder: string; existing: boolean }
export type Folder = { folder: string; group: string }
const unavailable = () =>
  Error('The sync folder is unavailable. Wait for your files to finish syncing and try again.')
function entry(writer: string) {
  if (!validDevice(writer)) throw Error('Unknown sync device.')
  return 'device-' + writer + '.arc'
}
export async function checkDirectory(folder: string) {
  const meta = await lstat(folder)
  if (!meta.isDirectory() || (await realpath(folder)) !== folder) throw unavailable()
  return meta
}
// Only the folder chooser can supply a parent. Existing folders must have
// our marker. Never turn a missing cloud placeholder into a new sidebar.
export async function inspectFolder(parent: string): Promise<Destination> {
  const root = await realpath(parent)
  await checkDirectory(root)
  const folder = basename(root) === name ? root : join(root, name)
  try {
    await checkDirectory(folder)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT' && folder !== root)
      return { folder, existing: false }
    throw unavailable()
  }
  if (!(await lstat(join(folder, header))).isFile()) throw unavailable()
  return { folder, existing: true }
}
export async function regular(path: string, limit = maxFileBytes) {
  const source = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const meta = await source.stat()
    if (!meta.isFile() || !meta.size || meta.size > limit) throw unavailable()
    const bytes = Buffer.alloc(meta.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await source.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw unavailable()
      offset += bytesRead
    }
    if ((await source.stat()).size !== meta.size) throw unavailable()
    return bytes
  } finally {
    await source.close()
  }
}
async function write(folder: string, filename: string, bytes: Buffer, checked: Stats) {
  const scratch = join(folder, '.' + newDevice() + '.writing')
  const target = join(folder, filename)
  const file = await open(scratch, 'wx', 0o600)
  try {
    try {
      await file.writeFile(bytes)
      await file.sync()
    } finally {
      await file.close()
    }
    const current = await checkDirectory(folder)
    if (current.dev !== checked.dev || current.ino !== checked.ino) throw unavailable()
    await rename(scratch, target)
  } catch (error) {
    await unlink(scratch).catch(() => {})
    throw error
  }
}
export async function createFolder(
  folder: string,
  key: Buffer,
  writer: string,
  rows: Replica,
): Promise<Folder> {
  const group = newDevice()
  const filename = entry(writer)
  const bytes = seal(key, group + '/' + filename, rows)
  await mkdir(folder, { mode: 0o700 })
  const meta = await checkDirectory(folder)
  // The header is the commit marker. A partially uploaded directory must
  // never be interpreted as an empty remote sidebar.
  await write(folder, filename, bytes, meta)
  await write(folder, header, seal(key, header, { version: 1, group }), meta)
  return { folder, group }
}
export async function identify(folder: string, key: Buffer): Promise<Folder> {
  await checkDirectory(folder)
  const identity = dict(unseal(key, header, await regular(join(folder, header), 2048)))
  if (identity.version !== 1 || !validDevice(identity.group))
    throw Error('Unrecognized sidebar sync folder.')
  return { folder, group: identity.group }
}
async function verify(target: Folder, key: Buffer) {
  const found = await identify(target.folder, key)
  if (found.group !== target.group)
    throw Error('The folder belongs to a different sidebar. Reconnect to sync again.')
}
export async function writeReplica(target: Folder, key: Buffer, writer: string, rows: Replica) {
  await verify(target, key)
  const filename = entry(writer)
  const bytes = seal(key, target.group + '/' + filename, rows)
  const meta = await checkDirectory(target.folder)
  await write(target.folder, filename, bytes, meta)
}
export async function inspectFiles(folder: string) {
  await checkDirectory(folder)
  const entries = (await readdir(folder)).filter((e) => pattern.test(e)).sort()
  if (!entries.length) throw unavailable()
  if (entries.length > 64) throw Error('This folder contains too many sync files.')
  let size = 0
  const stamp = await Promise.all(
    [header, ...entries].map(async (name) => {
      const stat = await lstat(join(folder, name))
      if (!stat.isFile()) throw unavailable()
      size += stat.size
      return [name, stat.ino, stat.mtimeMs, stat.ctimeMs, stat.size]
    }),
  )
  if (size > 64 * 1024 * 1024) throw Error('The sync folder is too large to read safely.')
  return { entries, stamp: JSON.stringify(stamp) }
}
export async function readFolder(target: Folder, key: Buffer, writer: string) {
  await verify(target, key)
  const { entries, stamp } = await inspectFiles(target.folder)
  let own: Replica | undefined,
    others: Replica = {}
  for (const filename of entries) {
    const bytes = await regular(join(target.folder, filename))
    const document = readReplica(unseal(key, target.group + '/' + filename, bytes))
    if (filename === entry(writer)) own = document
    else others = merge(others, document)
  }
  return { own, others, stamp, devices: entries.length }
}
