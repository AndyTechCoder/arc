import test from 'node:test'
import assert from 'node:assert/strict'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import {
  fillPattern,
  savedFillBlocks,
  siteBlocksFill,
  removeFillBlock,
} from '../../src/shared/fillBlocks'
import { resetSitePermissions } from '../../src/shared/browsingData'
import { createWorkspace } from '../../src/shared/workspace'

const rule = (url_pattern: string, ...blocked_types: string[]) => ({ url_pattern, blocked_types })

test('Autofill blocks follow exact and wildcard Chromium schemes, domains and ports', () => {
  const { changes, count, skippedFillBlocks } = profilePreferences(
    {
      autofill: {
        types_blocked: [
          rule('https://[*.]office.example', 'contact_info'),
          rule('https://office.example:443/*', 'payments'),
          rule('[*.]shop.example:8443', 'payments'),
          rule('https://EXAMPLE.net:443', 'contact_info'),
          rule('https://example.net:443/', 'payments'),
          rule('https://bücher.example:443', 'all'),
          rule('https://[::1]:8000', 'all'),
          rule('https://unused.test', 'travel', 'identity_docs'),
        ],
      },
    },
    {},
  )
  assert.equal(count, 6)
  assert.equal(skippedFillBlocks, false)
  const list = changes.fillBlocks!
  assert.deepEqual(list['https://example.net'], ['addresses', 'cards'])
  const matches = (url: string) =>
    (['addresses', 'cards', 'passwords'] as const).filter((key) => siteBlocksFill(list, url, key))
  assert.deepEqual(matches('https://office.example/account?a#b'), ['addresses', 'cards'])
  assert.deepEqual(matches('https://office.example./'), ['addresses', 'cards'])
  assert.deepEqual(matches('https://deep.test.office.example/'), ['addresses'])
  assert.deepEqual(matches('https://office.example:8080/'), ['addresses'])
  assert.deepEqual(matches('https://not-office.example/'), [])
  assert.deepEqual(matches('https://office.example.test/'), [])
  assert.deepEqual(matches('http://office.example/'), [])
  assert.deepEqual(matches('https://shop.example/'), [])
  assert.deepEqual(matches('https://shop.example:8443/'), ['cards'])
  assert.deepEqual(matches('https://xn--bcher-kva.example/'), ['addresses', 'cards'])
  assert.deepEqual(matches('https://[::1]:8000/'), ['addresses', 'cards'])
})

test('Autofill rules ignore unrelated values and never widen an unrecognized pattern', () => {
  assert.deepEqual(savedFillBlocks(undefined), { blocks: {}, skipped: false })
  for (const raw of [null, 1, {}, true])
    assert.deepEqual(savedFillBlocks(raw), { blocks: {}, skipped: true })
  for (const pattern of [
    'https://name@foo.example',
    'ftp://my.test',
    'https://*.test',
    'bad space',
    'https://host.test/secret',
    'https://host.test//*',
    '*not-a-domain',
    'https://example.test?data',
  ]) {
    assert.equal(fillPattern(pattern), undefined)
    assert.deepEqual(savedFillBlocks([rule(pattern, 'all')]), { blocks: {}, skipped: true })
  }
  assert.equal(fillPattern('https://*'), 'https://*:*')
  assert.equal(fillPattern('*://*/*'), '*')
  const { blocks, skipped } = savedFillBlocks([
    rule('my.test', 'all'),
    rule('my.test', 'contact_info'),
    rule('shop.test', 'travel'),
    null,
    { url_pattern: '*', blocked_types: 'contact_info' },
    { url_pattern: '*', blocked_types: Array(128).fill('payments') },
  ])
  assert.equal(skipped, true)
  assert.deepEqual(blocks, { '*://my.test:*': ['addresses', 'cards'] })
  assert.equal(siteBlocksFill(blocks, 'https://other.example', 'cards'), false)
})

test('removing a site block releases only that category and resetting site settings keeps global opt-outs', () => {
  const p = createWorkspace().profiles[0]
  p.disabledFill = ['cards']
  p.fillBlocks = savedFillBlocks([rule('*', 'all'), rule('shop.test', 'payments')]).blocks
  for (const key of ['addresses', 'cards'] as const)
    assert.equal(siteBlocksFill(p.fillBlocks, 'https://example.test', key), true)
  assert.equal(siteBlocksFill(p.fillBlocks, 'https://example.test', 'passwords'), false)
  removeFillBlock(p, '*', 'addresses')
  assert.deepEqual(p.fillBlocks['*'], ['cards'])
  removeFillBlock(p, '*', 'cards')
  assert.equal(siteBlocksFill(p.fillBlocks, 'https://shop.test', 'cards'), true)
  assert.equal(siteBlocksFill(p.fillBlocks, 'https://other.example', 'cards'), false)
  removeFillBlock(p, '*://shop.test:*', 'cards')
  assert.equal(p.fillBlocks, undefined)
  p.fillBlocks = { '*': ['addresses'] }
  resetSitePermissions(p)
  assert.equal(p.fillBlocks, undefined)
  assert.deepEqual(p.disabledFill, ['cards'])
})
