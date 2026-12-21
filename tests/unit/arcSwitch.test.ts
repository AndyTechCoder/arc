import { test, type TestContext } from 'node:test'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  lstatSync,
  symlinkSync,
  existsSync,
} from 'node:fs'
import { attachEasels, reconnectDocument } from '../../src/shared/documentLinks'
import { readCollection } from '../../src/shared/easelArchive'
import { decodePreferences } from '../../src/main/arcSwitch/preferences'
import { addDocumentFixture, multipleLayouts, writeArcFolder, url, arcAddon } from '../arcSwitch'
import { garden, base } from '../chromiumHistory'
import { readSource } from '../../src/main/arcSwitch/source'
import { prepareSwitch, combine } from '../../src/main/arcSwitch/prepare'
import { SwitchTransaction, readReport, recoverSwitch } from '../../src/main/arcSwitch/journal'
import { WorkspaceStore, LibraryDB } from '../../src/main/storage'
import {
  createWorkspace,
  tabById,
  uid,
  validateWorkspace,
  autoArchive,
} from '../../src/shared/workspace'
import { switchCategories, type SwitchChoice } from '../../src/shared/arcSwitch'
import { newSpace } from '../../src/shared/workspace'
import { SourceFolder } from '../../src/main/arcSwitch/files'

function fixture(t: TestContext, extra = 0) {
  const temp = mkdtempSync(join(tmpdir(), 'arc-switch-'))
  const root = join(temp, 'Arc'),
    home = join(temp, 'Rebuilt')
  writeArcFolder(root, extra)
  const store = new WorkspaceStore(home)
  const lib = new LibraryDB(home)
  t.after(() => {
    store.flush()
    lib.close()
    rmSync(temp, { recursive: true, force: true })
  })
  const read = () =>
    readSource({ root, standard: join(temp, 'live'), preferences: '', ticket: uid(), setup: true })
  const hash = () =>
    readdirSync(root, { recursive: true, encoding: 'utf8' }).flatMap((name) => {
      const f = join(root, name)
      const s = lstatSync(f)
      return s.isFile()
        ? [name, s.size, s.mtimeMs, createHash('sha256').update(readFileSync(f)).digest('hex')]
        : []
    })
  const before = hash()
  const plan = read()
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: switchCategories.map(([k]) => k),
    archiveTargets: [plan.profiles[0].summary.spaces[0].id],
    reopen: false,
  }
  const stage = (choiceOverride: Partial<SwitchChoice> = {}) => {
    const bundle = prepareSwitch(plan, { ...choice, ...choiceOverride })
    const tx = new SwitchTransaction(home, store, lib, bundle)
    return {
      tx,
      bundle,
      copy() {
        for (const p of plan.profiles)
          if (p.history && bundle.report.profiles.find((v) => v.id === p.id)?.counts.history)
            tx.stage(p.id, [...p.history.rows()])
        for (const c of plan.captures)
          if (bundle.data.media.some((v) => v.id === c.data.id)) tx.picture(c.data.id, c.bytes)
      },
    }
  }
  return { temp, root, home, store, lib, plan, choice, stage, read, hash, before }
}

