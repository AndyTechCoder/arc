import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assignments,
  arrangeToday,
  groupMembers,
  localTopics,
  looseToday,
  pinGroup,
  removeHeader,
  topicRequest,
} from '../../src/shared/todayGroups'
import {
  createWorkspace,
  tabById,
  openTab,
  togglePin,
  moveItems,
  duplicate,
  locate,
  validateWorkspace,
  closeItem,
  restore,
  combine,
  splitApart,
  nextLinkIndex,
} from '../../src/shared/workspace'
import { parseImport, importPlan, exportBookmarks } from '../../src/shared/transfer'

const subjects = [
  'Mars',
  'Book a flight',
  'Venus',
  'Showtimes for next week',
  'Jupiter',
  'Hotels in Rome',
]
function fixture() {
  const data = createWorkspace(),
    space = data.spaces[0]
  const ids = subjects.map(
    (title, index) =>
      openTab(
        data,
        'https://' + index + '.example.com/',
        { spaceId: space.id, zone: 'today', index },
        title,
      ).id,
  )
  const rows = looseToday(data, space)
  return { data, space, ids, rows }
}

test('topic assignment is positional, rejects malformed results and groups repeated phrases across sites', () => {
  const { rows } = fixture()
  const local = ['Planets', 'Travel', 'Planets', 'Movies', 'Planets', 'Travel']
  assert.deepEqual(localTopics(rows), local)
  for (const generated of [
    null,
    [],
    ['wrong'],
    ['ok', 'x', null, 'foo', 3, 'a'],
    Array(6).fill('x'.repeat(80)),
  ]) {
    const plan = assignments(rows, generated)
    assert.deepEqual(
      plan.map((p) => p.title),
      local,
    )
    assert.deepEqual(
      plan.map((p) => p.id),
      rows.map((r) => r.id),
    )
  }
  const custom = ['Astronomy', 'Rome', 'Astronomy', 'Movies', 'Astronomy', 'Rome']
  assert.deepEqual(
    assignments(rows, custom).map((p) => p.title),
    custom,
  )
  const titles = [
    'Project Atlas roadmap',
    'Project Atlas meeting notes',
    'Sourdough recipe',
    'Baking bread',
    'Inbox',
    'Weekly View',
  ]
  const other = rows.map((row, i) => ({ ...row, title: titles[i] }))
  assert.deepEqual(localTopics(other), [
    'Project Atlas',
    'Project Atlas',
    'Cooking',
    'Cooking',
    'Mail',
    'Calendar',
  ])
  assert.deepEqual(assignments([{ id: 'one', title: 'Sailing', host: '' }]), [])
})

test('grouping retains exact tab objects, split focus, stable order and a valid tree through header operations', () => {
  const { data, space, ids, rows } = fixture()
  const pages = ids.map((id) => tabById(data, id)!.pages[0])
  assert.ok(arrangeToday(data, space, assignments(rows)))
  const [mars, flight, venus, film, jupiter, hotel] = ids
  assert.deepEqual(space.today, [mars, venus, jupiter, flight, hotel, film])
  assert.equal(space.activeId, hotel)
  assert.deepEqual(groupMembers(data, space, mars), [mars, venus, jupiter])
  assert.deepEqual(groupMembers(data, space, venus), [])
  for (const [i, id] of ids.entries()) assert.equal(tabById(data, id)!.pages[0], pages[i])
  assert.equal(looseToday(data, space).length, 0)
  removeHeader(data, space, flight)
  assert.deepEqual(
    looseToday(data, space).map((x) => x.id),
    [flight, hotel],
  )
  assert.deepEqual(space.today, [mars, venus, jupiter, flight, hotel, film])
  const folderId = pinGroup(data, space, mars)!
  assert.equal(space.pinned[0], folderId)
  const folder = data.items[folderId]
  assert.ok(folder.kind === 'folder' && folder.open)
  assert.equal(folder.name, 'Planets')
  assert.deepEqual(folder.children, [mars, venus, jupiter])
  assert.deepEqual(space.today, [flight, hotel, film])
  for (const id of folder.children) {
    assert.equal(tabById(data, id)?.todayGroup, undefined)
    assert.equal(tabById(data, id)?.pages[0].home?.url, tabById(data, id)?.pages[0].url)
  }
  validateWorkspace(data)
})

