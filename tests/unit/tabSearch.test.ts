import test from 'node:test'
import assert from 'node:assert/strict'
import { freeze, produce } from 'immer'
import {
  letterMask,
  preparedTabs,
  prepareTabSearch,
  shareTabSearch,
  tabIndex,
} from '../../src/shared/tabSearch'
import {
  recentlyNavigated,
  recordSwitch,
  switchWeights,
  type TabActivity,
} from '../../src/shared/tabActivity'
import { matches, matchScore, resultKey, TabScores } from '../../src/shared/ranking'
import { navigateTo } from '../../src/shared/urls'
import {
  createWorkspace,
  makeFolder,
  newProfile,
  newSpace,
  openTab,
  pageFor,
  tabFor,
} from '../../src/shared/workspace'
import type { HistoryEntry, Tab, Workspace } from '../../src/shared/types'

function run(data: Workspace, input: string, history: HistoryEntry[] = [], choice?: string) {
  return matches({
    data,
    space: data.spaces[0],
    mode: 'new',
    input,
    history,
    actionsOnly: false,
    recent: [],
    suggestions: [],
    memory: { choice, usage: {} },
  })
}
test('searching during a partial build finishes the selected Profile and refreshes edited rows', () => {
  const data = createWorkspace()
  const personal = data.spaces[0]
  const extra = newProfile('Other')
  data.profiles.push(extra)
  const privateSpace = newSpace('Personal 2', extra.id)
  data.spaces.push(privateSpace)
  const hidden = openTab(
    data,
    'https://private.example/',
    { spaceId: privateSpace.id, zone: 'today' },
    'Late edit',
  )
  for (let i = 0; i < 2000; i++) {
    const tab = tabFor(pageFor('https://reading.test/book/' + i, 'Cambridge ' + i))
    data.items[tab.id] = tab
    personal.today.push(tab.id)
  }
  freeze(data, true)
  const idle = prepareTabSearch(data, personal.profileId)
  assert.equal(idle.next().done, false)
  const id = personal.today.at(-1)!
  const query = run(data, 'cambridge 1999')
  assert.equal(query[0].kind, 'search')
  assert.equal(resultKey(query[1]), 'https://reading.test/book/1999')
  while (!idle.next().done) {
    /* finish background preparation */
  }
  assert.deepEqual(run(data, 'cambridge 1999'), query)
  const next = produce(data, (s) => {
    const item = s.items[id]
    if (item.kind === 'tab') {
      item.pages[0].title = 'Late edit'
      item.pages[0].url = 'https://reading.test/new'
    }
  })
  const before = tabIndex(data, personal)
  const after = tabIndex(next, next.spaces[0])
  assert.equal(before.rows[1], after.rows[1])
  assert.notEqual(before.rows.at(-1), after.rows.at(-1))
  const updated = run(next, 'Late edit')
  assert.equal(updated[0].kind, 'search')
  assert.equal(resultKey(updated[1]), 'https://reading.test/new')
  assert.ok(!run(next, 'Late edit').some((row) => row.kind === 'tab' && row.id === hidden.id))
  assert.ok(!run(next, 'cambridge 1999').some((row) => row.kind === 'tab' && row.id === id))
})

test('idle first keys and late edits give the same matches as a fresh score in each pane', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const link = 'https://shared.test/b'
  const tab = openTab(data, link, { spaceId: space.id, zone: 'today' }, 'Road trip')
  tab.pages.push(pageFor('https://www.example.org/k', 'Bus stop'))
  tab.weights = [0.5, 0.5]
  tab.name = 'Taxi'
  const keys = 'abcdefghijklmnopqrstuvwxyz0123456789'
  for (let i = 0; i < 2061; i++) {
    const letter = keys[i % keys.length]
    const item = tabFor(
      pageFor(
        i % 3 ? 'https://xn--bcher-kva.example/' + i : link,
        [
          letter,
          'Mint ' + letter + 's',
          letter + '-trip',
          'A' + letter,
          '駅 ' + letter,
          'X' + letter + ' ' + letter,
        ][Math.floor(i / keys.length) % 6],
      ),
    )
    if (i % 5 === 0) item.name = i % 10 ? 'My ' + letter : letter
    if (i % 7 === 0) item.pages[0].pane = { name: 'Local ' + letter }
    item.sleeping = i % 2 === 0
    data.items[item.id] = item
    space.today.push(item.id)
  }
  freeze(data, true)
  const before = tabIndex(data, space)
  const check = (index: typeof before) => {
    const cold = { ...index, keys: [] }
    for (const letter of keys + 'é。') {
      const compare = (target: typeof before) =>
        new TabScores().forSpace(
          target,
          letter,
          letter === 't' ? link : null,
          [letter],
          undefined,
          letterMask(letter),
        )
      assert.deepEqual(compare(index), compare(cold), letter)
    }
  }
  const prep = prepareTabSearch(data, space.profileId)
  while (!before.keys.length && !prep.next().done) {
    /* stop after one batch */
  }
  assert.equal(before.keys.length, 1)
  check(before)
  for (const _ of prep) {
    /* finish idle work */
  }
  assert.ok(before.keys.length > 1)
  check(before)
  const next = produce(data, (s) => {
    const item = s.items[tab.id]
    if (item.kind !== 'tab') throw Error('Expected split')
    item.activePage = item.pages[1].id
    item.pages[0].url = 'https://route.test/ferry'
    item.name = 'Ferry'
    item.sleeping = true
  })
  const edited = next.items[tab.id]
  assert.ok(edited.kind === 'tab')
  shareTabSearch(data, next, new Map([[tab.id, edited]]))
  const after = tabIndex(next, next.spaces[0])
  const at = before.offsets.get(tab.id)!
  assert.deepEqual(
    before.urls.slice(at, at + 2),
    tab.pages.map((p) => p.url),
  )
  assert.deepEqual(
    after.urls.slice(at, at + 2),
    edited.pages.map((p) => p.url),
  )
  assert.deepEqual(before.initial.slice(at, at + 2), [19, 0])
  assert.deepEqual(after.initial.slice(at, at + 2), [0, 8])
  assert.equal(after.keys[0], undefined)
  assert.equal(after.keys[1], before.keys[1])
  check(after)
  for (const _ of prepareTabSearch(next, space.profileId)) {
    /* refresh changed batch */
  }
  assert.ok(after.keys[0])
  assert.notEqual(after.keys[0], before.keys[0])
  check(after)
  check(before)
})

