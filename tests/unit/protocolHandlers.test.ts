import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
import { createWorkspace } from '../../src/shared/workspace'
import { settingsEntry, settingsRoute } from '../../src/shared/browserSettings'
import {
  canRegisterHandler,
  defaultHandler,
  handleProtocol,
  handlerLink,
  handlerTemplate,
  registerHandler,
  registeredHandlers,
  removeHandler,
} from '../../src/shared/protocolHandlers'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'

const origin = 'https://post.example'
const next = 'https://second.example:8443'
const url = origin + '/write?first=%s&second=%s'
const address = 'mailto:test@example.test?subject=Folder%20%26%20tabs#today'

test('protocol handlers require a trustworthy origin, a permitted scheme and a real placeholder', () => {
  assert.equal(settingsEntry('handlers').url, 'arc://settings/handlers')
  assert.equal(settingsRoute('arc://settings/content/handlers'), undefined)
  for (const name of [
    'http',
    'https',
    'file',
    'javascript',
    'web+',
    'web+1',
    'web+a1',
    'arc',
    'arc-file',
    'chrome-extension',
    'data',
    'MAILTO',
    'web+💧',
  ]) {
    assert.equal(handlerTemplate(origin, name, url), undefined, name)
  }
  for (const name of ['mailto', 'webcal', 'web+maps', 'sms']) {
    assert.equal(handlerTemplate(origin, name, url), url)
    for (const text of [
      '%s',
      '//post.example/%s',
      next + '/%s',
      'https://me@post.example/%s',
      origin + '/%25s',
      origin + '/%s/..',
      origin + '/%s%00',
      origin + '/a\n%s',
    ]) {
      assert.equal(handlerTemplate(origin, name, text), undefined, text)
    }
  }
  assert.equal(handlerTemplate('http://post.example', 'mailto', 'http://post.example/?%s'), undefined)
  const local = 'http://127.0.0.1:8080'
  assert.equal(handlerTemplate(local, 'web+maps', local + '/#%s'), local + '/#%s')
  for (const href of [
    'webcal://name:secret@site.example/foo',
    'mailto:one%00',
    'mailto:test\n',
    'web+map://x:80/',
    'https://other.example/',
    'file:///tmp/x',
  ]) {
    assert.equal(handlerLink(href), undefined)
  }
})

test('only the chosen provider receives a serialized link, once, in its Profile', () => {
  const base = createWorkspace().profiles[0]
  base.sites[origin] = { zoom: 1.2 }
  const a = produce(base, (p) => registerHandler(p, origin, 'mailto', url, true))
  assert.equal(handleProtocol(a, address), url.replace('%s', encodeURIComponent(address)))
  assert.equal(handleProtocol(a, 'tel:123'), undefined)
  assert.equal(handleProtocol(base, address), undefined)
  const b = produce(a, (p) => registerHandler(p, next, 'mailto', next + '/%s', true))
  assert.equal(defaultHandler(b, 'mailto')?.origin, next)
  assert.equal(b.sites[origin].handlers?.[0].state, 'allowed')
  assert.equal(handleProtocol(b, address), next + '/' + encodeURIComponent(address))
  assert.equal(handleProtocol({ ...b, blockProtocolHandlers: true }, address), undefined)
  const c = produce(b, (p) => removeHandler(p, next, 'mailto'))
  assert.equal(handleProtocol(c, address), undefined)
  assert.equal(c.sites[next], undefined)
  const d = produce(c, (p) => registerHandler(p, origin, 'mailto', url, true))
  assert.equal(defaultHandler(d, 'mailto')?.origin, origin)
  const e = produce(d, (p) => removeHandler(p, origin, 'mailto'))
  assert.deepEqual(e.sites[origin], { zoom: 1.2 })
})

test('blocks keep no template, survive path changes and do not override the chosen provider', () => {
  const p = createWorkspace().profiles[0]
  registerHandler(p, next, 'mailto', next + '/%s', true)
  registerHandler(p, origin, 'mailto', url, false)
  assert.deepEqual(p.sites[origin].handlers, [{ scheme: 'mailto', state: 'blocked' }])
  assert.equal(canRegisterHandler(p, origin, 'mailto', origin + '/?%s'), false)
  assert.equal(defaultHandler(p, 'mailto')?.origin, next)
  assert.equal(canRegisterHandler(p, origin, 'webcal', url), true)
  p.sites[next].handlers = [{ scheme: 'mailto', state: 'default', url }]
  assert.equal(handleProtocol(p, address), undefined)
})

test('switching keeps ignored sites and inactive providers, not web app grants or policy entries', () => {
  const saved = { protocol: 'mailto', url, default: true, is_confirmed: true }
  const registered = [
    saved,
    saved,
    { ...saved, protocol: 'sms', extension_id: 'external' },
    { ...saved, protocol: 'tel', app_id: 'external' },
    { ...saved, protocol: 'https' },
    { ...saved, protocol: 'web+calendar', is_confirmed: false },
    { ...saved, url: 'http://outside.test/%s' },
    { ...saved, url: next + '/%s' },
  ]
  const prefs = {
    custom_handlers: {
      enabled: false,
      registered_protocol_handlers: registered,
      ignored_protocol_handlers: [{ protocol: 'mailto', url: next + '/old?%s' }],
      policy: { registered_protocol_handlers: [{ ...saved, protocol: 'web+maps' }] },
    },
  }
  const { changes } = profilePreferences(prefs, {})
  assert.equal(changes.blockProtocolHandlers, true)
  const profile = { ...createWorkspace().profiles[0], ...changes, blockProtocolHandlers: false }
  assert.deepEqual(registeredHandlers(profile), [
    { origin: next, scheme: 'mailto', state: 'blocked' },
    { origin, scheme: 'mailto', state: 'allowed', url },
  ])
  assert.equal(handleProtocol(profile, address), undefined)
  registerHandler(profile, origin, 'mailto', url, true)
  assert.equal(handleProtocol(profile, address), url.replace('%s', encodeURIComponent(address)))
})