test('the preview is read-only and the fresh switch keeps shared Favorites, nested pins, Space order, themes and a quiet first visit', (t) => {
  const { choice, plan, home, store, lib, stage, hash, before } = fixture(t)
  assert.deepEqual(hash(), before)
  const [p, q] = plan.preview.profiles
  assert.deepEqual(
    plan.preview.profiles.map((p) => [p.name, p.directory]),
    [
      ['Home', 'Default'],
      ['Studio', 'Profile 2'],
    ],
  )
  assert.equal(p.counts.history, 4)
  assert.equal(p.counts.bookmarks, 1)
  assert.equal(p.counts.downloads, 1)
  assert.equal(p.counts.boosts, 1)
  assert.equal(p.counts.commands, 1)
  assert.equal(p.counts.media, 1)
  assert.equal(q.counts.extensions, 2)
  assert.deepEqual(
    plan.preview.archiveGroups.map((g) => [g.label, g.count]),
    [['Little Arc', 1]],
  )
  assert.equal(p.counts.archive, 1)
  assert.equal(q.counts.archive, 1)
  assert.deepEqual(
    plan.preview.problems.filter((s) => s.includes('Couldn’t read')),
    [],
  )
  assert.doesNotMatch(JSON.stringify(plan.preview), /journal\.example|PRIVATE|excluded|nevergrant/i)
  const { tx, copy } = stage()
  assert.equal(readReport(lib, store.data), undefined)
  copy()
  assert.equal(store.data.onboarded, false)
  const report = tx.finish()
  const saved = new WorkspaceStore(home).data
  assert.deepEqual(
    saved.spaces.map((s) => s.name),
    ['Fieldwork', 'Client work', 'Reading'],
  )
  const [one, two, three] = saved.spaces
  assert.equal(one.profileId, three.profileId)
  assert.notEqual(one.profileId, two.profileId)
  assert.equal(saved.lastSpaceId, two.id)
  assert.equal(saved.profiles.length, 2)
  assert.equal(saved.profiles[0].favorites.length, 1)
  assert.equal(saved.profiles[0].archiveHours, 168)
  assert.equal(saved.profiles[1].archiveHours, 720)
  assert.equal(saved.profiles[1].engine, 'DuckDuckGo')
  assert.deepEqual(saved.profiles[1].pinnedExtensions, [arcAddon])
  assert.deepEqual(saved.profiles[1].sites['https://work.example'], {
    permissions: { notifications: 'deny' },
    zoom: 1.2,
    developer: true,
  })
  assert.equal(saved.profiles[1].sites['https://nevergrant.example'], undefined)
  assert.equal(
    saved.profiles[1].searches.find((s) => s.keyword === 'work')?.template,
    'https://work.example/search?q=%s',
  )
  assert.equal(one.icon, '🍊')
  assert.equal(one.theme.grain, 0.21)
  assert.equal(one.theme.intensity, 0.72)
  assert.deepEqual(one.theme.colors, ['#f7a342', '#69b3de'])
  assert.equal(two.icon, '🌵')
  assert.equal(three.collapsed, true)
  assert.equal(saved.settings.sidebarWidth, 276)
  assert.equal(saved.settings.shortcuts.sidebar, 'Mod+Ctrl+B')
  assert.equal(saved.settings.defaultSpace, one.id)
  assert.ok(saved.settings.routes.some((r) => r.target === two.id && r.pattern === 'docs.arc.net'))
  assert.ok(saved.spaces.every((s) => s.activeId === null))
  const outer = saved.items[one.pinned[0]]
  assert.ok(outer.kind === 'folder' && outer.open)
  const inner = saved.items[outer.children[0]]
  assert.ok(inner.kind === 'folder' && !inner.open)
  const duo = tabById(saved, inner.children[0])!
  assert.deepEqual(duo.weights, [0.4, 0.6])
  assert.equal(duo.activePage, duo.pages[1].id)
  assert.equal(duo.axis, 'vertical')
  assert.equal(duo.pages[1].home?.url, url + 'b')
  assert.equal(duo.sleeping, true)
  const child = tabById(saved, one.today[0])!
  assert.equal(child.referrerId, one.today[1])
  assert.equal(child.unread, true)
  assert.equal(child.lastActive, base)
  assert.equal(saved.archive.length, 3)
  assert.equal(saved.archive[0].reason, 'little')
  assert.equal(saved.archive[1].from.spaceId, two.id)
  autoArchive(saved, Date.now(), new Set())
  assert.equal(one.today.length, 2)
  assert.ok(
    saved.archive.every(
      (d) => d.profileId === saved.spaces.find((s) => s.id === d.from.spaceId)!.profileId,
    ),
  )
  assert.equal(saved.boosts[0].enabled, false)
  assert.equal(saved.boosts[0].js, '')
  assert.equal(saved.boosts[0].css, 'p { color: #109; }')
  assert.ok(existsSync(join(home, 'Captures', saved.media[0].id + '.png')))
  assert.equal(lib.history(p.id).length, 2)
  assert.equal(lib.history(q.id).length, 0)
  assert.equal(lib.commandMemory(p.id, 'field').choice, garden)
  assert.equal(lib.downloads(p.id)[0].path, '')
  assert.equal(lib.downloads(p.id)[0].name, 'Guide.pdf')
  assert.equal(report.counts.history, 4)
  assert.equal(report.id, choice.ticket)
  assert.equal(readReport(lib, saved)?.id, report.id)
  assert.ok(store.backups?.list().some((b) => b.id === report.backup))
  const prior = store.backups!.resolve(report.backup, saved)
  assert.deepEqual(
    prior.spaces.map((s) => s.name),
    ['Personal', 'Work'],
  )
  validateWorkspace(prior)
  assert.deepEqual(hash(), before)
})