test('an excluded current address cannot hide a history result unless another tab also matches it', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const destination = { spaceId: space.id, zone: 'today' as const }
  const link = 'https://reading.test/book'
  const other = openTab(data, link, destination, 'Blue and green')
  const active = openTab(data, link, destination, 'Blue and violet')
  freeze(data, true)
  const base = {
    data,
    space,
    recent: [],
    currentId: active.id,
    mode: 'new' as const,
    actionsOnly: false,
    suggestions: [],
    comparisons: new TabScores(),
  }
  const visit = { url: link, title: 'Blue and violet', lastVisit: 123, visits: 2 }
  const extra = Array.from({ length: 10 }, (_, i) => ({ ...visit, url: link + i, title: 'Volume ' + i }))
  for (const input of ['violet', 'blue']) {
    matches({ ...base, input, history: [] })
    for (const history of [[visit], [visit, ...extra]]) {
      const items = matches({ ...base, input, history })
      assert.equal(
        items.some((item) => item.kind === 'history' && resultKey(item) === link),
        input === 'violet',
      )
      assert.equal(
        items.some((item) => item.kind === 'tab' && item.id === other.id),
        input === 'blue',
      )
      assert.ok(!items.some((item) => item.kind === 'tab' && item.id === active.id))
    }
  }
})

test('the tab cutoff preserves equal-score order, remembered picks and history grouping below it', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const dest = { spaceId: space.id, zone: 'today' as const }
  const link = 'https://github.com/org/project/tree/main'
  const saved = openTab(data, link, dest, 'Some pages about Project Z')
  saved.sleeping = true
  const visit = {
    url: 'https://github.com/org/project/tree/other',
    title: 'Some pages about Project Z',
    lastVisit: 200,
    visits: 20,
  }
  for (let i = 0; i < 120; i++) openTab(data, 'https://example.test/' + i, dest, 'Project Z Overview')
  const rows = run(data, 'project z', [visit])
  assert.equal(rows.length, 15)
  assert.equal(rows[0].kind, 'search')
  assert.equal(resultKey(rows[1]), 'https://example.test/119')
  assert.equal(resultKey(rows[14]), 'https://example.test/106')
  assert.equal(resultKey(run(data, 'project z', [visit], link)[0]), link)
  assert.equal(resultKey(run(data, 'project z', [visit], visit.url)[0]), visit.url)
  assert.ok(!run(data, '', [visit]).some((row) => row.kind === 'history'))
  assert.ok(!run(data, '', [{ ...visit, url: link }]).some((row) => row.kind === 'history'))
})

test('a late match from a duplicate-title host can win without using up the other four slots', () => {
  const data = createWorkspace()
  const space = data.spaces[1]
  const pos = { spaceId: space.id, zone: 'today' as const }
  for (let i = 0; i < 36; i++) openTab(data, 'https://figma.com/file/' + i, pos, 'Study ' + (i % 6))
  const rows = run(data, '').filter((r) => r.kind === 'tab')
  assert.equal(rows.length, 5)
  assert.equal(new Set(rows.map((r) => r.title)).size, 5)
  const last = 'https://figma.com/file/0'
  assert.equal(resultKey(run(data, 'Study', [], last)[0]), last)
})

test('late suggestions reuse text comparisons without losing a choice, pane or changed title', () => {
  let data = createWorkspace()
  const space = data.spaces[0]
  for (let i = 0; i < 500; i++) {
    const tab = tabFor(pageFor('https://example.test/reading/' + i, 'Notes ' + i))
    if (i % 3 === 0) tab.name = 'Notebook ' + i
    if (i % 5 === 0) {
      tab.pages.push(pageFor('https://example.test/pane/' + i, 'Secondary ' + i))
      tab.weights = [0.5, 0.5]
    }
    space.today.push(tab.id)
    data.items[tab.id] = tab
  }
  freeze(data, true)
  const comparisons = new TabScores()
  for (const input of ['Note', 'Secondary', 'notebook', 'Notes 490', 'Sec 95', '1', 'Notes', '']) {
    for (const mode of ['new', 'split', 'location'] as const) {
      for (const loaded of [false, true]) {
        const choice = loaded ? 'https://example.test/reading/490' : undefined
        const options = {
          data,
          space: data.spaces[0],
          currentId: space.today[loaded ? 1 : 0],
          input,
          mode,
          actionsOnly: false,
          recent: space.today.slice(280, 300),
          history: loaded
            ? [{ url: 'https://example.test/pane/95', title: 'Secondary 95', visits: 2, lastVisit: 200 }]
            : [],
          memory: { choice, usage: {} },
          suggestions: loaded ? ['Notebook 123', 'More ' + input] : [],
        }
        assert.deepEqual(matches({ ...options, comparisons }), matches(options))
      }
    }
    data = produce(data, (d) => {
      const tab = d.items[space.today[1]]
      if (tab.kind === 'tab') tab.name = input + ' just edited'
    })
  }
})

