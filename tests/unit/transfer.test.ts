import test from 'node:test'
import assert from 'node:assert/strict'
import { notePreview } from '../../src/shared/noteMarkup'
import { markdownLink, cleanURL } from '../../src/shared/urls'
import {
  counts,
  exportBookmarks,
  exportMarkdown,
  importPlan,
  parseImport,
  readSidebar,
} from '../../src/shared/transfer'
import {
  createWorkspace,
  backToReferrer,
  combine,
  splitApart,
  MAX_FAVORITES,
  selectTab,
  duplicate,
  tabById,
  tabsIn,
  validateWorkspace,
} from '../../src/shared/workspace'

test('Copy URL as Markdown keeps the cleaned address intact through Notes and import', () => {
  const title = 'Read [here](more) \\ next'
  for (const [path, expected] of [
    ['wiki/Rome_(Italy)?a=%28&b=1#(visit)', '<https://a.test/wiki/Rome_(Italy)?a=%28&b=1#(visit)>'],
    ['?n=item)&id=7&utm_source=x', '<https://a.test/?n=item)&id=7>'],
    ['?q=[text](link)&sig=123', '<https://a.test/?q=[text](link)&sig=123>'],
    ['?n=item(&utm_source=x&sig=123', '<https://a.test/?n=item(&utm_source=x&sig=123>'],
    ['?n=%29&id=7&utm_source=x', 'https://a.test/?n=%29&id=7'],
  ]) {
    const raw = 'https://a.test/' + path
    const url = cleanURL(raw)
    const link = markdownLink({ title, url: raw })
    assert.equal(link, '[Read \\[here\\](more) \\\\ next](' + expected + ')')
    assert.deepEqual(notePreview(link + '.')?.[0].runs, [{ kind: 'link', url, text: title }, '.'])
    assert.deepEqual(parseImport('- ' + link).spaces[0].pinned[0], {
      type: 'tab',
      pages: [{ title, url }],
    })
  }
})

test('bookmark HTML decodes numeric entities once and only follows the anchor href', () => {
  const text =
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A data-href="https://other.example/" \n HREF = \'https://a.test/?p=1&#38;x=2&#x26;y=3&amp;#38;z=4\'>Plan &#x1F331; &amp; &#65;</A></DL>'
  assert.deepEqual(parseImport(text).spaces[0].pinned, [
    { type: 'tab', pages: [{ url: 'https://a.test/?p=1&x=2&y=3&#38;z=4', title: 'Plan 🌱 & A' }] },
  ])
})

test('Arc Markdown is grouped by Space and heading depth, retaining original address encoding', () => {
  const text =
    '# Atlas\n\n## Favorites\n- https://example.org/guide/?a=%29&utm_source=mail\n\n## Reference\n- https://example.org/1\n\n### Saved\n- https://example.org/2\n\n## Tools\n- https://example.org/3\n\n# Reading\n\n## Favorites\n- https://example.org/4\n'
  const plan = parseImport(text)
  assert.deepEqual(counts(plan.spaces[0]), { links: 4, folders: 3, splits: 0 })
  const w = createWorkspace()
  importPlan(w, plan, w.profiles[0].id, [0, 1])
  assert.equal(w.spaces.length, 4)
  validateWorkspace(w)
  assert.equal(exportMarkdown(w).split('# Atlas')[1], text.split('# Atlas')[1])
  assert.equal(w.profiles[0].favorites.length, 0)
  assert.equal(
    tabsIn(w, w.spaces[2]).every((id) => tabById(w, id)?.sleeping),
    true,
  )
})

