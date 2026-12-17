import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPair,
  sign,
  type KeyObject,
} from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath, unlink } from 'node:fs/promises'
import { join, relative, dirname, basename, sep, isAbsolute } from 'node:path'
import { zipSync, type Zippable } from 'fflate'

// CRX3 signs the entire ZIP together with its ID. The key and the signature
// are separate length-delimited protobuf fields in an AsymmetricKeyProof.
// https://chromium.googlesource.com/chromium/src/+/main/components/crx_file/crx3.proto
function length(n: number) {
  const bytes = []
  while (n >= 128) {
    bytes.push((n & 127) | 128)
    n >>>= 7
  }
  return Buffer.from([...bytes, n])
}
function field(id: number, value: Uint8Array) {
  return Buffer.concat([length(id * 8 + 2), length(value.length), value])
}
function uint32(n: number) {
  const buf = Buffer.alloc(4)
  buf.writeUInt32LE(n)
  return buf
}

export function signedExtension(contents: Uint8Array, key: KeyObject) {
  if (
    key.asymmetricKeyType !== 'rsa' ||
    key.type !== 'private' ||
    (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
  )
    throw Error('Select an RSA signing key with at least 2048 bits.')
  const pub = createPublicKey(key).export({ type: 'spki', format: 'der' })
  const id = createHash('sha256').update(pub).digest().subarray(0, 16)
  const signed = field(1, id)
  const body = Buffer.concat([Buffer.from('CRX3 SignedData\0'), uint32(signed.length), signed, contents])
  const signature = sign('sha256', body, key)
  const proof = Buffer.concat([field(1, pub), field(2, signature)])
  const header = Buffer.concat([field(2, proof), field(10000, signed)])
  return Buffer.concat([Buffer.from('Cr24'), uint32(3), uint32(header.length), header, contents])
}

async function readFile(path: string, max: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > max) throw Error('File is too large or unavailable.')
    const bytes = Buffer.alloc(info.size)
    let read = 0
    while (read < bytes.length) {
      const { bytesRead } = await file.read(bytes, read, bytes.length - read, read)
      if (!bytesRead) throw Error('A file changed during packing.')
      read += bytesRead
    }
    return bytes
  } finally {
    await file.close()
  }
}

async function packFolder(root: string) {
  const manifest = await readFile(join(root, 'manifest.json'), 2 * 1024 ** 2)
  const data = JSON.parse(manifest.toString().replace(/^\uFEFF/, ''))
  if (
    data?.manifest_version !== 3 ||
    typeof data.name !== 'string' ||
    !data.name ||
    typeof data.version !== 'string' ||
    !/^\d+(?:\.\d+){0,3}$/.test(data.version)
  )
    throw Error('Select a folder containing a valid Manifest V3 extension.')
  let remaining = 64 * 1024 ** 2
  let count = 0
  const entries: Zippable = Object.create(null)
  const queue = ['']
  while (queue.length) {
    const dir = queue.pop()!
    for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
      const name = entry.name
      // Keep keys, editor state, credentials and generated archive metadata
      // out of developer packages. Do not follow links out of the folder.
      if (name.startsWith('.') || name === '_metadata' || /\.(pem|pfx|p12|jks|key|crx)$/i.test(name))
        continue
      if (++count > 10000 || name.includes('\\') || name === '__proto__')
        throw Error('Unsupported extension folder.')
      if (entry.isSymbolicLink()) throw Error('The extension folder contains a symbolic link.')
      const file = dir + name
      if (entry.isDirectory()) queue.push(file + '/')
      else if (entry.isFile()) {
        const bytes = file === 'manifest.json' ? manifest : await readFile(join(root, file), remaining)
        if (
          bytes.includes('-----BEGIN PRIVATE KEY-----') ||
          bytes.includes('-----BEGIN RSA PRIVATE KEY-----')
        )
          throw Error('Move the private key outside the extension folder before packing.')
        remaining -= bytes.length
        if (remaining < 0) throw Error('The extension must be smaller than 64 MB.')
        entries[file] = bytes
      }
    }
  }
  // A stored ZIP keeps packaging quick, even for already compressed assets.
  return zipSync(entries, { level: 0 })
}

function newKey() {
  return new Promise<KeyObject>((resolve, reject) => {
    generateKeyPair('rsa', { modulusLength: 2048 }, (error, _public, privateKey) => {
      if (error) reject(error)
      else resolve(privateKey)
    })
  })
}
function inside(root: string, file: string) {
  const path = relative(root, file)
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

async function writeNew(path: string, bytes: Buffer | string) {
  const file = await open(path, 'wx', 0o600)
  try {
    await file.writeFile(bytes)
    await file.sync()
  } catch (e) {
    await unlink(path).catch(() => {})
    throw e
  } finally {
    await file.close()
  }
}

export async function packExtension(root: string, output: string, keyPath?: string) {
  const source = await realpath(root)
  const target = join(await realpath(dirname(output)), basename(output))
  if (!target.toLowerCase().endsWith('.crx') || inside(source, target))
    throw Error('Choose a .crx file outside the extension folder.')
  if (keyPath && (inside(source, await realpath(keyPath)) || !(await lstat(keyPath)).isFile()))
    throw Error('Choose a key file outside the extension folder.')
  const bytes = await packFolder(source)
  const key = keyPath ? createPrivateKey(await readFile(keyPath, 64 * 1024)) : await newKey()
  const archive = signedExtension(bytes, key)
  const pem = keyPath ? undefined : target.slice(0, -4) + '.pem'
  if (pem) await writeNew(pem, key.export({ type: 'pkcs8', format: 'pem' }))
  try {
    await writeNew(target, archive)
  } catch (e) {
    if (pem) await unlink(pem).catch(() => {})
    throw e
  }
  return { path: target, pem }
}