test('longer inputs reconsider new fuzzy matches, aliases, split panes and exact search URLs', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const add = (url: string, title: string) => {
    const tab = tabFor(pageFor(url, title))
    space.today.push(tab.id)
    data.items[tab.id] = tab
    return tab
  }
  for (let i = 0; i < 320; i++) add('https://note.test/' + i, 'Today ' + i)
  const fuzzy = add('https://a.test/', 'X-Y-Z')
  const emoji = add('https://b.test/', 'XY' + '.'.repeat(13) + 'Z😀')
  const alias = add(new URL('https://' + '界'.repeat(17) + 'port.example/').href, 'Anchor')
  const split = add('https://c.test/', 'Landscape')
  split.pages.push(pageFor('https://d.test/map/39', 'Directions'))
  split.weights = [0.5, 0.5]
  const search = add(navigateTo('azq++', data.profiles[0])!, 'Results')
  freeze(data, true)
  const comparisons = new TabScores()
  function type(input: string, currentId?: string) {
    const options = {
      data,
      space,
      currentId,
      input,
      history: [],
      recent: [],
      suggestions: [],
      actionsOnly: false,
      mode: 'new' as const,
    }
    const rows = matches({ ...options, comparisons })
    assert.deepEqual(rows, matches(options), input)
    return rows.flatMap((row) => (row.kind === 'tab' ? [row.id] : []))
  }
  assert.ok(!type('xy').includes(fuzzy.id))
  assert.ok(type('xyz').includes(fuzzy.id))
  assert.ok(!type('xyz').includes(emoji.id))
  assert.ok(type('xyz😀').includes(emoji.id))
  assert.ok(!type('port.example').includes(alias.id))
  assert.ok(type('port.example anchor').includes(alias.id))
  assert.ok(!type('azq+').includes(search.id))
  assert.ok(type('azq++').includes(search.id))
  type('dir', split.id)
  assert.ok(type('directions 39').includes(split.id))
  assert.ok(type('directions 3').includes(split.id))
  type('land', split.id)
  assert.ok(type('landscape').includes(split.id))
})

test('late history and suggestions reuse the same tab ranking only while every ranking input agrees', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const ids: string[] = []
  for (let i = 0; i < 320; i++) {
    const url = i === 317 ? 'https://figma.com/file/live' : 'https://reading.test/book/' + i
    const t = tabFor(pageFor(url, 'Study ' + i))
    if (i === 316) {
      t.pages.push(pageFor('https://reading.test/other', 'Study pane'))
      t.weights = [0.5, 0.5]
    }
    ids.push(t.id)
    data.items[t.id] = t
    space.today.push(t.id)
  }
  freeze(data, true)
  const comparisons = new TabScores()
  const weights = new Map<string, number>()
  const recent = [ids[13], ids[41]]
  const history: HistoryEntry[] = []
  const base = {
    data,
    space,
    history,
    recent,
    switchWeights: weights,
    mode: 'new' as const,
    input: 'study',
    suggestions: [],
    actionsOnly: false,
  }
  function check(overrides: Partial<Parameters<typeof matches>[0]> = {}) {
    const args = { ...base, ...overrides }
    const result = matches({ ...args, comparisons })
    assert.deepEqual(result, matches(args))
    return result
  }
  check()
  history.push({ url: 'https://reading.test/book/307', title: 'Study', visits: 20, lastVisit: 10 })
  const rows = check({ suggestions: ['study books'] })
  assert.ok(!rows.some((row) => row.kind === 'history'))
  rows[0].title = 'Do not retain my edit'
  check()
  const recentPages = new Set([(data.items[ids[311]] as Tab).activePage])
  const leads = check({ recentPages })
  assert.equal(resultKey(leads[0]), 'https://reading.test/book/311')
  recentPages.clear()
  assert.deepEqual(check({ recentPages }), check())
  weights.set(ids[312], 4)
  check()
  weights.set(ids[312], 1)
  check()
  const memory = { choice: 'https://reading.test/other', usage: {} }
  check({ memory })
  check({ memory, mode: 'vertical', currentId: ids[316] })
  check({ memory, mode: 'split', currentId: ids[315] })
  check()
  history.push({ url: 'https://figma.com/file/visit', title: 'Study 317', visits: 20, lastVisit: 20 })
  check()
  history.pop()
  check({ input: '' })
  recent.reverse()
  check({ input: '' })
  check({ input: '', currentId: ids[13] })
})