test('StorableSidebar restores ordered tab collections and avoids cyclic references', () => {
  const root = (id: string, childrenIds: string[], containerType = {}) => ({
    id,
    childrenIds,
    data: { itemContainer: { containerType } },
  })
  const link = (id: string) => ({
    id,
    title: id.toUpperCase(),
    data: { tab: { savedURL: 'https://example.org/' + id, savedTitle: 'Site ' + id } },
  })
  const data = {
    sidebar: {
      containers: [
        { global: {} },
        {
          spaces: [
            's',
            {
              id: 's',
              title: 'Study',
              profile: { default: true },
              newContainerIDs: [{ pinned: {} }, 'p', { unpinned: {} }, 't'],
              customInfo: { iconType: { emoji_v2: '🌵' } },
            },
            'w',
            {
              id: 'w',
              title: 'Work',
              customInfo: { iconType: { icon: 'airplane' } },
              profile: { custom: { _0: { directoryBasename: 'Profile 2' } } },
              containerIDs: ['pinned', 'pw'],
            },
          ],
          items: [
            root('p', ['a', 'b']),
            root('t', ['c']),
            root('fav', ['d'], { topApps: { _0: { default: true } } }),
            { id: 'a', data: { list: {} }, title: 'Ideas', childrenIds: ['a', 'duo'] },
            { id: 'duo', data: { splitView: {} }, childrenIds: ['e', 'f'] },
            root('pw', ['g']),
            ...'bcdefg'.split('').map(link),
          ].flatMap((item) => [item.id, item]),
        },
      ],
    },
  }
  const plan = parseImport(JSON.stringify(data))
  assert.equal(plan.skipped, 1)
  assert.deepEqual(counts(plan.spaces[0]), { links: 5, folders: 1, splits: 1 })
  const w = createWorkspace()
  const { imported } = importPlan(w, plan, w.profiles[0].id, [0, 1])
  assert.equal(imported, 6)
  validateWorkspace(w)
  assert.equal(w.profiles[0].favorites.length, 1)
  assert.notEqual(w.spaces[2].profileId, w.spaces[3].profileId)
  assert.equal(w.spaces[2].icon, '🌵')
  assert.equal(w.spaces[3].icon, 'symbol:airplane')
  const split = tabsIn(w, w.spaces[2])
    .map((id) => tabById(w, id))
    .find((t) => t?.pages.length === 2)!
  assert.equal(split.pages[0].home?.url, 'https://example.org/e')
  assert.deepEqual(split.weights, [0.5, 0.5])
  const today = tabById(w, w.spaces[2].today[0])!
  assert.equal(today.name, 'C')
  assert.equal(today.pages[0].home, undefined)
})

test('bookmark HTML import is inert, decodes entities, and rejects non-web URLs', () => {
  const plan = parseImport(
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>News &amp; More</H3><DL><p><DT><A HREF="https://a.test/?q=1&amp;x=2">Example &lt;1&gt;</A><DT><A HREF="javascript:alert(1)">Broken</A></DL><p></DL>',
  )
  assert.equal(plan.skipped, 1)
  assert.deepEqual(plan.spaces[0].pinned, [
    {
      type: 'group',
      name: 'News & More',
      children: [{ type: 'tab', pages: [{ url: 'https://a.test/?q=1&x=2', title: 'Example <1>' }] }],
    },
  ])
  const w = createWorkspace()
  importPlan(w, plan, w.profiles[0].id, [0])
  validateWorkspace(w)
  const html = exportBookmarks(w)
  assert.match(html, /Example &lt;1&gt;/)
  assert.equal(counts(parseImport(html).spaces[0]).links, 1)
})

test('excess Favorites spill into pinned tabs without data loss', () => {
  const links = Array.from({ length: 20 }, (_, i) => '- https://example.org/' + i)
  const plan = parseImport('# Overflow\n## Favorites\n' + links.join('\n'))
  const w = createWorkspace()
  importPlan(w, plan, w.profiles[0].id, [0], true)
  assert.equal(w.profiles[0].favorites.length, MAX_FAVORITES)
  assert.equal(w.spaces[2].pinned.length, 20 - MAX_FAVORITES)
  validateWorkspace(w)
})

test('Chrome bookmark JSON and Markdown links, including brackets and parentheses', () => {
  const plan = parseImport(
    JSON.stringify({
      roots: {
        bookmark_bar: { name: 'Bookmarks bar', children: [{ name: 'A', url: 'https://example.org' }] },
      },
    }),
  )
  assert.equal(counts(plan.spaces[0]).links, 1)
  assert.deepEqual(parseImport('- [Web \\[1\\]](https://example.org/a(b)c)').spaces[0].pinned[0], {
    type: 'tab',
    pages: [{ title: 'Web [1]', url: 'https://example.org/a(b)c' }],
  })
  assert.throws(() => parseImport('no bookmarks here'))
  assert.throws(() => parseImport('{'))
  assert.throws(() => parseImport('- https://name:password@example.org/'))
})