test('links, drags, duplication, pinning, archiving and splitting follow the surrounding Today group', () => {
  const { data, space, ids, rows } = fixture()
  arrangeToday(data, space, assignments(rows))
  const [mars, flight, venus, film, jupiter] = ids
  const groupId = tabById(data, mars)!.todayGroup!.id
  const child = openTab(data, 'https://example.org/satellite', {
    zone: 'today',
    spaceId: space.id,
    index: nextLinkIndex(data, space, jupiter),
    groupId,
  })
  child.referrerId = jupiter
  assert.equal(child.todayGroup?.id, groupId)
  assert.equal(space.today[nextLinkIndex(data, space, jupiter)], flight)
  const copy = duplicate(data, child.id)!
  assert.equal(tabById(data, copy)!.todayGroup?.id, groupId)
  moveItems(data, [film], locate(data, mars)!)
  assert.equal(tabById(data, film)!.todayGroup?.id, groupId)
  moveItems(data, [film], { zone: 'today', spaceId: space.id, index: 0 })
  assert.equal(tabById(data, film)!.todayGroup, undefined)
  togglePin(data, copy, space.id)
  assert.equal(tabById(data, copy)!.todayGroup, undefined)
  closeItem(data, child.id, space.id)
  restore(data, data.archive[0].id)
  assert.equal(tabById(data, child.id)!.todayGroup?.id, groupId)
  assert.ok(combine(data, mars, venus, 'vertical', false, space.id))
  splitApart(data, mars, space.id)
  assert.equal(groupMembers(data, space, mars).length, 4)
  validateWorkspace(data)
})

test('stale and incomplete model answers do nothing, existing groups accept matching names', () => {
  const { data, space, ids, rows } = fixture()
  const plan = assignments(rows)
  assert.equal(arrangeToday(data, space, plan.slice(0, 4)), false)
  assert.equal(arrangeToday(data, space, plan.slice().reverse()), false)
  assert.equal(
    arrangeToday(
      data,
      space,
      plan.map((p) => ({ ...p, id: plan[0].id })),
    ),
    false,
  )
  assert.equal(
    arrangeToday(
      data,
      space,
      plan.map((p) => ({ ...p, title: ' ' })),
    ),
    false,
  )
  assert.deepEqual(ids, space.today)
  assert.equal(looseToday(data, space).length, 6)
  arrangeToday(data, space, plan)
  const saturn = openTab(data, 'https://saturn.example', { zone: 'today', spaceId: space.id }, 'Saturn')
  const previous = tabById(data, ids[0])!.todayGroup!.id
  assert.ok(arrangeToday(data, space, assignments(looseToday(data, space), ['PLANETS'])))
  assert.equal(saturn.todayGroup?.id, previous)
  assert.equal(saturn.todayGroup?.title, 'Planets')
  assert.equal(groupMembers(data, space, saturn.id).length, 4)
})

