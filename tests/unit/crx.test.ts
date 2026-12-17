import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, createHash, createPrivateKey, createPublicKey, verify } from 'node:crypto'
import { realpath, mkdtemp, writeFile, readFile, mkdir, rm, stat, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { zipSync, strToU8, unzipSync } from 'fflate'
import { packExtension, signedExtension } from '../../src/main/crx'
import { newerVersion, publisherID, unpackUpdate, verifyExtension } from '../../src/main/verifyExtension'

function fields(bytes: Buffer) {
  let i = 0
  const read = () => {
    let value = 0
    let shift = 0
    do {
      assert.ok(i < bytes.length && shift < 32)
      value |= (bytes[i] & 127) << shift
      shift += 7
    } while (bytes[i++] & 128)
    return value
  }
  const fields = new Map<number, Buffer>()
  while (i < bytes.length) {
    const tag = read()
    assert.equal(tag & 7, 2)
    const size = read()
    fields.set(tag >> 3, bytes.subarray(i, i + size))
    i += size
  }
  assert.equal(i, bytes.length)
  return fields
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'arc-packed-'))
  const dir = join(root, 'Example')
  await mkdir(join(dir, 'pages'), { recursive: true })
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({ manifest_version: 3, name: 'Example', version: '2.0' }),
  )
  await writeFile(join(dir, 'pages', 'welcome.html'), '<h1>Welcome</h1>')
  await writeFile(join(dir, '.env'), 'PRIVATE')
  return { root, dir, output: join(root, 'Example.crx') }
}

test('pack signs a CRX3 archive, separates its key, and reuses the same extension ID for a second version', async () => {
  const { root, dir, output } = await fixture()
  try {
    const saved = await packExtension(dir, output)
    assert.equal(saved.path, await realpath(output))
    assert.equal(saved.pem, await realpath(join(root, 'Example.pem')))
    const key = createPrivateKey(await readFile(saved.pem!))
    const pub = createPublicKey(key).export({ type: 'spki', format: 'der' })
    if (process.platform !== 'win32') assert.equal((await stat(saved.pem!)).mode & 0o077, 0)
    await writeFile(join(dir, 'pages', 'welcome.html'), '<h1>Hello</h1>')
    const changed = await packExtension(dir, join(root, 'new.crx'), saved.pem)
    assert.equal(changed.pem, undefined)
    for (const [file, title] of [
      [saved.path, 'Welcome'],
      [changed.path, 'Hello'],
    ]) {
      const bytes = await readFile(file)
      assert.equal(bytes.toString('ascii', 0, 4), 'Cr24')
      assert.equal(bytes.readUInt32LE(4), 3)
      const end = 12 + bytes.readUInt32LE(8)
      const header = fields(bytes.subarray(12, end))
      const proof = fields(header.get(2)!)
      const signed = header.get(10000)!
      assert.deepEqual(proof.get(1), pub)
      assert.deepEqual(fields(signed).get(1), createHash('sha256').update(pub).digest().subarray(0, 16))
      const length = Buffer.alloc(4)
      length.writeUInt32LE(signed.length)
      const body = Buffer.concat([Buffer.from('CRX3 SignedData\0'), length, signed, bytes.subarray(end)])
      assert.equal(verify('sha256', body, createPublicKey(key), proof.get(2)!), true)
      body[body.length - 1] ^= 1
      assert.equal(verify('sha256', body, createPublicKey(key), proof.get(2)!), false)
      const contents = unzipSync(bytes.subarray(end))
      assert.deepEqual(Object.keys(contents).sort(), ['manifest.json', 'pages/welcome.html'])
      assert.equal(Buffer.from(contents['pages/welcome.html']).toString(), '<h1>' + title + '</h1>')
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('packing leaves existing output intact, rejects linked inputs and keeps archives out of the source folder', async () => {
  const { root, dir, output } = await fixture()
  try {
    await writeFile(output, 'existing')
    await assert.rejects(packExtension(dir, output), { code: 'EEXIST' })
    assert.equal((await readFile(output)).toString(), 'existing')
    await assert.rejects(stat(join(root, 'Example.pem')), { code: 'ENOENT' })
    await assert.rejects(packExtension(dir, join(dir, 'export.crx')), /outside/)
    if (process.platform !== 'win32') {
      await symlink(output, join(dir, 'link.js'))
      await assert.rejects(packExtension(dir, output), /symbolic link/)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a store update requires the installed publisher, an intact archive and a strictly newer numeric version', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pub = publicKey.export({ type: 'spki', format: 'der' })
  const id = publisherID(pub)
  const file = {
    'manifest.json': strToU8(JSON.stringify({ version: '2.10', name: 'Notebook', manifest_version: 3 })),
  }
  const bytes = signedExtension(zipSync(file), privateKey)
  const installed = unpackUpdate(bytes, id, '2.9.99')!
  assert.equal(installed.manifest.key, pub.toString('base64'))
  assert.equal(installed.manifest.version, '2.10')
  assert.equal(unpackUpdate(bytes, id, '2.10.0'), undefined)
  assert.equal(newerVersion('2.10.0.1', '2.10'), true)
  for (const v of ['2.10', '2.10.0.0', '2.9.99', '2.10/3', '3.0.0.100000', '4.4.4.4.4'])
    assert.equal(newerVersion(v, '2.10'), false)
  assert.throws(() => verifyExtension(bytes, 'a'.repeat(32)), /publisher/)
  const edited = Buffer.from(bytes)
  edited[edited.length - 1] ^= 1
  assert.throws(() => verifyExtension(edited, id), /publisher/)
  assert.throws(() => verifyExtension(bytes.subarray(0, 250), id))
  const invalid = signedExtension(zipSync({ ...file, '../file.txt': strToU8('Example') }), privateKey)
  assert.throws(() => unpackUpdate(invalid, id, '1'), /Unsupported extension archive/)
})