test('Swift associated values keep custom artwork, split proportions and Today group names together', () => {
  const icon = (emoji: string) => ({ _0: { iconType: { emoji_v2: { _0: emoji } } } })
  const tab = (path: string) => ({
    data: {
      tab: {
        _0: {
          savedURL: 'https://books.example/' + path,
          customInfo: icon('🌿'),
        },
      },
    },
  })
  const saved = {
    spaces: {
      books: {
        title: 'Books',
        customInfo: icon('📚'),
        newContainerIDs: [{ pinned: {} }, 'pins', { unpinned: { _0: { shared: {} } } }, 'today'],
      },
    },
    items: {
      pins: { childrenIds: ['folder'] },
      today: { childrenIds: ['group'] },
      folder: {
        title: 'Shelves',
        childrenIds: ['pair'],
        data: { list: { _0: { customInfo: icon('🌱') } } },
      },
      pair: {
        childrenIds: ['left', 'right'],
        data: {
          splitView: {
            _0: {
              itemWidthFactors: [{ rawValue: 'right' }, 0.375],
              layoutOrientation: { vertical: {} },
              focusItemID: { rawValue: 'right' },
              customInfo: icon('🧩'),
            },
          },
        },
      },
      group: { childrenIds: ['chapter'], data: { tabGroup: { _0: { title: 'Chapters' } } } },
      left: tab('left'),
      right: tab('right'),
      chapter: tab('chapter'),
    },
  }
  const [space] = parseImport(JSON.stringify(saved)).spaces
  assert.equal(space.icon, '📚')
  const [folder] = space.pinned
  assert.ok(folder.type === 'group')
  assert.equal(folder.icon, '🌱')
  const [pair] = folder.children
  assert.ok(pair.type === 'tab')
  assert.equal(pair.icon, '🧩')
  assert.equal(pair.vertical, true)
  assert.equal(pair.focused, 1)
  assert.deepEqual(pair.weights, [0.625, 0.375])
  const [chapter] = space.today
  assert.ok(chapter.type === 'tab')
  assert.equal(chapter.icon, '🌿')
  assert.equal(chapter.todayGroup?.title, 'Chapters')
})

test('a small standalone container cannot hide the shared sidebar, split order or selected Profile Favorites', () => {
  const entry = (id: string) => ({
    data: {
      tab: {
        savedTitle: 'Page ' + id,
        savedURL: 'https://local.invalid/' + id,
        savedMuteStatus: id === 'two' ? { mute: {} } : { allowAudio: {} },
      },
    },
  })
  const space = (id: string, title: string) => ({
    id,
    title,
    profile: { default: {} },
    containerIDs: ['pinned', id + '-root'],
  })
  const globalSidebar = {
    spaces: ['one', space('one', 'One'), 'two', space('two', 'Two')],
    spaceIDs: ['two', 'one'],
    topAppsContainerIDs: [{ default: true }, 'stars'],
    items: {
      stars: { childrenIds: ['favorite'] },
      'one-root': { childrenIds: ['split'] },
      'two-root': { childrenIds: ['link'] },
      favorite: entry('favorite'),
      link: entry('link'),
      split: {
        title: 'Research',
        childrenIds: ['left', 'right', 'third'],
        data: {
          splitView: {
            layoutOrientation: 'vertical',
            itemWidthFactors: ['third', 0.23, 'left', 0.52],
            focusItemID: 'right',
            customInfo: { iconType: { icon: { _0: 'planet' } } },
          },
        },
      },
      left: entry('one'),
      right: entry('two'),
      third: entry('three'),
    },
  }
  const source = JSON.stringify({
    sidebar: {
      containers: [
        { littleBrowser: {} },
        { global: {} },
        { spaces: ['spare', { title: 'Spare' }], items: [] },
        globalSidebar,
      ],
    },
  })
  const plan = parseImport(source)
  assert.deepEqual(
    plan.spaces.map((s) => s.name),
    ['Two', 'One'],
  )
  const model = createWorkspace()
  const { inserted, imported } = importPlan(model, plan, model.profiles[0].id, [1])
  assert.equal(imported, 4)
  assert.equal(inserted.length, 1)
  validateWorkspace(model)
  const favorite = tabById(model, model.profiles[0].favorites[0])!
  assert.equal(favorite.pages[0].url, 'https://local.invalid/favorite')
  const trio = tabById(model, model.spaces.at(-1)!.pinned[0])!
  assert.equal(trio.name, 'Research')
  assert.equal(trio.icon, 'symbol:planet')
  assert.equal(trio.axis, 'vertical')
  assert.deepEqual(trio.weights, [0.52, 0.25, 0.23])
  assert.equal(trio.activePage, trio.pages[1].id)
  assert.equal(trio.pages[1].muted, true)
  assert.deepEqual(
    trio.pages.map((p) => p.title),
    ['Page one', 'Page two', 'Page three'],
  )
  const both = createWorkspace()
  assert.equal(importPlan(both, plan, both.profiles[0].id, [0, 1]).imported, 5)
  assert.equal(both.profiles[0].favorites.length, 1)
  validateWorkspace(both)
})

test('invalid split children never move the focus to a different pane and sparse factors remain valid', () => {
  const source = {
    spaces: [{ id: 'one', containerIDs: { unpinned: 'today' } }],
    items: [
      { id: 'today', childrenIds: ['split'] },
      {
        id: 'split',
        data: {
          splitView: {
            focusItemID: 'b',
            itemWidthFactors: ['a', 0.25, 'gone', 0.2, 'b', 99],
          },
        },
        childrenIDs: ['gone', 'a', 'b'],
      },
      { id: 'gone', data: { tab: { savedURL: 'javascript:void(0)' } } },
      { id: 'a', data: { tab: { savedURL: 'https://a.test' } } },
      { id: 'b', data: { tab: { savedURL: 'https://b.test' } } },
    ],
  }
  const plan = parseImport(JSON.stringify(source))
  const model = createWorkspace()
  importPlan(model, plan, model.profiles[0].id, [0])
  assert.equal(plan.skipped, 1)
  const tile = tabById(model, model.spaces[2].today[0])!
  assert.equal(tile.activePage, tile.pages[1].id)
  assert.deepEqual(tile.weights, [0.25, 0.75])
  validateWorkspace(model)
})

