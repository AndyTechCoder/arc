import assert from 'node:assert/strict'
import test from 'node:test'
import { linkMetadata, limitedBody } from '../../src/shared/linkMetadata'

const page = new URL('https://example.com/press/news.html')
test('a pasted link prefers Open Graph fields and resolves only same-origin artwork', () => {
  const meta = linkMetadata(
    page,
    `<!doctype html><head><title>Fallback</title><meta property="og:title" content="First &amp;   last">
 <meta name="description" content="Short"><meta name="OG:DESCRIPTION" content="Longer">
 <base href="/media/"><meta property="og:image" content="photo.png#hero">
 <link href="../icon.jpg" rel="shortcut icon"></head><body><meta property="og:title" content="untrusted">`,
  )
  assert.deepEqual(meta, {
    title: 'First & last',
    description: 'Longer',
    image: 'https://example.com/media/photo.png',
    favicon: 'https://example.com/icon.jpg',
  })
})
test('cross-origin, credentialed and non-web artwork and unrelated tags are ignored', () => {
  const meta = linkMetadata(
    page,
    `<title>\u202e  A &amp; B  </title><link rel="icon" href="file:///tmp/photo">
 <meta property="og:image" content="//example.net/test"><meta property="twitter:image" content="https://alice@example.com/private">
 <body><link rel="icon" href="/fav.png"><script>alert(1)</script>`,
  )
  assert.equal(meta.title, 'A & B')
  assert.equal(meta.image, undefined)
  assert.equal(meta.favicon, undefined)
  assert.equal(
    linkMetadata(
      page,
      '<base href="https://example.net/"><meta property="og:image" content="photo.png">',
    ).image,
    undefined,
  )
  assert.equal(
    linkMetadata(page, '<meta property="og:image" content="https://example.com:4242/a">').image,
    undefined,
  )
})
test('link preview responses have decoded byte limits even with a false length', async () => {
  const res = () => new Response('abcdef', { headers: { 'Content-Length': '2' } })
  assert.equal(await limitedBody(res(), 5), undefined)
  assert.deepEqual(await limitedBody(res(), 5, true), new TextEncoder().encode('abcde'))
  assert.deepEqual(await limitedBody(res(), 6), new TextEncoder().encode('abcdef'))
  assert.equal(await limitedBody(new Response('', { status: 404 }), 32), undefined)
})
