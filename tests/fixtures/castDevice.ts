// Short-lived keys for a loopback receiver. Nothing here is trusted by
// the desktop app or written into a certificate store.
import { execFileSync } from 'node:child_process'
import { createHash, sign, X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BinaryWriter, WireType } from '@bufbuild/protobuf/wire'

export function castDevice() {
  const cwd = mkdtempSync(join(tmpdir(), 'arc-cast-cert-'))
  const read = (file: string) => readFileSync(join(cwd, file))
  const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd, stdio: 'pipe' })
  const extensions = 'extensions.conf'
  writeFileSync(
    join(cwd, extensions),
    `[req]
distinguished_name=subject
[subject]
[root]
basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=hash
[transport]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
[device]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid`,
  )
  try {
    const gen = ['-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-config', extensions]
    openssl(
      'req',
      ...gen,
      '-x509',
      '-subj',
      '/CN=Local Test Root',
      '-keyout',
      'root.key',
      '-out',
      'root.pem',
      '-days',
      '2',
      '-extensions',
      'root',
    )
    openssl(
      'req',
      ...gen,
      '-subj',
      '/CN=Local Living Room',
      '-keyout',
      'device.key',
      '-out',
      'device.csr',
    )
    openssl(
      'x509',
      '-req',
      '-in',
      'device.csr',
      '-days',
      '1',
      '-sha256',
      '-CA',
      'root.pem',
      '-CAkey',
      'root.key',
      '-set_serial',
      '123',
      '-out',
      'device.pem',
      '-extfile',
      extensions,
      '-extensions',
      'device',
    )
    openssl(
      'req',
      ...gen,
      '-x509',
      '-subj',
      '/CN=Temporary Cast Endpoint',
      '-keyout',
      'peer.key',
      '-out',
      'peer.pem',
      '-days',
      '1',
      '-extensions',
      'transport',
    )
    const root = new X509Certificate(read('root.pem'))
    const peer = new X509Certificate(read('peer.pem'))
    const device = new X509Certificate(read('device.pem'))
    const key = read('device.key')
    const credentials = { cert: read('peer.pem'), key: read('peer.key') }
    const roots = { devices: [root], revocation: root }
    function reply(nonce: Uint8Array, revoked = false) {
      const time = Math.floor(Date.now() / 1000)
      const length = WireType.LengthDelimited
      const tbs = new BinaryWriter()
        .tag(2, 0)
        .uint64(time - 30)
        .tag(3, 0)
        .uint64(time + 60)
      if (revoked)
        tbs.tag(4, length).bytes(
          createHash('sha256')
            .update(device.publicKey.export({ type: 'spki', format: 'der' }))
            .digest(),
        )
      const data = tbs.finish()
      const crl = new BinaryWriter()
        .tag(1, length)
        .bytes(data)
        .tag(2, length)
        .bytes(device.raw)
        .tag(3, length)
        .bytes(sign('sha256', data, key))
        .finish()
      const bundle = new BinaryWriter().tag(1, length).bytes(crl).finish()
      const proof = sign('sha256', Buffer.concat([nonce, peer.raw]), key)
      const response = new BinaryWriter()
        .tag(1, length)
        .bytes(proof)
        .tag(2, length)
        .bytes(device.raw)
        .tag(5, length)
        .bytes(nonce)
        .tag(6, 0)
        .uint32(1)
        .tag(7, length)
        .bytes(bundle)
        .finish()
      return new BinaryWriter().tag(2, length).bytes(response).finish()
    }
    return { credentials, roots, peer, reply }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