test('Back follows the original pane after separating a split, including nested saved IDs', () => {
  const model = createWorkspace('blank')
  const tab = (id: string, referrerID?: unknown) => ({
    id,
    data: { tab: { savedURL: 'https://routes.test/' + id, referrerID } },
  })
  const plan = parseImport(
    JSON.stringify({
      spaces: [{ id: 'one', containerIDs: { unpinned: 'today' } }],
      items: [
        { id: 'today', childrenIDs: ['child', 'pair', 'unrelated'] },
        tab('child', { rawValue: 'route' }),
        { id: 'pair', childrenIDs: ['map', 'route'], data: { splitView: {} } },
        tab('map'),
        tab('route', { _0: { rawValue: 'map' } }),
        { ...tab('unrelated'), activeTabBeforeCreationID: 'route' },
      ],
    }),
  )
  const {
    inserted: [spaceId],
  } = importPlan(model, plan, model.profiles[0].id, [0])
  const [child, pair, unrelated] = model.spaces.find((s) => s.id === spaceId)!.today
  const back = (id: string) => backToReferrer(model, id, spaceId)
  const childPage = tabById(model, child)!.pages[0]
  const [map, route] = tabById(model, pair)!.pages
  assert.equal(back(childPage.id)?.id, pair)
  assert.equal(back(route.id), undefined)
  assert.equal(back(tabById(model, unrelated)!.pages[0].id), undefined)
  splitApart(model, pair, spaceId)
  const next = back(childPage.id)!
  assert.equal(next.pages[0].id, route.id)
  assert.equal(back(route.id)?.pages[0].id, map.id)
  const duplicateId = duplicate(model, next.id)!
  assert.equal(back(tabById(model, duplicateId)!.pages[0].id), undefined)
  // Reversing the row order cannot attach the opener to the wrong pane.
  combine(model, pair, next.id, 'horizontal', true, spaceId)
  assert.equal(back(childPage.id)?.id, pair)
  splitApart(model, pair, spaceId)
  assert.equal(back(route.id)?.pages[0].id, map.id)
  assert.equal(back(childPage.id)?.pages[0].id, route.id)
  validateWorkspace(model)
})

test('Back never binds a link to a different Profile or an ambiguous source item', () => {
  const model = createWorkspace('blank')
  const tab = (id: string, referrer?: string) => ({
    type: 'tab' as const,
    sourceIds: [id],
    referrer,
    pages: [{ url: 'https://links.test/' + id, title: id }],
  })
  const common = { pinned: [], favorites: [], icon: '' }
  const { inserted } = importPlan(
    model,
    {
      source: 'Arc sidebar',
      skipped: 0,
      spaces: [
        {
          ...common,
          name: 'Home',
          profile: 'Personal',
          today: [tab('child', 'work'), tab('conflict', 'shared'), tab('shared'), tab('shared')],
        },
        { ...common, name: 'Studio', profile: 'Work', today: [tab('work')] },
      ],
    },
    model.profiles[0].id,
    [0, 1],
  )
  const first = model.spaces.find((s) => s.id === inserted[0])!
  for (const id of first.today.slice(0, 2)) {
    const child = tabById(model, id)!
    assert.equal(child.referrerId, undefined)
    assert.equal(child.pages[0].referrerPageId, undefined)
  }
  validateWorkspace(model)
})

test('Arc tab referrers can point forward in the file but never into the existing profile', () => {
  const model = createWorkspace()
  const existing = Object.keys(model.items)[0]
  const tab = (id: string, referrerID?: string) => ({
    id,
    data: { tab: { savedURL: 'https://example.com/' + id, referrerID } },
  })
  const plan = parseImport(
    JSON.stringify({
      spaces: [{ id: 'one', containerIDs: { unpinned: 'today' } }],
      items: [
        { id: 'today', childrenIDs: ['child', 'opener', 'other', 'loop'] },
        { ...tab('child', 'opener'), isUnread: true },
        tab('opener'),
        { ...tab('other', existing), isUnread: 'true' },
        tab('loop', 'loop'),
      ],
    }),
  )
  importPlan(model, plan, model.profiles[0].id, [0])
  const [child, opener, other, loop] = model.spaces[2].today
  assert.equal(tabById(model, child)!.referrerId, opener)
  assert.equal(tabById(model, child)!.unread, true)
  assert.equal(tabById(model, other)!.unread, undefined)
  assert.ok(opener && opener !== 'opener')
  assert.equal(tabById(model, other)!.referrerId, undefined)
  assert.equal(tabById(model, loop)!.referrerId, undefined)
  const copy = duplicate(model, child)!
  assert.equal(tabById(model, copy)?.unread, undefined)
  assert.equal(tabById(model, child)?.unread, true)
  selectTab(model, child, model.spaces[0].id)
  assert.equal(tabById(model, child)?.unread, true)
  selectTab(model, child, model.spaces[2].id)
  assert.equal(tabById(model, child)?.unread, undefined)
  validateWorkspace(model)
})

