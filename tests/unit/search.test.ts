import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace, hasArchive, makeFolder, newProfile, openTab } from '../../src/shared/workspace'
import { calculate } from '../../src/shared/calculator'
import {
  completeAddress,
  devicePrefix,
  editableAddress,
  faviconColor,
  matchSite,
  popularAddress,
  siteColor,
  upgradeSearches,
} from '../../src/shared/search'
import { siteNames } from '../../src/shared/siteNames'
import { localSites } from '../../src/shared/topDomains'
import { matches, suggestionAddress, resultPreview } from '../../src/shared/ranking'
import { internationalHost } from '../../src/shared/searchTerms'
import { LibraryDB } from '../../src/main/storage'
import { navigateTo } from '../../src/shared/urls'

test('online suggestions wait for typed prefixes of local destinations', () => {
  for (const [prefix, url] of [
    ['deMO', 'https://demohost/'],
    ['demohost/jobs', 'http://demohost/'],
    ['bu\u0308ch', 'https://xn--bcher-kva.local:6120/'],
    ['cam', 'http://www.camera.local.:123/'],
    ['lab。p', 'http://lab.private.lan/'],
    ['test', 'https://test.localhost/'],
    ['192.1', 'http://192.168.10.5/'],
  ])
    assert.equal(devicePrefix(prefix, url), true, prefix)
  for (const [text, url] of [
    ['demo', 'https://demo.com/'],
    ['off', 'https://office.local.example/'],
    ['office meeting', 'https://office/'],
    ['username', 'http://username:secret@nas/'],
    ['log', 'http://files/login'],
    ['cam', 'file:///camera.local'],
    ['#cam', 'https://camera.local'],
    ['card', 'https://camera.local'],
  ])
    assert.equal(devicePrefix(text, url), false, text)
})

test('an accepted host keeps its original scheme and port without adding hidden visit details', () => {
  for (const [value, url, expected] of [
    ['demohost', 'http://demohost/?mode=demo', 'http://demohost'],
    ['demohost', 'https://demohost/', 'https://demohost'],
    ['demoHost/jobs', 'http://demohost/', 'http://demoHost/jobs'],
    ['office.lan:8090/setup', 'http://office.lan:8090/setup?mode=demo#panel', 'office.lan:8090/setup'],
    ['office.local', 'https://office.local/', 'https://office.local'],
    ['office.local', 'http://office.local/', 'office.local'],
    ['office.local:81', 'https://office.local:81/', 'https://office.local:81'],
    ['localhost:9090', 'https://localhost:9090/', 'https://localhost:9090'],
    ['[::1]:8000', 'http://[::1]:8000/', '[::1]:8000'],
    ['demo.test/page', 'https://www.demo.test/page', 'https://www.demo.test/page'],
    ['demo.test/?v=2', 'http://www.demo.test/?v=2', 'http://www.demo.test/?v=2'],
    ['www.demo.test', 'https://www.demo.test/', 'www.demo.test'],
    ['https://demo.test/', 'http://demo.test/', 'https://demo.test/'],
    ['other', 'http://demohost/', 'other'],
    ['demohost', 'file:///demohost', 'demohost'],
  ])
    assert.equal(editableAddress(value, url), expected, value)
})

test('the active search keyword is independent of its colour and host completion', () => {
  const p = newProfile()
  assert.equal(p.searches.length, 19)
  assert.equal(matchSite(p.searches, 'youT')?.name, 'YouTube')
  assert.equal(matchSite(p.searches, 'gmail'), undefined)
  assert.equal(matchSite(p.searches, 'gm'), undefined)
  assert.equal(matchSite(p.searches, 'mail')?.name, 'Gmail')
  assert.equal(matchSite(p.searches, 'git '), undefined)
  assert.equal(matchSite(p.searches, 'twit')?.name, 'X')
  assert.equal(popularAddress('twit')?.host, 'twitch.tv')
  assert.equal(
    completeAddress('Git', 'https://github.com/owner/repo?private=1#location'),
    'hub.com/owner/repo',
  )
  assert.equal(completeAddress('git', 'https://user@github.com/'), '')
  assert.equal(completeAddress('www.', 'https://www.example.com/?q=test'), 'example.com')
  const site = matchSite(p.searches, 'you')!
  site.keyword = 'yt'
  assert.equal(siteColor(site), '#ff0000')
  assert.equal(siteColor(p.searches[2]), '#14845e')
  assert.equal(siteColor({ ...site, template: 'https://www.google.com/search?q=%s' }), undefined)
  assert.equal(
    navigateTo('tea & coffee', p, site),
    'https://www.youtube.com/results?search_query=tea%20%26%20coffee',
  )
  p.searches = p.searches.slice(0, 4)
  upgradeSearches(p)
  assert.equal(p.searches.length, 4)
})
test('calculator handles precedence and rejects partial, unsafe and non-finite input', () => {
  for (const [expression, result] of Object.entries({
    '3*10-2': '28',
    '-2^2': '-4',
    '3 × (5 + 2) ÷ 2': '10.5',
    '2^3^2': '512',
    '0.1 + 0.2': '0.3',
    '1e3 * 12%': '120',
    '(1+3)=': '4',
  }))
    assert.equal(calculate(expression), result, expression)
  for (const expression of [
    '1',
    '-23.25',
    '1234.',
    'https://1+2',
    '1/0',
    '(1+2',
    '1+',
    '1e-2',
    '2+alert(1)',
    '1+1'.repeat(200),
    'NaN*2',
    '3+4;2',
    '2.0.1',
  ])
    assert.equal(calculate(expression), undefined, expression)
})

