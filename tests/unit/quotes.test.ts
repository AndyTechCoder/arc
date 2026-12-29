import test from 'node:test'
import assert from 'node:assert/strict'
import { permitsQuote, quoteHTML, quoteURL } from '../../src/shared/quotes'

test('quote links keep anchors, replace old text directives and escape range delimiters', () => {
  assert.equal(
    quoteURL('https://example.org/a?x=1&utm_source=mail#heading:~:text=old', 'Hello, @Ada - 5%'),
    'https://example.org/a?x=1#heading:~:text=Hello%2C%20%40Ada%20%2D%205%25',
  )
  assert.equal(
    quoteURL('https://example.org/', '  One line.\n\nAnd another. '),
    'https://example.org/#:~:text=One%20line.,And%20another.',
  )
  assert.equal(quoteURL('https://example.org/', ' '), undefined)
  assert.ok(quoteURL('https://example.org/', '日本語💚')?.endsWith(encodeURIComponent('日本語💚')))
  assert.equal(quoteURL('https://example.org/', 'X\ud83d'), 'https://example.org/#:~:text=X%EF%BF%BD')
})
test('exclude editors and private app surfaces by domain, with inert clipboard markup', () => {
  for (const host of [
    'mail.google.com',
    'app.slack.com',
    'notion.so',
    'app.notion.com',
    'notion.site',
    'www.youtube.com',
    'youtu.be',
    'company.atlassian.net/wiki/page',
    'confluence.example.com',
  ]) {
    assert.equal(permitsQuote('https://' + host), false)
  }
  assert.ok(permitsQuote('https://notslack.com/'))
  assert.equal(permitsQuote('file:///a'), false)
  assert.equal(permitsQuote('https://me:password@example.org/'), false)
  const html = quoteHTML('<script>alert("a")</script>', '<img>', 'https://a.org/"b')
  assert.ok(html.includes('&lt;script&gt;'))
  assert.ok(!html.includes('<img>'))
  assert.ok(!html.includes('href="https://a.org/"b'))
})
