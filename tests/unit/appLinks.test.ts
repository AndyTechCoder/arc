import assert from 'node:assert/strict'
import test from 'node:test'
import {
  appLink,
  appGrant,
  appGrantLabel,
  emailAddressToCopy,
  incomingEmail,
} from '../../src/shared/appLinks'

test('communication and music links preserve the original destination and escaped message', () => {
  for (const href of [
    'mailto:hello@example.test?subject=Rome&body=Via%20del%20Babuino%0AThanks',
    'tel:+3900000000',
    'tel:%2B1%20(202)%20555-0199',
    'facetime:local%40example.test',
    'sms:?body=Local%20draft%0ASecond%20line',
    'sms:+123?body=Meet%20here',
    'spotify:album:abc',
    'musics://music.apple.com/song/123',
  ])
    assert.equal(appLink(href)?.href, href)
  assert.deepEqual(appLink('MAILTO:hello@example.test'), {
    scheme: 'mailto:',
    href: 'mailto:hello@example.test',
  })
  assert.notEqual(appGrant('mailto:', 'Mail'), appGrant('mailto:', 'Another app'))
  assert.notEqual(appGrant('tel:', 'Phone'), appGrant('sms:', 'Phone'))
  assert.equal(appGrantLabel('open:mailto:Mail'), 'Open email links in Mail')
  assert.equal(appGrantLabel('open:unknown:Mail'), undefined)
})

test('ordinary pages, unrecognized schemes and ambiguous links never enter OS handoff', () => {
  for (const href of [
    'https://example.test',
    'file:///Applications/',
    'arc://settings',
    'about:blank',
    'data:text/plain,hello',
    'unknown://test',
    ' mailto:hello@example.test',
    'mailto:test\u0000',
    'mailto:test%00',
    'mailto:local@example.test?attach=file:///tmp/note',
    'mailto:local@example.test?body=local&from=test',
    'mailto:local@example.test?cc=test%0Asecond',
    'sms:123?body=local&attachment=sample',
    'tel:*12#',
    'tel:%2A12%23',
    'sms:?body=%00',
    'sms:123?body=%fa',
    'facetime:%0Aaddress@example.test',
    'tel:---',
    'facetime://localhost',
    'music://other.example/song/123',
    'spotify:execute:example',
    'spotify://a@b/',
    'sms:\u202e?',
    'mailto:' + 'a'.repeat(32768),
    'tel:\n1234',
  ])
    assert.equal(appLink(href), undefined)
})

test('incoming email keeps plus addressing, UTF-8 and compose fields without putting the draft in the question', () => {
  const link =
    'mailto:hello+archive@example.test?CC=cl%C3%A9%40example.test&bcc=b+1@example.test&subject=Secret&body=A%20B%0D%0AC'
  assert.deepEqual(incomingEmail(link), {
    href: link,
    recipients: 'hello+archive@example.test, CC clé@example.test, BCC b+1@example.test',
  })
  assert.deepEqual(incomingEmail('mailto:?body=One%20%26%20two'), {
    href: 'mailto:?body=One%20%26%20two',
    recipients: '',
  })
  assert.equal(incomingEmail('MAILTO:?to=studio%40example.test')?.recipients, 'studio@example.test')
  assert.equal(incomingEmail('mailto:' + 'a'.repeat(250) + '@example.test')?.recipients.length, 170)
})

test('links from outside the browser cannot pass attachments, controls or unrelated schemes to Mail', () => {
  for (const text of [
    'https://test.local/',
    'mailto://test.local',
    'mailto:/tmp/file',
    'mailto:hi%0aBcc:me',
    'mailto:a?subject=hi%0d%0abcc:b',
    'mailto:a?bcc=b%E2%80%AE',
    'mailto:a?body=hi%00',
    'mailto:a?attach=file:///tmp/secret',
    'mailto:a?%61ttach=file',
    'mailto:a?from=b',
    'mailto:a?body=%aa',
    'mailto:a?body=' + 't'.repeat(33000),
  ]) {
    assert.equal(incomingEmail(text), undefined, text.slice(0, 40))
  }
})
test('email clipboard text comes only from the path and is decoded once', () => {
  for (const [source, address] of [
    ['MAILTO:studio+rome%40example.test?cc=ignored&subject=ignored', 'studio+rome@example.test'],
    [
      'mailto:field%2Btest@example.test,team@example.test?bcc=ignored&body=Private%0Atext',
      'field+test@example.test,team@example.test',
    ],
    ['mailto:contact%2540@example.test', 'contact%40@example.test'],
    ['mailto:jos%C3%A9@example.test', 'josé@example.test'],
  ])
    assert.equal(emailAddressToCopy(source), address)
  for (const source of [
    'mailto:?to=hidden@example.test',
    'mailto://elsewhere.test/one',
    'mailto:local%0d%0ABcc:two@example.test',
    'mailto:%E2%80%AEevil@example.test',
    'mailto:%E2%80%A9second@example.test',
    'mailto:%ZZ@host.test',
    'mailto:alice@example.test#fragment',
    'https://example.test/mailto:x@example.test',
    'mailto:' + 'x'.repeat(32768),
  ])
    assert.equal(emailAddressToCopy(source), undefined)
})