test('the calculator applies a bare percentage to the preceding amount', () => {
  for (const [expression, answer] of Object.entries({
    '100 + 5%': '105',
    '200 − 10%': '180',
    '100 + (5%)': '100.05',
    '100 + 5% × 2': '100.1',
    '100 + 5 × 2%': '100.1',
    '200 ÷ 10%': '2000',
    '(100 + 20) + 10%': '132',
    '100+20+10%': '122',
    '100+5%+5%': '105.05',
    '10% + 5%': '0.15',
    '100 + 2.5% =': '102.5',
    '12% of 32': '3.84',
    '2+3% of 50': '3.5',
    '2 * 50% of 20': '20',
  }))
    assert.equal(calculate(expression), answer, expression)
})

test('calculator shorthand stays within a bounded numeric expression', () => {
  for (const [expression, answer] of Object.entries({
    '2x3': '6',
    '2 X 3': '6',
    '2(4+3)': '14',
    '(1+3)(2-1)': '4',
    '2π': '6.2831853071796',
    'sqrt(16) × 3': '12',
    '√25': '5',
    '2 × pi': '6.2831853071796',
    'π * 2': '6.2831853071796',
    '12 mod 5': '2',
    '−7 mod 5': '3',
    '0!': '1',
    '13!': '6227020800',
    '2^3!': '64',
  }))
    assert.equal(calculate(expression), answer, expression)
  for (const expression of [
    '1x',
    'x2',
    '0x20',
    '(2)(3',
    '3 + 5% of',
    '3 of 10',
    '4% of',
    'pi',
    '2 pics',
    'sqrt 9',
    'sqrt(-1)',
    'sqrt(0/0)^0',
    'sqrt(9,4)',
    '12 mod 0',
    '0.5!',
    '(-1)!',
    '2!!',
    '171!',
    '10000000!',
    '(10^999)^0',
    'sin(0)',
    '2 alert(1)',
  ])
    assert.equal(calculate(expression), undefined, expression)
})
test('a chosen result only boosts a matching row in the same profile until history is cleared', () => {
  const db = new LibraryDB()
  const data = createWorkspace()
  const space = data.spaces[0]
  const a = space.profileId
  const args = {
    space,
    data,
    mode: 'new' as const,
    input: 'sett',
    recent: [],
    actionsOnly: false,
    suggestions: [],
    history: [],
  }
  const page = { url: 'https://test.example/other', title: 'Other Settings', visits: 1, lastVisit: 1 }
  assert.equal(matches({ ...args, history: [page] })[0].kind, 'command')
  db.recordPick(a, ' Sett ', page.url, 12)
  const memory = db.commandMemory(a, 'sett')
  assert.equal(matches({ ...args, history: [page], memory })[0].kind, 'history')
  assert.equal(matches({ ...args, memory })[0].kind, 'command')
  assert.equal(db.commandMemory('other', 'sett').choice, undefined)
  db.recordPick(a, 'local', 'arc://history/grouped?q=private')
  db.recordPick(a, 'chrome://settings?search=private', page.url)
  assert.equal(db.commandMemory(a, 'local').choice, undefined)
  assert.equal(db.commandMemory(a, 'chrome://settings?search=private').choice, undefined)
  db.recordPick(a, '', 'action:sidebar', 25)
  const used = db.commandMemory(a, '')
  assert.equal(matches({ ...args, input: '', memory: used, actionsOnly: true })[0].title, 'Hide Sidebar')
  db.removeHistory(a, page.url)
  assert.equal(db.commandMemory(a, 'sett').choice, undefined)
  db.removeHistory(a, undefined, 26)
  assert.equal(db.commandMemory(a, '').usage.sidebar, 1)
  db.clearProfile(a)
  assert.deepEqual(db.commandMemory(a, '').usage, {})
  db.close()
})
test('folder suggestions match a single path component and can follow tabs across Spaces', () => {
  const data = createWorkspace()
  const [first, second] = data.spaces
  const root = { zone: 'pinned' as const, spaceId: second.id }
  const parent = makeFolder(data, root, 'Travel')!
  makeFolder(data, { ...root, folderId: parent }, 'Itinerary')
  const run = (input: string) =>
    matches({
      data,
      space: first,
      currentId: first.activeId!,
      input,
      mode: 'new',
      actionsOnly: false,
      recent: [],
      suggestions: [],
      history: [],
    })
  const folders = (query: string) =>
    run(query)
      .filter((r) => r.kind === 'folder')
      .map((r) => r.title)
  assert.deepEqual(folders('itiner'), [
    'Open Work / Travel / Itinerary',
    'Pin to Work / Travel / Itinerary',
  ])
  assert.deepEqual(folders('travel'), ['Open Work / Travel', 'Pin to Work / Travel'])
  assert.equal(run('move')[0].kind, 'move')
  openTab(data, 'https://test.example/', { zone: 'today', spaceId: second.id }, 'Example')
  assert.equal(run('Example')[0].kind, 'tab')
  assert.equal(run('Example')[1].kind, 'search')
})

test('extension choices follow the Profile, disappear on uninstall and never appear in private results', () => {
  const db = new LibraryDB()
  const data = createWorkspace(),
    space = data.spaces[0]
  const profile = space.profileId
  const id = 'a'.repeat(32)
  const item = { id, name: 'City Maps', version: '1', action: true, path: '/local' }
  const args = {
    space,
    data,
    mode: 'new' as const,
    input: 'city maps',
    history: [],
    recent: [],
    actionsOnly: false,
    suggestions: [],
    extensions: [item],
  }
  assert.equal(matches(args)[0].kind, 'extension')
  assert.equal(
    matches({ ...args, windowMode: 'incognito' }).some((r) => r.kind === 'extension'),
    false,
  )
  db.recordPick(profile, args.input, 'extension:' + id)
  assert.equal(
    matches({ ...args, input: '', actionsOnly: true, memory: db.commandMemory(profile, '') })[0].kind,
    'extension',
  )
  const memory = db.commandMemory(profile, args.input)
  assert.equal(matches({ ...args, memory, extensions: [] })[0].kind, 'search')
  assert.equal(db.commandMemory('profile-2', args.input).choice, undefined)
  db.removeHistory(profile)
  assert.deepEqual(db.commandMemory(profile, args.input).usage, {})
  db.close()
})

