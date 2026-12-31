import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { faviconRequest } from '../../src/main/extensionFaviconRequest'
import { optionalRights } from '../../src/shared/extensionRights'

const id = 'a'.repeat(32)
const origin = 'chrome-extension://' + id
const page = 'https://shop.example:8443/product?buy=2&name=flowers'
const base = origin + '/_favicon/?pageUrl='
const request = {
  url: base + encodeURIComponent(page),
  initiatorOrigin: origin,
  method: 'GET',
  resourceType: 'image',
} as const

test('extension favicon requests keep the exact local key and limit fallback to that origin', () => {
  assert.deepEqual(faviconRequest(request), { id, origin, page, size: 16, fallback: undefined })
  assert.deepEqual(
    faviconRequest({
      ...request,
      resourceType: 'xhr',
      url: request.url + '&size=32&fallbackToHost=1&iconUrl=https://another.example/',
    }),
    { id, origin, page, size: 32, fallback: 'https://shop.example:8443' },
  )
  assert.deepEqual(optionalRights({ manifest_version: 3, optional_permissions: ['favicon'] }), [
    'favicon',
  ])
  assert.deepEqual(optionalRights({ manifest_version: 2, optional_permissions: ['favicon'] }), [])
})

test('an extension favicon request must come from the same package and describe one ordinary site URL', () => {
  for (const initiatorOrigin of [
    undefined,
    'null',
    'https://shop.example',
    'chrome-extension://' + 'b'.repeat(32),
    origin + '.test',
  ])
    assert.equal(faviconRequest({ ...request, initiatorOrigin }), undefined)
  for (const resourceType of ['mainFrame', 'subFrame', 'script', 'other'] as const)
    assert.equal(faviconRequest({ ...request, resourceType }), undefined)
  for (const method of ['POST', 'PUT', 'DELETE', 'HEAD'])
    assert.equal(faviconRequest({ ...request, method }), undefined)
  for (const name of [
    'file:///private.txt',
    'data:text/html,test',
    'http://name:secret@example.com',
    'chrome://settings/',
    'about:blank',
    '',
  ])
    assert.equal(faviconRequest({ ...request, url: base + encodeURIComponent(name) }), undefined)
  for (const params of [
    '&size=+1',
    '&size=257',
    '&size=1.5',
    '&size=0',
    '&fallbackToHost=2',
    '&fallbackToHost=1&fallbackToHost=0',
    '&pageUrl=https://different.example/',
  ])
    assert.equal(faviconRequest({ ...request, url: request.url + params }), undefined)
})
