import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseImport, importPlan } from '../../src/shared/transfer'
import { cloneTheme, emptyTheme, themeValues } from '../../src/shared/themes'
import { paletteAccent } from '../../src/shared/colors'
import { WorkspaceStore } from '../../src/main/storage'
import { SidebarBackups, expiredBackups } from '../../src/main/backups'
import {
  backupPreview,
  restoredWorkspace,
  sidebarCopy,
  type BackupEntry,
} from '../../src/shared/recovery'
import {
  createWorkspace,
  openTab,
  tabById,
  closeItem,
  restore,
  validateWorkspace,
  newProfile,
  makeFolder,
  pageFor,
  newSpace,
} from '../../src/shared/workspace'

function home(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'arc-backup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const now = Date.UTC(2026, 10, 30, 13)
const minute = 60_000
const day = 1440 * minute

test('checkpoints refresh page identities, preserve folder and split order and keep archived copies restorable', () => {
  const data = createWorkspace('blank')
  const spaceId = data.lastSpaceId
  const folderId = makeFolder(data, { spaceId, zone: 'pinned' }, 'France')!
  const saved = openTab(data, 'https://example.org/nice', { spaceId, zone: 'pinned', folderId })
  const other = pageFor('https://example.org/toulouse')
  saved.pages.push(other)
  saved.activePage = other.id
  saved.axis = 'vertical'
  saved.weights = [0.6, 0.4]
  const favorite = openTab(data, 'https://example.org/paris', { spaceId, zone: 'favorites' })
  const sibling = openTab(data, 'https://example.org/lyon', { spaceId, zone: 'today' })
  sibling.referrerId = saved.id
  sibling.pages[0].referrerPageId = other.id
  const snapshot = structuredClone(sidebarCopy(data))
  closeItem(data, saved.id, spaceId, 'removed')
  closeItem(data, sibling.id, spaceId)
  const recovered = restoredWorkspace(data, snapshot, now)
  assert.deepEqual(backupPreview(recovered), {
    spaces: [{ name: 'Personal', icon: '🤠', profile: 'Default', folders: 1, tabs: 2 }],
    favorites: 1,
    tabs: 3,
    links: 4,
  })
  const folder = recovered.items[folderId]
  assert(folder.kind === 'folder')
  const pin = tabById(recovered, folder.children[0])!
  assert.notEqual(pin.id, saved.id)
  assert.notEqual(pin.activePage, other.id)
  assert.equal(pin.pages[1].id, pin.activePage)
  assert.deepEqual(pin.weights, [0.6, 0.4])
  assert.equal(pin.axis, 'vertical')
  assert.deepEqual(recovered.profiles[0].favorites, [favorite.id])
  const tab = tabById(recovered, recovered.spaces[0].activeId)!
  assert.equal(tab.referrerId, pin.id)
  assert.equal(tab.pages[0].referrerPageId, pin.pages[1].id)
  assert.equal(tab.lastActive, now)
  assert.notEqual(tab.id, sibling.id)
  assert.equal(restore(recovered, recovered.archive[0].id), sibling.id)
  assert.equal(restore(recovered, recovered.archive[0].id), saved.id)
  assert.equal(recovered.archive.length, 0)
  assert.equal(validateWorkspace(recovered), recovered)
})

test('restore keeps present-day permissions and documents and writes an undo point before replacing the live file', (t) => {
  const dir = home(t)
  const data = createWorkspace()
  data.onboarded = true
  data.profiles[0].sites['https://example.org'] = { permissions: { camera: 'allow' } }
  data.docs.doc = {
    type: 'note',
    profileId: data.profiles[0].id,
    id: 'doc',
    title: 'Plans',
    body: 'confidential draft',
    updated: now,
  }
  const store = new WorkspaceStore(dir, data)
  assert(store.flush())
  const copies = store.backups!
  const id = copies.list()[0].id
  const path = join(dir, 'Sidebar Backups', id)
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600)
  const bytes = readFileSync(path, 'utf8')
  assert.doesNotMatch(bytes, /camera|confidential|boosts|sites|archiveHours|settings|history|\.org/)
  assert.equal(copies.preview(id, store.data).spaces[0].name, 'Personal')
  assert.equal(
    store.commit(0, [
      { op: 'replace', path: ['spaces', 0, 'name'], value: 'Study' },
      { op: 'replace', path: ['profiles', 0, 'sites'], value: {} },
      { op: 'replace', path: ['docs', 'doc', 'body'], value: 'Current version' },
    ]),
    null,
  )
  assert.throws(() => store.restore(id, 0), /changed/)
  const restored = store.restore(id, 1)
  assert.equal(restored.data.spaces[0].name, 'Personal')
  assert.deepEqual(restored.data.profiles[0].sites, {})
  assert.equal((restored.data.docs.doc as { body: string }).body, 'Current version')
  assert.equal(restored.revision, 2)
  const saved = copies.list().find((e) => e.reason === 'restore')!
  const fresh = new WorkspaceStore(dir)
  assert.equal(fresh.data.spaces[0].name, 'Personal')
  assert.equal(fresh.restore(saved.id, 0).data.spaces[0].name, 'Study')
  assert.equal(new WorkspaceStore(dir).data.spaces[0].name, 'Study')
})

