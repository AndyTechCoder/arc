import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appendRules,
  compilePageRules,
  compound,
  manifestPageRules,
  ruleIds,
} from '../../src/main/pageRules'

const page = (value: object) => ({ instanceType: 'declarativeContent.PageStateMatcher', ...value })
const show = { instanceType: 'declarativeContent.ShowAction' }
const rule = { conditions: [page({})], actions: [show] }
const url = new URL('https://maps.example.org:5001/rail?city=Rome')
const rgba = (size: number, color: number) => Buffer.alloc(size * size * 4, color).toString('base64')
const icon = (imageData: object) => ({ instanceType: 'declarativeContent.SetIcon', imageData })
const compile = (values: unknown[], bookmarks = false) =>
  compilePageRules(appendRules([], values), bookmarks, (size, bytes) => size + ':' + bytes[0])

test('page rules allocate IDs after all explicit names and reject a malformed batch intact', () => {
  const rows = appendRules([], [rule, { ...rule, id: '_0_' }, { ...rule, priority: 0 }])
  assert.deepEqual(
    rows.map(({ id, priority }) => [id, priority]),
    [
      ['_1_', 100],
      ['_0_', 100],
      ['_2_', 0],
    ],
  )
  assert.throws(
    () =>
      appendRules(rows, [
        { ...rule, id: 'match' },
        { ...rule, id: '_0_' },
      ]),
    /duplicate/i,
  )
  assert.equal(rows.length, 3)
  assert.deepEqual(ruleIds(['a', 'a', 'b']), new Set(['a', 'b']))
  assert.throws(() => ruleIds(['valid', {}]))
  for (const entry of [
    { ...rule, tags: ['A', false] },
    { ...rule, id: 3 },
    { ...rule, priority: 1.6 },
    { ...rule, actions: [] },
    { ...rule, conditions: [] },
    { ...rule, extra: 1 },
  ]) {
    assert.throws(() => appendRules(rows, [entry]))
  }
})

test('the page must match every part of one alternative without inferring denied bookmark state', () => {
  const conditional = {
    ...rule,
    conditions: [
      page({
        pageUrl: {
          hostSuffix: '.example.org',
          ports: [[5000, 5002]],
          queryPrefix: 'city=',
          pathPrefix: '/ra',
          originAndPathMatches: 'rail$',
        },
        css: ['a', 'button'],
        isBookmarked: false,
      }),
      page({ pageUrl: { hostEquals: 'maps.test', schemes: ['https'] } }),
    ],
  }
  assert.throws(() => compile([conditional]), /bookmarks/)
  const rules = compile([conditional], true)
  const both = new Set(['a', 'button'])
  assert.deepEqual(rules.select(url, undefined, new Set())(both), {})
  assert.deepEqual(rules.select(url, true, new Set())(both), {})
  assert.deepEqual(rules.select(url, false, new Set())(new Set(['a'])), {})
  assert.deepEqual(rules.select(url, false, new Set())(both), { show: true })
  assert.deepEqual(rules.select(new URL('https://maps.test'), undefined, new Set())(new Set()), {
    show: true,
  })
  assert.deepEqual(rules.select(new URL('http://maps.test'), undefined, new Set())(both), {})
})

test('the highest priority matched icon uses the nearest 2× image and leaves ShowAction independent', () => {
  const rules = compile([
    { ...rule, actions: [icon({ 32: rgba(32, 5) })] },
    {
      ...rule,
      priority: 200,
      conditions: [page({ css: ['input'] })],
      actions: [icon({ 16: rgba(16, 6), 40: rgba(40, 7), 64: rgba(64, 8) })],
    },
    { ...rule, priority: -1 },
  ])
  assert.deepEqual(rules.select(url, undefined, new Set())(new Set()), { show: true, icon: '32:5' })
  assert.deepEqual(rules.select(url, undefined, new Set())(new Set(['input'])), {
    show: true,
    icon: '40:7',
  })
  for (const bad of [
    {},
    { '32': 'A' },
    { '4': rgba(3, 5) },
    { '129': rgba(129, 1) },
    { '48': false },
    { '1': '!!!!!!!!' },
  ])
    assert.throws(() => compile([{ ...rule, actions: [icon(bad)] }]))
})

test('unsupported testing or action methods never silently expand a page rule', () => {
  for (const valid of [
    'a',
    'input[type="submit"]',
    'input:not([readonly])',
    '#city',
    'div.offer[title="Rome > Lake"]',
  ])
    assert.ok(compound(valid))
  for (const bad of [
    'a:visited',
    'a::before',
    'div .test',
    'a+b',
    ':has(.city)',
    'a,button',
    'a:not(form input)',
    'input[',
    'a>button',
  ])
    assert.ok(!compound(bad))
  for (const invalid of [
    { css: ['a:visited'] },
    { pageUrl: { unknown: true } },
    { pageUrl: { urlMatches: '[' } },
    { pageUrl: { pathPrefix: false } },
    { isBookmarked: 0 },
    { text: ['unsupported'] },
  ]) {
    assert.throws(() => compile([{ ...rule, conditions: [page(invalid)] }], true))
  }
  assert.throws(() =>
    compile([{ ...rule, actions: [{ instanceType: 'declarativeContent.RequestContentScript' }] }]),
  )
  assert.throws(() =>
    compile([
      { ...rule, conditions: [page({ css: Array.from({ length: 129 }, (_, i) => 'input.c' + i) })] },
    ]),
  )
})

test('manifest entries share the normal rule format and its namespace for generated IDs', () => {
  const entry = {
    event: 'declarativeContent.onPageChanged',
    actions: [{ type: 'declarativeContent.ShowAction' }],
    conditions: [{ type: 'declarativeContent.PageStateMatcher' }],
  }
  const rows = manifestPageRules([entry, { event: 'unrelated' }])
  assert.deepEqual(rows, appendRules([], [rule]))
  assert.equal(appendRules(rows, [rule])[1].id, '_1_')
  assert.throws(() => manifestPageRules([{ ...entry, actions: [show] }]))
})

test('only selectors needed for the current address and grant are observed', () => {
  const selector = (css: string[], extra = {}) => page({ css, ...extra })
  const rules = compile(
    [
      { ...rule, conditions: [selector(['button'], { pageUrl: { pathPrefix: '/rail' } })] },
      { ...rule, conditions: [selector(['.plane'], { pageUrl: { pathPrefix: '/air' } })] },
      { ...rule, conditions: [selector(['.favorite'], { isBookmarked: true })] },
      {
        ...rule,
        conditions: [selector(['.alternate']), page({ pageUrl: { hostEquals: url.hostname } })],
      },
    ],
    true,
  )
  const wanted = new Set<string>()
  rules.select(url, undefined, wanted)
  assert.deepEqual([...wanted], ['button'])
  wanted.clear()
  rules.select(new URL('/air', url), true, wanted)
  assert.deepEqual([...wanted], ['.plane', '.favorite'])
})

test('URL expression work is bounded per rule and across a registration', () => {
  const make = (urlMatches: string) => ({ ...rule, conditions: [page({ pageUrl: { urlMatches } })] })
  assert.throws(() => compile([make('abcd{900}e{900}f{900}')]), /complex/)
  assert.throws(() => compile(Array(24).fill(make('a{850}'))), /complex/)
  assert.throws(() => compile(Array(65).fill(make('a'))), /patterns/)
  assert.throws(() =>
    compile([{ ...rule, conditions: [page({ pageUrl: { ports: Array(257).fill(443) } })] }]),
  )
})
