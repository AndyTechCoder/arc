import test from 'node:test'
import assert from 'node:assert/strict'
import { passkeyAccount } from '../../src/main/passkeyAccount'

const accounts = [
  {
    credentialId: 'first-id',
    userHandle: 'private-handle',
    name: 'test@example.com',
    displayName: 'Travel\n\u202ejournal',
  },
  { credentialId: 'second-id', displayName: '另一个帐户' },
  { credentialId: 'third-id', name: '\0\t' },
]

test('a passkey chooser exposes just the ASCII site, visible origin and isolated account labels', () => {
  const prompt = passkeyAccount(
    'https://login.example.com:8443/secret?address=label',
    'example.com',
    accounts,
  )
  assert.deepEqual(prompt, {
    origin: 'https://login.example.com:8443',
    site: 'example.com',
    rows: [
      { title: 'test@example.com', subtitle: 'Travel journal' },
      { title: '另一个帐户', subtitle: '' },
      { title: 'Passkey 3', subtitle: '' },
    ],
  })
  assert.equal(
    passkeyAccount('https://täst.de', 'xn--tst-qla.de', accounts)?.origin,
    'https://xn--tst-qla.de',
  )
  assert.equal(passkeyAccount('http://localhost:8500', 'localhost', accounts)?.site, 'localhost')
})

test('insecure, unrelated and shared suffixes and ambiguous identifiers cannot choose accounts', () => {
  for (const [url, site] of [
    ['http://example.org', 'example.org'],
    ['https://someexample.com', 'example.com'],
    ['https://login.example.com', 'other.example.com'],
    ['https://example.com', 'com'],
    ['https://subdomain.github.io', 'github.io'],
    ['https://example.com', 'example.com:443'],
    ['https://example.com', 'example.com\n'],
    ['https://user@example.com', 'example.com'],
    ['file:///tmp/index.html', 'localhost'],
  ])
    assert.equal(passkeyAccount(url, site, accounts), undefined, url + ' ' + site)
  for (const rows of [[], [accounts[0], accounts[0]], [{ credentialId: '' }]])
    assert.equal(passkeyAccount('https://example.org', 'example.org', rows), undefined)
})