test('Arc’s global container wins over a larger Little Arc collection in either order', () => {
  const sidebar = { spaces: { home: { title: 'Desk' } }, items: [] }
  const little = {
    spaces: ['small', { containerIDs: ['unpinned', 'today'] }],
    items: [
      'today',
      { childrenIds: ['a'] },
      'a',
      { data: { tab: { savedURL: 'https://other.example/' } } },
    ],
  }
  const global = { global: {} },
    window = { littleBrowser: {} }
  for (const containers of [
    [window, little, global, sidebar],
    [global, sidebar, window, little],
    ['littleBrowser', little, 'global', sidebar],
    { littleBrowser: little, global: sidebar },
  ]) {
    const plan = parseImport(JSON.stringify({ sidebar: { containers } }))
    assert.deepEqual(
      plan.spaces.map((s) => s.name),
      ['Desk'],
    )
    assert.equal(counts(plan.spaces[0]).links, 0)
  }
})

test('incomplete global and legacy sidebar containers fall back to a readable collection', () => {
  const actual = { spaces: { home: { title: 'Desk' } }, items: [] }
  const damaged = { spaces: ['lost', null, 'extra', false], items: { a: {}, b: {} } }
  for (const containers of [
    [{ global: {} }, damaged, { other: {} }, actual],
    { global: { spaces: {}, items: { a: {}, b: {}, c: {} } }, other: actual },
    [damaged, actual],
  ]) {
    const plan = parseImport(JSON.stringify({ containers }))
    assert.deepEqual(
      plan.spaces.map((s) => s.name),
      ['Desk'],
    )
  }
})

test('window-only and private containers cannot become the fallback regular sidebar', () => {
  const local = {
    spaces: ['small', { title: 'Window only', containerIDs: ['unpinned', 'today'] }],
    items: {
      today: { childrenIds: ['tab'] },
      tab: { data: { tab: { savedURL: 'https://scope.example/' } } },
    },
  }
  const main = { spaces: { home: { title: 'Main' } }, items: [] }
  const plan = (containers: unknown) => parseImport(JSON.stringify({ sidebar: { containers } }))
  for (const key of ['incognito', 'private', 'littleBrowser', 'standalone', 'standaloneSidebar']) {
    const tag = { [key]: { _0: { rawValue: 'window' } } }
    assert.throws(() => plan([tag, local]), /No web links/)
    assert.throws(() => plan({ [key]: local }), /No web links/)
    assert.throws(() => plan([{ global: {}, ...tag }, local]), /No web links/)
    assert.throws(() => plan([key, local, { global: {} }, { items: {}, spaces: [] }]), /No web links/)
    assert.deepEqual(
      plan([tag, local, { other: {} }, main]).spaces.map((s) => s.name),
      ['Main'],
    )
    assert.deepEqual(
      plan([main, tag, local]).spaces.map((s) => s.name),
      ['Main'],
    )
    assert.throws(() => plan([{ ...local, containerType: tag }]), /No web links/)
  }
  for (const flag of ['isPrivate', 'isIncognito'])
    assert.throws(() => parseImport(JSON.stringify({ ...local, [flag]: true })), /No web links/)
})

test('An Arc source tab remains source through a switch and a second sidebar import', () => {
  const url = 'view-source:https://example.org/view?raw=yes#part'
  const data = {
    sidebar: {
      containers: [
        { global: {} },
        {
          spaces: ['s', { id: 's', title: 'Reading', newContainerIDs: [{ unpinned: {} }, 't'] }],
          items: [
            { id: 't', childrenIds: ['source', 'bad'], data: { itemContainer: {} } },
            { id: 'source', data: { tab: { savedURL: url } } },
            { id: 'bad', data: { tab: { savedURL: 'view-source:javascript:void(0)' } } },
          ],
        },
      ],
    },
  }
  const plan = parseImport(JSON.stringify(data))
  const w = createWorkspace()
  const { imported } = importPlan(w, plan, w.profiles[0].id, [0])
  assert.equal(imported, 1)
  validateWorkspace(w)
  const today = tabById(w, w.spaces[2].today[0])!
  assert.equal(today.pages[0].url, url)
  const again = parseImport(JSON.stringify(w))
  assert.ok(JSON.stringify(again).includes(url))
  const html = parseImport(
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF="' +
      url +
      '">Source</A><DT><A HREF="https://site.test/">Website</A></DL>',
  )
  assert.equal(counts(html.spaces[0]).links, 1)
})