test('skipping a Profile excludes its history, archive entries, data and routes, even with shared names', (t) => {
  const { plan, choice, stage, store, lib } = fixture(t)
  const other = plan.profiles[1]
  const { tx, copy } = stage({ profiles: [other.id], archiveTargets: undefined, reopen: true })
  copy()
  const result = tx.finish()
  const data = store.data
  assert.equal(result.profiles.length, 1)
  assert.equal(data.spaces.length, 1)
  assert.equal(data.archive.length, 1)
  assert.equal(data.boosts.length + data.media.length, 0)
  assert.equal(lib.history(plan.profiles[0].id).length, 0)
  assert.equal(data.spaces[0].activeId, data.spaces[0].today[0])
  assert.equal(data.settings.defaultSpace, undefined)
  assert.throws(() => prepareSwitch(plan, { ...choice, profiles: [uid()] }))
  assert.throws(() => prepareSwitch(plan, { ...choice, ticket: 'different' }))
  assert.throws(() => prepareSwitch(plan, { ...choice, categories: ['history', 'history'] }))
})

test('an existing sidebar, even an unsaved edit made after the preview, stays intact with fresh isolated Profiles', (t) => {
  const { plan, choice } = fixture(t)
  const existing = createWorkspace()
  existing.onboarded = true
  existing.profiles[0].name = 'Home'
  existing.spaces.push(newSpace('Fieldwork', existing.profiles[0].id))
  const staged = prepareSwitch(plan, { ...choice, categories: [] })
  existing.spaces[1].name = 'Edited during import'
  const unchanged = structuredClone(existing)
  const next = combine(existing, staged)
  validateWorkspace(next)
  assert.deepEqual(existing, unchanged)
  assert.equal(next.spaces.length, 6)
  assert.equal(next.profiles.length, 3)
  assert.equal(next.spaces[1].name, 'Edited during import')
  assert.notEqual(next.profiles[1].id, next.profiles[0].id)
  assert.deepEqual(next.settings, existing.settings)
  assert.deepEqual(next.profiles[0], existing.profiles[0])
  assert.equal(next.archive.length + next.boosts.length + next.media.length, 0)
})

test('cancellation or interrupted staging discards only new rows and images, and failure to save never publishes the sidebar', (t) => {
  const { home, lib, store, stage, plan } = fixture(t, 100)
  const prior = store.data
  const keep = prior.profiles[0].id
  const [target] = plan.profiles
  lib.visit(keep, { url: garden, title: 'Keep me' })
  const file = join(home, 'Captures', plan.captures[0].data.id + '.png')
  for (const action of ['cancel', 'crash', 'failed', 'short']) {
    const { tx, copy } = stage()
    if (action === 'short') assert.throws(() => tx.finish(), /missing/)
    else {
      copy()
      assert.ok(existsSync(file))
      assert.equal(lib.history(target.id).length, 2)
    }
    if (action === 'crash') recoverSwitch(home, store, lib)
    else {
      if (action === 'failed') {
        const original = store.publishSwitch
        store.publishSwitch = () => {
          throw Error('Storage unavailable')
        }
        assert.throws(() => tx.finish(), /Storage unavailable/)
        store.publishSwitch = original
      }
      tx.cancel()
    }
    assert.equal(store.data, prior)
    assert.equal(existsSync(file), false)
    assert.equal(lib.history(keep).length, 1)
    assert.equal(lib.history(target.id).length, 0)
    assert.equal(lib.downloads(target.id).length, 0)
    assert.equal(readReport(lib, store.data), undefined)
  }
})

