import assert from 'node:assert/strict'
import test from 'node:test'
import { appLink, appGrant, appGrantLabel } from '../../src/shared/appLinks'

test('communication and music links preserve the original destination and escaped message', () => {
  for (const href of [
    'mailto:hello@example.test?subject=Rome&body=Via%20del%20Babuino%0AThanks',
    'tel:+3900000000',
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
    'spotify://a@b/',
    'sms:\u202e?',
    'mailto:' + 'a'.repeat(32768),
    'tel:\n1234',
  ])
    assert.equal(appLink(href), undefined)
})