test('recently selected tabs break text ties without changing the order for an empty field or a previous choice', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const [a, b] = ['a', 'b'].map((key) => {
    const tab = tabFor(pageFor('https://tour.test/' + key, 'Travel map ' + key))
    data.items[tab.id] = tab
    space.today.push(tab.id)
    return tab
  })
  const activity: TabActivity[] = []
  recordSwitch(activity, space.profileId, a.id, 1)
  recordSwitch(activity, space.profileId, b.id, 180_000)
  const find = (input: string, weights: Map<string, number>, choice?: string) =>
    matches({
      data,
      space,
      input,
      mode: 'new',
      history: [],
      actionsOnly: false,
      recent: [a.id, b.id],
      switchWeights: weights,
      suggestions: [],
      memory: { choice, usage: {} },
    })
      .filter((r) => r.kind === 'tab' && (r.id === a.id || r.id === b.id))
      .map(resultKey)
  const weights = switchWeights(activity, space.profileId, 180_000)
  const urls = [a.pages[0].url, b.pages[0].url]
  assert.deepEqual(find('Travel', weights), urls.toReversed())
  assert.deepEqual(find('Travel', switchWeights(activity, 'other', 180_000)), urls)
  assert.deepEqual(find('Travel', weights, urls[0]), urls)
  assert.deepEqual(find('', weights), urls)
  assert.deepEqual(find('invented', weights), [])
  for (let i = 0; i < 20; i++) recordSwitch(activity, space.profileId, a.id, 180_000 + i)
  assert.equal(activity.length, 2)
  assert.equal(activity[0].times.length, 10)
  assert.deepEqual(find('Travel', switchWeights(activity, space.profileId, 180_020)), urls)
  for (let i = 0; i < 80; i++) recordSwitch(activity, space.profileId, String(i), 200_001 + i)
  assert.equal(activity.length, 80)
  assert.equal(switchWeights(activity, space.profileId, 200_100).has(a.id), false)
})

test('the idle folder index follows renamed parents and preserves slash characters in the leaf name', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'pinned' } as const
  const parent = makeFolder(data, pos, 'Café')!
  const leaf = makeFolder(data, { ...pos, folderId: parent }, 'Plans / Events')!
  freeze(data, true)
  for (const _ of prepareTabSearch(data, space.profileId)) {
    /* idle slices */
  }
  const find = (next: Workspace, input: string) =>
    matches({
      data: next,
      space: next.spaces[0],
      currentId: space.activeId!,
      input,
      mode: 'new',
      history: [],
      recent: [],
      suggestions: [],
      actionsOnly: false,
    }).filter((r) => r.kind === 'folder' && r.pin)
  assert.equal(find(data, 'pin to cafe events')[0]?.title, 'Pin to Personal / Café / Plans / Events')
  const after = produce(data, (d) => {
    const folder = d.items[parent]
    if (folder.kind === 'folder') folder.name = 'Garden'
  })
  assert.equal(find(after, 'pin to cafe events').length, 0)
  assert.deepEqual(find(after, 'pin to garden events'), [
    {
      kind: 'folder',
      pin: true,
      id: leaf,
      spaceId: space.id,
      title: 'Pin to Personal / Garden / Plans / Events',
      folderName: 'Plans / Events',
      trailing: undefined,
    },
  ])
  assert.equal(find(data, 'pin to cafe events').length, 1)
})

test('a complete word of a live web title leads, while a phrase keeps the literal search first', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const today = { spaceId: space.id, zone: 'today' as const }
  const link = 'https://reading.test/book/1'
  const tab = openTab(data, link, today, 'Visual fixture')
  openTab(data, 'https://reading.test/book/2', today, 'Quillfen Marrowby')
  const history = ['Media fixture (playing)', 'Secondary reference', 'Long title for truncation'].map(
    (title, i) => ({
      title,
      url: 'https://visit.test/' + i,
      visits: 20,
      lastVisit: 200,
    }),
  )
  const first = (q: string, n = 2) =>
    run(data, q, history)
      .slice(0, n)
      .map((r) => r.kind)
  assert.deepEqual(first('visual fix'), ['search', 'tab'])
  assert.deepEqual(first('fixture', 3), ['tab', 'search', 'history'])
  assert.deepEqual(first('quillfen'), ['tab', 'search'])
  assert.deepEqual(first('Marrowby'), ['tab', 'search'])
  assert.deepEqual(first('quillfen marrowby'), ['search', 'tab'])
  assert.deepEqual(first('secondary ref'), ['search', 'history'])
  assert.deepEqual(first('long title'), ['search', 'history'])
  assert.deepEqual(first('dark mode'), ['command', 'search'])
  assert.deepEqual(first('new space'), ['command', 'search'])
  assert.equal(resultKey(run(data, 'visual fix', history, link)[0]), link)
  assert.equal(resultKey(run(data, 'long title', history, history[2].url)[0]), history[2].url)
  const price = openTab(data, 'https://reading.test/book/3', today, 'Price Watch (fixture)')
  const options = {
    data,
    space,
    recent: [],
    input: 'price watch',
    history: [],
    mode: 'new' as const,
    suggestions: ['price watch alerts', 'price watch app'],
    switchWeights: new Map([[price.id, 1.5 + Math.log2(11)]]),
    actionsOnly: false,
  }
  const list = matches(options)
  assert.deepEqual(
    list.slice(0, 3).map((r) => r.title),
    ['price watch', 'Price Watch (fixture)', 'price watch alerts'],
  )
  assert.equal(resultKey(run(data, 'fixture')[0]), link)
  tab.name = 'Visual fixture'
  assert.equal(resultKey(run(data, 'visual fix')[0]), link)
  assert.equal(matches({ ...options, mode: 'split' })[0].kind, 'tab')
})

test('whole words beside punctuation match across scripts without promoting pieces of a word', () => {
  const data = createWorkspace()
  const here = { spaceId: data.spaces[0].id, zone: 'today' as const }
  const url = 'https://reading.test/labels'
  openTab(data, url, here, 'Labels (Łódź) [Река] /אביב/ -café- 月曜日 _hidden')
  for (const q of ['Łódź', 'река', 'אביב', 'CAFÉ', '月曜日'])
    assert.equal(resultKey(run(data, q)[0]), url, q)
  for (const q of ['ódź', 'ека', 'caf', 'hidden', '月曜'])
    assert.notEqual(resultKey(run(data, q)[0]), url, q)
  for (const q of ['(?!', 'café+', '[ré]', '[.*?']) assert.doesNotThrow(() => run(data, q))
})

