import test from 'node:test'
import assert from 'node:assert/strict'
import { notePreview, noteLink } from '../../src/shared/noteMarkup'

test('pasting a web address on a Note label round trips escaped punctuation without changing the address', () => {
  const title = 'Garden [north] \\ guide'
  const url = 'https://garden.example/wiki/Rome_(Italy)?a=%28&b=1#(visit)'
  const markdown = noteLink(title, ' ' + url + '\n')!
  assert.equal(
    markdown,
    '[Garden \\[north\\] \\\\ guide](https://garden.example/wiki/Rome_\\(Italy\\)?a=%28&b=1#\\(visit\\))',
  )
  assert.deepEqual(notePreview('## ' + markdown + ' **now**'), [
    { tag: 'h2', runs: [{ kind: 'link', url, text: title }, ' ', { kind: 'bold', text: 'now' }] },
  ])
  assert.deepEqual(notePreview('[Rome](https://garden.example/wiki/Rome_(city))!')?.[0].runs, [
    { kind: 'link', text: 'Rome', url: 'https://garden.example/wiki/Rome_(city)' },
    '!',
  ])
})

test('ordinary text, images, HTML and non-web URLs never get an active Note link', () => {
  for (const value of [
    'not a URL',
    'file:///local',
    'https://first.example\nhttps://second.example',
    'https://user:pass@example.org/',
    'arc://settings',
    'javascript:alert(1)',
    'data:text/html,test',
    'https://example.test/a\u202eb',
    'https://example.test/a b',
  ]) {
    assert.equal(noteLink('click', value), undefined)
    assert.ok(
      notePreview('[click](' + value + ')')?.every((line) =>
        line.runs.every((run) => typeof run === 'string' || run.kind !== 'link'),
      ),
    )
  }
  for (const title of ['', ' ', 'Line\nnext'])
    assert.equal(noteLink(title, 'https://example.test/'), undefined)
  for (const line of [
    '![picture](https://example.org/i.png)',
    '<img src="https://example.org/">',
    '**missing',
    '\x60unfinished',
    '[extra](<https://example.test/a>suffix)',
    '[open](<https://example.test/)',
    '[unsafe](<https://abc:pass@example.test/>)',
    '[local](<file:///path(1)>)',
    '[script](<javascript:alert(1)>)',
    '[unfinished',
  ]) {
    assert.deepEqual(notePreview(line)?.[0].runs, [line])
  }
  assert.deepEqual(notePreview('\x60[plain](https://example.org/)\x60')?.[0].runs, [
    { kind: 'code', text: '[plain](https://example.org/)' },
  ])
})

test('Note preview keeps list text, line breaks and unclosed markers and bounds very dense documents', () => {
  assert.deepEqual(notePreview('# Title\r\n- _one_\r\n\r\n**'), [
    { tag: 'h1', runs: ['Title'] },
    { tag: 'div', runs: ['• ', { kind: 'italic', text: 'one' }] },
    { tag: 'div', runs: [] },
    { tag: 'div', runs: ['**'] },
  ])
  for (const raw of ['['.repeat(1_000_000), '[a](https://'.repeat(65000)]) {
    assert.deepEqual(notePreview(raw)?.[0].runs, [raw])
  }
  assert.equal(notePreview('\n'.repeat(100_000)), undefined)
  assert.equal(notePreview('_a_ '.repeat(50_000)), undefined)
})
