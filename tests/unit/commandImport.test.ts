import test from 'node:test'
import assert from 'node:assert/strict'
import { commandLimit, queryHash, readCommandChoices } from '../../src/main/commandChoices'
import { LibraryDB } from '../../src/main/storage'

function sample(item: object, selectedAt = 900, type = 'chromiumArchetype') {
  return { selectedAt, archetype: { type, associatedValues: { associatedValue0: item } } }
}
function source(dataByProfile: object) {
  return readCommandChoices(JSON.stringify({ version: 1, dataByProfile }))
}
const pick = (url: string, when = 900) => sample({ type: 'chromiumHistory', url }, when)

test('Arc Command Bar choices accept both dictionary layouts without crossing Profiles', () => {
  const personal = {
    queriesToSelectedArchetype: {
      '  CITY ': pick('https://one.test', 120),
      city: sample({ tabID: 'unused', url: 'https://two.test/view' }, 260, 'tab'),
      school: sample({ url: 'https://school.test' }, 130, 'topDomain'),
    },
  }
  const work = {
    queriesToSelectedArchetype: [
      'City',
      sample({ type: 'chromiumNavigateSuggestion', associatedValues: { url: 'https://work.test' } }),
      'shop',
      sample({ type: 'chromiumNavigateWhatYouTyped', url: '', originalURL: 'https://shop.test/a' }),
      'incomplete',
    ],
  }
  const pairs = source([
    { default: true },
    personal,
    { custom: { _0: { directoryBasename: 'Profile 6' } } },
    work,
  ])
  assert.deepEqual(pairs, source({ Default: personal, 'Profile 6': work }))
  assert.deepEqual(
    pairs.sources.map((s) => s.name),
    ['Default', 'Profile 6'],
  )
  assert.equal(pairs.skipped, 1)
  assert.deepEqual(pairs.sources[0].choices, [
    { hash: queryHash('city'), url: 'https://two.test/view', touched: Date.UTC(2001, 0, 1, 0, 4, 20) },
    { hash: queryHash('School'), url: 'https://school.test/', touched: Date.UTC(2001, 0, 1, 0, 2, 10) },
  ])
  assert.deepEqual(
    pairs.sources[1].choices.map((c) => c.url),
    ['https://work.test/', 'https://shop.test/a'],
  )
  assert.ok(!JSON.stringify(pairs).toLowerCase().includes('city'))
})

test('exclude search suggestions, actions, files, malformed picks and non-web addresses', () => {
  const url = 'https://safe.test/'
  const rejected = [
    sample({ type: 'chromiumSearchWhatYouTyped', url }),
    sample({ type: 'chromiumSearchHistory', url }),
    sample({ type: 'chromiumSearchSuggestion', url }),
    sample({ url }, 100, 'typeTravel'),
    sample({ type: ['chromiumHistory'], url }),
    sample({ type: {}, url }),
    pick('about:blank'),
    pick('arc://archive'),
    pick('file:///tmp/report'),
    pick('https://user:pass@untrusted.test'),
    pick('https://untrusted.test/a b'),
    pick('https://untrusted.test/' + 'b'.repeat(2048)),
    null,
    {},
    'text',
    5,
  ]
  const plan = source({
    Default: {
      queriesToSelectedArchetype: [
        ...rejected.flatMap((v, i) => [String(i), v]),
        7,
        pick(url),
        '  ',
        pick(url),
        't'.repeat(129),
        pick(url),
        'include',
        pick(url),
      ],
    },
  })
  assert.deepEqual(
    plan.sources[0].choices.map((c) => c.url),
    [url],
  )
  assert.equal(plan.skipped, rejected.length + 3)
  for (const value of ['', '[]', '{"version":9}', '{"dataByProfile": [{}]}'])
    assert.throws(() => readCommandChoices(value))
})

test('import preserves local choices, adds no visits, merges repeated rows once, and follows history clearing', () => {
  const db = new LibraryDB()
  try {
    db.recordPick('personal', 'keep', 'action:history', 10)
    const prefix = queryHash('MY QUERY')
    const batch = new Map([
      [
        'personal',
        [
          { hash: prefix, url: 'https://old.test/', touched: 100 },
          { hash: prefix, url: 'https://new.test/', touched: 150 },
          { hash: queryHash('keep'), url: 'https://web.test/', touched: 200 },
        ],
      ],
    ])
    assert.equal(db.importChoices(batch), 1)
    assert.equal(db.importChoices(batch), 0)
    assert.equal(db.commandMemory('personal', 'keep').choice, 'action:history')
    assert.equal(db.commandMemory('personal', '  my query  ').choice, 'https://new.test/')
    assert.equal(db.commandMemory('work', 'my query').choice, undefined)
    assert.deepEqual(db.history('personal'), [])
    db.visits.clear('personal', undefined, 101)
    assert.equal(db.commandMemory('personal', 'my query').choice, undefined)
    assert.equal(db.commandMemory('personal', 'keep').choice, 'action:history')
  } finally {
    db.close()
  }
})

test('the Command Bar limit holds at both preview and merge, keeping local picks first', () => {
  const db = new LibraryDB()
  try {
    db.recordPick('mine', 'home', 'https://my.test/', 1)
    const plan = source({
      Default: {
        queriesToSelectedArchetype: Object.fromEntries(
          Array.from({ length: commandLimit + 1 }, (_, i) => [
            'q' + i,
            pick('https://dest.test/' + i, i),
          ]),
        ),
      },
    })
    const { choices } = plan.sources[0]
    assert.equal(choices.length, commandLimit)
    assert.equal(plan.skipped, 1)
    assert.equal(db.importChoices(new Map([['mine', choices]])), commandLimit - 1)
    assert.equal(db.commandMemory('mine', 'q1').choice, undefined)
    assert.equal(db.commandMemory('mine', 'q2').choice, 'https://dest.test/2')
    assert.equal(db.commandMemory('mine', 'home').choice, 'https://my.test/')
    db.recordPick('mine', 'test', 'https://test.test/')
    assert.equal(db.commandMemory('mine', 'home').choice, undefined)
  } finally {
    db.close()
  }
})