test('Arc tabGroup metadata survives imports, local round trips and bookmark export without dropping malformed groups', () => {
  const source = {
    spaces: [{ id: 'one', containerIDs: { unpinned: 'today' } }],
    items: [
      { id: 'today', childrenIds: ['planets', 'bad'] },
      { id: 'planets', data: { tabGroup: { title: 'Planets & moons' } }, childrenIds: ['a', 'b'] },
      { id: 'bad', data: { tabGroup: {} }, childrenIds: ['c'] },
      ...['a', 'b', 'c'].map((id) => ({
        id,
        data: { tab: { savedTitle: id, savedURL: 'https://' + id + '.test' } },
      })),
    ],
  }
  const plan = parseImport(JSON.stringify(source))
  const data = createWorkspace()
  importPlan(data, plan, data.profiles[0].id, [0])
  const group = data.spaces[2]
  assert.equal(group.today.length, 3)
  assert.equal(groupMembers(data, group, group.today[0]).length, 2)
  assert.equal(tabById(data, group.today[0])?.todayGroup?.title, 'Planets & moons')
  assert.notEqual(tabById(data, group.today[0])?.todayGroup?.id, 'planets')
  assert.equal(tabById(data, group.today[2])?.todayGroup, undefined)
  const copy = createWorkspace()
  importPlan(copy, parseImport(JSON.stringify(data)), copy.profiles[0].id, [2])
  const second = copy.spaces.at(-1)!
  assert.equal(groupMembers(copy, second, second.today[0]).length, 2)
  assert.match(exportBookmarks(copy), /<H3>Planets &amp; moons<\/H3>/)
  validateWorkspace(data)
  validateWorkspace(copy)
})

test('reordering the sidebar leaves model input identical, and answers map back to the original pages', () => {
  const { data, space, ids } = fixture()
  const first = topicRequest(data, space)
  const input = first.input!
  assert.equal(input.pages.length, 6)
  assert.deepEqual(input.groups, [])
  assert.equal(JSON.stringify(input).includes(ids[0]), false)
  assert.deepEqual(
    input.pages.map((p) => p.title),
    [...subjects].sort(),
  )
  const output = input.pages.map((p) => 'Subject ' + p.title)
  for (const order of [ids, [...ids].reverse(), [ids[2], ids[1], ids[5], ids[4], ids[0], ids[3]]]) {
    space.today = order
    const plan = topicRequest(data, space)
    assert.deepEqual(plan.input, input)
    assert.deepEqual(
      plan.resolve(output),
      order.map((id) => ({ id, title: 'Subject ' + subjects[ids.indexOf(id)] })),
    )
    assert.deepEqual(plan.resolve(output.slice(1)), assignments(looseToday(data, space)))
    assert.deepEqual(
      plan.resolve(['Other', null, ...output.slice(2)]),
      assignments(looseToday(data, space)),
    )
  }
})

test('a later Tidy joins an existing project by its repeated title evidence without sharing those pages', () => {
  const { data, space, ids, rows } = fixture()
  const original = ['Astronomy', 'Notebook', 'Astronomy', 'Movies', 'Astronomy', 'Notebook']
  tabById(data, ids[1])!.name = 'Kyoto flights'
  tabById(data, ids[5])!.name = 'Kyoto guesthouse'
  assert.ok(arrangeToday(data, space, assignments(rows, original)))
  const prior = tabById(data, ids[1])!.todayGroup!
  const fresh = (title: string) =>
    openTab(
      data,
      'https://www.google.com/search?q=unshared',
      { spaceId: space.id, zone: 'today' },
      title,
    )
  const travel = fresh('Kyoto museums')
  const stars = fresh('Astronomy lecture')
  assert.equal(topicRequest(data, space).input, undefined)
  const food = fresh('Sourdough recipe')
  const plan = topicRequest(data, space)
  const input = plan.input!
  assert.deepEqual(input.groups, ['Astronomy', 'Movies', 'Notebook'])
  assert.deepEqual(
    input.pages.map((p) => p.title),
    ['Astronomy lecture', 'Kyoto museums', 'Sourdough recipe'],
  )
  assert.ok(!/flights|guesthouse|unshared|Mars|Venus/.test(JSON.stringify(input)))
  for (const answer of [undefined, ['Space', 'Travel', 'Cooking']]) {
    const result = plan.resolve(answer)
    assert.deepEqual(result, [
      { id: food.id, title: 'Cooking' },
      { id: stars.id, title: 'Astronomy' },
      { id: travel.id, title: 'Notebook' },
    ])
  }
  assert.ok(arrangeToday(data, space, plan.resolve()))
  assert.deepEqual(travel.todayGroup, prior)
  assert.equal(stars.todayGroup?.id, tabById(data, ids[0])?.todayGroup?.id)
  assert.equal(groupMembers(data, space, travel.id).length, 3)
  validateWorkspace(data)
})