test('missing, corrupted or substituted backup files never change the live sidebar', (t) => {
  const dir = home(t)
  const store = new WorkspaceStore(dir)
  const copies = store.backups!
  assert.equal(copies.save(store.data, 'automatic'), undefined)
  const id = copies.save(store.data, 'manual')!
  const before = store.snapshot()
  assert.throws(() => copies.remove('../Sidebar.json'))
  assert.throws(() => store.restore('../Sidebar.json', 0))
  const path = join(dir, 'Sidebar Backups', id)
  writeFileSync(path, '{}')
  assert.throws(() => store.restore(id, 0), /changed/)
  copies.remove(id)
  assert.throws(() => store.restore(id, 0))
  if (process.platform !== 'win32') {
    const target = join(dir, 'other.json')
    writeFileSync(target, '{}')
    symlinkSync(target, path)
    assert.equal(copies.list().length, 0)
    assert.throws(() => copies.remove(id), /unavailable/)
    assert.equal(readFileSync(target, 'utf8'), '{}')
  }
  assert.deepEqual(store.snapshot(), before)
  const ephemeral = new WorkspaceStore(undefined, createWorkspace('incognito'))
  assert.equal(ephemeral.backups, undefined)
  assert.throws(() => ephemeral.restore(id, 0), /regular/)
})

test('unused Profiles keep no identifiers in saved copies and deleting a used Profile purges its backups', (t) => {
  const dir = home(t)
  const data = createWorkspace()
  data.onboarded = true
  const work = newProfile('Study')
  data.profiles.push(work)
  const store = new WorkspaceStore(dir, data)
  const copies = store.backups!
  const before = copies.save(data, 'manual')!
  assert.equal(sidebarCopy(data).profiles.length, 1)
  const space = newSpace('School', work.id)
  data.spaces.push(space)
  const withProfile = copies.save(data, 'manual')!
  assert.equal(
    store.commit(0, [
      { op: 'remove', path: ['spaces', 2] },
      { op: 'remove', path: ['profiles', 1] },
    ]),
    null,
  )
  assert.throws(() => copies.resolve(withProfile, store.data), /removed/)
  assert(store.flush())
  assert.deepEqual(
    copies
      .list()
      .filter((e) => e.reason === 'manual')
      .map((e) => e.id),
    [before],
  )
  assert.equal(copies.preview(before, store.data).spaces.length, 2)
})

test('automatic checkpoints survive restarts without duplicates and taper to daily copies for one week', (t) => {
  const dir = home(t)
  const data = createWorkspace('blank')
  const backups = new SidebarBackups(dir)
  assert(backups.save(data, 'automatic', now))
  assert.equal(backups.save(data, 'automatic', now + 29 * minute), undefined)
  const next = new SidebarBackups(dir)
  assert.equal(next.save(data, 'automatic', now + 29 * minute), undefined)
  assert(next.save(data, 'automatic', now + 30 * minute))
  const item = (minutes: number, reason: BackupEntry['reason'] = 'automatic') => ({
    id: String(minutes),
    reason,
    when: now - minute * minutes,
    bytes: 100,
  })
  const old = item((8 * day) / minute)
  const recent = Array.from({ length: 30 }, (_, i) => item(i * 30))
  const undo = Array.from({ length: 11 }, (_, i) => item(i, 'restore'))
  const entries = [
    ...recent,
    ...undo,
    old,
    item(1500),
    item(3000),
    item(3001),
    item(20 * 1440, 'manual'),
  ]
  const expired = expiredBackups(entries, now)
  assert.deepEqual(
    expired.map((e) => e.id),
    [
      undo[10].id,
      // At 13:00 UTC the first checkpoint from the preceding day is 13.5h old.
      '720',
      '750',
      '780',
      '840',
      '870',
      '1500',
      '3001',
      old.id,
    ],
  )
})

