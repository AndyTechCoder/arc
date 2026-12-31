import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Desktop } from './browser'

// An isolated, deliberately untrusted certificate for the local test server.
export async function testCertificate(profile: string) {
  const key = join(profile, 'fixture.key')
  const cert = join(profile, 'fixture.crt')
  await promisify(execFile)('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-keyout',
    key,
    '-out',
    cert,
    '-subj',
    '/CN=Fixture Railway',
  ])
  return { key: await readFile(key), cert: await readFile(cert) }
}

// Only trust this disposable HTTPS fixture's exact certificate on
// loopback in its temporary Profile. Other sites use normal validation.
export async function trustLoopbackCertificate(d: Desktop, profile: string, cert: Buffer) {
  await d.app.evaluate(
    ({ session }, { profile, cert }) => {
      session.fromPartition('persist:arc-' + profile).setCertificateVerifyProc((request, done) => {
        done(
          request.hostname === '127.0.0.1' && request.certificate.data.trim() === cert.trim() ? 0 : -3,
        )
      })
    },
    { profile, cert: cert.toString() },
  )
}