test('a shared search site or an ambiguous word cannot pick a group for unrelated searches', () => {
  const { data, space, ids, rows } = fixture()
  for (const [i, title] of ['Falcon North', 'Falcon South', 'Falcon weekly', 'Falcon release'].entries())
    tabById(data, ids[i])!.name = title
  assert.ok(
    arrangeToday(
      data,
      space,
      assignments(rows, ['Reports', 'Reports', 'Trips', 'Trips', 'Planets', 'Travel']),
    ),
  )
  for (const title of ['Falcon animal', 'Watercolour pigment', 'Dawn and dusk'])
    openTab(
      data,
      'https://www.google.com/search',
      { spaceId: space.id, zone: 'today' },
      title + ' - Google Search',
    )
  const plan = topicRequest(data, space)
  assert.deepEqual(plan.resolve(), [])
  assert.deepEqual(
    plan.resolve(['Sky', 'Animals', 'Art']).map((p) => p.title),
    ['Sky', 'Art', 'Animals'],
  )
})

test('generic title words do not merge projects, and a shared subject survives a change of site', () => {
  const cases: [string, string, string][] = [
    ['Project Atlas notes', 'notes.test', 'Project Atlas'],
    ['Project Beacon specs', 'docs.test', 'Project Beacon'],
    ['Project Cove notes', 'notes.test', 'Project Cove'],
    ['Project Beacon notes', 'notes.test', 'Project Beacon'],
    ['Project Cove specs', 'docs.test', 'Project Cove'],
    ['Project Atlas specs', 'docs.test', 'Project Atlas'],
    ['Kyoto hotel prices - Google Search', 'google.com', 'Kyoto'],
    ['Kyoto museums - YouTube', 'youtube.com', 'Kyoto'],
    ['Apple Pie recipe - YouTube', 'youtube.com', 'Apple Pie'],
    ['Apple Pie crust - Google Search', 'google.com', 'Apple Pie'],
    ['Rode Wireless Pro microphone review', 'review.test', 'Rode Wireless'],
    ['Buy Rode Wireless Pro - Amazon', 'amazon.com', 'Rode Wireless'],
    ['Rode Wireless microphone test - YouTube', 'youtube.com', 'Rode Wireless'],
    ['Pixel 9 camera test - YouTube', 'youtube.com', 'Pixel 9'],
    ['Pixel 9 phone case - Amazon', 'amazon.com', 'Pixel 9'],
    ['Pixel 9 reviews - Google Search', 'google.com', 'Pixel 9'],
  ]
  for (const list of [cases, [...cases].reverse()]) {
    const rows = list.map(([title, host], i) => ({ id: String(i), title, host }))
    assert.deepEqual(
      localTopics(rows),
      list.map(([, , name]) => name),
    )
  }
})