test('importing a sidebar file rebuilds inert links and new tab IDs from a split, folder and shared Favorite', () => {
  const original = createWorkspace()
  const spaceId = original.lastSpaceId
  const folderId = makeFolder(original, { spaceId, zone: 'pinned' }, 'Paris')!
  const favorite = openTab(original, 'https://example.org/map', { spaceId, zone: 'favorites' })
  const pin = openTab(original, 'https://example.org/louvre', { spaceId, zone: 'pinned', folderId })
  pin.pages[0].url = 'https://example.org/tickets'
  const child = openTab(original, 'https://example.org/lyon', { spaceId, zone: 'today' })
  child.referrerId = pin.id
  child.axis = 'vertical'
  child.pages.push({ ...pageFor('https://example.org/guide'), muted: true })
  child.weights = [0, 1]
  child.activePage = child.pages[1].id
  child.pages[1].referrerPageId = pin.pages[0].id
  original.profiles[0].sites['https://example.org'] = { permissions: { camera: 'allow' } }
  for (const source of [original, sidebarCopy(original)]) {
    const plan = parseImport(JSON.stringify(source))
    assert.equal(plan.skipped, 3)
    const w = createWorkspace('blank')
    const { imported } = importPlan(w, plan, w.profiles[0].id, [0, 1])
    assert.equal(imported, 4)
    const space = w.spaces[1]
    assert.deepEqual(space.theme.colors, original.spaces[0].theme.colors)
    assert.equal(w.profiles[0].favorites.length, 1)
    assert.deepEqual(w.profiles[0].sites, {})
    assert.notEqual(w.profiles[0].favorites[0], favorite.id)
    const split = tabById(w, space.today[0])!
    assert.deepEqual(split.weights, [0, 1])
    assert.equal(split.axis, 'vertical')
    assert.equal(split.pages[1].muted, true)
    assert.equal(split.activePage, split.pages[1].id)
    const parent = tabById(w, split.referrerId)!
    assert.notEqual(parent.id, pin.id)
    assert.equal(split.pages[1].referrerPageId, parent.pages[0].id)
    assert.equal(parent.pages[0].url, 'https://example.org/louvre')
    assert.equal(
      Object.values(w.items).every((i) => i.kind !== 'tab' || i.sleeping),
      true,
    )
    validateWorkspace(w)
  }
})

test('a file import rejects unsafe theme values and skips unsafe links and folder cycles', () => {
  const w = createWorkspace('blank')
  const spaceId = w.lastSpaceId
  const folderId = makeFolder(w, { spaceId, zone: 'pinned' })!
  const folder = w.items[folderId]
  assert(folder.kind === 'folder')
  openTab(w, 'file:///foo', { spaceId, zone: 'today' })
  openTab(w, 'javascript:bad()', { spaceId, zone: 'today' })
  openTab(w, 'https://example.org', { spaceId, zone: 'today' })
  folder.children.push(folderId)
  w.spaces[0].theme.colors = ['url(https://example.org/image)']
  const plan = parseImport(JSON.stringify(sidebarCopy(w)))
  assert.equal(plan.skipped, 3)
  assert.equal(plan.spaces[0].theme, undefined)
  assert.equal(plan.spaces[0].today.length, 1)
  assert(!JSON.stringify(plan).includes('url('))
})