test('international titles and names work on indexed tabs without substituting a Unicode URL', () => {
  const data = createWorkspace()
  const place = { spaceId: data.spaces[0].id, zone: 'today' as const }
  const shop = 'https://xn--bcher-kva.example/'
  const concert = 'https://piano.example/'
  const recital = openTab(data, concert, place, 'Re\u0301cital')
  recital.name = 'Καλοκαίρι'
  openTab(data, shop, place, 'Books')
  openTab(data, 'https://shop.example/xn--bcher-kva.example', place, 'Order history')
  const history = [{ url: shop, title: 'Books', visits: 20, lastVisit: Date.now() }]
  for (const [term, url] of [
    ['BÜCh', shop],
    ['BÜCh books', shop],
    ['piano récital', concert],
    ['récital', concert],
    ['Καλοκαι\u0301ρι', concert],
  ]) {
    const found = run(data, term, history).filter((row) => row.kind === 'tab' || row.kind === 'history')
    assert.deepEqual(found.map(resultKey), [url])
    assert.equal(found[0].kind, 'tab')
  }
  const visited = run(createWorkspace(), 'bu\u0308ch', history).find((row) => row.kind === 'history')
  assert.ok(visited)
  assert.equal(resultKey(visited), shop)
  assert.equal(visited?.title, 'Books')
  assert.equal(visited?.subtitle, 'xn--bcher-kva.example')
  assert.ok(run(createWorkspace(), 'books bücher', history).some((row) => row.kind === 'history'))
})

test('preparing the index preserves word boundaries, mixed fields, aliases and exact addresses', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'today' as const }
  const shop = 'https://xn--bcher-kva.example/catalogue/95'
  const tab = openTab(data, shop, pos, 'Bücher.example Store')
  tab.name = 'Shelf 4'
  const article = 'https://en.wikipedia.org/wiki/Main_Page'
  openTab(data, article, pos, 'Welcome and featured stories')
  const mail = 'https://mail.google.com/mail/u/0/#inbox'
  openTab(data, mail, pos, 'Invitations (17)')
  const terms = [
    ['shelf', shop],
    ['shlf', shop],
    ['BÜCHER.example', shop],
    ['store 95', shop],
    ['Cata\tStore', shop],
    ['Wikipedia', article],
    ['featured', article],
    ['invitations', mail],
    ['Bücher.example/catalogue/95', shop],
    ['17', mail],
  ]
  const cold = terms.map(([q]) => run(data, q))
  freeze(data, true)
  for (const _ of prepareTabSearch(data, space.profileId)) {
    /* finish idle work */
  }
  for (const [i, [q, url]] of terms.entries()) {
    const rows = run(data, q)
    assert.deepEqual(rows, cold[i], q)
    assert.ok(
      rows.some((r) => r.kind === 'tab' && r.page.url === url),
      q,
    )
  }
})

test('a later word start beats an earlier substring and a phrase can cross fields', () => {
  assert.equal(matchScore('card', 'Postcard catalog'), 54)
  assert.equal(matchScore('card', 'Postcard cards'), 72)
  assert.equal(matchScore('one one', 'One'), 40)
  assert.equal(matchScore('Über', 'darüber ÜBERLAND'), 72)
  assert.equal(matchScore('a a', 'xa a a'), 72)
  const data = createWorkspace()
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'pinned' as const }
  const link = 'https://letters.test/volume/24'
  const pin = openTab(data, link, pos, 'Postcard from Porto')
  pin.name = 'Saved trip'
  freeze(data, true)
  for (const _ of prepareTabSearch(data, space.profileId)) {
    /* finish idle work */
  }
  for (const text of ['porto 24', '24 porto', 'Porto\tletters']) {
    assert.ok(
      run(data, text).some((item) => item.kind === 'tab' && item.id === pin.id),
      text,
    )
  }
  assert.ok(!run(data, 'porto 95').some((item) => item.kind === 'tab' && item.id === pin.id))
})

test('an exact host or original title can outrank a matching pin name prefix', () => {
  const data = createWorkspace()
  const pos = { spaceId: data.spaces[0].id, zone: 'pinned' as const }
  const first = openTab(data, 'https://reading.test/book', pos, 'Story.test Draft')
  first.name = 'Story.test Draft'
  const second = openTab(data, 'https://story.test/volumes', pos, 'Story.test Library')
  second.name = 'Story.test Library'
  const tabs = run(data, 'story.test').filter((row) => row.kind === 'tab')
  assert.deepEqual(tabs.map(resultKey), ['https://story.test/volumes', 'https://reading.test/book'])
  const news = openTab(data, 'https://news.ycombinator.com/item?id=7', pos, 'Signal | Hacker News')
  news.name = 'Signal | Hacker News jobs'
  assert.equal(run(data, 'Signal | Hacker News')[0].kind, 'search')
})

