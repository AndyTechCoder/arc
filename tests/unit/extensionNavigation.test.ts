import test from 'node:test'
import assert from 'node:assert/strict'
import { navigationFilter, navigationSignals } from '../../src/preload/extensionNavigation'

test('navigation criteria are case-sensitive within an alternative and accept an effective port', () => {
  const url = new URL('https://www.guide.test:443/rail/AR?view=map&city=Rome')
  const matches = (rule: chrome.events.UrlFilter) => navigationFilter({ url: [rule] })(url)
  assert.ok(
    matches({
      hostContains: '.www.',
      hostSuffix: '.guide.test',
      hostPrefix: 'www',
      hostEquals: 'www.guide.test',
      pathContains: '/rail/',
      pathSuffix: 'AR',
      pathPrefix: '/rail',
      pathEquals: '/rail/AR',
      queryPrefix: 'view=map',
      querySuffix: 'city=Rome',
      queryContains: 'city=',
      queryEquals: '?view=map&city=Rome',
      urlPrefix: 'https://www.',
      urlSuffix: '=Rome',
      urlContains: '/AR?',
      urlEquals: url.href,
      schemes: ['https'],
      ports: [[40, 79], 443],
    }),
  )
  assert.ok(!matches({ pathSuffix: 'ar' }))
  assert.ok(!matches({ schemes: ['http'] }))
  assert.ok(!matches({ ports: [80, [400, 442]] }))
  assert.ok(!matches({ queryContains: '?city=' }))
  assert.ok(matches({ queryContains: '?view=' }))
  assert.ok(
    navigationFilter({ url: [{ pathPrefix: '/tram' }, { ports: [[443, 448]], querySuffix: 'Rome' }] })(
      url,
    ),
  )
  assert.ok(navigationFilter({ url: [] })(url))
})

test('RE2 navigation filters separate the origin and path from the query string', () => {
  const url = new URL('https://guide.test:7443/rail?key=Rome')
  const accepted = navigationFilter({
    url: [{ originAndPathMatches: '^https://guide\\.test:7443/rail$', urlMatches: '\\?key=(?i)rome$' }],
  })
  assert.ok(accepted(url))
  assert.ok(!navigationFilter({ url: [{ originAndPathMatches: 'key=' }] })(url))
  assert.ok(!navigationFilter({ url: [{ urlMatches: 'rail$' }] })(url))
  for (const rule of [
    { urlMatches: '^([' },
    { urlMatches: '(?<=a)b' },
    { urlMatches: 5 },
    { urlUnknown: true },
    { ports: [['x', 100]] },
    { ports: [65536] },
    { schemes: ['HTTP'] },
    null,
  ])
    assert.throws(() => navigationFilter({ url: [rule] }), /Invalid/)
})

test('navigation listeners share one native subscription, keep the full fragment in the event and stop on last removal', () => {
  const calls: string[] = []
  let fire: (...args: unknown[]) => void = () => {}
  const { onCommitted } = navigationSignals((name) => (receive) => {
    calls.push(name)
    fire = receive
    return () => {
      calls.push('stop')
    }
  })
  const url = 'https://guide.test/rail?city=Rome'
  const stopFirst = onCommitted((e) => calls.push((e as { url: string }).url), {
    url: [{ urlEquals: url }],
  })
  const stopSecond = onCommitted(() => calls.push('second'), { url: [{ urlContains: '#' }] })
  const stopThird = onCommitted(() => calls.push('third'))
  assert.deepEqual(calls, ['webNavigation.onCommitted'])
  fire({ url: url + '#line' })
  stopFirst()
  stopSecond()
  assert.deepEqual(calls, ['webNavigation.onCommitted', url + '#line', 'third'])
  fire({ url })
  stopThird()
  assert.deepEqual(calls, ['webNavigation.onCommitted', url + '#line', 'third', 'third', 'stop'])
})