test('same document suggestions collapse on Arc’s configured hosts and keep distinct picks and unrelated sites', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const args = {
    data,
    space,
    input: 'project',
    mode: 'new' as const,
    recent: [],
    actionsOnly: false,
    suggestions: [],
  }
  const title = 'Project Board'
  const history = [
    'https://www.figma.com/doc?node=1',
    'https://www.figma.com/doc?node=2',
    'https://shop.example/page/1',
    'https://shop.example/page/2',
    'https://figma.com.example/doc',
    'https://figma.com.example/page',
  ].map((url, i) => ({ url, title, visits: i + 1, lastVisit: i }))
  const rows = matches({ ...args, history })
  assert.equal(rows.filter((r) => r.kind === 'history').length, 5)
  assert.equal(
    rows.filter((r) => r.kind === 'history' && r.url.startsWith('https://www.figma.com')).length,
    1,
  )
  const url = 'https://figma.com/doc?node=3'
  openTab(data, url, { zone: 'today', spaceId: space.id }, title)
  const withLive = matches({ ...args, history })
  assert.ok(withLive.some((r) => r.kind === 'tab' && r.page.url === url))
  assert.ok(!withLive.some((r) => r.kind === 'history' && r.url.startsWith('https://www.figma.com')))
  const withPick = matches({ ...args, history, memory: { choice: history[0].url, usage: {} } })
  assert.equal(withPick[0].kind, 'history')
  assert.equal(resultPreview(withPick[0]), 'figma.com/doc?node=1')
  assert.ok(!withPick.some((r) => r.kind === 'tab' && r.page.url === url))
})

test('suggestion subtitles keep the host and the end of a URL, with no credentials', () => {
  assert.equal(suggestionAddress('https://someone:pass@www.example.com/'), 'example.com')
  const full = 'example.com/this-is-a-very-long-url-that-needs-truncation/in-the-middle'
  assert.equal(suggestionAddress('https://' + full, true), full.slice(0, 18) + '…' + full.slice(-21))
  assert.equal(suggestionAddress('https://' + full), full)
  assert.equal(suggestionAddress('arc://settings/privacy'), 'arc://settings/privacy')
})

test('ChatGPT is a separate opt-in destination and never replaces the primary search', () => {
  const data = createWorkspace()
  const args = {
    data,
    space: data.spaces[0],
    history: [],
    recent: [],
    mode: 'new' as const,
    input: 'what is two plus two',
    suggestions: ['what is two plus two at school', 'what is two plus two in binary'],
    actionsOnly: false,
  }
  const profile = data.profiles[0]
  assert.equal(matchSite(profile.searches, 'gpt'), undefined)
  assert.equal(
    matches(args).some((r) => r.kind === 'search' && r.chat),
    false,
  )
  data.settings.chatGPT = true
  const chat = matchSite(profile.searches, 'ChatG', true)
  assert.equal(chat?.name, 'ChatGPT')
  assert.equal(chat, matchSite(profile.searches, 'gpt', true))
  assert.equal(navigateTo('one & two', profile, chat), 'https://chatgpt.com/?q=one%20%26%20two')
  const rows = matches(args)
  assert.equal(rows[0].title, args.input)
  assert.equal(rows[1].title, args.suggestions[0])
  assert.equal(rows[2].trailing, 'Ask ChatGPT')
  const restricted = { ...args, maxDisabledByPolicy: true }
  assert.equal(
    matches(restricted).some((r) => r.kind === 'search' && r.chat),
    false,
  )
  assert.deepEqual(matches({ ...restricted, site: chat }), [])
  const actions = (disabled: boolean) =>
    matches({
      ...args,
      maxDisabledByPolicy: disabled,
      input: 'ChatGPT',
      actionsOnly: true,
    }).some((r) => r.kind === 'command' && r.action.id === 'gptMessage')
  assert.equal(actions(false), true)
  assert.equal(actions(true), false)
  assert.equal(data.settings.chatGPT, true)
  assert.deepEqual(
    matches({ ...args, site: chat }).map((r) => r.title),
    [args.input],
  )
  assert.equal(
    matches({ ...args, input: 'arc://settings' }).some((r) => r.trailing === 'Ask ChatGPT'),
    false,
  )
  const custom = { id: 'own', name: 'Custom', keyword: 'gpt', template: 'https://search.example/?q=%s' }
  assert.equal(matchSite([custom], 'gpt', true), custom)
})

test('a Space name leads title matches while addresses, remembered visits and explicit commands keep priority', () => {
  const data = createWorkspace()
  const [space, target] = data.spaces
  target.name = 'FINANCE'
  const page = {
    title: 'Finance for travelers',
    url: 'https://travel.example/finance',
    lastVisit: 2,
    visits: 8,
  }
  const args = {
    data,
    space,
    mode: 'new' as const,
    actionsOnly: false,
    input: 'finan',
    recent: [],
    history: [page],
    suggestions: [],
  }
  const ranked = matches(args)
  assert.deepEqual(
    ranked.slice(0, 3).map((r) => r.kind),
    ['space', 'search', 'history'],
  )
  assert.equal(resultPreview(ranked[0]), 'Focus on FINANCE')
  assert.equal(matches({ ...args, input: 'Focus on finan' })[0].kind, 'space')
  assert.equal(matches({ ...args, input: 'f', history: [] })[0].kind, 'search')
  assert.equal(
    matches({ ...args, history: [{ ...page, url: 'https://finance.example/' }] })[0].kind,
    'history',
  )
  assert.equal(matches({ ...args, memory: { choice: page.url, usage: {} } })[0].kind, 'history')
  assert.equal(
    matches({ ...args, windowMode: 'little' }).some((r) => r.kind === 'space'),
    false,
  )
  target.name = 'Side Projects'
  assert.equal(matches({ ...args, input: 'proj' })[0].kind, 'search')
  target.name = 'localhost'
  assert.equal(matches({ ...args, input: 'localhost' })[0].kind, 'address')
  target.name = 'History Circle'
  assert.equal(matches({ ...args, input: 'history' })[0].kind, 'command')
})