test('conflicting Favorites owners cannot choose a recipient by sidebar order', () => {
  const personal = { default: true }
  const work = { custom: { _0: { directoryBasename: 'Profile 2' } } }
  const items = {
    apps: {
      data: { itemContainer: { containerType: { topApps: { _0: personal } } } },
      childrenIds: ['favorite'],
    },
    favorite: { data: { tab: { savedURL: 'https://private.example/' } } },
  }
  for (const profiles of [
    [personal, work],
    [work, personal],
  ]) {
    const spaces = profiles.map((profile, i) => ({ id: 'tab-' + i, profile }))
    const plan = parseImport(JSON.stringify({ items, spaces, topAppsContainerIDs: [work, 'apps'] }))
    assert.equal(plan.unmatchedProfiles, 1)
    assert.deepEqual(
      plan.spaces.map((s) => s.favorites),
      [[], []],
    )
    assert.doesNotMatch(JSON.stringify(plan), /private\.example/)
  }
})

test('A stale child in another Profile does not claim a tab before its recorded parent', () => {
  const personal = { default: {} }
  const studio = { custom: { _0: { directoryBasename: 'Profile 2' } } }
  const page = (key: string) => ({ data: { tab: { savedURL: 'https://owner.example/' + key } } })
  const items = {
    desk: { childrenIds: ['client', 'shared', 'own', 'broken'] },
    work: { childrenIds: ['shared', 'client', 'team'] },
    client: { ...page('client'), parentID: { _0: { rawValue: 'work' } } },
    own: { ...page('own'), parentID: 'desk' },
    team: page('team'),
    shared: page('ambiguous'),
    broken: { ...page('broken'), parentID: { rawValue: 'desk', other: 'work' } },
  }
  const spaces = [
    { id: 'a', profile: personal, containerIDs: ['pinned', 'desk'] },
    { id: 'b', profile: studio, containerIDs: ['pinned', 'work'] },
  ]
  for (const spaceIDs of [
    ['a', 'b'],
    ['b', 'a'],
  ]) {
    const plan = parseImport(JSON.stringify({ items, spaces, spaceIDs }))
    const pins = (id: string) =>
      plan.spaces
        .find((s) => s.profile === id)!
        .pinned.flatMap((x) => (x.type === 'tab' ? x.pages.map((p) => new URL(p.url).pathname) : []))
    assert.deepEqual(pins(''), ['/own'])
    assert.deepEqual(pins('Profile 2'), ['/client', '/team'])
    assert.equal(plan.skipped, 4)
  }
})

test('Ambiguous sidebar rows and private markers stay out of public Spaces and Favorites', () => {
  const page = (id: string) => ({ id, data: { tab: { savedURL: 'https://fields.example/' + id } } })
  const profile = { default: {} }
  const topAppsContainerIDs = [profile, 'stars']
  const spaces = [
    { id: 'regular', containerIDs: ['unpinned', 'today'] },
    { id: 'hidden', isIncognito: true, containerIDs: ['unpinned', 'incognito'], title: 'Incognito' },
  ]
  for (const stars of [
    { isPrivate: true },
    { data: { itemContainer: { _0: { containerType: { littleBrowser: {} } } } } },
    { data: { itemContainer: { sidebarContext: { standalone: {} }, _0: {} } } },
    { data: { itemContainer: { containerType: { spaceItems: { _0: 'regular' } } } } },
  ]) {
    const items = [
      { id: 'stars', childrenIds: ['secret'], ...stars },
      page('secret'),
      { id: 'incognito', childrenIds: ['ghost'] },
      page('ghost'),
      { id: 'today', childrenIds: ['duplicate', 'safe', 'wrapper', 'inner'] },
      page('duplicate'),
      page('duplicate'),
      page('safe'),
      { id: 'wrapper', data: { tab: { isPrivate: true, _0: page('wrapper').data.tab } } },
      { id: 'inner', data: { tab: { _0: { isIncognito: true, ...page('inner').data.tab } } } },
    ]
    const plan = parseImport(JSON.stringify({ items, spaces, topAppsContainerIDs }))
    assert.deepEqual(
      plan.spaces.map((s) => s.favorites),
      [[]],
    )
    assert.equal(plan.spaces[0].today.length, 1)
    assert.match(JSON.stringify(plan), /fields\.example\/safe/)
    assert.doesNotMatch(JSON.stringify(plan), /secret|ghost|duplicate|wrapper|inner|Incognito/)
  }
})

