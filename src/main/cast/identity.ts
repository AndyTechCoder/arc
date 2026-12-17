import { createHash, randomBytes, verify, X509Certificate } from 'node:crypto'
import { BinaryWriter, WireType } from '@bufbuild/protobuf/wire'
import certificates from '../../../assets/cast/trust.json'
import { Fields } from './messages'

type Trust = { devices: X509Certificate[]; revocation: X509Certificate }
const x509 = (data: string) => new X509Certificate(Buffer.from(data, 'base64'))
const trust: Trust = {
  devices: [x509(certificates.cast), x509(certificates.eureka)],
  revocation: x509(certificates.revocation),
}

export function challenge() {
  const nonce = randomBytes(16)
  const request = new BinaryWriter()
    .tag(1, WireType.Varint)
    .uint32(1) // RSA PKCS#1 v1.5
    .tag(2, WireType.LengthDelimited)
    .bytes(nonce)
    .tag(3, WireType.Varint)
    .uint32(1) // SHA-256
    .finish()
  return { nonce, payload: new BinaryWriter().tag(1, WireType.LengthDelimited).bytes(request).finish() }
}

function validate(value: unknown): asserts value {
  if (!value) throw Error('Unable to verify this Cast device.')
}
function current(cert: X509Certificate, now: number) {
  return cert.validFromDate.getTime() <= now && cert.validToDate.getTime() >= now
}
function signedBy(cert: X509Certificate, parent: X509Certificate) {
  return parent.ca && cert.checkIssued(parent) && cert.verify(parent.publicKey)
}
function fingerprint(cert: X509Certificate) {
  return createHash('sha256')
    .update(cert.publicKey.export({ type: 'spki', format: 'der' }))
    .digest()
}
function signature(authority: X509Certificate, data: Uint8Array, sig: Uint8Array) {
  const key = authority.publicKey
  validate(key.asymmetricKeyType === 'rsa' && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048)
  validate(verify('sha256', data, key, sig))
}

function checkRevocation(
  bundle: Uint8Array,
  chain: X509Certificate[],
  root: X509Certificate,
  now: number,
) {
  const time = BigInt(Math.floor(now / 1000))
  const lists = new Fields(bundle).repeated(1)
  validate(lists.length <= 8)
  for (const bytes of lists) {
    const list = new Fields(bytes)
    const raw = list.bytes(1)
    const tbs = new Fields(raw)
    if (tbs.number(1, 0n) !== 0n) continue
    const signer = new X509Certificate(list.bytes(2))
    validate(current(signer, now) && current(root, now) && signedBy(signer, root))
    signature(signer, raw, list.bytes(3))
    validate(tbs.number(2) <= time && time <= tbs.number(3))
    const revoked = tbs.repeated(4)
    const hashes = chain.map(fingerprint)
    for (const hash of hashes) validate(!revoked.some((entry) => hash.equals(entry)))
    for (const entry of tbs.repeated(5)) {
      const range = new Fields(entry)
      const issuer = range.bytes(1)
      const lo = range.number(2)
      const hi = range.number(3)
      validate(lo <= hi)
      for (let i = 1; i < chain.length; i++) {
        if (!hashes[i].equals(issuer)) continue
        const serial = BigInt('0x' + chain[i - 1].serialNumber)
        validate(serial < lo || serial > hi)
      }
    }
    return
  }
  throw Error('Unsupported Cast revocation list.')
}

// Cast authenticates the short-lived TLS endpoint with a second, signed
// credential. Never release stream keys on the strength of mDNS or the
// self-issued transport certificate alone. This trust store is private to
// Cast and never changes Chromium or Node's ordinary HTTPS trust settings.
export function verifyDevice(
  data: Uint8Array,
  nonce: Buffer,
  peer: X509Certificate,
  roots: Trust = trust,
) {
  const now = Date.now()
  validate(current(peer, now) && peer.validToDate.getTime() - now <= 4 * 86400000)
  const response = new Fields(new Fields(data).bytes(2))
  validate(nonce.length === 16 && nonce.equals(response.bytes(5)))
  validate(response.number(4, 1n) === 1n && response.number(6) === 1n)
  const device = new X509Certificate(response.bytes(2))
  validate(!device.ca && current(device, now))
  const chain = [device]
  const intermediate = response.repeated(3)
  validate(intermediate.length <= 4)
  const available = intermediate.map((value) => new X509Certificate(value))
  let child = device
  while (true) {
    const root = roots.devices.find((cert) => signedBy(child, cert))
    if (root) {
      validate(current(root, now))
      chain.push(root)
      break
    }
    const i = available.findIndex((cert) => signedBy(child, cert))
    validate(i >= 0 && current(available[i], now))
    child = available.splice(i, 1)[0]
    chain.push(child)
  }
  signature(device, Buffer.concat([nonce, peer.raw]), response.bytes(1))
  const crls = response.repeated(7)
  validate(crls.length < 2)
  if (crls.length) checkRevocation(crls[0], chain, roots.revocation, now)
}