test('the Open in Space command names a routed Peek only while it is open', () => {
  const data = createWorkspace()
  const [space, work] = data.spaces
  const input = {
    data,
    space,
    input: 'Open in Work',
    currentId: space.activeId ?? undefined,
    mode: 'actions' as const,
    history: [],
    recent: [],
    suggestions: [],
    actionsOnly: true,
  }
  function title(promotionTarget?: string) {
    return matches({ ...input, promotionTarget }).find(
      (row) => row.kind === 'command' && row.action.id === 'moveHere',
    )?.title
  }
  assert.equal(title(work.id), 'Open in Work')
  assert.equal(title(), undefined)
})

test('only the available pinned-section action appears for the current Space and window', () => {
  const data = createWorkspace()
  const [space, empty] = data.spaces
  function list(target: typeof space, collapsed: Record<string, boolean>) {
    const layout = { sidebarHidden: false, toolbar: false, collapsed }
    return ['Expand Pinned', 'Collapse Pinned'].flatMap((input) =>
      matches({
        data,
        space: target,
        layout,
        input,
        mode: 'actions',
        actionsOnly: true,
        currentId: target.activeId ?? undefined,
        history: [],
        recent: [],
        suggestions: [],
      }).flatMap((r) =>
        r.kind === 'command' && ['expandPins', 'collapsePins'].includes(r.action.id)
          ? [r.action.id]
          : [],
      ),
    )
  }
  assert.deepEqual(list(space, {}), ['collapsePins'])
  assert.deepEqual(list(space, { [space.id]: true }), ['expandPins'])
  space.collapsed = true
  assert.deepEqual(list(space, {}), ['expandPins'])
  assert.deepEqual(list(space, { [space.id]: false }), ['collapsePins'])
  assert.deepEqual(list(empty, {}), [])
})

test('local domain completion covers longer prefixes and leaves full URLs, text and exact hosts alone', () => {
  for (const [input, expected] of Object.entries({
    twit: 'twitch.tv',
    twitt: 'twitter.com',
    arxiv: 'arxiv.org',
    Bandca: 'bandcamp.com',
    nasa: 'nasa.gov',
    'amazon.co.u': 'amazon.co.uk',
    steamco: 'steamcommunity.com',
    'weather.g': 'weather.gov',
    wikim: 'wikimedia.org',
    lemon: 'lemonde.fr',
    disneyp: 'disneyplus.com',
    pyth: 'python.org',
    '9to5': '9to5mac.com',
    cN: 'cnn.com',
    cnb: 'cnbc.com',
    arDui: 'arduino.cc',
    apod: 'apod.nasa.gov',
    ncbi: 'ncbi.nlm.nih.gov',
    'en.wikt': 'en.wiktionary.org',
    'de.wiki': 'de.wikipedia.org',
    mitpres: 'mitpress.mit.edu',
    'google.co.j': 'google.co.jp',
    heise: 'heise.de',
    gallica: 'gallica.bnf.fr',
    myacco: 'myaccount.google.com',
    mediaf: 'mediafire.com',
    'getty.e': 'getty.edu',
    nobelpri: 'nobelprize.org',
    xkc: 'xkcd.com',
    'science.n': 'science.nasa.gov',
    'abc.c': 'abc.com',
    'uscis.': 'uscis.gov',
    rambl: 'rambler.ru',
  }))
    assert.deepEqual(popularAddress(input), { host: expected, url: 'https://' + expected + '/' }, input)
  for (const s of [
    'y',
    'A',
    ' ',
    'nasa.gov',
    'nasa.gov/',
    'ju',
    'ga',
    'justice.gov',
    'www.justice.gov/path',
    'ads.doublecli',
    'googleads.g.',
    'plus.goog',
    'goo.g',
    'xk',
    'mega.nz',
    'feedburn',
    'tinyur',
    'NASA climate',
    'nasa..g',
    'nasa@',
    'https://nasa',
    'github.com?x',
    'nasa#hash',
    'goo\\gle',
    'twi t',
    'album title',
  ]) {
    assert.equal(popularAddress(s), undefined, s)
  }
})

test('a visited root wins as a single result and the literal search stays second', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const args = {
    data,
    space,
    input: 'you',
    mode: 'new' as const,
    recent: [],
    actionsOnly: false,
    history: [],
    suggestions: [],
  }
  const root = { url: 'https://www.youtube.com/', title: 'YouTube', visits: 1, lastVisit: 42 }
  const results = matches({ ...args, history: [root] })
  assert.equal(results[0].kind, 'history')
  assert.equal(results[1].kind, 'search')
  assert.ok(!results.some((r) => r.kind === 'address'))
  const unrelated = matches({ ...args, history: [{ ...root, url: 'https://you.example/video' }] })
  assert.equal(unrelated[0].kind, 'history')
  assert.ok(unrelated.some((r) => r.kind === 'address' && r.url === 'https://youtube.com/'))
  const fresh = matches({ ...args, input: 'bandca' })
  assert.equal(fresh[0].kind, 'address')
  assert.equal(fresh[1].kind, 'search')
  assert.equal(matches({ ...args, input: 'bandca', complete: false })[0].kind, 'search')
  assert.equal(resultPreview(matches({ ...args, input: 'amazon.co' })[0]), 'amazon.co')
  assert.ok(!matches({ ...args, input: 'bandca', actionsOnly: true }).some((r) => r.kind === 'address'))
  openTab(data, root.url, { spaceId: space.id, zone: 'today' }, root.title)
  const opened = matches(args)
  assert.equal(opened[0].kind, 'tab')
  assert.ok(!opened.some((r) => r.kind === 'address'))
})

