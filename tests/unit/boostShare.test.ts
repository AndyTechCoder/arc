import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  activeBoost,
  boostFonts,
  scriptOrigin,
  styleForSite,
  draftStyleOrigin,
} from '../../src/shared/boost'
import {
  boostLink,
  shareCard,
  readBoost,
  packPreview,
  unpackPreview,
  previewWidth,
  previewHeight,
  exportRules,
  installBoost,
  previousInstall,
} from '../../src/shared/boostShare'
import { sharedCSS, zapSelector } from '../../src/shared/boostRules'
import { asAddress, displayURL, navigateTo, BOOST_SHARE_PREFIX } from '../../src/shared/urls'
import { readCollection } from '../../src/shared/sharing'
import { createWorkspace } from '../../src/shared/workspace'
import type { Boost } from '../../src/shared/types'

const boost: Boost = {
  name: 'Midnight',
  id: 'private-boost',
  profileId: 'private-profile',
  host: 'example.org',
  enabled: true,
  hue: 210,
  strength: 0.81,
  darkOffset: 45,
  contrast: 95,
  saturation: 90,
  brightness: 92,
  invert: true,
  size: 120,
  case: 'capitalize',
  font: boostFonts[2][1],
  css: '/* personal notes */ h1, .story {color:#eceefe!important; text-align:left}',
  hidden: ['div#page > aside.banner:nth-child(3)'],
  js: '',
  jsEnabled: false,
  jsOrigin: 'https://private.example.org',
}
const share = () => shareCard(boost, 'Moon & stars 🌒', 'Test Person', [[190, 400]])!

test('a CSS draft stays inert in preview and its approval binds the style sheet to one secure origin', () => {
  const item = {
    ...boost,
    css: 'body{display:grid}',
    styleDraft: { host: 'www.example.org', text: 'article { display: flex }' },
  }
  const origin = 'https://www.example.org:8443'
  assert.equal(shareCard(item, 'Reading', 'Test Person', [], undefined, false), undefined)
  assert.equal(draftStyleOrigin(item, 'https://example.org'), undefined)
  assert.equal(draftStyleOrigin(item, 'http://www.example.org'), undefined)
  assert.equal(draftStyleOrigin(item, origin + '/path'), origin)
  assert.equal(styleForSite(item, origin), '')
  const accepted = { ...item, styleDraft: undefined, cssOrigin: origin }
  assert.equal(styleForSite(accepted, origin), item.css)
  for (const alias of [
    'https://example.org:8443',
    'https://www.example.org',
    'http://www.example.org:8443',
    'https://other.example.org:8443',
  ])
    assert.equal(styleForSite(accepted, alias), '')
  assert.equal(styleForSite(boost, 'https://example.org'), boost.css)
})

test('an imported draft cannot be shared or approved on an insecure host, an alias or another site', () => {
  const item = { ...boost, scriptDraft: { host: 'www.example.org', text: 'document.title="Reading"' } }
  assert.equal(shareCard(item, 'Reading', 'Test Person', []), undefined)
  assert.equal(scriptOrigin(item, 'https://example.org'), undefined)
  assert.equal(scriptOrigin(item, 'https://other.example.org'), undefined)
  assert.equal(scriptOrigin(item, 'http://www.example.org'), undefined)
  assert.equal(scriptOrigin(item, 'https://www.example.org:8443/path'), 'https://www.example.org:8443')
  assert.equal(scriptOrigin(boost, 'https://example.org'), 'https://example.org')
})

test('Boost links contain only a canonical visual design and optional creator fields', () => {
  const card = share()
  const url = boostLink(card)!
  assert.ok(url && url.startsWith(BOOST_SHARE_PREFIX))
  assert.equal(asAddress(url), url)
  assert.equal(displayURL(url), 'Shared Boost')
  assert.equal(readCollection(url), undefined)
  const message = Buffer.from(url.slice(BOOST_SHARE_PREFIX.length), 'base64url').toString()
  assert.doesNotMatch(message, /private|personal notes|jsOrigin|jsEnabled|profileId/)
  const parsed = readBoost(url)!
  assert.deepEqual(parsed, card)
  assert.equal(parsed.design.css, 'h1, .story { color: #eceefe !important; text-align: left; }')
  assert.equal(parsed.design.font, boost.font)
  assert.equal(shareCard({ ...boost, js: 'console.log(1)' }, 'A', '', [], undefined, false), undefined)
})