test('after the final rename an interrupted report is recovered without removing committed visits', (t) => {
  const { home, stage, lib, store, plan } = fixture(t)
  const { tx, copy } = stage()
  copy()
  const put = lib.put.bind(lib)
  lib.put = (key, value) => {
    if (key === 'arc-switch-report') throw Error('lost power')
    put(key, value)
  }
  const report = tx.finish()
  lib.put = put
  const reopened = new WorkspaceStore(home)
  recoverSwitch(home, reopened, lib)
  assert.equal(readReport(lib, store.data)?.id, report.id)
  assert.equal(lib.history(plan.profiles[0].id).length, 2)
})

test('source links and unrelated files are ignored, and unreadable optional data never aborts a sidebar import', (t) => {
  const { root, read, temp } = fixture(t)
  const files = new SourceFolder(root)
  const outside = join(temp, 'sibling')
  writeFileSync(outside, '{}')
  symlinkSync(outside, join(root, 'User Data', 'Profile 2', 'Bookmarks'))
  symlinkSync(outside, join(root, 'StorableAuthState.json'))
  writeFileSync(join(root, 'StorableKeyBindings.json'), 'incomplete')
  assert.throws(() => files.path(['User Data', 'Profile 2', 'Bookmarks']))
  assert.throws(() => files.path(['..', 'sibling']))
  const plan = read()
  assert.equal(plan.profiles.length, 2)
  assert.ok(plan.preview.problems.some((s) => s.includes('Profile 2 bookmarks')))
  assert.ok(plan.preview.problems.some((s) => s.includes('StorableKeyBindings')))
  assert.ok(!JSON.stringify(plan.preview).includes('AuthState'))
})

test('local Notes keep their text, and reconnecting a ZIP Easel preserves nested and split links only inside the chosen Profile', (t) => {
  const { root, read } = fixture(t)
  addDocumentFixture(root)
  const source = read()
  const [home, studio] = source.profiles
  assert.equal(home.summary.counts.notes, 1)
  assert.equal(home.summary.easels, 1)
  assert.equal(studio.summary.easels, 1)
  assert.doesNotMatch(JSON.stringify(source.preview), /First line|Private draft/)
  const choice: SwitchChoice = {
    ticket: source.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['notes'],
    reopen: false,
  }
  const data = prepareSwitch(source, choice).data
  const local = Object.values(data.docs)
  assert.equal(local.length, 1)
  assert.ok(local[0].type === 'note' && local[0].body === 'First line\nSecond line')
  assert.doesNotMatch(JSON.stringify(data), /Private draft/)
  const [first, other] = data.profiles.map(
    (p) => Object.entries(p.pendingDocuments!).find(([, v]) => v.type === 'easel')![0],
  )
  assert.notEqual(first, other)
  const { documents } = readCollection(
    {
      zip: false,
      name: 'easel.json',
      data: Buffer.from(
        JSON.stringify({ easelID: 'sample-board', title: 'New board title', objects: [] }),
      ),
    },
    home.id,
  )
  assert.equal(attachEasels(data, home.id, documents), 1)
  assert.equal(documents[0].id, first)
  assert.equal(data.docs[first].title, 'New board title')
  assert.equal(data.docs[other], undefined)
  const tabs = Object.values(data.items).flatMap((item) =>
    item.kind === 'tab' && item.pages.some((p) => p.url === 'arc://easel/' + first) ? [item] : [],
  )
  assert.equal(tabs.length, 2)
  assert.equal(tabs.find((v) => v.pages.length === 1)?.name, 'Pinned moodboard')
  assert.ok(tabs.some((v) => v.pages.length === 2 && v.pages[1].home?.url === 'arc://easel/' + first))
  assert.equal(reconnectDocument(data, studio.id, other, first), false)
  const fresh = uid()
  data.docs[fresh] = { ...documents[0], id: fresh, profileId: studio.id }
  assert.equal(reconnectDocument(data, studio.id, other, fresh), true)
  assert.ok(
    Object.values(data.items).some(
      (v) =>
        v.kind === 'tab' &&
        v.pages.some((p) => p.url === 'arc://easel/' + fresh && p.home?.url === p.url),
    ),
  )
  validateWorkspace(data)
  const noNotes = prepareSwitch(source, { ...choice, categories: [] }).data
  assert.equal(Object.keys(noNotes.docs).length, 0)
  assert.equal(Object.keys(noNotes.profiles[0].pendingDocuments!).length, 3)
})
test('Easels with a missing ID can match only an unambiguous exact title selected by the user', () => {
  const data = createWorkspace()
  const p = data.profiles[0]
  const one = uid(),
    two = uid()
  p.pendingDocuments = {
    [one]: { type: 'easel', title: 'Portfolio' },
    [two]: { type: 'easel', title: 'Portfolio' },
  }
  const read = (id?: string) =>
    readCollection(
      {
        zip: false,
        name: 'easel.json',
        data: Buffer.from(JSON.stringify({ id, title: 'Portfolio', objects: [] })),
      },
      p.id,
    ).documents
  assert.equal(attachEasels(data, p.id, read(), true), 0)
  delete p.pendingDocuments[two]
  p.pendingDocuments[one].source = 'other'
  assert.equal(attachEasels(data, p.id, read('unrelated'), true), 0)
  assert.equal(attachEasels(data, p.id, read(), false), 0)
  assert.equal(attachEasels(data, p.id, read(), true), 1)
  assert.equal(data.docs[one].title, 'Portfolio')
})

