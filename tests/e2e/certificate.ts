import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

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
