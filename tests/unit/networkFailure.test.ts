import test from 'node:test'
import assert from 'node:assert/strict'
import { certificateExplanation, networkFailure } from '../../src/shared/networkFailure'

test('certificate failures remain distinct from protocol, connection and name lookup failures', () => {
  for (const [code, reason] of [
    [-200, 'ERR_CERT_COMMON_NAME_INVALID'],
    [-202, 'ERR_CERT_AUTHORITY_INVALID'],
    [-212, 'ERR_CERT_NAME_CONSTRAINT_VIOLATION'],
    [-150, 'ERR_SSL_PINNED_KEY_NOT_IN_CERT_CHAIN'],
  ] as const) {
    const warning = networkFailure(code, reason)
    assert.equal(warning.help, 'certificate')
    assert.match(warning.title, /not private/)
  }
  assert.match(certificateExplanation('ERR_CERT_REVOKED'), /revoked/)
  assert.match(certificateExplanation('ERR_CERT_DATE_INVALID'), /date and time/)
  assert.equal(networkFailure(-107, 'ERR_SSL_PROTOCOL_ERROR').help, 'secure')
  assert.equal(networkFailure(-113, 'ERR_SSL_VERSION_OR_CIPHER_MISMATCH').help, 'secure')
  assert.equal(networkFailure(-102, 'ERR_CONNECTION_REFUSED').help, 'network')
  assert.equal(networkFailure(-105, 'ERR_NAME_NOT_RESOLVED').help, 'dns')
  assert.equal(networkFailure(-106, 'ERR_INTERNET_DISCONNECTED').help, 'offline')
  assert.equal(networkFailure(-999, 'ERR_DNS_OTHER').help, 'dns')
})

test('only redirect loops suggest cookies and blocked extensions offer their own review', () => {
  assert.equal(networkFailure(-310, 'ERR_TOO_MANY_REDIRECTS').help, 'cookies')
  assert.equal(networkFailure(-20, 'ERR_BLOCKED_BY_CLIENT').help, 'extensions')
  assert.equal(networkFailure(-22, 'ERR_BLOCKED_BY_ADMINISTRATOR').help, undefined)
  assert.equal(networkFailure(-130, 'ERR_PROXY_CONNECTION_FAILED').help, 'proxy')
  assert.doesNotMatch(networkFailure(-999, 'unknown').message, /unknown/)
})
