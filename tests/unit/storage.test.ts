import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  renameSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LibraryDB, WorkspaceStore, atomicWrite } from '../../src/main/storage'
import { createWorkspace, openTab, combine, closeItem } from '../../src/shared/workspace'

test('serializes revisions and recovers the last good sidebar on corruption', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sidebar-'))
  try {
    const store = new WorkspaceStore(dir)
    const rename = [{ op: 'replace' as const, path: ['spaces', 0, 'name'], value: 'Studio' }]
    assert.equal(store.commit(0, rename), null)
    assert.equal(store.commit(0, rename)?.revision, 1)
    store.flush()
    assert.equal(new WorkspaceStore(dir).data.spaces[0].name, 'Studio')
    writeFileSync(join(dir, 'Sidebar.json'), '{')
    const recovered = new WorkspaceStore(dir)
    assert.equal(recovered.recovered, true)
    assert.equal(recovered.data.spaces[0].name, 'Studio')
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('history uses isolated profiles, parameterized lookup and stable visit counts', () => {
  const db = new LibraryDB()
  const item = { url: 'https://test.org/page', title: 'Today' }
  db.visit('work', item)
  db.visit('work', item)
  db.visit('work', { ...item, title: 'Changed' }, false)
  db.visit('fun', item)
  assert.equal(db.history('work', 'changed org')[0].visits, 2)
  assert.equal(db.history('work', '%_').length, 0)
  db.removeHistory('work')
  assert.equal(db.history('work').length, 0)
  assert.equal(db.history('fun').length, 1)
  db.close()
})

test('rejects invalid revisions without exposing partial state or advancing the clock', () => {
  const store = new WorkspaceStore()
  const snapshot = store.snapshot()
  const invalid = store.commit(0, [
    { op: 'replace', path: ['spaces', 0, 'name'], value: 'Never applied' },
    { op: 'replace', path: ['spaces', 0, 'activeId'], value: 'missing' },
  ])
  assert.ok(invalid && 'rejected' in invalid)
  assert.deepEqual(store.snapshot(), snapshot)
  const tab = store.data.spaces[0].activeId!
  const split = store.commit(0, [{ op: 'replace', path: ['items', tab, 'weights'], value: [Infinity] }])
  assert.ok(split && 'rejected' in split)
  assert.deepEqual(store.snapshot(), snapshot)
  assert.equal(store.commit(0, [{ op: 'replace', path: ['spaces', 0, 'name'], value: 'Applied' }]), null)
  assert.equal(store.data.spaces[0].name, 'Applied')
})

test('a failed atomic save preserves the previous file and retries the dirty workspace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sidebar-'))
  try {
    const store = new WorkspaceStore(dir)
    assert.equal(store.flush(), true)
    const original = store.data.spaces[0].name
    store.commit(0, [{ op: 'replace', path: ['spaces', 0, 'name'], value: 'Updates' }])
    // Simulate a disconnected profile volume without relying on a fixed
    // staging filename or on the process respecting read-only permissions.
    const parked = dir + '-unavailable'
    renameSync(dir, parked)
    writeFileSync(dir, 'unavailable')
    let warnings = 0
    store.onWriteError = () => {
      warnings++
    }
    assert.equal(store.flush(), false)
    assert.equal(store.flush(), false)
    assert.equal(warnings, 1)
    rmSync(dir)
    renameSync(parked, dir)
    assert.equal(new WorkspaceStore(dir).data.spaces[0].name, original)
    assert.equal(store.flush(), true)
    assert.equal(new WorkspaceStore(dir).data.spaces[0].name, 'Updates')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an atomic write ignores earlier staging files and cleans up a failed rename', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sidebar-'))
  try {
    const file = join(dir, 'Sidebar.json')
    const earlier = file + '.writing'
    writeFileSync(earlier, 'preserve me')
    const workspace = new WorkspaceStore(dir)
    assert.equal(workspace.flush(), true)
    assert.equal(readFileSync(earlier, 'utf8'), 'preserve me')
    if (process.platform !== 'win32')
      for (const name of [file, file + '.bak']) assert.equal(statSync(name).mode & 0o777, 0o600)
    const folder = join(dir, 'not-a-file')
    mkdirSync(folder)
    const prior = readdirSync(dir).sort()
    assert.throws(() => atomicWrite(folder, 'bad target'))
    assert.deepEqual(readdirSync(dir).sort(), prior)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('session history is profile scoped, bounded and never writes encoded form state', () => {
  const db = new LibraryDB()
  const entries = Array.from({ length: 100 }, (_, n) => ({
    url: 'https://docs.test/' + n,
    title: 'Page ' + n,
    pageState: 'sensitive',
  }))
  entries[51].url = 'file:///untrusted'
  const url = entries[50].url
  db.saveNavigation('personal', 'page', url, { entries, index: 50, scroll: { top: 123.5, left: 0 } })
  assert.equal(db.navigation('work', 'page', url), undefined)
  assert.equal(db.navigation('personal', 'page', 'https://docs.test/1'), undefined)
  const saved = db.navigation('personal', 'page', url)!
  assert.equal(saved.entries.length, 48)
  assert.equal(saved.index, 24)
  assert.equal(saved.scroll?.top, 123.5)
  assert.deepEqual(saved.entries[24], { url, title: 'Page 50' })
  assert.equal(JSON.stringify(saved).includes('sensitive'), false)
  assert.equal(JSON.stringify(saved).includes('file:'), false)
  db.copyNavigation('personal', 'page', 'clone')
  assert.deepEqual(db.navigation('personal', 'clone', url), saved)
  db.removeHistory('personal', entries[49].url)
  assert.equal(db.navigation('personal', 'clone', url), undefined)
  assert.equal(db.navigation('personal', 'page', url), undefined)
  db.close()
})

test('Back and Forward icons are cached by exact address and Profile', () => {
  const db = new LibraryDB()
  try {
    const url = 'https://example.test/one'
    const favicon = 'data:image/png;base64,AA=='
    db.visit('p', { url, title: 'First', favicon })
    db.visit('q', { url, title: 'Second', favicon: 'https://example.test/image.png' })
    assert.deepEqual([...db.historyIcons('p', [url, url, url + '-more'])], [[url, favicon]])
    assert.equal(db.historyIcons('q', [url]).size, 0)
    db.removeHistory('p')
    assert.equal(db.historyIcons('p', [url]).size, 0)
  } finally {
    db.close()
  }
})

test('a new Max feature opts in only if requested and leaves existing preferences alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'max-settings-'))
  try {
    const initial = new WorkspaceStore(dir).data
    const { chatGPT: _, ...settings } = initial.settings
    for (const maxAutoOptIn of [false, true]) {
      writeFileSync(
        join(dir, 'Sidebar.json'),
        JSON.stringify({
          ...initial,
          settings: { ...settings, tidyTabs: true, maxAutoOptIn },
        }),
      )
      const restored = new WorkspaceStore(dir).data.settings
      assert.equal(restored.chatGPT, maxAutoOptIn)
      assert.equal(restored.tidyTabs, true)
      assert.equal(restored.tidyDownloads, false)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('a final guest title arriving after shutdown cannot write through a closed history connection', () => {
  const db = new LibraryDB()
  const item = { url: 'https://example.org/', title: 'Draft' }
  db.visit('user', item)
  db.close()
  assert.doesNotThrow(() => db.visit('user', { ...item, title: 'Done' }, false))
})

test('deleting a Profile clears its optional extension choices independently', () => {
  const db = new LibraryDB()
  try {
    const choice = { reader: { path: '/Example', version: '1', permissions: ['tabs'] } }
    for (const id of ['one', 'two']) db.put('extension-optional-' + id, choice)
    db.clearProfile('one')
    assert.deepEqual(db.get('extension-optional-one', {}), {})
    assert.deepEqual(db.get('extension-optional-two', {}), choice)
  } finally {
    db.close()
  }
})

test('Little Arc keeps a Profile choice per host without its address and clears deleted Profiles', () => {
  const library = new LibraryDB()
  try {
    library.rememberProfile('https://www.example.org:8443/signup?secret=token', 'one')
    assert.equal(library.profileForLink('https://example.org/other'), 'one')
    assert.equal(library.profileForLink('http://work.example.org/'), undefined)
    library.rememberProfile('http://work.example.org/', 'two')
    library.rememberProfile('http://EXAMPLE.org:4000/path', 'three')
    assert.equal(library.profileForLink('https://www.example.org/'), 'three')
    library.clearProfile('three')
    assert.equal(library.profileForLink('https://example.org/'), undefined)
    assert.equal(library.profileForLink('https://work.example.org/'), 'two')
    assert.equal(library.profileForLink('file:///etc/name'), undefined)
  } finally {
    library.close()
  }
})

test('a restarted Library marks orphaned transfers interrupted and never replays a file action', () => {
  const folder = mkdtempSync(join(tmpdir(), 'transfer-history-'))
  try {
    const previous = new LibraryDB(folder)
    for (const state of ['paused', 'progressing', 'blocked', 'completed', 'cancelled'] as const)
      previous.saveDownload({
        id: state,
        state,
        profileId: '1',
        source: 'https://example.org/guide',
        bytes: 7,
        bytesPerSecond: 11,
        openWhenDone: state === 'paused' || state === 'progressing' ? true : undefined,
        size: 16,
        name: 'Guide.txt',
        path: join(folder, 'Guide.txt'),
        started: 1,
      })
    assert.equal(previous.download('paused')?.state, 'paused')
    previous.close()
    const restored = new LibraryDB(folder)
    try {
      for (const id of ['paused', 'progressing', 'blocked']) {
        const entry = restored.download(id)
        assert.equal(entry?.state, 'interrupted')
        assert.equal(entry?.bytes, 7)
        assert.equal(entry?.bytesPerSecond, undefined)
        assert.equal(entry?.openWhenDone, undefined)
      }
      assert.equal(restored.download('completed')?.state, 'completed')
      assert.equal(restored.download('cancelled')?.state, 'cancelled')
      assert.equal(readdirSync(folder).includes('Guide.txt'), false)
    } finally {
      restored.close()
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('splitting ad and tracker switches preserves the old value and later independent choices', () => {
  const dir = mkdtempSync(join(tmpdir(), 'content-filter-'))
  try {
    const data = new WorkspaceStore().data
    const { blockTrackers: _, ...old } = data.settings
    const path = join(dir, 'Sidebar.json')
    for (const blockAds of [false, true]) {
      writeFileSync(path, JSON.stringify({ ...data, settings: { ...old, blockAds } }))
      assert.equal(new WorkspaceStore(dir).data.settings.blockTrackers, blockAds)
      writeFileSync(
        path,
        JSON.stringify({ ...data, settings: { ...old, blockAds, blockTrackers: !blockAds } }),
      )
      assert.equal(new WorkspaceStore(dir).data.settings.blockTrackers, !blockAds)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('scheduled sidebar writes release their timer and a quit flush supersedes the next pending save', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sidebar-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const clear = t.mock.method(globalThis, 'clearTimeout')
  const store = new WorkspaceStore(dir)
  const flush = t.mock.method(store, 'flush')
  const rename = (value: string) =>
    assert.equal(
      store.commit(store.revision, [{ op: 'replace', path: ['spaces', 0, 'name'], value }]),
      null,
    )
  const saved = () => JSON.parse(readFileSync(join(dir, 'Sidebar.json'), 'utf8')).spaces[0].name
  rename('One')
  t.mock.timers.tick(400)
  rename('Two')
  t.mock.timers.tick(25)
  assert.equal(flush.mock.callCount(), 1)
  assert.equal(clear.mock.callCount(), 0)
  assert.equal(saved(), 'Two')
  rename('Three')
  t.mock.timers.tick(424)
  assert.equal(saved(), 'Two')
  assert.equal(store.flush(), true)
  assert.equal(clear.mock.callCount(), 1)
  assert.equal(saved(), 'Three')
  t.mock.timers.tick(5000)
  assert.equal(flush.mock.callCount(), 2)
  rename('Four')
  t.mock.timers.tick(425)
  assert.equal(saved(), 'Four')
  assert.equal(flush.mock.callCount(), 3)
  assert.equal(clear.mock.callCount(), 1)
})

test('download pages retain ties and only match the desired Profiles even as rows are added and removed', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'download-pages-'))
  const db = new LibraryDB(dir)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const rows = Array.from({ length: 1720 }, (_, i) => ({
    id: 'file-' + String(i).padStart(4, '0'),
    profileId: i % 2 ? 'Home' : 'Work',
    name: 'Étude ' + i + '.pdf',
    started: 100,
    path: '',
    imported: true as const,
    source: 'https://example.test/books/' + i,
    state: 'completed' as const,
    size: 5,
    bytes: 5,
  }))
  db.stageDownloads(rows)
  const profiles = ['Work']
  let page = db.downloadPage({ profiles, query: 'ÉTuDE' })
  assert.equal(page.items.length, 160)
  const ids = page.items.map((d) => d.id)
  db.forgetDownload(ids.at(-1)!)
  db.saveDownload({ ...rows[0], id: 'newer', started: 200 })
  while (page.next) {
    page = db.downloadPage({ profiles, query: 'étude', before: page.next })
    ids.push(...page.items.map((d) => d.id))
  }
  assert.deepEqual(
    ids,
    rows
      .filter((d) => d.profileId === 'Work')
      .reverse()
      .map((d) => d.id),
  )
  assert.deepEqual(db.downloadPage({ profiles: [], query: '' }).items, [])
  const miss = db.downloadPage({ profiles, query: 'étude 12.pdf' })
  assert.ok(miss.next)
  assert.deepEqual(miss.items, [])
  assert.equal(
    db.downloadPage({ profiles, query: 'étude 12.pdf', before: miss.next }).items[0].id,
    rows[12].id,
  )

  const image = (index: number) => {
    const { imported, ...row } = rows[index]
    return { ...row, name: 'Étude.png', path: '/sample/' + index + '.png' }
  }
  db.saveDownload(image(13)) // Another Profile.
  db.saveDownload({ ...image(12), name: 'Other.png' })
  db.saveDownload({ ...image(10), state: 'interrupted' })
  db.saveDownload({ ...image(8), imported: true })
  db.saveDownload(image(6))
  db.saveDownload(image(4))
  const search = { profiles, firstImage: true, query: 'ÉTUDE' }
  // Non-images do not consume the 768-row scan. The mixed-case
  // extension remains eligible after an in-place rename.
  db.saveDownload({ ...image(6), path: '/sample/6.JpEg' })
  const first = db.downloadPage(search)
  assert.deepEqual(
    first.items.map((row) => row.id),
    [rows[6].id],
  )
  db.forgetDownload(rows[6].id)
  const next = db.downloadPage({ ...search, before: first.next })
  assert.deepEqual(
    next.items.map((row) => row.id),
    [rows[4].id],
  )
  assert.deepEqual(db.downloadPage({ ...search, before: next.next }), { items: [] })
  for (let i = 20; i < 1600; i += 2) db.saveDownload({ ...image(i), name: 'Other.png' })
  const scan = db.downloadPage(search)
  assert.deepEqual(scan.items, [])
  assert.ok(scan.next)
  assert.deepEqual(db.downloadPage({ ...search, before: scan.next }).items, [image(4)])
  db.saveDownload({ ...image(4), path: '/sample/moved.txt' })
  assert.deepEqual(db.downloadPage({ ...search, before: scan.next }), { items: [] })
})

test('Profile observers see committed settings in order without seeing rejected edits or other data', async () => {
  const workspace = new WorkspaceStore()
  const profile = workspace.data.profiles[0].id
  const received: string[][] = []
  const stop = workspace.watchProfile(profile, (p) => received.push(p.pinnedExtensions ?? []))
  const id = 'a'.repeat(32)
  const pin = (value: string[]) => [
    { op: 'add' as const, path: ['profiles', 0, 'pinnedExtensions'], value },
  ]
  assert.equal(workspace.commit(0, pin([id])), null)
  assert.equal(workspace.commit(0, pin([]))?.revision, 1)
  assert.equal(
    workspace.commit(1, [{ op: 'replace', path: ['spaces', 0, 'name'], value: 'Near' }]),
    null,
  )
  assert.equal(workspace.commit(2, pin([])), null)
  assert.deepEqual(received, [])
  await Promise.resolve()
  assert.deepEqual(received, [[id], []])
  assert.equal(workspace.commit(3, pin([id])), null)
  stop()
  await Promise.resolve()
  assert.deepEqual(received, [[id], []])
})

test('deleting a Profile removes every extension rule including disabled packages and preserves distinct keys', () => {
  const library = new LibraryDB()
  try {
    const ids = ['a', 'p'].map((c) => c.repeat(32))
    const profiles = ['a_%', 'a_%' + '-two', 'abb']
    const keys = (profile: string, id: string) =>
      ['content', 'rules', 'page-rules'].map((kind) => 'extension-' + kind + '-' + profile + '-' + id)
    for (const profile of profiles) {
      for (const id of ids) for (const key of keys(profile, id)) library.put(key, { profile })
      library.put('extension-versions-' + profile, { [ids[0]]: { version: '1.0', chromium: '150' } })
      library.put('extension-fonts-' + profile, [{ id: ids[1], values: { DefaultFontSize: 18 } }])
    }
    library.clearProfile(profiles[0])
    assert.deepEqual(library.get('extension-fonts-' + profiles[0], null), [])
    assert.deepEqual(library.get('extension-fonts-' + profiles[1], null), [
      { id: ids[1], values: { DefaultFontSize: 18 } },
    ])
    assert.deepEqual(library.get('extension-versions-' + profiles[0], null), {})
    assert.deepEqual(library.get('extension-versions-' + profiles[1], null), {
      [ids[0]]: { version: '1.0', chromium: '150' },
    })
    for (const profile of profiles)
      for (const id of ids)
        for (const key of keys(profile, id))
          assert.deepEqual(library.get(key, null), profile === profiles[0] ? null : { profile })
  } finally {
    library.close()
  }
})

test('recent document lookups keep only successful visits in this Profile and track deletion', async () => {
  const db = new LibraryDB()
  try {
    const initial = 'https://app.notion.com/p/itinerary'
    const visit = (profile: string, url: string, title: string, t: number, failed = false) =>
      db.visit(profile, { url, title }, true, t, undefined, failed)
    visit('work', initial, 'Travel – Notion', 3)
    visit('home', initial, 'Home – Notion', 4)
    visit('work', 'https://notion.so/old', 'Before the move', 1)
    visit('work', 'https://team.notion.so/news', 'Team', 2)
    visit('work', 'https://app.notion.com/p/404', 'Missing', 4, true)
    visit('work', 'https://app.notion.com/login', 'Login', 5)
    visit('work', 'https://studio.atlassian.net/wiki/spaces/A', 'Roadmap – Confluence', 6)
    visit('work', 'https://studio.atlassian.net/projects/A', 'Inbox', 7)
    visit('work', 'https://linear.app/team/issue/ABC-123', 'Overview – Linear', 8)
    visit('work', 'https://www.figma.com/design/56', 'Welcome – Figma', 9)
    for (let i = 0; i < 530; i++) {
      visit('work', 'https://demo.test/' + i, 'Help for app.notion.com and figma.com', i + 10)
      visit('work', 'https://calendar.notion.so/' + i, 'Meeting', i + 10)
    }
    const titles = async (recent: 'notion' | 'linear' | 'figma' | 'confluence', profileId = 'work') =>
      (await db.search(1, { profileId, recent })).map((row) => row.title)
    assert.deepEqual(await titles('notion'), ['Travel', 'Team', 'Before the move'])
    // Multiple visits can fit inside a single system clock tick.
    const id = '330048003cdf48c0a08cbc8608c34eb9'
    visit('work', 'https://www.notion.so/Original-' + id, 'Earlier title', 100)
    visit('work', 'https://app.notion.com/p/Renamed-' + id, 'New title', 100)
    visit('work', 'https://app.notion.com/p/trip', 'Trip', 100)
    assert.deepEqual(await titles('notion'), ['Trip', 'New title', 'Travel', 'Team', 'Before the move'])
    assert.deepEqual(await titles('linear'), ['Overview'])
    assert.deepEqual(await titles('figma'), ['Welcome'])
    assert.deepEqual(await titles('confluence'), ['Roadmap'])
    db.removeHistory('work')
    assert.deepEqual(await titles('notion'), [])
    assert.deepEqual(await titles('notion', 'home'), ['Home'])
  } finally {
    db.close()
  }
})

test('cold opens are consumed once per saved pane, including archived entries, and stay local to the Library', () => {
  const data = createWorkspace('blank')
  const spaceId = data.spaces[0].id
  const destination = { spaceId, zone: 'today' as const }
  const add = () => openTab(data, 'https://reader.example/story', destination)
  const left = add(),
    right = add(),
    archived = add()
  assert.ok(combine(data, left.id, right.id, 'horizontal', false, spaceId))
  closeItem(data, archived.id, spaceId)
  const library = new LibraryDB()
  const other = new LibraryDB()
  try {
    library.pruneNavigation(data)
    other.pruneNavigation(createWorkspace('blank'))
    const fresh = add().pages[0].id
    assert.equal(library.takeStartupPage(fresh), false)
    for (const entry of [...left.pages, ...archived.pages]) {
      assert.equal(other.takeStartupPage(entry.id), false)
      assert.equal(library.takeStartupPage(entry.id), true)
      assert.equal(library.takeStartupPage(entry.id), false)
    }
  } finally {
    library.close()
    other.close()
  }
})
