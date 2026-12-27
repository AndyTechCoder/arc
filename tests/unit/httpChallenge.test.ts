import test from 'node:test'
import assert from 'node:assert/strict'
import { challengeOrigin, signInValues } from '../../src/main/httpChallenge'

const url = 'https://work.example:9898/private?a=1'
const request = {
  url,
  pid: 123,
  isMainFrame: true,
  isRequestForNavigation: true,
  firstAuthAttempt: true,
}
const info = { isProxy: false, scheme: 'basic', host: 'work.example', port: 9898, realm: 'ignored' }

test('a Basic or Digest challenge identifies exactly the current secure navigation', () => {
  for (const scheme of ['basic', 'Digest'])
    assert.equal(
      challengeOrigin(url + '#chapter', request, { ...info, scheme }),
      'https://work.example:9898',
    )
  for (const target of [undefined, url + 'b', 'https://work.example:9898/other'])
    assert.equal(challengeOrigin(target, request, info), undefined)
  for (const change of [
    { isMainFrame: false },
    { isMainFrame: undefined },
    { isRequestForNavigation: false },
  ])
    assert.equal(challengeOrigin(url, { ...request, ...change }, info), undefined)
  for (const change of [{ scheme: 'ntlm' }, { isProxy: true }, { port: 443 }, { host: 'other.example' }])
    assert.equal(challengeOrigin(url, request, { ...info, ...change }), undefined)
})

test('remote cleartext sites cannot prompt, loopback and default TLS ports display canonical origins', () => {
  for (const [target, host, port, expected] of [
    ['http://work.example/', 'work.example', 80, undefined],
    ['https://alex@work.example/', 'work.example', 443, undefined],
    ['https://work.example:443/', 'work.example', 443, 'https://work.example'],
    ['http://localhost:9595/', 'localhost', 9595, 'http://localhost:9595'],
    ['http://[::1]:90/', '::1', 90, 'http://[::1]:90'],
    ['https://bücher.example/', 'xn--bcher-kva.example', 443, 'https://xn--bcher-kva.example'],
  ] as const)
    assert.equal(challengeOrigin(target, { ...request, url: target }, { ...info, host, port }), expected)
})

test('the browser preserves spaces and punctuation without accepting a forged field boundary', () => {
  assert.deepEqual(signInValues('reader', ' a:b '), { username: 'reader', password: ' a:b ' })
  assert.equal(signInValues('reader:other', 'test'), undefined)
  assert.equal(signInValues('reader', 'a\r\nb'), undefined)
  assert.equal(signInValues('reader', 'b'.repeat(4097)), undefined)
  assert.equal(signInValues({}, 'test'), undefined)
})
