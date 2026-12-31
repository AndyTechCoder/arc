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

test('web bookmarks and directly typed destinations preserve just a matching address choice', () => {
  const directly = (url: string, type = 'navigateWhatYouTyped') => ({
    selectedAt: 800,
    archetype: { type, associatedValues: { url } },
  })
  const a = 'https://letters.test/handwritten'
  const b = 'https://collection.test/42'
  const choices = {
    'LETTER prefix': directly(a),
    'Bookmark prefix': sample({
      type: 'chromiumBookmark',
      associatedValues: { title: 'Private label', url: b },
    }),
    search: directly(a, 'searchWhatYouTyped'),
    mistyped: sample({ url: a }, 850, 'navigateWhatYouTyped'),
    calculator: sample({ type: 'chromiumSearchCalculatorAnswer', url: b }),
    alias: sample({ type: 'chromiumSearchOtherEngine', url: b }),
    missing: sample({ type: 'chromiumBookmark', originalURL: b }),
    local: directly('arc://password-manager/passwords'),
    malformed: directly('https://one.test two'),
    protected: directly('https://user:pass@untrusted.test/'),
  }
  const plan = source({ Default: { queriesToSelectedArchetype: choices } })
  assert.equal(plan.skipped, 8)
  assert.deepEqual(plan.sources[0].choices, [
    { hash: queryHash('bookmark prefix'), url: b, touched: Date.UTC(2001, 0, 1, 0, 15) },
    { hash: queryHash('letter prefix'), url: a, touched: Date.UTC(2001, 0, 1, 0, 13, 20) },
  ])
  assert.doesNotMatch(JSON.stringify(plan), /prefix|private label|password-manager|untrusted/i)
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

test('only the guided switch reads bounded, unambiguous in-Profile recency from the live sidebar', () => {
  const id = '38482E1B-6CE8-40B4-AC56-75842742FE21'
  const buffer = {
    maxSize: 10,
    elements: [3, 2, 11, 9, 14, 1, 6, 6, 5, 4, 8, 7, 10, -10, null, '4', 50, 1e28],
  }
  const group = {
    queriesToSelectedArchetype: { good: pick('https://one.test', 4) },
    recentlySwitchedToTabs: [
      { rawValue: id },
      buffer,
      'bad',
      { elements: Array(101).fill(50) },
      'dupe',
      buffer,
      'dupe',
      buffer,
      'future',
      { elements: [80] },
      'other',
      {},
    ],
  }
  const body = JSON.stringify({ version: 1, dataByProfile: [{ default: true }, group] })
  const base = Date.UTC(2001, 0, 1)
  const now = base + 14000
  assert.equal(readCommandChoices(body, now).sources[0].switches, undefined)
  const { switches } = readCommandChoices(body, now, { switches: true }).sources[0]
  assert.deepEqual(
    [...switches!],
    [[id.toLowerCase(), [14, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((n) => base + n * 1000)]],
  )
  const duplicate = JSON.stringify({ dataByProfile: [{ default: true }, group, 'Default', group] })
  assert.throws(() => readCommandChoices(duplicate, now, { switches: true }), /no supported/)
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

test('ranking v2 keeps up to fifteen valid action times in order and never treats a target as a command', () => {
  const epoch = Date.UTC(2001, 0, 1)
  const now = epoch + 25000
  const key = (id: string) => ({ typeTravel: { _0: id } })
  const usage = (frequency: number, elements: unknown[] = [1, 2]) => ({
    frequency,
    executed: { elements, maxSize: 15 },
  })
  const group = {
    queriesToSelectedArchetype: { word: pick('https://one.test', 4) },
    recentlySwitchedToTabs: ['alpha', { elements: [5] }],
    typeTravelUsage: [
      key('newNote'),
      usage(81, [20, 1, 2, 1, 6, 9.5, 11, 12, 4, 5, 3, 10, 7, 8, 15, 13, 14, -1, 29, '4', null, 1e40]),
      key('capturePrettyScreenshot'),
      usage(3),
      key('copyCurrentURLMarkdown'),
      usage(2),
      key('pasteAndMatchStyle'),
      usage(4),
      key('closeAllLittleArcWindows'),
      usage(7),
      key('joinLiveMeeting'),
      usage(3),
      key('open:example.org'),
      usage(23),
      key('history'),
      usage(44),
      key('viewHistory'),
      usage(7),
      key('history'),
      usage(1),
      key('newFolder'),
      usage(0.1),
      { typeTravel: { _0: 'viewLibrary', _1: 'private string' } },
      usage(3),
      key('toggleToolbar'),
      usage(7, [1e17]),
      { tab: { _0: 'newSpace' } },
      usage(3),
      { ...key('newSpace'), project: {} },
      usage(3),
      key('newWindow'),
      usage(1),
      key('reloadPage'),
      usage(11, Array(101).fill(1)),
      key('constructor'),
      usage(5),
      key('extension:' + 'a'.repeat(32)),
      usage(11),
    ],
  }
  const file = JSON.stringify({ version: 2, dataByProfile: [{ default: true }, group] })
  const ordinary = readCommandChoices(file, now)
  assert.equal(ordinary.sources[0].choices[0].url, 'https://one.test/')
  assert.equal(ordinary.sources[0].actions, undefined)
  const source = readCommandChoices(file, now, { actions: true, switches: true }).sources[0]
  assert.deepEqual(source.switches?.get('alpha'), [epoch + 5000])
  assert.deepEqual(source.actions, [
    {
      id: 'newNote',
      uses: 81,
      times: [2, 3, 4, 5, 6, 7, 8, 9.5, 10, 11, 12, 13, 14, 15, 20].map((t) => epoch + t * 1000),
    },
    { id: 'portrait', uses: 3, times: [epoch + 1000, epoch + 2000] },
    { id: 'markdown', uses: 2, times: [epoch + 1000, epoch + 2000] },
    { id: 'pasteMatch', uses: 4, times: [epoch + 1000, epoch + 2000] },
    { id: 'closeLittle', uses: 7, times: [epoch + 1000, epoch + 2000] },
    { id: 'joinMeeting', uses: 3, times: [epoch + 1000, epoch + 2000] },
  ])
  const dup = JSON.stringify({ version: 2, dataByProfile: [{ default: true }, group, 'Default', group] })
  assert.throws(() => readCommandChoices(dup, now, { actions: true }), /no supported/)
  assert.throws(() =>
    readCommandChoices(JSON.stringify({ version: 3, dataByProfile: { Default: group } })),
  )
  assert.ok(!JSON.stringify(source).includes('example.org'))
})

test('the guided switch requires an exact owner even when the other group is empty or unreadable', () => {
  const group = {
    queriesToSelectedArchetype: { word: pick('https://one.test', 4) },
    recentlySwitchedToTabs: { alpha: { elements: [7] } },
    typeTravelUsage: [
      { typeTravel: { _0: 'showSidebar' } },
      { executed: { elements: [5] }, frequency: 1 },
    ],
  }
  const long = 'a'.repeat(96)
  const dataByProfile = [
    { default: true },
    group,
    'Default',
    {},
    { custom: { _0: { directoryBasename: 'Profile 2' } } },
    group,
    'Profile 2',
    null,
    { custom: { directoryBasename: 'Profile 3' }, directoryBasename: 'Profile 4' },
    group,
    { custom: { directoryBasename: 'Profile 4' }, default: false },
    group,
    { directoryBasename: ' Profile 5' },
    group,
    { custom: { directoryBasename: 'Profile 6 ' } },
    group,
    { custom: { directoryBasename: 'Default' } },
    group,
    { custom: { _0: { directoryBasename: long + '7' } } },
    group,
    long,
    group,
  ]
  const body = JSON.stringify({ version: 2, dataByProfile })
  const plan = readCommandChoices(body, Date.now(), { actions: true, switches: true })
  assert.deepEqual(
    plan.sources.map((s) => s.name),
    [long + '7', long],
  )
  for (const source of plan.sources) {
    assert.equal(source.choices.length, 1)
    assert.equal(source.actions?.[0].id, 'sidebar')
    assert.ok(source.switches?.has('alpha'))
  }
  assert.equal(plan.skipped, 9)
})

test('an action counter conflict keeps the local row and rolls back earlier rows in that batch', () => {
  const db = new LibraryDB()
  try {
    db.recordPick('profile', 'my selection', 'action:history', 1)
    assert.throws(() =>
      db.importChoices(
        new Map(),
        new Map([
          [
            'profile',
            [
              { id: 'newNote', uses: 4, times: [1, 5] },
              { id: 'history', uses: 3, times: [7] },
            ],
          ],
        ]),
      ),
    )
    assert.deepEqual(db.commandMemory('profile', '').usage, { history: 1 })
    assert.equal(db.commandMemory('profile', 'my selection').choice, 'action:history')
  } finally {
    db.close()
  }
})

test('Actions usage recognizes the menu’s own identifiers separately from keyboard bindings', () => {
  const count = (id: string, frequency = 1) => [
    { typeTravel: { _0: id } },
    { frequency, executed: { maxSize: 15, elements: [1] } },
  ]
  const read = (...typeTravelUsage: unknown[]) =>
    readCommandChoices(
      JSON.stringify({
        version: 2,
        dataByProfile: { Default: { typeTravelUsage, queriesToSelectedArchetype: {} } },
      }),
      Date.now(),
      { actions: true },
    )
  const plan = read(
    ...count('copy', 4),
    ...count('copyCurrentURL', 9),
    ...count('copyCurrentURLAsMarkdown', 8),
    ...count('openDownloads', 7),
    ...count('viewEaselsAndNotes', 6),
    ...count('expandPinnedTabs', 5),
    ...count('expandPinnedSection', 4),
    ...count('focusSidebar', 3),
    ...count('revealTabInSidebar', 2),
    ...count('automaticMode'),
    ...count('quitArc'),
    ...count('devTools'),
    ...count('newLittleBrowserWindow'),
    ...count('viewLibrary'),
    ...count('openLibrary'),
    ...count('updateChannel'),
    ...count('paste'),
    ...count('cut', 3),
    ...count('__proto__'),
  )
  assert.deepEqual(Object.fromEntries(plan.sources[0].actions!.map((a) => [a.id, a.uses])), {
    copySelection: 4,
    cutSelection: 3,
    pasteSelection: 1,
    copy: 9,
    markdown: 8,
    downloads: 7,
    documents: 6,
    resetSpace: 5,
    expandPins: 4,
    revealCurrentTab: 3,
    reveal: 2,
    auto: 1,
    quit: 1,
    devtools: 1,
    little: 1,
  })
  // Both spellings of Library are present. Neither wins by file order.
  assert.equal(plan.skipped, 4)
})