test('Unsupported Zaps and CSS require leaving rules out of the link', () => {
  assert.equal(zapSelector('div.container>.notice:first-child'), 'div.container > .notice:first-child')
  for (const s of ['.a {}', '[name="example"]', 'aside, body', 'div:has(.ad)', 'script + a'])
    assert.equal(zapSelector(s), undefined)
  for (const css of [
    '@import "theme.css";',
    'a{color:var(--link)}',
    'p{background:url(example.org)}',
    'button{position:fixed}',
    'span::before{content:"x";}',
    'body{--hint:blue}',
  ]) {
    assert.equal(sharedCSS(css), undefined)
    const b = { ...boost, css }
    assert.equal(exportRules(b), undefined)
    assert.equal(shareCard(b, 'Midnight', '', []), undefined)
    assert.equal(shareCard(b, 'Midnight', '', [], undefined, false)?.design.css, '')
  }
})

test('A signed Boost retains exactly the preview pixels and no original image metadata', () => {
  const rgba = new Uint8ClampedArray(previewWidth * previewHeight * 4)
  for (let i = 0; i < rgba.length; i++) rgba[i] = i % 256
  const pixels = packPreview(rgba)
  assert.deepEqual(packPreview(unpackPreview(pixels)), pixels)
  const card = {
    ...share(),
    signature: [Array.from({ length: 540 }, (_, i) => i * 35)],
    preview: pixels,
  }
  const url = boostLink(card)!
  assert.ok(url.length <= 65536)
  assert.deepEqual(readBoost(url), card)
  assert.equal(readBoost(url.slice(0, -9)), undefined)
  assert.equal(boostLink({ ...card, preview: new Uint8Array(4) }), undefined)
  assert.equal(boostLink({ ...card, signature: [[0, -1]] }), undefined)
})

test('an older Boost can share a single local font family and a 125% zoom', () => {
  const card = share()
  card.design.font = '"Georgia"'
  card.design.size = 125
  assert.deepEqual(readBoost(boostLink(card)!), card)
  for (const name of ['"Two", "Names"', '"A; color: red"', 'url(a)', '"Bad\\0"']) {
    card.design.font = name
    assert.equal(boostLink(card), undefined)
  }
})

test('Malformed hosts, scripts, unknown fields, selectors, fonts and invalid share fragments do not install or search', () => {
  const payload = boostLink(share())!.slice(BOOST_SHARE_PREFIX.length)
  const obj = JSON.parse(Buffer.from(payload, 'base64url').toString().slice(0, -1))
  for (const change of [
    { host: 'user@other.site' },
    { host: 'evil.example/path' },
    { host: 'www.example.org' },
    { host: '' },
    { host: 'xn.example:3000' },
    { name: 'x\u202e.gnp' },
    { author: 'a\nb' },
    { js: 'code' },
    { version: 2 },
    { enabled: true },
    { font: 50 },
    { font: -1, family: 'Georgia", "Other' },
    { font: -1, family: 'Georgia; color: red' },
    { font: -1, family: ['Georgia'] },
    { family: 'Georgia' },
    { hidden: ['a{color:blue}'] },
    { hidden: [null] },
    { css: '* { background: url(external); }' },
    { css: undefined },
    { invert: 1 },
    { size: 5000 },
    { strength: -1 },
    { signature: [[true]] },
  ]) {
    const s = Buffer.from(JSON.stringify({ ...obj, ...change }) + '\0').toString('base64url')
    assert.equal(readBoost(BOOST_SHARE_PREFIX + s), undefined, JSON.stringify(change))
  }
  const profile = createWorkspace().profiles[0]
  for (const url of [BOOST_SHARE_PREFIX + 'truncated!', BOOST_SHARE_PREFIX + 'a'.repeat(65537)]) {
    assert.equal(readBoost(url), undefined)
    assert.equal(navigateTo(url, profile), null)
    assert.equal(
      navigateTo(url, profile, {
        id: 'test',
        keyword: 'test',
        template: 'https://example.org/?q=%s',
        name: 'Test',
      }),
      null,
    )
  }
})

test('Installing once switches only this Profile, retains the original and never enables JS', () => {
  const data = createWorkspace()
  const profileId = data.profiles[0].id
  data.boosts = [
    { ...boost, profileId },
    { ...boost, id: 'separate' },
  ]
  const card = readBoost(boostLink(share())!)!
  assert.equal(installBoost(data, profileId, card, 'local'), 'local')
  assert.equal(installBoost(data, profileId, card, 'extra'), 'local')
  assert.equal(data.boosts.length, 3)
  assert.deepEqual(
    data.boosts.map((b) => b.enabled),
    [false, true, true],
  )
  assert.equal(activeBoost(data, profileId, 'https://www.example.org/')?.id, 'local')
  assert.equal(previousInstall(data, profileId, card)?.jsEnabled, false)
  data.boosts[2].name = 'Edited'
  assert.equal(previousInstall(data, profileId, card), undefined)
  data.settings.boosts = false
  assert.equal(installBoost(data, profileId, card, 'disabled'), undefined)
})