test('interleaved projects stay together even if the device groups them by issue or task', () => {
  for (const site of ['github.com', 'notion.so']) {
    const { data, space, ids } = fixture()
    const projects = ['Atlas', 'Beacon', 'Beacon', 'Atlas', 'Beacon', 'Atlas']
    const tasks = [
      'Update dependencies',
      'Update dependencies',
      'Build pipeline',
      'Build pipeline',
      'Release notes',
      'Release notes',
    ]
    const heading = (name: string) => (site === 'github.com' ? 'acme/' + name : name)
    const labels = projects.map(heading)
    for (const [i, id] of ids.entries()) {
      const row = tabById(data, id)!
      row.pages[0].url = 'https://' + site + '/private-path-' + i
      row.name =
        site === 'github.com'
          ? tasks[i] + ' · Issue #' + (i + 1) + ' · ' + labels[i] + ' · GitHub'
          : tasks[i] + ' – ' + labels[i] + ' – Notion'
    }
    const plan = topicRequest(data, space)
    assert.ok(plan.input)
    assert.doesNotMatch(JSON.stringify(plan.input), /private-path/)
    for (const answer of [
      undefined,
      plan.input.pages.map((p) => p.title.split(/ · | – /)[0]),
      Array(6).fill('Work'),
    ]) {
      assert.deepEqual(
        plan.resolve(answer).map((p) => p.title),
        labels,
      )
    }
    const good = plan.input.pages.map((p) =>
      p.title.includes('Atlas') ? 'Atlas launch' : 'Beacon launch',
    )
    assert.deepEqual(
      plan.resolve(good).map((p) => p.title),
      projects.map((p) => p + ' launch'),
    )
    assert.ok(arrangeToday(data, space, plan.resolve()))
    assert.deepEqual(space.today, [ids[0], ids[3], ids[5], ids[1], ids[2], ids[4]])
    const next = openTab(
      data,
      'https://' + site + '/new',
      { zone: 'today', spaceId: space.id },
      site === 'github.com'
        ? 'Test coverage · Issue #10 · acme/Beacon · GitHub'
        : 'Coverage – Beacon – Notion',
    )
    const more = topicRequest(data, space)
    assert.deepEqual(more.resolve(), [{ id: next.id, title: heading('Beacon') }])
  }
})

test('unspaced titles share words without inserting spaces or merging generic searches', () => {
  const titleGroups = [
    ['京都の紅葉の見頃', '京都駅から嵐山への行き方', '京都おすすめ観光スポット'],
    ['鎌倉の寺と神社', '鎌倉の海の写真', '鎌倉ハイキングコース'],
    ['北京旅游攻略', '北京地铁线路图', '北京美食地图'],
    ['成都天气预报', '成都旅行指南', '成都熊猫基地'],
    ['กรุงเทพแผนที่', 'กรุงเทพที่พัก'],
    ['札幌観光シーズン', '札幌観光の見どころ'],
  ]
  const rows = titleGroups
    .flat()
    .map((title, i) => ({ id: String(i), title, host: i % 2 ? 'google.com' : 'wikipedia.org' }))
  const labels = ['京都', '鎌倉', '北京', '成都', 'กรุงเทพ', '札幌観光']
  const expected = titleGroups.flatMap((group, i) => group.map(() => labels[i]))
  assert.deepEqual(localTopics(rows), expected)
  assert.deepEqual(localTopics(rows.reverse()), expected.reverse())
  assert.deepEqual(
    assignments(
      ['火星の検索結果', '大阪の検索結果', '海豚搜索结果', '長城搜索结果'].map((title, i) => ({
        id: String(i),
        title,
        host: 'google.com',
      })),
    ),
    [],
  )
})

test('Tidy joins a short East Asian subject to the matching imported heading and rejects ties', () => {
  const groups = [
    ['秋の旅行', '京都の紅葉の見頃', '京都の宿泊予約'],
    ['旅行计划', '北京地铁线路图', '北京旅游攻略'],
    ['鎌倉', '鎌倉の寺と神社', '鎌倉ハイキングコース'],
  ]
  const data = createWorkspace()
  const plan = parseImport(
    JSON.stringify({
      spaces: [{ id: 'one', containerIDs: { unpinned: 'today' } }],
      items: [
        { id: 'today', childrenIds: groups.map(([title]) => title) },
        ...groups.flatMap(([title, ...titles]) => [
          { id: title, data: { tabGroup: { title } }, childrenIds: titles },
          ...titles.map((id, i) => ({
            id,
            data: { tab: { savedTitle: id, savedURL: 'https://example.com/' + i } },
          })),
        ]),
      ],
    }),
  )
  importPlan(data, plan, data.profiles[0].id, [0])
  const space = data.spaces.at(-1)!
  assert.equal(space.today.length, 6)
  const open = (name: string) =>
    openTab(data, 'https://example.net/', { spaceId: space.id, zone: 'today' }, name, false)
  const first = open('京都の散歩道')
  const second = open('北京天气预报')
  const third = open('鎌倉の海の写真')
  const request = topicRequest(data, space)
  assert.equal(request.input, undefined)
  const answer = new Map(request.resolve().map((row) => [row.id, row.title]))
  assert.equal(answer.get(first.id), '秋の旅行')
  assert.equal(answer.get(second.id), '旅行计划')
  assert.equal(answer.get(third.id), '鎌倉')
  const ambiguous = open('京都 北京')
  const mixed = topicRequest(data, space)
  assert.ok(mixed.input)
  assert.equal(
    mixed.resolve(mixed.input.pages.map(() => 'Other')).find((row) => row.id === ambiguous.id)?.title,
    'Other',
  )
})