test('typed visits help among similar suggestions without overriding a new visit, a pin or an explicit pick', () => {
  const data = createWorkspace()
  const now = Date.now()
  const link = { url: 'https://link.test/', title: 'Botany reference', visits: 4, lastVisit: now }
  const typed = {
    url: 'https://typed.test/',
    title: 'Botany notes',
    visits: 3,
    typedCount: 2,
    lastVisit: now - 60_000,
  }
  const [a, b] = [link.url, typed.url]
  const history: HistoryEntry[] = [link, typed]
  const results = (rows = history, choice?: string) =>
    run(data, 'botany', rows, choice)
      .filter((row) => row.kind === 'history')
      .map(resultKey)
  assert.deepEqual(results(), [b, a])
  assert.deepEqual(results([typed, link]), [b, a])
  assert.deepEqual(results([link, { ...typed, typedCount: 0 }]), [a, b])
  assert.deepEqual(results([link, { ...typed, lastVisit: now - 90 * 86400000 }]), [a, b])
  assert.deepEqual(results(history, a), [a, b])
  assert.deepEqual(results([link, { ...typed, title: 'Books on botany' }]), [a, b])
  const same = { ...typed, typedCount: 0, visits: link.visits, lastVisit: now }
  assert.deepEqual(results([link, same]), [a, b])
  assert.deepEqual(results([same, link]), [b, a])
  openTab(data, 'https://botany.test/', { spaceId: data.spaces[0].id, zone: 'pinned' }, 'Botany')
  assert.equal(run(data, 'botany', history)[0].kind, 'tab')
  assert.deepEqual(
    history.map((h) => h.url),
    [a, b],
  )
})

test('bookmark matches honor learned destinations and give way to a matching tab without hiding unrelated visits', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const bookmark = { id: '82', title: 'Quasar reports', url: 'https://observatory.test/catalog' }
  const other = { id: '133', title: 'Quasar photos', url: 'https://observatory.test/photo' }
  const query = {
    data,
    space,
    mode: 'new' as const,
    input: 'quasar',
    recent: [],
    suggestions: [],
    actionsOnly: false,
    bookmarks: [bookmark, other],
    history: [{ title: 'Quasar stars', url: bookmark.url, lastVisit: Date.now(), visits: 2 }],
    memory: { choice: other.url, usage: {} },
  }
  const rows = matches(query)
  assert.equal(rows[0].kind, 'bookmark')
  assert.equal(resultKey(rows[0]), other.url)
  assert.deepEqual(
    rows.filter((row) => resultKey(row) === bookmark.url).map((row) => row.kind),
    ['bookmark'],
  )
  for (const windowMode of ['incognito', 'little'] as const)
    assert.ok(!matches({ ...query, windowMode }).some((r) => r.kind === 'bookmark'))
  for (const input of ['', bookmark.url])
    assert.ok(
      !matches({ ...query, input }).some(
        (row) => resultKey(row) === bookmark.url && row.kind === 'bookmark',
      ),
    )
  openTab(data, bookmark.url, { spaceId: space.id, zone: 'pinned' }, 'Quasar notes')
  assert.deepEqual(
    matches(query)
      .filter((row) => resultKey(row) === bookmark.url)
      .map((row) => row.kind),
    ['tab'],
  )
  const typo = { ...bookmark, title: 'Disjoint' }
  const fallback = matches({ ...query, bookmarks: [typo] })
  assert.equal(fallback.filter((row) => resultKey(row) === bookmark.url).length, 1)
  const phrase = { ...query, input: 'quasar photos', history: [] }
  assert.deepEqual(
    matches({ ...phrase, memory: undefined })
      .slice(0, 2)
      .map((row) => row.kind),
    ['search', 'bookmark'],
  )
  assert.equal(matches(phrase)[0].kind, 'bookmark')
})

test('pins belong to their Space, with Profile history and cross-Space splits still reachable', () => {
  const data = createWorkspace()
  const [home, work] = data.spaces
  const pos = { spaceId: work.id, zone: 'pinned' as const }
  const group = makeFolder(data, pos, 'Research')!
  const sub = makeFolder(data, { ...pos, folderId: group }, 'Maps')!
  const link = 'https://botanic.example.test/plans'
  const pin = openTab(data, link, { ...pos, folderId: sub }, 'Botanic study')
  const direct = openTab(data, 'https://botanic.example.test/draft', pos, 'Botanic draft')
  const visit = { url: link, title: 'Botanic study', lastVisit: 200, visits: 2 }
  const split = openTab(data, 'https://map.example.test/', pos, 'Routes')
  split.pages.push(pageFor('https://map.example.test/garden', 'Botanic map'))
  split.weights = [0.5, 0.5]
  freeze(data, true)
  for (const _ of prepareTabSearch(data, home.profileId)) {
    /* idle slices */
  }
  for (const input of ['', 'botanic', 'botanic study', link]) {
    const results = matches({
      data,
      space: home,
      mode: 'new',
      input,
      history: [visit],
      actionsOnly: false,
      recent: [pin.id, direct.id],
      suggestions: [],
      memory: { choice: link, usage: {} },
      switchWeights: new Map([[pin.id, 70]]),
    })
    assert.ok(!results.some((row) => row.kind === 'tab' && (row.id === pin.id || row.id === direct.id)))
    if (input === 'botanic') {
      assert.ok(results.some((row) => row.kind === 'history' && row.url === link))
      assert.ok(results.some((row) => row.kind === 'tab' && row.id === split.id))
    }
  }
  const own = matches({
    data,
    space: work,
    mode: 'new',
    input: 'botanic',
    history: [visit],
    actionsOnly: false,
    recent: [],
    suggestions: [],
  })
  assert.ok(own.some((row) => row.kind === 'tab' && row.id === pin.id))
  assert.ok(own.some((row) => row.kind === 'tab' && row.id === direct.id))
  assert.ok(!own.some((row) => row.kind === 'history' && row.url === link))
})