test('the local Site Search palette ignores transparent pixels and the white backing of a multicolor mark', () => {
  const pixels = new Uint8ClampedArray([
    255, 255, 255, 255, 252, 252, 252, 255, 0, 0, 0, 0, 5, 0, 247, 40, 90, 10, 160, 255, 92, 12, 164,
    255, 35, 35, 35, 255, 35, 35, 35, 255,
  ])
  assert.equal(faviconColor(pixels.subarray(0, 16)), undefined)
  assert.equal(faviconColor(pixels), '#5b0ba2')
  assert.notEqual(faviconColor(new Uint8ClampedArray([255, 255, 0, 255])), '#ffff00')
})

test('custom Site Search artwork comes only from the same origin and Profile and follows history removal', () => {
  const db = new LibraryDB()
  const template = 'https://garden.test/search?q=%s'
  const icon = 'data:image/png;base64,abc'
  for (const url of ['https://garden.test.evil/', 'http://garden.test/', 'https://garden.test:4100/'])
    db.visit('a', { url, title: 'Garden', favicon: icon })
  db.visit('b', { url: 'https://garden.test/', title: 'Garden', favicon: icon })
  db.visit('a', {
    url: 'https://garden.test/not-an-icon',
    title: 'Garden',
    favicon: 'https://garden.test/icon.ico',
  })
  assert.equal(db.siteSearchIcon('a', template), undefined)
  assert.equal(db.siteSearchIcon('b', 'https://%s.garden.test/'), undefined)
  db.visit('a', { url: 'https://garden.test/tours', title: 'Garden', favicon: icon })
  assert.equal(db.siteSearchIcon('a', template), icon)
  assert.equal(db.originIcon('a', 'https://garden.test'), icon)
  assert.equal(db.originIcon('a', 'https://garden.test/path'), undefined)
  assert.equal(db.originIcon('a', 'https://garden.test:4101'), undefined)
  assert.equal(db.originIcon('c', 'https://garden.test'), undefined)
  db.removeHistory('a', 'https://garden.test/tours')
  assert.equal(db.siteSearchIcon('a', template), undefined)
  assert.equal(db.siteSearchIcon('b', template), icon)
  assert.equal(db.originIcon('a', 'https://garden.test'), undefined)
  db.close()
})

test('Pin to lists every destination under the web search and recognizes the real folder path', () => {
  const data = createWorkspace()
  const [first, work] = data.spaces
  const root = { zone: 'pinned' as const, spaceId: work.id }
  const main = makeFolder(data, root, 'Design / Product')!
  const leaf = makeFolder(data, { ...root, folderId: main }, '🪴 Reléase notes')!
  const alt = makeFolder(data, { ...root, spaceId: first.id }, 'Release Notes')!
  const winter = makeFolder(data, root, '冬の旅行')!
  const clients = Array.from({ length: 27 }, (_, i) => makeFolder(data, root, 'Client ' + (i + 1)))
  const run = (
    input: string,
    currentId: string | undefined,
    mode: 'new' | 'actions' | 'split' | 'location' = 'new',
  ) =>
    matches({
      data,
      space: first,
      currentId,
      input,
      mode,
      actionsOnly: mode === 'actions',
      history: [],
      recent: [],
      suggestions: ['Pin to a website'],
    })
  const pin = (q: string) =>
    run(q, first.activeId!).flatMap((r) => (r.kind === 'folder' && r.pin ? [r.id] : []))
  const all = run(' Pin  To   ', first.activeId!)
  assert.equal(all[0].kind, 'search')
  assert.equal(all.length, 33)
  assert.ok(all.slice(1).every((r) => r.kind === 'folder' && r.pin))
  assert.equal(pin('Pin to ').length, 32)
  assert.deepEqual(pin('pin to work notes'), [leaf])
  assert.deepEqual(pin('pin to Design product relea'), [leaf])
  assert.deepEqual(pin('pin to relaese'), [alt, leaf])
  assert.deepEqual(pin('pin to releases'), [alt, leaf])
  assert.deepEqual(pin('pin to relese'), [alt, leaf])
  assert.deepEqual(pin('pin to 🪴'), [leaf])
  assert.deepEqual(pin('pin to 旅行'), [winter])
  assert.deepEqual(pin('pin to 22'), [clients[21]])
  assert.deepEqual(pin('pin to work / des'), [main, leaf])
  assert.deepEqual(pin('pin to 999'), [])
  assert.deepEqual(pin('reléase'), [alt, leaf])
  assert.deepEqual(pin('Relaese'), [alt, leaf])
  assert.ok(run('pin to', undefined).every((r) => r.kind !== 'folder'))
  assert.ok(run('pin to', first.activeId!, 'split').every((r) => r.kind !== 'folder'))
  assert.ok(run('pin to', first.activeId!, 'actions').every((r) => r.kind === 'folder' && r.pin))
  assert.equal(
    run('pin to work notes', first.activeId!, 'location')[1]?.title,
    'Pin to Work / Design / Product / 🪴 Reléase notes',
  )
  assert.equal(
    run('open release notes', first.activeId!).some((r) => r.kind === 'folder' && r.pin),
    false,
  )
})

