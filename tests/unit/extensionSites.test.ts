import test from 'node:test'
import assert from 'node:assert/strict'
import type { ExtensionInfo } from '../../src/shared/bridge'
import { extensionSiteGroups } from '../../src/shared/extensionSites'

function extension(name: string, hosts: string[], extra: Partial<ExtensionInfo> = {}): ExtensionInfo {
  return { id: name, name, hosts, path: '', version: '1', ...extra }
}

test('site review groups related hosts and counts an extension only once per domain', () => {
  const hosts = [
    'https://*.example.co.uk/*',
    'http://help.example.co.uk/help/*',
    'http://www.example.co.uk/*',
  ]
  const rows = [
    extension('Sites', [...hosts, hosts[0]]),
    extension('Map', ['*://example.co.uk/*', 'https://mail.host.uk/*']),
    extension('Off', ['https://x.example.com/*'], { disabled: true }),
  ]
  const all = extensionSiteGroups(rows, true)
  assert.deepEqual(
    all.map((g) => [g.domain, g.subdomains, g.requests.length]),
    [
      ['example.co.uk', true, 2],
      ['host.uk', false, 1],
    ],
  )
  assert.deepEqual(all[0].requests[0].patterns, hosts)
  const categories = extensionSiteGroups(rows, false)
  assert.deepEqual(
    categories.map((g) => [g.scope, g.requests.length]),
    [['specific', 2]],
  )
  assert.deepEqual(categories[0].requests[1].patterns, rows[1].hosts)
})

test('broad patterns, activeTab and other declarations are separate from per-site requests', () => {
  const rows = [
    extension('One', ['<all_urls>', 'file:///*'], { permissions: ['activeTab'] }),
    extension('Two', ['https://*/*', 'https://127.0.0.1/*', 'http://[::1]/*', 'https://localhost/*']),
    extension('Three', ['https://Blog.github.io/*', 'https://résumé.github.io/*']),
    extension('Four', [], { permissions: ['tabs'] }),
  ]
  const all = extensionSiteGroups(rows, true)
  assert.deepEqual(
    all.map((g) => g.scope),
    ['all', 'specific', 'specific', 'specific', 'specific', 'specific', 'click', 'other'],
  )
  assert.deepEqual(
    all[0].requests.map((r) => r.item.name),
    ['One', 'Two'],
  )
  assert.deepEqual(all.at(-1)?.requests[0].patterns, ['file:///*'])
  assert.deepEqual(
    all
      .filter((g) => g.domain)
      .map((g) => g.domain)
      .sort(),
    ['127.0.0.1', '[::1]', 'blog.github.io', 'localhost', 'xn--rsum-bpad.github.io'],
  )
})

test('the site review searches locally by extension, wildcard domain, hostname or pasted URL', () => {
  const rows = [
    extension('Travel', ['https://*.inn.test/book/*']),
    extension('Dining', ['https://dine.inn.test/*']),
    extension('Closest', ['https://notinn.test/*']),
    extension('General', ['*://*/*']),
  ]
  function search(query: string) {
    return extensionSiteGroups(rows, true, query).flatMap((g) => g.requests.map((r) => r.item.name))
  }
  assert.deepEqual(search('  tRaV  '), ['Travel'])
  assert.deepEqual(search('*.inn.test'), ['Travel'])
  assert.deepEqual(search('inn.test'), ['General', 'Travel', 'Dining'])
  assert.deepEqual(search('https://stay.inn.test/book/day'), ['General', 'Travel'])
  assert.deepEqual(search('inn.test.test'), ['General'])
  assert.deepEqual(search('notinn.test'), ['General', 'Closest'])
})
