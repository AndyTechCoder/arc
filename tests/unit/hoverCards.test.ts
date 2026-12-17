import test from 'node:test'
import assert from 'node:assert/strict'
import { publicAddress, publicPreviewURL, previewResource } from '../../src/main/publicPreview'
import { extractPassage, localAnswer } from '../../src/main/answerContent'
import { automaticPreview, previewText } from '../../src/shared/hoverCard'

test('only dedicated anchors on Google, X or Hacker News get automatic previews', () => {
  assert.match(automaticPreview('www.google.com'), /#search a/)
  assert.match(automaticPreview('news.ycombinator.com'), /titleline/)
  assert.match(automaticPreview('twitter.com'), /tweetText/)
  assert.equal(automaticPreview('x.com'), automaticPreview('twitter.com'))
  for (const domain of [
    'notx.com',
    'google.com.example.org',
    'accounts.google.com',
    'hackernews.com',
    'example.com',
  ])
    assert.equal(automaticPreview(domain), '')
})
test('a speculative request must have a public name and a globally routable address', () => {
  for (const ip of [
    '0.0.0.0',
    '10.10.4.5',
    '100.112.0.1',
    '127.255.255.255',
    '169.254.169.254',
    '172.19.17.1',
    '192.168.1.26',
    '198.18.0.1',
    '203.0.113.11',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'ff02::1',
    'fd12:3456:789a:1::1',
    '::ffff:192.168.0.1',
    'fe80::1234',
    '2001:db8::1',
    '2002:c000:204::',
    '64:ff9b::1',
    'localhost',
  ])
    assert.equal(publicAddress(ip), false, ip)
  for (const ip of ['8.8.4.4', '1.1.1.1', '2606:4700:4700::1111'])
    assert.equal(publicAddress(ip), true, ip)
  for (const url of [
    'file:///foo',
    'http://2130706433/foo',
    'https://[::ffff:192.168.1.1]',
    'https://office.local/dir',
    'https://example.com:8090',
    'http://host',
    'https://person@example.org/',
    'https://example.org/Sign-Out?a=1',
    'https://app.example.org/?action=%64elete',
    'https://example.org/auth?token=ss',
    'https://foo.arpa/',
    'https://127.1',
    'https://foo.invalid',
    'https://example.org/opt_out/',
    'https://example.org/%zz',
  ])
    assert.equal(publicPreviewURL(url), undefined, url)
  assert.equal(
    publicPreviewURL('http://news.ycombinator.com/item?id=2#reply')?.href,
    'https://news.ycombinator.com/item?id=2',
  )
})
test('skip proxy-only destinations, mixed DNS answers, other-origin pictures and canceled reads', async () => {
  let lookups = 0
  let mode = 'PROXY proxy:443'
  const session = {
    resolveProxy: async () => mode,
    resolveHost: async () => {
      lookups++
      return {
        endpoints: [
          { address: '1.1.1.1', family: 'ipv4' },
          { address: '127.0.0.1', family: 'ipv4' },
        ],
      }
    },
  } as unknown as Electron.Session
  const url = 'https://example.org/'
  const signal = AbortSignal.timeout(1000)
  assert.equal(await previewResource(session, url, signal), undefined)
  mode = 'DIRECT'
  assert.equal(await previewResource(session, url, AbortSignal.abort()), undefined)
  assert.equal(
    await previewResource(session, url, signal, { origin: 'https://news.example.org', limit: 1024 }),
    undefined,
  )
  assert.equal(lookups, 0)
  assert.equal(await previewResource(session, url, signal), undefined)
  assert.equal(lookups, 1)
})
const address = new URL('https://story.example.org/travel')
const article =
  '<title>City guides</title><meta property="og:title" content="Rome &amp; the Tiber"><meta name="description" content="Roam the city by bike or on foot."><meta property="og:image" content="/picture.jpg"><link rel="icon" href="https://tracker.example.com/x.png"><body><nav><p>Do not include these navigation links.</p></nav><p>More unrelated links outside the article.</p><article><p>The <i>gardens</i> are open to the public.<script>Injected</script></p><p data-nosnippet>A sentence the author excluded.</p><p>Guides meet at the gate.<span hidden>Another hidden thing.</span></p></article>'
test('public preview extracts inline text and respects snippet and image restrictions', () => {
  const parsed = extractPassage(address, article)!
  assert.equal(parsed.image, 'https://story.example.org/picture.jpg')
  assert.equal(parsed.favicon, undefined)
  assert.equal(parsed.passage.title, 'Rome & the Tiber')
  assert.deepEqual(parsed.passage.text, [
    'The gardens are open to the public.',
    'Guides meet at the gate.',
  ])
  assert.equal(
    extractPassage(address, '<meta name="robots" content="index, nosnippet">' + article),
    undefined,
  )
  assert.equal(extractPassage(address, '<title>Access Denied</title>'), undefined)
  const same = localAnswer('https://example.org', address.href, parsed.passage)
  assert.deepEqual(same, { kind: 'small', title: 'Rome & the Tiber' })
  const fallback = localAnswer('https://x.com', address.href, parsed.passage, {
    quickSummary: 'not trusted',
    details: [{ info: 'ignored' }],
  })
  assert.equal(fallback.kind, 'answer')
  assert.equal(fallback.details[0].info, 'Roam the city by bike or on foot.')
})
test('valid local responses retain the label, symbol and answer, inaccessible pages say so', () => {
  const { passage } = extractPassage(address, article)!
  const source = 'https://www.google.com/'
  assert.deepEqual(localAnswer(source, address.href, passage, { blocked: true }), { kind: 'blocked' })
  const answer = localAnswer(source, address.href, passage, {
    blocked: false,
    quickSummary: 'A day in Rome',
    details: [
      { icon: 'paperplane', label: 'Meet', info: 'Guides meet at the garden gate.' },
      { icon: 'pencil', label: 'Travel:', info: 'Walk or bike through the city.' },
    ],
  })
  assert.equal(answer.kind, 'answer')
  assert.equal(
    previewText(answer, address.href),
    'A day in Rome\n✈️ Meet: Guides meet at the garden gate.\n✏️ Travel: Walk or bike through the city.\nSummary by Arc Rebuilt\nhttps://story.example.org/travel',
  )
})

test('fallback ranks a question-specific statement ahead of introductions and section titles', () => {
  const doc = extractPassage(
    address,
    article +
      '<article><h2>Our new section for pond boat rentals</h2><p>The park rents rowing boats at the small pond in summer.</p></article>',
  )!
  const preview = localAnswer(
    'https://www.google.com',
    address.href,
    doc.passage,
    undefined,
    'Can I rent boats on the pond?',
  )
  assert.equal(preview.kind, 'answer')
  assert.equal(preview.details[0].info, 'The park rents rowing boats at the small pond in summer.')
  assert.ok(!JSON.stringify(preview).includes('Our new section'))
})