test('Developer addresses keep navigation first and offer a deliberate search for the full text', () => {
  const data = createWorkspace()
  const profile = data.profiles[0]
  profile.engine = 'DuckDuckGo'
  const input = 'https://example.test/garden?page=1&query=rome#day'
  const query = {
    space: data.spaces[0],
    data,
    input,
    mode: 'location' as const,
    actionsOnly: false,
    history: [],
    recent: [],
    suggestions: [],
    developer: true,
  }
  const url = 'https://duckduckgo.com/?q=' + encodeURIComponent(input)
  const rows = matches({ ...query, memory: { choice: url, usage: {} } })
  assert.deepEqual(
    rows.slice(0, 2).map((r) => [r.kind, r.title, 'url' in r && r.url, r.trailing]),
    [
      ['address', input, input, undefined],
      ['search', input, url, 'DuckDuckGo'],
    ],
  )
  for (const other of [
    { ...query, developer: false },
    { ...query, mode: 'new' as const },
    { ...query, input: 'arc://settings' },
    { ...query, input: 'file:///notes.txt' },
  ]) {
    assert.ok(!matches(other).some((r) => r.kind === 'search'))
  }
})

test('Clear Archive follows the current Profile even when a large archive contains only folders', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const profile = newProfile('Office')
  data.profiles.push(profile)
  const args = {
    space,
    data,
    mode: 'new' as const,
    input: 'Clear Archive',
    recent: [],
    actionsOnly: true,
    suggestions: [],
    history: [],
  }
  const clear = () => matches(args).some((r) => r.kind === 'command' && r.action.id === 'clearArchive')
  data.archiveFolders = Array.from({ length: 1024 }, (_, i) => ({
    id: 'folder-' + i,
    name: 'Plan ' + i,
    open: false,
    reason: 'closed' as const,
    when: i,
    from: { spaceId: 'removed', zone: 'pinned' as const },
    profileId: profile.id,
  }))
  assert.equal(clear(), false)
  data.archiveFolders[900].profileId = space.profileId
  assert.equal(clear(), true)
  Object.freeze(data.archiveFolders)
  assert.equal(hasArchive(data, profile.id), true)
  assert.equal(clear(), true)
  data.archiveFolders = data.archiveFolders.filter((f) => f.profileId !== space.profileId)
  Object.freeze(data.archiveFolders)
  assert.equal(clear(), false)
  assert.equal(hasArchive(data, profile.id), true)
})

test('three letters keep a matching extension in view alongside a dense page history', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const extensions = ['Dark Reader', 'Dark Room'].map((name, i) => ({
    name,
    id: (i ? 'b' : 'a').repeat(32),
    version: '1',
    path: '/local',
    action: true,
  }))
  const history = Array.from({ length: 12 }, (_, i) => ({
    url: 'https://darkreader.org/help/' + i,
    title: 'Dark Reader help ' + i,
    visits: 20,
    lastVisit: 100 - i,
  }))
  const args = {
    space,
    data,
    mode: 'new' as const,
    actionsOnly: false,
    recent: [],
    input: 'dar',
    suggestions: [],
    history,
    extensions,
  }
  const keys = (rows: ReturnType<typeof matches>) => rows.slice(0, 4).map((r) => r.kind)
  const rows = matches(args)
  assert.deepEqual(keys(rows), ['history', 'search', 'extension', 'history'])
  assert.equal(rows[2].title, 'Extension: Dark Reader')
  assert.equal(matches({ ...args, input: 'DARK' })[2].title, 'Extension: Dark Reader')
  assert.equal(
    matches({ ...args, input: 'da' })
      .slice(0, 4)
      .some((r) => r.kind === 'extension'),
    false,
  )
  assert.equal(matches({ ...args, input: 'darkreader.org' })[0].kind, 'address')
  assert.equal(
    matches({ ...args, windowMode: 'incognito' }).some((r) => r.kind === 'extension'),
    false,
  )
  for (const mode of ['split', 'vertical', 'move'] as const)
    assert.equal(
      matches({ ...args, mode }).some((r) => r.kind === 'extension'),
      false,
    )
  const pages = history.map((h, i) => ({ ...h, url: 'https://store.example/' + i }))
  assert.deepEqual(keys(matches({ ...args, history: pages })), [
    'extension',
    'search',
    'history',
    'history',
  ])
  const chosen = matches({ ...args, history: pages, memory: { choice: pages[5].url, usage: {} } })
  assert.equal(chosen[0].title, pages[5].title)
  assert.deepEqual(keys(chosen), ['history', 'search', 'extension', 'history'])
  const learned = matches({ ...args, memory: { choice: 'extension:' + extensions[1].id, usage: {} } })
  assert.equal(learned[0].title, 'Extension: Dark Room')
  const complete = openTab(
    data,
    'https://darkreader.org/docs',
    { spaceId: space.id, zone: 'today' },
    'Dark Reader notes',
  )
  assert.deepEqual(keys(matches({ ...args, recent: [complete.id] })), [
    'tab',
    'search',
    'extension',
    'history',
  ])
})

test('a named command stays visible without overriding a completed host, exact pick or keyword', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const tab = openTab(data, 'https://museum.test/', { spaceId: space.id, zone: 'today' }, 'Museum')
  const history = Array.from({ length: 9 }, (_, i) => ({
    url: 'https://setting.example/' + i,
    title: 'Settings help ' + i,
    visits: 20,
    lastVisit: 200 - i,
  }))
  const args = {
    space,
    data,
    mode: 'new' as const,
    currentId: tab.id,
    input: 'sett',
    actionsOnly: false,
    suggestions: [],
    recent: [],
    history,
  }
  const rows = matches(args)
  assert.equal(rows[0].title, history[0].title)
  assert.equal(rows[1].kind, 'search')
  assert.equal(rows[2].title, 'Settings')
  const pages = history.map((h, i) => ({ ...h, url: 'https://help.example/' + i }))
  assert.equal(matches({ ...args, history: pages })[0].title, 'Settings')
  assert.equal(
    matches({ ...args, history: pages, memory: { usage: {}, choice: pages[5].url } })[0].title,
    pages[5].title,
  )
  assert.equal(matches({ ...args, input: 'new', history: [] })[0].title, 'Add Split View')
  assert.equal(matches({ ...args, input: 'new space', history: [] })[0].title, 'New Space…')
  const profile = data.profiles[0]
  profile.searches.push({
    id: 'keyword',
    name: 'Store',
    keyword: 'sett',
    template: 'https://store.example/',
  })
  assert.equal(matches(args)[0].kind, 'address')
})