test('only successful navigations to this Profile’s live panes in the previous hour are recent', () => {
  const now = 10000000
  const visit = { profileId: 'personal', lastNavigation: now }
  const loaded = {
    first: visit,
    sibling: { ...visit, lastNavigation: now - 3599999 },
    other: { ...visit, profileId: 'work' },
    boundary: { ...visit, lastNavigation: now - 3600000 },
    future: { ...visit, lastNavigation: now + 1 },
    asleep: { profileId: 'personal' },
    moved: { ...visit, elsewhere: true },
    failed: { ...visit, error: { code: -1 } },
  }
  assert.deepEqual([...recentlyNavigated(loaded, 'personal', now)], ['first', 'sibling'])
  assert.deepEqual([...recentlyNavigated(loaded, 'work', now)], ['other'])
  assert.deepEqual([...recentlyNavigated(loaded, 'personal', now + 1)], ['first', 'future'])
})

test('Favorites and fresh panes break title ties inside the matching tab group and respect learned choices', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const favorite = openTab(
    data,
    'https://guide.test/atlas',
    { zone: 'favorites', spaceId: space.id },
    'Itinerary Atlas',
    false,
  )
  const normal = openTab(
    data,
    'https://guide.test/plans',
    { zone: 'today', spaceId: space.id },
    'Itinerary Plans',
    false,
  )
  const other = pageFor('https://guide.test/desk', 'Itinerary Desk')
  normal.pages.push(other)
  normal.weights = [0.5, 0.5]
  const first = normal.pages[0]
  const pick = (ids: string[] = [], choice?: string, input = 'Itinerary') =>
    matches({
      data,
      space,
      input,
      mode: 'new',
      history: [],
      recent: [],
      suggestions: [],
      actionsOnly: false,
      recentPages: new Set(ids),
      switchWeights: new Map([[normal.id, 1]]),
      memory: { choice, usage: {} },
    })
      .filter((r) => r.kind === 'tab' && [favorite.id, normal.id].includes(r.id))
      .map(resultKey)
  const star = favorite.pages[0]
  assert.equal(pick()[0], star.url)
  assert.equal(pick([first.id])[0], first.url)
  assert.equal(pick([other.id])[0], other.url)
  assert.equal(pick([star.id, other.id])[0], star.url)
  assert.equal(pick([other.id], first.url)[0], first.url)
  assert.deepEqual(pick([first.id], undefined, ''), pick([], undefined, ''))
  assert.deepEqual(pick([star.id, other.id], undefined, 'needle'), [])
})

test('late History checks every duplicate address, including a nonselected split pane', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const link = 'https://letters.test/folio'
  const first = tabFor(pageFor(link, 'Letter'))
  data.items[first.id] = first
  space.today.push(first.id)
  for (let i = 0; i < 540; i++) {
    const row = tabFor(pageFor('https://reading.test/book/' + i, 'Notes ' + i))
    data.items[row.id] = row
    space.today.push(row.id)
  }
  const split = tabFor(pageFor('https://sea.test/', 'Rocks'))
  split.pages.push(pageFor(link, 'Peacock sketch'))
  split.weights = [0.5, 0.5]
  data.items[split.id] = split
  space.today.push(split.id)
  freeze(data, true)
  const visit = { title: 'Peacock', url: link, lastVisit: 10, visits: 90 }
  const other = { ...visit, url: 'https://letters.test/other' }
  const scores = new TabScores()
  function check(data: Workspace, currentId: string) {
    const args = {
      data,
      space: data.spaces[0],
      mode: 'new' as const,
      input: 'peacock',
      currentId,
      recent: [],
      actionsOnly: false,
      suggestions: [],
    }
    matches({ ...args, history: [], comparisons: scores })
    const got = matches({ ...args, history: [visit, other], comparisons: scores })
    assert.deepEqual(got, matches({ ...args, history: [visit, other] }))
    return got.flatMap((row) => (row.kind === 'history' ? [row.url] : []))
  }
  const prep = prepareTabSearch(data, space.profileId)
  assert.deepEqual(check(data, first.id), [other.url])
  for (const _ of prep) assert.deepEqual(check(data, first.id), [other.url])
  const next = produce(data, (draft) => {
    const tab = draft.items[split.id]
    if (tab.kind !== 'tab') throw Error('Expected split')
    tab.pages[1].url = 'https://letters.test/later'
  })
  const changed = next.items[split.id]
  assert.ok(changed.kind === 'tab')
  shareTabSearch(data, next, new Map([[changed.id, changed]]))
  for (const _ of prepareTabSearch(next, space.profileId)) {
    /* finish the changed Space */
  }
  assert.deepEqual(check(next, first.id), [link, other.url])
  assert.deepEqual(check(data, first.id), [other.url])
})