test('two Reading groups stay separate when a new page names the subject of the second', () => {
  const { data, space, ids } = fixture()
  const west = { id: 'dune', title: 'Reading', color: 'blue' as const }
  const east = { id: 'foundation', title: 'Reading', color: 'purple' as const }
  const names = [
    'Dune series',
    'Dune interviews',
    'Foundation artwork',
    'Foundation novels',
    'Foundation bibliography',
    'Dune cast',
  ]
  for (const [i, id] of ids.entries()) {
    const tab = tabById(data, id)!
    tab.name = names[i]
    if (i < 4) tab.todayGroup = { ...(i < 2 ? west : east) }
  }
  const plan = topicRequest(data, space)
  assert.equal(plan.input, undefined)
  const resolved = plan.resolve()
  assert.ok(arrangeToday(data, space, resolved))
  assert.deepEqual(groupMembers(data, space, ids[0]), [ids[0], ids[1], ids[5]])
  assert.deepEqual(groupMembers(data, space, ids[2]), [ids[2], ids[3], ids[4]])
  assert.deepEqual(tabById(data, ids[4])!.todayGroup, east)
  assert.deepEqual(tabById(data, ids[5])!.todayGroup, west)
  const open = (name: string) =>
    openTab(
      data,
      'https://discuss.test/' + name,
      { zone: 'today', spaceId: space.id, index: space.today.length },
      name,
      false,
    )
  const unclear = open('Reading Dune and Foundation')
  const direct = open('Reading Foundation')
  const next = topicRequest(data, space)
  assert.ok(next.input)
  assert.deepEqual(next.input.groups, ['Reading'])
  assert.doesNotMatch(JSON.stringify(next.input), /bibliography|"purple"|artwork/)
  assert.ok(arrangeToday(data, space, next.resolve(['Reading', 'Reading'])))
  assert.equal(unclear.todayGroup, undefined)
  assert.deepEqual(direct.todayGroup, east)
  const order = [...space.today]
  assert.equal(arrangeToday(data, space, topicRequest(data, space).resolve(['READING'])), false)
  assert.equal(unclear.todayGroup, undefined)
  assert.deepEqual(space.today, order)
  validateWorkspace(data)
})

test('fallback headings distinguish local devices and sites with the same first label', () => {
  const sites = ['10.0.0.7', '10.0.1.7', '[::1]', 'docs.orange.test', 'docs.peach.test', 'indigo.test']
  const titles = [
    'Feathers',
    'Azaleas',
    'Quartz',
    'Cabinets',
    'Kumquat',
    'Rabbits',
    'Willows',
    'Herons',
    'Satchels',
    'Snowflakes',
    'Quince',
    'Blankets',
  ]
  const rows = titles.map((title, i) => ({ id: String(i), title, host: sites[i % sites.length] }))
  const expected = [...sites.slice(0, 5), 'Indigo']
  assert.deepEqual(localTopics(rows), [...expected, ...expected])
})