test('local site alternatives follow the search row and yield to open tabs, visits and exact picks', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const wiki = openTab(
    data,
    'https://www.wikipedia.org/',
    { spaceId: space.id, zone: 'today' },
    'Wikipedia',
  )
  const args = {
    space,
    data,
    input: 'wiki',
    mode: 'new' as const,
    actionsOnly: false,
    recent: [wiki.id],
    suggestions: ['wiki projects'],
    history: [],
  }
  const rows = matches(args)
  assert.deepEqual(
    rows.slice(0, 5).map((r) => r.title),
    ['Wikipedia', 'wiki', 'Wikimedia', 'Fandom', 'wikiHow'],
  )
  assert.deepEqual(
    rows.slice(0, 5).map((r) => r.kind),
    ['tab', 'search', 'address', 'address', 'address'],
  )
  assert.deepEqual(rows.slice(2, 5).map(resultPreview), ['wikimedia.org', 'wikia.com', 'wikihow.com'])
  const history = [
    { url: 'https://www.wikimedia.org/', title: 'Wikimedia project', visits: 20, lastVisit: 200 },
  ]
  const visited = matches({ ...args, history })
  assert.equal(visited.filter((r) => resultPreview(r) === 'wikimedia.org').length, 1)
  assert.ok(visited.some((r) => r.kind === 'history' && r.url === history[0].url))
  const chosen = matches({ ...args, memory: { choice: 'https://wikihow.com/', usage: {} } })
  assert.equal(chosen[0].title, 'wikiHow')
  assert.equal(chosen[1].title, 'wiki')
  assert.ok(!matches({ ...args, complete: false }).some((r) => r.kind === 'address'))
  assert.ok(!matches({ ...args, actionsOnly: true }).some((r) => r.kind === 'address'))
  assert.ok(!matches({ ...args, input: 'wiki page' }).some((r) => r.kind === 'address'))
  const targets = matches({ ...args, input: 'twit' })
    .filter((r) => r.kind === 'address')
    .map(resultPreview)
  assert.deepEqual(targets, ['twitch.tv', 'twitter.com'])
  const shorter = matches({ ...args, input: 'tw' })
    .filter((r) => r.kind === 'address')
    .map(resultPreview)
  assert.deepEqual(shorter, ['twitch.tv'])
  const stored = { url: 'https://www.mediafire.com/', title: 'A visit', visits: 20, lastVisit: 200 }
  for (const input of ['medi', 'mediaf']) {
    const results = matches({ ...args, input, history: [stored] })
    const matching = results.filter((r) => resultPreview(r) === 'mediafire.com')
    assert.equal(matching.length, 1)
    assert.equal(matching[0].kind, 'history')
    assert.equal(matching[0].url, stored.url)
  }
})

test('each offline alternative is reachable by its own prefix and only points to its HTTPS root', () => {
  const keys = new Set<string>()
  for (const [host, title] of siteNames) {
    assert.ok(!keys.has(host), host)
    keys.add(host)
    const inputs = Array.from(host.split('.')[0], (_, i) => host.slice(0, i + 1))
    const result = inputs.flatMap(localSites).find((s) => s.host === host && s.title)
    const root = new URL('https://' + host)
    assert.equal(root.hostname, host)
    assert.deepEqual(result, { host, title, url: root.origin + '/' }, host)
  }
})

test('overlapping named sites are alternatives to the same primary completion, with no regional repeats', () => {
  const cases = [
    ['lin', 'linkedin.com', 'Linear', 'LINE', 'Linktree'],
    ['linE', 'linear.app', 'LINE'],
    ['cla', 'classroom.google.com', 'Claude', 'Clarín'],
    ['nas', 'nasdaq.com', 'NASA'],
    ['mys', 'mysql.com', 'Myspace'],
    ['acc', 'accuweather.com', 'Google Accounts'],
    ['med', 'medium.com', 'MediaFire', 'Stanford Medicine'],
    ['time', 'time.com', 'The Times of India', 'Time and Date'],
    ['dee', 'deepl.com', 'Deezer'],
    ['fed', 'fedoraproject.org', 'FedEx', 'Federal Register'],
    ['git', 'github.com', 'GitLab', 'Git', 'The GitHub Blog'],
    ['amazon', 'amazon.com'],
    ['ama', 'amazon.com'],
    ['twit', 'twitch.tv', 'X'],
    ['wik', 'wikipedia.org', 'Wikimedia', 'Fandom', 'wikiHow'],
    ['the', 'theverge.com', 'The Guardian', 'The Atlantic', 'The Times'],
  ]
  for (const [prefix, host, ...titles] of cases) {
    const [first, ...rest] = localSites(prefix)
    assert.equal(first.host, host, prefix)
    assert.deepEqual(
      rest.map((site) => site.title),
      titles,
      prefix,
    )
    for (const site of rest) {
      assert.equal(site.host.startsWith(prefix.toLowerCase()), true)
      assert.equal(site.url, 'https://' + site.host + '/')
    }
    assert.ok(rest.length < 4)
    assert.equal(new Set([first, ...rest].map((site) => site.host)).size, rest.length + 1)
  }
  for (const s of [
    'lin ',
    'line.me',
    'line.me/path',
    'line.me?',
    'https://lin',
    'lin@domain.test',
    'news.gov',
    'nas search',
  ])
    assert.deepEqual(localSites(s), [])
  assert.equal(localSites('li').length, 1)
  assert.equal(localSites('amazon.co.').length, 1)
})