test('multiple switches retain separate follow-up steps and removing a Profile forgets its private metadata', (t) => {
  const { home, store, lib, plan, stage, read } = fixture(t)
  const { tx, copy } = stage()
  copy()
  const first = tx.finish()
  const later = read()
  const prepared = prepareSwitch(later, {
    profiles: [later.profiles[0].id],
    ticket: later.preview.ticket,
    categories: [],
    reopen: false,
  })
  const next = new SwitchTransaction(home, store, lib, prepared)
  const second = next.finish()
  assert.notEqual(first.id, second.id)
  assert.equal(readReport(lib, store.data)?.id, second.id)
  assert.equal(readReport(lib, store.data, first.id)?.profiles.length, 2)
  const restored = store.backups!.resolve(second.backup, store.data)
  assert.deepEqual(
    restored.spaces.map((s) => s.name),
    ['Fieldwork', 'Client work', 'Reading'],
  )
  lib.clearProfile(plan.profiles[1].id)
  const remaining = readReport(lib, store.data, first.id)!
  assert.equal(remaining.profiles.length, 1)
  assert.equal(remaining.counts.extensions, undefined)
  assert.doesNotMatch(
    JSON.stringify(lib.get('arc-switch-report', [])),
    /Studio|Profile 2|Design Clipper/,
  )
  lib.clearProfile(plan.profiles[0].id)
  assert.equal(readReport(lib, store.data, first.id), undefined)
  assert.equal(readReport(lib, store.data)?.id, second.id)
})

