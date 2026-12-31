import test from 'node:test'
import assert from 'node:assert/strict'
import type { Session } from 'electron'
import { linkPreloading, preloadOrigin } from '../../src/main/linkPreloading'
import { resetBrowserSettings } from '../../src/shared/browsingData'
import { createWorkspace } from '../../src/shared/workspace'

const page = 'https://news.example.org/daily'
const target = 'https://photos.example.org/gallery?view=cards#dogs'

test('preloading keeps only the origin and uses private suffix boundaries', () => {
  assert.equal(preloadOrigin('standard', page, target), 'https://photos.example.org')
  assert.equal(preloadOrigin('standard', page, 'https://different.example.com/'), undefined)
  assert.equal(preloadOrigin('standard', 'https://a.github.io/', 'https://b.github.io/'), undefined)
  assert.equal(
    preloadOrigin('extended', 'https://a.github.io/', 'https://b.github.io/'),
    'https://b.github.io',
  )
  assert.equal(preloadOrigin(undefined, page, target), undefined)
  assert.equal(preloadOrigin('off', page, target), undefined)
  for (const bad of [
    page,
    'http://example.org',
    'https://user@a.example.org/',
    'https://bank.example.org:8443/path',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://intranet/',
    'https://printer.local/',
    'https://login.example.org/logout',
    'https://a.example.org/?access_token=123',
    'chrome-extension://extension/',
    'file:///local',
    'data:text/plain,abc',
  ]) {
    assert.equal(preloadOrigin('extended', page, bad), undefined, bad)
    if (bad !== page) assert.equal(preloadOrigin('extended', bad, target), undefined, bad)
  }
  const profile = createWorkspace().profiles[0]
  profile.preloadPages = 'extended'
  resetBrowserSettings(profile)
  assert.equal(profile.preloadPages, undefined)
})

function fixture() {
  const hosts: string[] = []
  const warmed: string[] = []
  const policy = { proxy: 'DIRECT', addresses: ['93.184.216.34'], afterLookup: () => {} }
  const session = {
    resolveProxy: async () => policy.proxy,
    resolveHost: async (host: string) => {
      hosts.push(host)
      policy.afterLookup()
      return { endpoints: policy.addresses.map((address) => ({ address })) }
    },
    preconnect: ({ url }: Electron.PreconnectOptions) => warmed.push(url),
  } as unknown as Session
  return { hosts, warmed, session, policy }
}

test('a keyboard target, a brief hover, a proxy, private DNS or a changed page sends no connection hint', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { session, policy, hosts, warmed } = fixture()
  let selected: { page: string; level: 'extended' } | undefined = { page, level: 'extended' }
  const links = linkPreloading(session, () => selected)
  const hover = (label: string) => {
    links.move()
    links.target('https://' + label + '.example.org/')
    t.mock.timers.tick(200)
    return new Promise<void>((resolve) => setImmediate(resolve))
  }
  links.target(target)
  t.mock.timers.tick(350)
  links.move()
  links.target(target)
  t.mock.timers.tick(199)
  links.cancel()
  t.mock.timers.tick(500)
  policy.proxy = 'PROXY company.example:8080'
  await hover('proxy')
  assert.deepEqual(hosts, [])
  policy.proxy = 'DIRECT'
  policy.addresses = []
  await hover('none')
  policy.addresses = ['93.184.216.34', '192.168.8.8']
  await hover('mixed')
  policy.addresses = ['93.184.216.34']
  policy.afterLookup = () => {
    selected = { page: page + '?new', level: 'extended' }
  }
  await hover('moved')
  policy.afterLookup = () => {
    selected = undefined
  }
  await hover('disabled')
  await hover('gone')
  assert.equal(hosts.length, 4)
  assert.deepEqual(warmed, [])
})

test('the speculative connection budget expires and stays local to the partition', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const one = fixture()
  const two = fixture()
  const over = async (session: Session, index: number) => {
    const link = linkPreloading(session, () => ({ level: 'standard', page }))
    link.move()
    link.target('https://site' + index + '.example.org/')
    t.mock.timers.tick(200)
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  for (const index of [0, 0, 1, 2, 3, 4, 5, 6]) await over(one.session, index)
  assert.equal(one.hosts.length, 6)
  assert.equal(one.warmed.length, 6)
  await over(two.session, 0)
  assert.equal(two.warmed.length, 1)
  t.mock.timers.tick(30000)
  await over(one.session, 0)
  assert.equal(one.warmed.length, 7)
})

test('a late native move can warm only a still-hovered link after the pointer settles', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { session, hosts, warmed } = fixture()
  const checked: string[] = []
  let hovered = false
  const link = linkPreloading(
    session,
    () => ({ level: 'standard', page }),
    async (origin) => {
      checked.push(origin)
      return hovered
    },
  )
  const settle = async (ms = 200) => {
    t.mock.timers.tick(ms)
    await new Promise<void>((ok) => setImmediate(ok))
  }
  // Focus alone, an expired target and an unrelated move all stay local.
  link.target(target)
  await settle(400)
  link.move()
  await settle()
  assert.deepEqual(checked, [])
  link.cancel()
  link.target(target)
  await settle(130)
  link.move()
  await settle()
  assert.deepEqual(checked, ['https://photos.example.org'])
  assert.deepEqual(hosts, [])
  hovered = true
  link.cancel()
  link.target(target)
  await settle(130)
  link.move()
  await settle(140)
  link.move()
  await settle(199)
  assert.deepEqual(hosts, [])
  await settle(1)
  assert.deepEqual(hosts, ['photos.example.org'])
  assert.deepEqual(warmed, ['https://photos.example.org'])
})
