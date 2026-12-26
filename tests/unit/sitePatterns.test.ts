import test from 'node:test'
import assert from 'node:assert/strict'
import { contentPattern, matchingBlocks, setPatternBlock } from '../../src/shared/sitePatterns'
import { checkSiteGrants, popupRule, profileDefault, sitePermission } from '../../src/shared/permissions'
import { createWorkspace } from '../../src/shared/workspace'
import { separateWorkspace } from '../../src/shared/standalone'

test('site exception parsing keeps ports, canonical domains and scheme distinctions', () => {
  for (const [source, pattern] of [
    ['[*.]Café.Example', '*://[*.]xn--caf-dma.example:*'],
    ['https://[*.]Work.Example:443', 'https://[*.]work.example:443'],
    ['http://127.0.0.1', 'http://127.0.0.1:*'],
    ['[::1]:8080', '*://[::1]:8080'],
    ['https://*', 'https://*:*'],
    ['*://*:8443', '*://*:8443'],
    ['host.localhost', '*://host.localhost:*'],
  ])
    assert.deepEqual(contentPattern(source), { pattern })
  assert.deepEqual(contentPattern('HTTPS://work.example:443'), { origin: 'https://work.example' })
  assert.deepEqual(contentPattern('http://[::1]:8010'), { origin: 'http://[::1]:8010' })
  for (const source of [
    '*',
    '*://*:*',
    'https://user@host',
    '[*.]127.0.0.1',
    '[*.][::1]',
    'http://127.1:8080',
    'ftp://example.com',
    'file:///home',
    'example.com:080',
    'http://*.*',
    'https://[*.]*',
    'example.com,https://secondary.com',
    'https://*.test',
    'bad..test',
    'https://*:99999',
    '[*.]test/path',
    '[*.]test/path/..',
    '[*.]test\\path',
    '[*.]test?query',
    '[*.]test#text',
    '[*.]@test',
    '[*.]bad host',
    'a'.repeat(2049),
    'https://user%40domain',
    'https://[::1]x',
  ])
    assert.equal(contentPattern(source), undefined, source)
})

test('pattern lookups use label boundaries, the effective port and exact exceptions', () => {
  const profile = createWorkspace().profiles[0]
  profile.allowPopups = true
  const domain = '*://[*.]example.test:*'
  const exact = 'https://news.example.test:*'
  setPatternBlock(profile, domain, 'media:video', true)
  setPatternBlock(profile, domain, 'javascript', true)
  setPatternBlock(profile, exact, 'popups', true)
  setPatternBlock(profile, '*://[*.]example.test:443', 'notifications', true)
  setPatternBlock(profile, 'https://[*.]example.test:443', 'images', true)
  const origin = 'https://news.example.test'
  assert.deepEqual(
    matchingBlocks(profile.blockedSitePatterns, origin).map(([pattern]) => pattern),
    [exact, 'https://[*.]example.test:443', '*://[*.]example.test:443', domain],
  )
  assert.equal(popupRule(profile, origin + ':8443'), 'deny')
  assert.equal(popupRule(profile, 'http://news.example.test'), 'allow')
  assert.equal(popupRule(profile, 'https://x.news.example.test'), 'allow')
  assert.equal(sitePermission(profile, 'https://example.test', 'images'), 'deny')
  assert.equal(sitePermission(profile, 'https://team.example.test.', 'images'), 'deny')
  assert.equal(sitePermission(profile, origin + ':8443', 'images'), 'allow')
  assert.equal(sitePermission(profile, 'http://news.example.test:443', 'images'), 'allow')
  assert.equal(profileDefault(profile, 'notifications', 'http://example.test:443'), 'deny')
  assert.equal(profileDefault(profile, 'notifications'), undefined)
  assert.equal(profileDefault(profile, 'notifications', 'https://a.notexample.test'), undefined)
  assert.equal(sitePermission(profile, 'http://example.test.attacker.test', 'javascript'), 'allow')
  assert.deepEqual(checkSiteGrants(profile, origin, ['media:video', 'media:audio']), {
    allowed: false,
    denied: true,
    unanswered: ['media:audio'],
  })
  profile.sites[origin] = { permissions: { images: 'allow', popups: 'allow', media: 'allow' } }
  assert.equal(sitePermission(profile, origin, 'images'), 'allow')
  assert.equal(popupRule(profile, origin), 'allow')
  assert.equal(checkSiteGrants(profile, origin, ['media:audio', 'media:video']).allowed, true)
  assert.equal(checkSiteGrants(profile, origin + ':8443', ['media:video']).denied, true)
})

test('private windows inherit blocks independently and cannot add rules to their parent', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  const pattern = 'http://[::1]:*'
  setPatternBlock(profile, pattern, 'sound', true)
  setPatternBlock(profile, pattern, 'images', true)
  setPatternBlock(profile, pattern, 'images', true)
  const incognito = separateWorkspace(data, 'incognito').profiles[0]
  assert.equal(sitePermission(incognito, 'http://[::1]:8080', 'sound'), 'deny')
  assert.equal(sitePermission(incognito, 'https://[::1]:8080', 'sound'), 'allow')
  setPatternBlock(incognito, pattern, 'images', false)
  assert.equal(sitePermission(incognito, 'http://[::1]', 'images'), 'allow')
  assert.equal(sitePermission(incognito, 'http://[::1]', 'sound'), 'deny')
  setPatternBlock(incognito, pattern, 'sound', false)
  assert.equal(incognito.blockedSitePatterns, undefined)
  assert.deepEqual(profile.blockedSitePatterns, { [pattern]: ['sound', 'images'] })
})