// Binary plist generated from the same synthetic presentation preferences as the XML below.
const localOptions = Buffer.from(
  'YnBsaXN0MDDeAQIDBAUGBwgJCgsMDQ4PEBESFBUWFhQUFxQZHVphcHBlYXJhbmNlXxAhYXV0b0FyY2hpdmVMaXR0bGVBcmNUaW1lVGhyZXNob2xkXxAjYXV0b0FyY2hpdmVUaW1lVGhyZXNob2xkc1BlclByb2ZpbGVfEBdhdXRvUGlwRGlzYWJsZWRGb3JIb3N0c18QF2F1dG9QaXBHbG9iYWxseURpc2FibGVkXxAWZGVmYXVsdE5vdGVEb2N1bWVudEFwcF8QFGZvbGRlclByZXZpZXdFbmFibGVkXxAfcGxheVVzZXJJbnRlcmZhY2VTb3VuZHNEaXNhYmxlZF8QGHNob3VsZFdhcm5CZWZvcmVRdWl0dGluZ18QGHRoZW1lVG9DU1NTaGFyaW5nQWxsb3dlZF8QG3RvcEFwcHNCYWRnaW5nRGlzYWJsZWRIb3N0c18QEHRvcEJhclVSTEVuYWJsZWRfEBN0cmFuc2xhdGVOZXZlckhvc3RzV3Vua25vd25UZGFya1lzZXZlbkRheXNPEG1beyJkZWZhdWx0IjogdHJ1ZX0sICJ0d2VsdmVIb3VycyIsIHsiY3VzdG9tIjogeyJfMCI6IHsiZGlyZWN0b3J5QmFzZW5hbWUiOiAiUHJvZmlsZSAyIn19fSwgInR3ZW50eUZvdXJIb3VycyJdoRNcZXhhbXBsZS50ZXN0CVpHb29nbGUgRG9jCKEYXG1haWwuZXhhbXBsZaQaGxwaWmZpcnN0LnRlc3Rbc2Vjb25kLnRlc3RYYmFkIGhvc3Rdbm90IGluc3BlY3RlZAAIACUAMABUAHoAlACuAMcA3gEAARsBNgFUAWcBfQGFAYoBlAIEAgYCEwIUAh8CIAIiAi8CNAI/AksCVAAAAAAAAAIBAAAAAAAAAB4AAAAAAAAAAAAAAAAAAAJi',
  'base64',
)
const localXml = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
 <key>appearance</key><string>dark</string>
 <key>autoArchiveTimeThresholdsPerProfile</key><dict>
   <key>Default</key><string>twelveHours</string>
   <key>Profile 2</key><string>twentyFourHours</string>
 </dict>
 <key>autoArchiveLittleArcTimeThreshold</key><string>sevenDays</string>
 <key>autoPipGloballyDisabled</key><true/>
 <key>folderPreviewEnabled</key><false/>
 <key>topBarURLEnabled</key><true/>
 <key>playUserInterfaceSoundsDisabled</key><false/>
 <key>shouldWarnBeforeQuitting</key><true/>
 <key>translateNeverHosts</key><array><string>first.test</string><string>second.test</string><string>bad host</string><string>first.test</string></array>
 <key>topAppsBadgingDisabledHosts</key><array><string>mail.example</string></array>
 <key>themeToCSSSharingAllowed</key><true/>
 <key>defaultNoteDocumentApp</key><string>Google Doc</string>
 <key>autoPipDisabledForHosts</key><array><string>example.test</string></array>
 <key>unrelated</key><dict><key>modalEnabled</key><true/><key>inner</key><string>not inspected</string></dict>