test('a late title group can still rescue a low-ranking open tab after a rename', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const dest = { spaceId: space.id, zone: 'today' as const }
  const link = 'https://github.com/org/project/tree/main'
  const title = 'Some pages about Project Z'
  const saved = openTab(data, link, dest, 'Original')
  saved.sleeping = true
  const visit = { url: 'https://github.com/org/project/tree/other', title, lastVisit: 200, visits: 20 }
  const unrelated = { ...visit, url: 'https://figma.com/file/other' }
  for (let i = 0; i < 300; i++) openTab(data, 'https://example.test/' + i, dest, 'Project Z Overview')
  freeze(data, true)
  const comparisons = new TabScores()
  function check(data: Workspace) {
    for (const _ of prepareTabSearch(data, space.profileId)) {
      /* finish the current snapshot */
    }
    const args = {
      data,
      space: data.spaces[0],
      mode: 'new' as const,
      recent: [],
      actionsOnly: false,
      suggestions: [],
    }
    for (const input of ['', 'project', 'project z']) {
      for (const history of [[], [unrelated], [visit], [visit, unrelated], []]) {
        const actual = matches({ ...args, input, history, comparisons })
        assert.deepEqual(actual, run(data, input, history))
      }
    }
  }
  check(data)
  const renamed = produce(data, (draft) => {
    draft.items[saved.id].name = title
  })
  const changed = renamed.items[saved.id]
  assert.ok(changed.kind === 'tab')
  shareTabSearch(data, renamed, new Map([[changed.id, changed]]))
  check(renamed)
  check(data)
})

test('a change next to a grouped pane updates the split title and preserves pane matches', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  for (let i = 0; i < 260; i++) {
    const row = tabFor(pageFor('https://album.test/' + i, 'Album ' + i))
    data.items[row.id] = row
    space.today.push(row.id)
  }
  const split = tabFor(pageFor('https://github.com/org/octopus/tree/live', 'Octopus'))
  split.pages[0].pane = { name: 'Marine' }
  split.pages.push(pageFor('https://album.test/sea', 'Album'))
  split.weights = [0.5, 0.5]
  data.items[split.id] = split
  space.today.push(split.id)
  freeze(data, true)
  const scores = new TabScores()
  const visit = {
    url: 'https://github.com/org/octopus',
    title: 'Marine  /  Sea',
    lastVisit: 200,
    visits: 20,
  }
  function check(data: Workspace, showsVisit: boolean) {
    for (const _ of prepareTabSearch(data, space.profileId)) {
      /* finish both address and title lookups */
    }
    const args = {
      data,
      space: data.spaces[0],
      mode: 'new' as const,
      actionsOnly: false,
      suggestions: [],
      comparisons: scores,
      recent: [],
    }
    for (const [input, title] of [
      ['', visit.title],
      ['marine', 'Marine'],
    ]) {
      matches({ ...args, input, history: [] })
      const history = [{ ...visit, title }]
      const late = matches({ ...args, input, history })
      assert.deepEqual(late, run(data, input, history))
      assert.equal(
        late.some((row) => row.kind === 'history' && row.url === visit.url),
        !input && showsVisit,
      )
    }
  }
  check(data, true)
  const change = (prior: Workspace, update: (tab: Tab) => void) => {
    const next = produce(prior, (draft) => {
      const current = draft.items[split.id]
      if (current.kind !== 'tab') throw Error('Expected split')
      update(current)
    })
    const changed = next.items[split.id]
    assert.ok(changed.kind === 'tab')
    shareTabSearch(prior, next, new Map([[changed.id, changed]]))
    return next
  }
  const old = preparedTabs(tabIndex(data, space))
  assert.ok(old)
  const slept = change(data, (tab) => {
    tab.sleeping = true
  })
  assert.equal(preparedTabs(tabIndex(slept, slept.spaces[0])), old)
  const renamed = change(slept, (tab) => {
    tab.pages[1].title = 'Sea'
  })
  assert.equal(preparedTabs(tabIndex(renamed, renamed.spaces[0])), undefined)
  check(renamed, false)
  const icon = change(renamed, (tab) => {
    tab.icon = '🌊'
  })
  check(icon, true)
  check(renamed, false)
  check(data, true)
})

test('related History visits follow the visible split label when the active Space is small', () => {
  const data = createWorkspace()
  const [active, other] = data.spaces
  const visit = {
    title: 'The Album',
    url: 'https://github.com/archive/earlier',
    visits: 50,
    lastVisit: 300,
  }
  const split = tabFor(pageFor('https://github.com/team/octopus', 'Octopus'))
  split.pages.push(pageFor('https://figma.com/file/a', 'Maps'))
  split.name = visit.title
  split.weights = [0.5, 0.5]
  for (let i = 0; i < 320; i++) {
    const row = tabFor(pageFor('https://atlas.test/' + i, 'Album ' + i))
    data.items[row.id] = row
    other.today.push(row.id)
  }
  data.items[split.id] = split
  other.today.push(split.id)
  freeze(data, true)
  const history = [visit, { ...visit, url: 'https://figma.com/file/b', title: 'Maps' }]
  const expected = run(data, 'album', history)
  for (const _ of prepareTabSearch(data, active.profileId)) {
    /* build the grouped titles in the second Space */
  }
  const sibling = produce(data, (draft) => {
    draft.spaces[0].name = 'Empty'
  })
  shareTabSearch(data, sibling, new Map())
  const comparisons = new TabScores()
  function search(data: Workspace, input: string, history: HistoryEntry[] = []) {
    return matches({
      data,
      space: data.spaces[0],
      input,
      mode: 'new',
      recent: [],
      history,
      comparisons,
      actionsOnly: false,
      suggestions: [],
    })
  }
  search(data, 'album')
  // An unrelated window searches by the actual document name. Its
  // comparisons must not turn a split-name match into a pane match.
  search(sibling, 'octopus')
  assert.deepEqual(search(data, 'album', history), expected)
  const more = [...history, { ...visit, title: 'Octopus' }]
  for (const input of ['', 'maps', 'album', 'the album', 'octopus', 'github']) {
    search(data, input)
    for (const rows of [more, history, [], more.toReversed()]) {
      assert.deepEqual(search(data, input, rows), run(data, input, rows))
    }
  }
})