test('Wrapped sidebar item keys, section references, orientation and focus agree across one restored split', () => {
  const box = (rawValue: string) => ({ _0: { rawValue } })
  const row = (key: string) => ({
    id: box(key),
    parentID: box('pair'),
    data: { tab: { savedURL: 'https://docs.example/' + key } },
  })
  const spaces = [box('home'), { title: 'Home', containerIDs: [{ pinned: {} }, box('pins')] }]
  const items = [
    box('pins'),
    { childrenIds: [box('pair')] },
    box('pair'),
    {
      data: {
        splitView: {
          _0: {
            layoutOrientation: { rawValue: 'vertical' },
            focusItemID: box('two'),
            itemWidthFactors: [box('two'), { _0: 0.62 }],
          },
        },
      },
      childrenIds: [box('one'), box('two')],
    },
    box('one'),
    row('one'),
    box('two'),
    row('two'),
  ]
  const plan = parseImport(JSON.stringify({ spaces, items }))
  const split = plan.spaces[0].pinned[0]
  assert.ok(split?.type === 'tab')
  assert.deepEqual(
    split.pages.map((p) => p.url),
    ['https://docs.example/one', 'https://docs.example/two'],
  )
  assert.deepEqual([split.vertical, split.focused, split.weights], [true, 1, [0.38, 0.62]])
  assert.equal(plan.skipped, 0)
})

test('Wrapped sidebar item references cannot move a root between Profiles or relabel its contents', () => {
  const home = { default: {} }
  const work = { custom: { _0: { directoryBasename: 'Profile 2' } } }
  const link = { data: { tab: { savedURL: 'https://must-stay-out.invalid/' } } }
  const read = (items: unknown, share = false, index: unknown = undefined) =>
    parseImport(
      JSON.stringify({
        spaces: [
          { id: 'home', profile: home, containerIDs: ['pinned', 'links'] },
          { id: 'work', profile: work, containerIDs: ['pinned', share ? 'links' : 'desk'] },
        ],
        items,
        topAppsContainerIDs: index,
      }),
    )
  const roots = { links: { childrenIds: ['site'] }, site: link }
  for (const plan of [
    read(roots, true),
    read(roots, false, [work, 'links']),
    ...[
      { _0: { spaceItems: { _0: 'work' } } },
      { spaceItems: { _0: 'home', isPrivate: true } },
      { spaceItems: { rawValue: 'home', windowID: 'work' } },
      { spaceItems: 'home', topApps: { _0: home } },
      { spaceItems: 'home', isIncognito: true },
    ].map((containerType) =>
      read({ ...roots, links: { ...roots.links, data: { itemContainer: { containerType } } } }),
    ),
    read({ ...roots, other: { id: 'site', ...link }, site: undefined }),
    read({ ...roots, links: { ...roots.links, parentID: 'another' } }),
    read(
      {
        ...roots,
        links: { ...roots.links, data: { itemContainer: { containerType: { topApps: { _0: home } } } } },
      },
      false,
      [work, 'links'],
    ),
    read({ ...roots, links: { childrenIds: [{ _0: 'site', isPrivate: true }] } }),
  ])
    assert.doesNotMatch(JSON.stringify(plan), /must-stay-out/)
})

test('optional recovery cannot displace a readable sidebar at the Arc link limit', () => {
  const page = { data: { tab: { savedURL: 'https://reading.example/' } } }
  const ids = Array.from({ length: 29_999 }, (_, i) => 'row' + i)
  const items = {
    ...Object.fromEntries(ids.map((id) => [id, page])),
    good: { childrenIds: ids },
    lost: { childrenIds: ['a', 'b', 'c'] },
    a: page,
    b: page,
    c: page,
  }
  const spaces = [
    { id: 'm', profile: { default: false }, containerIDs: ['pinned', 'lost'] },
    { id: 'g', profile: { default: {} }, containerIDs: ['pinned', 'good'] },
  ]
  const options = {
    spaceForFavorites: () => undefined,
    readIcon: () => undefined,
    excludeWindow: () => false,
  }
  const plan = readSidebar({ items, spaces }, options)
  assert.equal(plan.spaces[0].pinned.length, 29_999)
  assert.equal(plan.recoverable?.[0].space.pinned.length, 1)
  assert.equal(plan.recoveryLimited, true)
  assert.equal(plan.skipped, 2)
  // An oversized regular sidebar is still an error, never a partial import.
  assert.throws(
    () =>
      readSidebar({ items, spaces: [spaces[1], { ...spaces[0], profile: { default: {} } }] }, options),
    /30,000 links/,
  )
})

