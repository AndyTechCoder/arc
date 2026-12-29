import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace } from '../../src/shared/workspace'
import {
  contentDetails,
  contentOrigin,
  contentRule,
  contentOwners,
  contentResult,
  contentKey,
  editRules,
  maxRules,
  ruleCount,
  validContentRules,
  type ContentRules,
} from '../../src/shared/extensionContent'

test('extension match patterns have a required whole-site path and use scheme-specific ports', () => {
  const parsed = (primaryPattern: string) =>
    contentRule('images', { primaryPattern, setting: 'block' }).primary
  for (const [input, scope] of [
    ['https://work.example/*', 'https://work.example'],
    ['http://*.work.example/*', 'http://[*.]work.example:80'],
    ['https://*.work.example:*/*', 'https://[*.]work.example:*'],
    ['*://*.work.example/*', '*://[*.]work.example:*'],
    ['https://[::1]:8080/*', 'https://[::1]:8080'],
    ['*://localhost:5000/*', '*://localhost:5000'],
    ['*://*/*', '*'],
    ['<all_urls>', '*'],
    ['https://*/*', 'https://*:443'],
  ])
    assert.equal(parsed(input), scope)
  for (const value of [
    '*',
    '[*.]work.example',
    'https://work.example/',
    'http://user@host/*',
    'file:///path/*',
    'ftp://work.example/*',
    'https://[*.]test/*',
    'https://*.127.0.0.1/*',
    'https://work.example/path/*',
    'https://example.test?host=example.com/*',
    'chrome://settings/*',
    'https://*.example.com:65536/*',
    'https://*/path/../*',
    'https://x/*/*',
    '*://*.*/*',
  ])
    assert.throws(() => parsed(value), Error, value)
})

test('rules exempt only their own extension, and changes do not replace user decisions', () => {
  const apply = (rules: ContentRules, primaryPattern: string, setting: string) =>
    editRules(rules, 'javascript', contentRule('javascript', { primaryPattern, setting }))
  let rules = apply({}, '<all_urls>', 'block')
  rules = apply(rules, 'https://*.work.example:*/*', 'allow')
  rules = apply(rules, 'https://*.work.example/*', 'block')
  rules = apply(rules, 'https://editor.work.example/*', 'allow')
  const timer = { name: 'Timer', rules }
  const other = { name: 'Second', rules: apply({}, '*://*/*', 'block') }
  const profile = createWorkspace().profiles[0]
  const origin = 'https://editor.work.example'
  const result = (url: string, extensions = [timer]) =>
    contentResult(profile, url, 'javascript', contentOwners(extensions, url)).setting
  assert.equal(result('https://work.example'), 'block')
  assert.equal(result('https://a.work.example'), 'block')
  assert.equal(result('https://a.work.example:5000'), 'allow')
  assert.equal(result('http://a.work.example:5000'), 'block')
  assert.equal(result(origin), 'allow')
  assert.equal(result(origin, [timer, other]), 'block')
  assert.equal(result('https://other.example'), 'block')
  assert.equal(result('https://other.example', []), 'allow')
  profile.sites[origin] = { permissions: { javascript: 'deny' } }
  assert.equal(result(origin), 'block')
  assert.deepEqual(contentOwners([timer, other], origin), { javascript: ['Second'] })
  assert.deepEqual(contentOwners([timer, other], 'https://work.example'), {
    javascript: ['Timer', 'Second'],
  })
  assert.deepEqual(contentOwners([timer, other], 'arc://settings'), {})
  const without = editRules({ ...rules, images: { '*': true } }, 'javascript')
  assert.deepEqual(without, { images: { '*': true } })
  assert.equal(ruleCount(rules), 4)
  assert.equal(apply(rules, 'https://editor.work.example:443/*', 'allow'), rules)
})

test('limit scope to a regular web Profile and never elevate site permissions', () => {
  const pattern = { primaryPattern: '<all_urls>' }
  const primaryUrl = 'https://work.example/boards'
  assert.equal(contentKey('automaticDownloads'), 'automatic-downloads')
  assert.equal(contentKey('camera'), 'media:video')
  assert.equal(
    contentOrigin({ primaryUrl, secondaryUrl: 'https://work.example/other' }),
    'https://work.example',
  )
  assert.throws(() => contentKey('constructor'))
  assert.throws(() => contentKey('cookies'))
  assert.throws(() => contentOrigin({ primaryUrl, secondaryUrl: 'https://tracker.example/' }))
  assert.throws(() => contentOrigin({ primaryUrl: 'file:///home' }))
  assert.throws(() => contentOrigin({ primaryUrl, incognito: true }))
  assert.throws(() =>
    contentRule('images', {
      ...pattern,
      setting: 'block',
      secondaryPattern: 'https://iframe.example/*',
    }),
  )
  for (const details of [
    undefined,
    null,
    12,
    [],
    { scope: 'incognito_session_only' },
    { resourceIdentifier: {} },
  ])
    assert.throws(() => contentDetails(details))
  for (const kind of [
    'location',
    'microphone',
    'notifications',
    'camera',
    'automaticDownloads',
    'clipboard',
  ] as const) {
    assert.throws(() => contentRule(kind, { ...pattern, setting: 'allow' }))
    assert.deepEqual(contentRule(kind, { ...pattern, setting: 'ask' }), { primary: '*', block: false })
    assert.deepEqual(contentRule(kind, { ...pattern, setting: 'block' }), { primary: '*', block: true })
  }
  const items = Object.fromEntries(
    Array.from({ length: maxRules }, (_, i) => ['https://host' + i + '.test', true]),
  )
  assert.throws(
    () => editRules({ javascript: items }, 'sound', { primary: '*', block: true }),
    /Too many/,
  )
  assert.equal(
    ruleCount(
      editRules({ javascript: items }, 'javascript', { primary: 'https://host5.test', block: false }),
    ),
    maxRules,
  )
})

test('restoring site restrictions checks category, pattern, count and the type of the rule', () => {
  let rules = {}
  for (const primaryPattern of [
    '*://*.example.com/*',
    'https://example.com/*',
    'http://[::1]:81/*',
    '<all_urls>',
    'http://127.0.0.1:*/*',
  ]) {
    rules = editRules(
      rules,
      'javascript',
      contentRule('javascript', { primaryPattern, setting: 'block' }),
    )
  }
  assert.equal(validContentRules(rules), true)
  assert.equal(validContentRules({ sound: { '*': false } }), true)
  for (const invalid of [
    null,
    undefined,
    1,
    '',
    [],
    { javascript: [] },
    { 'media:midi': {} },
    { constructor: { '*': true } },
    { images: { '*': 'false' } },
    { sound: { 'http://exAmple.org': true } },
    { popups: { '\n': true } },
    { javascript: { 'https://example.org/private/': false } },
    { camera: { '*': true } },
    {
      sound: Object.fromEntries(
        Array.from({ length: maxRules + 1 }, (_, i) => ['https://s' + i + '.example', true]),
      ),
    },
  ])
    assert.equal(validContentRules(invalid), false)
})