test('a missing accent repairs the newest sidebar and leaves the original bytes in its backup', (t) => {
  const dir = home(t)
  const file = join(dir, 'Sidebar.json')
  const data = createWorkspace()
  writeFileSync(file + '.bak', JSON.stringify(data))
  const [studio, untouched] = data.spaces
  studio.name = 'Studio'
  const pin = openTab(
    data,
    'https://example.net/current',
    { spaceId: studio.id, zone: 'pinned' },
    'Current',
  )
  studio.theme = {
    ...studio.theme,
    colors: ['#dd6644'],
    extended: [[221 / 255, 102 / 255, 68 / 255]],
    grain: 0.1,
    darkFill: { ...emptyTheme, colors: ['#001122'], intensity: 0.87 },
    semantic: { dark: { focus: [0.02, 0.07, 0.85, 0.65] } },
  }
  untouched.theme.angle = 405
  Object.assign(untouched.theme, { futureField: 'keep' })
  const raw = JSON.parse(JSON.stringify(data))
  delete raw.spaces[0].theme.accent
  const body = JSON.stringify(raw)
  writeFileSync(file, body)
  const store = new WorkspaceStore(dir)
  assert.equal(store.recovered, false)
  assert.equal(store.data.spaces[0].name, 'Studio')
  assert.deepEqual(store.data.items[pin.id], raw.items[pin.id])
  assert.deepEqual(store.data.spaces[1], raw.spaces[1])
  assert.deepEqual(JSON.parse(JSON.stringify(store.data.spaces[0].theme)), {
    ...raw.spaces[0].theme,
    accent: paletteAccent('#dd6644'),
  })
  assert.equal(readFileSync(file, 'utf8'), body)
  assert.equal(store.flush(), true)
  assert.equal(readFileSync(file + '.bak', 'utf8'), body)
  assert.deepEqual(
    JSON.parse(readFileSync(file, 'utf8')).spaces[0].theme,
    JSON.parse(JSON.stringify(store.data.spaces[0].theme)),
  )
  assert.equal(new WorkspaceStore(dir).data.spaces[0].theme.accent, paletteAccent('#dd6644'))
})

test('repair a dated copy without losing the opposite appearance, tabs or good high precision tones', () => {
  const data = createWorkspace()
  const [first, second] = data.spaces
  const saved = openTab(data, 'https://example.net/home', { spaceId: first.id, zone: 'pinned' })
  const copy = JSON.parse(JSON.stringify(sidebarCopy(data)))
  copy.spaces[0].theme = {
    colors: ['not a color'],
    appearance: 'dark',
    palette: { midTone: 1 },
    darkFill: { ...emptyTheme, colors: ['#051627'], extended: [123] },
    semantic: { light: { focus: true }, dark: { focus: [0, 0.125, 1.05, 0.75] } },
  }
  delete copy.spaces[1].theme
  const restored = restoredWorkspace(data, copy)
  assert.deepEqual(restored.spaces[1].theme, emptyTheme)
  assert.notEqual(restored.spaces[1].theme, emptyTheme)
  assert.equal(restored.spaces[1].id, second.id)
  assert.ok(restored.spaces[0].pinned.includes(saved.id))
  const theme = cloneTheme(restored.spaces[0].theme)
  assert.deepEqual(theme.colors, [])
  assert.deepEqual(theme.darkFill?.colors, ['#051627'])
  assert.deepEqual(theme.semantic, { dark: { focus: [0, 0.125, 1.05, 0.75] } })
  assert.equal(theme.palette, undefined)
  assert.equal(themeValues(theme, true).style['--key'], '#051627')
  assert.equal(copy.spaces[0].theme.colors[0], 'not a color')
  assert.equal(copy.spaces[1].theme, undefined)
})

test('reject invalid live theme edits atomically, including malformed arrays used only when copying', () => {
  const store = new WorkspaceStore()
  const before = store.snapshot()
  const valid = before.data.spaces[0].theme
  for (const bad of [
    null,
    { ...valid, accent: null },
    { ...valid, colors: [null] },
    { ...valid, darkFill: {} },
    { ...valid, palette: { shaded: 3 } },
    { ...valid, extended: [true] },
    { ...valid, semantic: { dark: { focus: 1 } } },
    { ...valid, grain: NaN },
  ]) {
    const reply = store.commit(0, [
      { op: 'replace', path: ['spaces', 0, 'name'], value: 'Should not stick' },
      { op: 'replace', path: ['spaces', 0, 'theme'], value: bad },
    ])
    assert.ok(reply && 'rejected' in reply && reply.rejected === 'Invalid Space theme')
    assert.deepEqual(store.snapshot(), before)
  }
})