test('an active host keeps completing through a partial preference name without hiding the command', () => {
  const data = createWorkspace()
  const args = {
    space: data.spaces[0],
    data,
    input: 'lin',
    mode: 'new' as const,
    actionsOnly: false,
    suggestions: [],
    recent: [],
    history: [],
  }
  const first = (input: string) => matches({ ...args, input })[0].title
  for (const prefix of ['li', 'lin', 'LIN', 'link', 'linked', 'linkedin'])
    assert.equal(first(prefix), 'linkedin.com')
  assert.deepEqual(
    matches(args)
      .slice(0, 6)
      .map((row) => row.title),
    ['linkedin.com', 'lin', 'Linear', 'LINE', 'Linktree', 'Link Preferences'],
  )
  assert.equal(first('link preferences'), 'Link Preferences')
  assert.equal(first('/ lin'), 'Link Preferences')
  assert.equal(
    matches({ ...args, memory: { choice: 'action:settings:Links', usage: {} } })[0].title,
    'Link Preferences',
  )
  assert.equal(
    matches({ ...args, memory: { usage: { 'settings:Links': 2 } } })[0].title,
    'Link Preferences',
  )
  assert.equal(
    matches({ ...args, complete: false }).some((r) => r.kind === 'address'),
    false,
  )
  data.profiles[0].searches.find((s) => s.keyword === 'linkedin.com')!.inactive = true
  assert.equal(first('lin'), 'Link Preferences')
})

test('only round-tripping domain labels supply search aliases and never inline completions', () => {
  assert.equal(internationalHost('https://www.xn--bcher-kva.example/chapter'), 'bücher.example')
  assert.equal(internationalHost('https://bücher.xn--bcher-kva.example'), 'bücher.bücher.example')
  for (const url of [
    'https://xn--bcher-kva.example@other.test/',
    'https://user@xn--bcher-kva.example/',
    'https://example.test/xn--bcher-kva.example',
    'https://xn--.example/',
    'https://xn--a.example/',
    'ftp://xn--bcher-kva.example/',
    'https://' + 'a'.repeat(64) + '.xn--bcher-kva.example/',
  ])
    assert.equal(internationalHost(url), '', url)
  assert.equal(completeAddress('büch', 'https://xn--bcher-kva.example/'), '')
})

test('a successful visit can resolve a single-label device without sharing its path or another Profile', async () => {
  const db = new LibraryDB()
  try {
    const visit = (url: string, failed = false) =>
      db.visit('a', { url, title: 'Equipment' }, true, Date.now(), undefined, failed)
    const resolve = (q: string) => db.commandDevice('a', q)
    visit('http://forum/old?a=1#old')
    visit('https://desk/previous?code=private#hidden')
    visit('http://desk/')
    visit('https://studio.local:8443/path')
    visit('https://xn--bcher-kva/scan')
    visit('https://files.local.example/')
    visit('https://jobs:8090/')
    visit('https://portal.example/')
    visit('http://missing/path', true)
    assert.equal(await resolve('forum'), 'http://forum/')
    assert.equal(await resolve('FORUM/News?unread=1#MyLink'), 'http://forum/News?unread=1#MyLink')
    assert.equal(await resolve('desk'), 'https://desk/')
    assert.equal(await resolve('desk/calendar'), 'https://desk/calendar')
    assert.equal(await resolve('studio.local:8443'), 'https://studio.local:8443/')
    assert.equal(await resolve('jobs:8090/work'), 'https://jobs:8090/work')
    assert.equal(await resolve('BÜCHER'), 'https://xn--bcher-kva/')
    assert.equal(await db.commandDevice('b', 'forum/topic'), undefined)
    for (const q of [
      'fo',
      'forum.test',
      'forum@desk',
      'https://forum',
      'http://desk',
      'desk:99',
      'studio.local',
      'studio.local:8080',
      'files.local',
      'portal',
      'portal.example',
      'jobs',
      'missing',
      'missing/path',
      'desk #new',
      'desk\\new',
      '//desk',
      'file:8000',
      'javascript:80',
      'desk:',
      'desk:0:1',
      'desk:99999',
    ]) {
      assert.equal(await resolve(q), undefined, q)
    }
    db.removeHistory('a', 'http://forum/old?a=1#old')
    assert.equal(await resolve('forum/topic'), undefined)
    db.removeHistory('a', 'https://desk/previous?code=private#hidden')
    assert.equal(await resolve('desk/calendar'), 'http://desk/calendar')
  } finally {
    db.close()
  }
})

test('a saved intranet path wins over a remembered search and respects an explicit Site Search', () => {
  const data = createWorkspace()
  const space = data.spaces[0]
  const profile = data.profiles[0]
  const args = {
    space,
    data,
    mode: 'new' as const,
    input: 'forum/topic',
    recent: [],
    actionsOnly: false,
    suggestions: ['forum/topic 2'],
    history: [],
  }
  const typed = navigateTo(args.input, profile)!
  const device = 'http://forum/topic'
  const memory = { device, choice: 'search', usage: {} }
  for (const choice of ['search', typed]) {
    const rows = matches({
      ...args,
      memory: { ...memory, choice },
      history: [{ url: typed, title: args.input, visits: 20, lastVisit: Date.now() }],
    })
    assert.equal(rows[0].kind, 'address')
    assert.equal('url' in rows[0] && rows[0].url, device)
    assert.equal(rows[1].kind, 'search')
    assert.equal('url' in rows[1] && rows[1].url, typed)
    assert.equal(rows.filter((row) => 'url' in row && row.url === typed).length, 1)
  }
  const site = profile.searches.find((x) => x.template.includes('%s'))!
  const scoped = matches({ ...args, memory, site })
  assert.equal(scoped[0].kind, 'search')
  assert.equal('url' in scoped[0] && scoped[0].url, navigateTo(args.input, profile, site))
})