test('Copy URL compares escaped tracker names once and keeps every other query field verbatim', () => {
  const base = 'https://a.test/p'
  const other = 'id=a%2Fb&id=a%2fb&raw=~%20+&flag&bad=%xx&%ff=1&ut%zzm_source=x&ref=%26fbclid%3Dx'
  const raw =
    base + '?%75tm_source=mail&n=share&%66bclid=123&' + other + '&utM%5Fcampaign&gclid=plain#top'
  const url = base + '?n=share&' + other + '#top'
  assert.equal(cleanURL(raw), url)
  assert.equal(cleanURL(url), url)
  assert.equal(cleanURL(base + '?%75tm_source=mail&%66bclid=123#top'), base + '#top')
  assert.equal(
    cleanURL(base + '?%2575tm_source=twice&keep%3Dgclid=ok&gclid=1'),
    base + '?%2575tm_source=twice&keep%3Dgclid=ok',
  )
  assert.equal(cleanURL(base + '?utm_medium=x&?next=a&name=🌊'), base + '??next=a&name=%F0%9F%8C%8A')
  assert.equal(
    cleanURL(base + '?q=a&&gclid=&q=two+words&bare&empty=#utm_source'),
    base + '?q=a&&q=two+words&bare&empty=#utm_source',
  )
  for (const key of ['%73ig', 'signat%75re', 'X%2DAmz-Signature', 'X-Goog-Signatur%65']) {
    const signed = base + '?%75tm_source=mail&q=a+b&' + key + '=unchanged%2F&fbclid=z#here'
    assert.equal(cleanURL(signed), signed)
    assert.equal(markdownLink({ title: 'Budget', url: signed }), '[Budget](' + signed + ')')
  }
  for (const host of ['youtu.be', 'www.youtube.com', 'youtube.com', 'open.spotify.com'])
    assert.equal(cleanURL('https://' + host + '/song?s%69=abc&v=1'), 'https://' + host + '/song?v=1')
  assert.equal(
    cleanURL('https://example.test/song?s%69=abc&%75tm_source=mail'),
    'https://example.test/song?s%69=abc',
  )
})

test('Copy URL as Markdown handles unmatched brackets and a trailing backslash without losing the label', () => {
  const raw = 'https://a.test/p?%75tm_source=mail&n=share&%66bclid=x&id=a%2Fb#top'
  const url = 'https://a.test/p?n=share&id=a%2Fb#top'
  for (const [title, escaped] of [
    ['Fixture To do]', 'Fixture To do\\]'],
    ['Budget [draft', 'Budget \\[draft'],
    ['Notes\\', 'Notes\\\\'],
    ['字 [ ] [ \\]', '字 \\[ \\] \\[ \\\\\\]'],
  ]) {
    const link = markdownLink({ title, url: raw })
    assert.equal(link, '[' + escaped + '](' + url + ')')
    assert.deepEqual(notePreview(link)?.[0].runs, [{ kind: 'link', url, text: title }])
    assert.deepEqual(parseImport('- ' + link).spaces[0].pinned[0], {
      type: 'tab',
      pages: [{ url, title }],
    })
  }
})

test('an empty Favorite remains a fresh blank document from the owning Arc Profile', () => {
  const profile = { default: true }
  const sidebar = {
    spaces: [{ id: 's', title: 'Reading', profile }],
    items: {
      apps: {
        data: { itemContainer: { containerType: { topApps: { _0: profile } } } },
        childrenIds: ['blank', 'other', 'fragment'],
      },
      blank: {
        data: { tab: { savedURL: 'about:blank', savedTitle: 'Pause', content: 'must not transfer' } },
      },
      other: { data: { tab: { savedURL: 'about:srcdoc' } } },
      fragment: { data: { tab: { savedURL: 'about:blank#opaque' } } },
    },
  }
  for (const plan of [
    parseImport(JSON.stringify(sidebar)),
    readSidebar(sidebar, {
      spaceForFavorites: () => undefined,
      readIcon: () => undefined,
      excludeWindow: () => false,
    }),
  ]) {
    assert.equal(plan.skipped, 2)
    assert.doesNotMatch(JSON.stringify(plan), /must not transfer|opaque|srcdoc/)
    const data = createWorkspace()
    const { imported } = importPlan(data, plan, data.profiles[0].id, [0])
    assert.equal(imported, 1)
    validateWorkspace(data)
    const tile = tabById(data, data.profiles[0].favorites[0])!
    assert.equal(tile.pages[0].url, 'about:blank')
    assert.equal(tile.pages[0].home?.url, 'about:blank')
    assert.equal(tile.pages[0].title, 'Pause')
  }
  const html = parseImport(
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF="about:blank">Blank</A><DT><A HREF="https://site.test/">Website</A></DL>',
  )
  assert.equal(counts(html.spaces[0]).links, 1)
})