</dict></plist>`)
test('a bounded subset of Arc’s Mac preferences preserves per-Profile archive intervals and distinguishes settings from data grants', (t) => {
  const parsed = decodePreferences(localOptions)
  assert.deepEqual(decodePreferences(localXml), parsed)
  assert.deepEqual(parsed.settings, {
    appearance: 'dark',
    littleArchiveHours: 168,
    pictureInPicture: false,
    folderPreview: false,
    toolbar: true,
    sounds: true,
    warnBeforeQuit: true,
    translateNeverHosts: ['first.test', 'second.test'],
  })
  assert.deepEqual(
    [...parsed.hours],
    [
      ['Default', 12],
      ['Profile 2', 24],
    ],
  )
  assert.equal(parsed.provider, 'Google Doc')
  const { root, read } = fixture(t)
  writeFileSync(join(root, 'company.thebrowser.Browser.plist'), localOptions)
  const plan = read()
  const data = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: ['profile', 'preferences'],
    reopen: false,
  })
  assert.deepEqual(
    data.data.profiles.map((p) => p.archiveHours),
    [12, 24],
  )
  assert.equal(data.data.profiles[1].sites['https://example.test']?.pictureInPicture, false)
  assert.deepEqual(data.data.profiles[0].badgingDisabledHosts, ['mail.example'])
  assert.equal(data.data.profiles[0].noteProvider, 'Google Doc')
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /first\.test|second\.test|mail\.example|not inspected/,
  )
  assert.equal(data.settings.appearance, 'dark')
  const merged = combine(createWorkspace(), data)
  assert.equal(merged.settings.toolbar, true)
  assert.deepEqual(data.report.layout, { toolbar: true })
})

test('two regular windows sharing a Space keep separate saved selections and disclosure overrides, and reopening is opt-in', (t) => {
  const { root, read } = fixture(t)
  multipleLayouts(root)
  const source = read()
  const p = source.preview
  assert.equal(p.otherWindows, 1)
  const choice: SwitchChoice = {
    ticket: p.ticket,
    profiles: p.profiles.map((v) => v.id),
    categories: ['layout'],
    reopen: false,
  }
  const closed = prepareSwitch(source, choice)
  assert.equal(closed.windows.length, 1)
  assert.equal(closed.windows[0].layout.sidebarWidth, 235)
  assert.ok(Object.values(closed.windows[0].selection).every((v) => v === null))
  const copy = prepareSwitch(source, { ...choice, reopen: true, otherWindows: true })
  assert.equal(copy.windows.length, 2)
  const [front, back] = copy.windows
  const [a, b, c] = copy.data.spaces
  assert.equal(front.spaceId, a.id)
  assert.equal(front.selection[a.id], a.today[0])
  assert.equal(front.selection[b.id], b.today[0])
  assert.equal(back.selection[a.id], a.today[1])
  assert.equal(back.layout.sidebarWidth, 310)
  assert.equal(back.layout.folders![a.pinned[0]], false)
  assert.equal(back.layout.collapsed![c.id], true)
  assert.equal(tabById(copy.data, a.today[1])!.sleeping, false)
  const outer = copy.data.items[a.pinned[0]]
  assert.ok(outer.kind === 'folder' && outer.open)
  const inner = copy.data.items[outer.children[0]]
  assert.ok(inner.kind === 'folder' && !inner.open)
  assert.deepEqual(front.layout.peeked?.[inner.id], [inner.children[0]])
  const selected = prepareSwitch(source, { ...choice, profiles: [p.profiles[1].id], otherWindows: true })
  assert.equal(selected.windows.length, 1)
  assert.equal(selected.data.spaces.length, 1)
  assert.match(selected.report.skipped.join(' '), /no matching Space/)
})

test('unmatched archive groups can go to separate Spaces without leaking from excluded Profiles', (t) => {
  const { root, read } = fixture(t)
  const file = join(root, 'StorableArchiveItems.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  raw.items.push({ ...raw.items[0], source: 'standaloneSidebar' })
  writeFileSync(join(root, 'StorableArchive.json'), JSON.stringify(raw))
  rmSync(file)
  const plan = read()
  const { ticket, profiles, archiveGroups } = plan.preview
  assert.equal(archiveGroups.length, 2)
  const [home, studio] = profiles
  const archiveTargets = archiveGroups.map((g) =>
    g.label === 'Little Arc' ? home.spaces[1].id : studio.spaces[0].id,
  )
  const choice: SwitchChoice = {
    ticket,
    profiles: [home.id, studio.id],
    categories: ['archive'],
    archiveTargets,
    reopen: false,
  }
  const bundle = prepareSwitch(plan, choice)
  assert.equal(bundle.data.archive.length, 4)
  assert.equal(bundle.report.counts.archive, 4)
  assert.deepEqual(
    bundle.report.profiles.map((p) => p.counts.archive),
    [2, 2],
  )
  assert.equal(bundle.data.archive.find((t) => t.reason === 'little')!.from.spaceId, home.spaces[1].id)
  assert.throws(() => prepareSwitch(plan, { ...choice, profiles: [home.id] }), /imported Space/)
  assert.throws(() => prepareSwitch(plan, { ...choice, archiveTargets: [] }), /imported Space/)
  const without = prepareSwitch(plan, { ...choice, archiveTargets: [null, null] })
  assert.equal(without.report.counts.archive, 2)
  assert.ok(without.report.skipped.some((s) => s.includes('2 archived tabs')))
})
