import test from 'node:test'
import assert from 'node:assert/strict'
import { pinNames, pinInput, plainLabel, bestPinName } from '../../src/shared/tidy'

test('local pin names separate the subject from publisher and navigation', () => {
  for (const [host, title, name] of [
    ['developer.apple.com', 'Foundation Models | Apple Developer Documentation', 'Foundation Models'],
    ['bbc.com', 'Climate - BBC News', 'Climate News'],
    ['company.atlassian.net', 'IT Career Paths - IT General - Confluence', 'IT Career Paths'],
    ['heroku.com', 'Personal apps | Heroku', 'Heroku'],
    ['design.example', 'Deltagere ‹ Grønne tanker — WordPress', 'Grønne tanker'],
    ['company.com', 'Company | Annual Report', 'Annual Report'],
    ['seattle.com', 'The Seattle Times', 'The Seattle Times'],
    ['山.example', '阿里山的四季 | 嘉義', '阿里山的四季'],
  ])
    assert.equal(pinNames({ host, title }).filtered, name)
  assert.deepEqual(
    pinInput({
      url: 'https://en.wikipedia.org/wiki/Jupiter?token=123#here',
      title: 'Jupiter - Wikipedia',
    }),
    { host: 'en.wikipedia.org', title: 'Jupiter' },
  )
  for (const url of ['arc://history', 'https://user:pass@example.org/', 'file:///Users/Person'])
    assert.equal(pinInput({ url, title: 'A page' }), undefined)
  assert.equal(pinInput({ url: 'https://example.org/a', title: 'example.org' }), undefined)
  assert.equal(plainLabel('🧑🏾‍💻\u202e\n🤓'), '🧑🏾‍💻 🤓')
  assert.equal(plainLabel('x'.repeat(200)), '')
  assert.equal(plainLabel(37), '')
  assert.deepEqual(
    pinNames({ host: 'company.com', title: 'Contact' }, { filtered: [], rewritten: 42 }),
    { filtered: 'Contact', rewritten: 'Contact' },
  )
})

test('the measured width of the pin wins, after comparing graphemes', () => {
  const names = { filtered: 'IIIIII', rewritten: 'WWW' }
  const measure = (s: string) => (s[0] === 'W' ? 30 : 24)
  assert.equal(bestPinName(names, 40, measure), 'WWW')
  assert.equal(bestPinName(names, 26, measure), 'IIIIII')
  assert.equal(bestPinName(names, 22, measure), 'IIIIII')
  assert.equal(bestPinName({ filtered: '🧑🏾‍💻', rewritten: 'WWW' }, 40, measure), '🧑🏾‍💻')
  assert.equal(bestPinName({ filtered: '', rewritten: 'short' }, 10, measure), 'short')
  const model = pinNames(
    { host: 'example.com', title: 'Data' },
    { filtered: 'Data & Statistics', rewritten: 'Data' },
  )
  assert.equal(
    bestPinName(model, 10, (s) => s.length),
    'Data',
  )
  assert.equal(
    bestPinName(model, 17, (s) => s.length),
    'Data & Statistics',
  )
})
