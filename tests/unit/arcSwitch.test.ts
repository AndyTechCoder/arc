import { test, type TestContext } from 'node:test'
import { addFormatter } from '../arcFormatter'
import { keyStroke } from '../../src/shared/commands'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  lstatSync,
  symlinkSync,
  existsSync,
} from 'node:fs'
import { linkDestination, navigateTo } from '../../src/shared/urls'
import { named, otherId, rule, profileDestination } from '../arcRoutes'
import { switchLocalPage } from '../../src/shared/arcLocalPage'
import { fileAddress } from '../../src/shared/localFile'
import {
  attachEasels,
  remainingDocuments,
  reconnectDocument,
  reconnectLocalFile,
} from '../../src/shared/documentLinks'
import { readCollection } from '../../src/shared/easelArchive'
import { reviewBoards, stageBoards } from '../../src/main/arcSwitch/easels'
import { readEaselSource } from '../../src/main/easelSource'
import { boardTargets } from '../../src/shared/switchEasels'
import { reviewSwitchNotes, stageSwitchNotes } from '../../src/main/arcSwitch/switchNotes'
import { noteScope, revisedTargets } from '../../src/shared/switchNotes'
import { localDay } from '../../src/shared/membership'
import { dnsProviders } from '../../src/shared/dns'
import { packageIcon, packageTitle } from '../../src/main/arcSwitch/extensionNames'
import { decodePreferences, dnsReview, preferenceLabels } from '../../src/main/arcSwitch/preferences'
import {
  arcMarkdown,
  business,
  original,
  addLocalFileLinks,
  addBookmarkManagerPages,
  addBrowserPages,
  addExtensionPages,
  addExtensionOptions,
  addWindowSidebars,
  addWindowVisits,
  littleSnapshot,
  blankSnapshot,
  blankSplit,
  blankWithGroup,
  addCalendarFixture,
  addWebsiteIcons,
  addTabVisits,
  addPinVisits,
  addRecentSwitches,
  addActionUsage,
  addDocumentFixture,
  addArchivedDocuments,
  addSavedPulls,
  addScratchpad,
  multipleLayouts,
  contentLayouts,
  writeArcFolder,
  pixel,
  url,
  arcAddon,
} from '../arcSwitch'
import { garden, base, chromiumTime } from '../chromiumHistory'
import { addReadingLists, savedStory, nextStory, savedTime } from '../arcReadingList'
import { readLayout, readShortcuts } from '../../src/main/arcSwitch/layout'
import { reviewArchiveGroup } from '../../src/main/arcSwitch/archiveReview'
import { reviewBoosts } from '../../src/main/arcSwitch/extras'
import { readSource } from '../../src/main/arcSwitch/source'
import { prepareSwitch, combine } from '../../src/main/arcSwitch/prepare'
import { applyMediaExclusions } from '../../src/main/arcSwitch/receipts'
import { SwitchTransaction, readReport, recoverSwitch } from '../../src/main/arcSwitch/journal'
import { WorkspaceStore, LibraryDB } from '../../src/main/storage'
import { deferLittleSize, preferredLittleSize } from '../../src/main/littleSize'
import {
  createWorkspace,
  hiddenSpaceHeader,
  tabById,
  titleOf,
  findPage,
  splitApart,
  uid,
  validateWorkspace,
  autoArchive,
  moveItems,
  duplicate,
  changeProfile,
  closeItem,
  locate,
  restore,
} from '../../src/shared/workspace'
import { feedKey, sidebarPull, syncPulls } from '../../src/shared/pulls'
import { readArchivedTabs } from '../../src/main/arcArchive'
import { availableCounts, switchCategories, type SwitchChoice } from '../../src/shared/arcSwitch'
import { separateWorkspace } from '../../src/shared/standalone'
import { newSpace } from '../../src/shared/workspace'
import { boostFolder } from '../arcBoostCache'
import { SourceFolder } from '../../src/main/arcSwitch/files'
import { readBlockLists } from '../../src/main/arcSwitch/blockLists'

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
          if (p.history && bundle.report.profiles.find((v) => v.id === p.id)?.counts.history) {
            tx.stage(p.id, [...p.history.rows()])
            for (const batch of p.history.referrals()) tx.stageReferrals(p.id, batch)
          }
        for (const c of plan.captures)
          if (bundle.data.media.some((v) => v.id === c.data.id)) tx.picture(c.data.id, c.bytes)
      },
    }
  }
  return { temp, root, home, store, lib, plan, choice, stage, read, hash, before }
}

test('Switch restores a removed Mac shortcut only when Chromium recorded an assignment and no current binding', (t) => {
  const { root, read, hash } = fixture(t)
  const path = (file: string) => join(root, 'User Data', 'Profile 2', file)
  const prefs = JSON.parse(readFileSync(path('Preferences'), 'utf8'))
  const secure = JSON.parse(readFileSync(path('Secure Preferences'), 'utf8'))
  const assigned = { suggested_key: 'Alt+Shift+J', was_assigned: true }
  const commands = (secure.extensions.settings[arcAddon].commands = {
    _execute_action: assigned,
    clip: assigned,
    global: assigned,
    quit: assigned,
    notes: assigned,
    other: assigned,
    _private: assigned,
    'invalid name ': assigned,
    ['x'.repeat(161)]: assigned,
    number: { ...assigned, was_assigned: 1 },
    automatic: { ...assigned, was_assigned: false },
    none: { ...assigned, suggested_key: '' },
    bogus: { ...assigned, suggested_key: 'unknown' },
  })
  prefs.extensions.settings = {
    [arcAddon]: { commands: { prefsOnly: assigned, automatic: assigned } },
    ['f'.repeat(32)]: { commands },
  }
  writeFileSync(path('Preferences'), JSON.stringify(prefs))
  writeFileSync(path('Secure Preferences'), JSON.stringify(secure))
  const before = hash()
  const data = read()
  assert.deepEqual(data.profiles[1].profile.extensionKeys, {
    [arcAddon]: 'Mod+Shift+9',
    [arcAddon + ':clip']: 'Alt+Shift+K',
    [arcAddon + ':notes']: '',
    [arcAddon + ':other']: '',
    [arcAddon + ':prefsOnly']: '',
  })
  assert.deepEqual(data.profiles[0].profile.extensionKeys, {})
  assert.equal(data.profiles[1].summary.counts.extensionKeys, 5)
  assert.deepEqual(hash(), before)
  delete prefs.extensions.commands['mac:Command+Shift+9']
  writeFileSync(path('Preferences'), JSON.stringify(prefs))
  const after = read()
  const choices = { ticket: after.preview.ticket, profiles: [after.profiles[1].id], reopen: false }
  const switched = prepareSwitch(after, { ...choices, categories: ['extensions', 'extensionKeys'] })
  const studio = switched.data.profiles.find((p) => p.name === 'Studio')!
  assert.equal(studio.extensionShortcuts?.[arcAddon], '')
  const omitted = prepareSwitch(after, { ...choices, categories: ['extensions'] })
  assert.equal(omitted.data.profiles.find((p) => p.name === 'Studio')!.extensionShortcuts, undefined)
})

test('Switch keeps Mac extension keys dispatchable on shifted and non-US layouts', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'User Data', 'Profile 2', 'Preferences')
  const prefs = JSON.parse(readFileSync(path, 'utf8'))
  const examples = [
    ['Option+Shift+1', 'shifted', '!', 'Digit1'],
    ['Alt+2', 'digit', 'é', 'Digit2'],
    ['Command+Shift+Y', 'letter', 'Н', 'KeyY'],
  ] as const
  for (const [binding, name] of examples) {
    prefs.extensions.commands['mac:' + binding] = {
      command_name: name,
      extension: arcAddon,
      global: false,
    }
  }
  writeFileSync(path, JSON.stringify(prefs))
  const before = hash()
  const plan = read()
  const { data } = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [plan.profiles[1].id],
    categories: ['extensions', 'extensionKeys'],
    reopen: false,
  })
  const keys = data.profiles.find((p) => p.name === 'Studio')!.extensionShortcuts
  for (const [binding, name, key, code] of examples) {
    const input = {
      key,
      code,
      meta: binding.includes('Command'),
      control: false,
      alt: !binding.includes('Command'),
      shift: binding.includes('Shift'),
    }
    assert.equal(keys?.[arcAddon + ':' + name], keyStroke(input, true))
  }
  assert.deepEqual(hash(), before)
})

test('Global command reminders are separate from assigned or global shortcuts and skip ambiguous keys', (t) => {
  const { root, read } = fixture(t)
  const path = join(root, 'User Data', 'Profile 2', 'Preferences')
  const prefs = JSON.parse(readFileSync(path, 'utf8'))
  const more = {
    'mac:Command+Shift+7': 'quick',
    'mac:Alt+K': 'duplicate',
    'mac:Alt+L': 'duplicate',
    'mac:Command+H': 'reserved',
    'mac:Command+Shift+5': '_execute_action',
    'mac:Command+Shift+4': 'clip',
    'mac:Alt+Shift+J': 'ignored',
    'ios:Command+Shift+3': 'other',
  }
  for (const [key, name] of Object.entries(more)) {
    prefs.extensions.commands[key] = {
      command_name: name,
      extension: arcAddon,
      global: name === 'ignored' ? 'true' : true,
    }
  }
  writeFileSync(path, JSON.stringify(prefs))
  const plan = read()
  const p = plan.profiles[1]
  assert.deepEqual(p.profile.globalKeyHints, {
    [arcAddon + ':global']: 'Mod+Shift+6',
    [arcAddon + ':quick']: 'Mod+Shift+7',
  })
  assert(!plan.preview.defaults.includes('globalKeyHints'))
  assert.equal(p.summary.counts.globalKeyHints, 2)
  const run = (categories: SwitchChoice['categories']) => {
    const bundle = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [p.id],
      categories,
      reopen: false,
    })
    const profile = bundle.data.profiles.find((v) => v.name === 'Studio')!
    return { profile, report: bundle.report }
  }
  const active = run(['extensions', 'globalKeyHints'])
  assert.deepEqual(active.profile.importedGlobalShortcuts, p.profile.globalKeyHints)
  assert.equal(active.profile.extensionShortcuts, undefined)
  assert.equal(active.report.counts.globalKeyHints, 2)
  for (const skipped of [run(['globalKeyHints']), run(['extensions', 'extensionKeys'])]) {
    assert.equal(skipped.report.counts.globalKeyHints, undefined)
    assert.equal(skipped.profile.importedGlobalShortcuts, undefined)
  }
})

test('Switch labels a localized extension from the active version in its own Profile', (t) => {
  const { root, read, hash } = fixture(t)
  const folder = join(root, 'User Data', 'Profile 2')
  const secure = join(folder, 'Secure Preferences')
  const catalog = (
    directory: string,
    version: string,
    language: string,
    entries: Record<string, string>,
  ) => {
    const dir = join(root, 'User Data', directory, 'Extensions', arcAddon, version, '_locales', language)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'messages.json'),
      JSON.stringify(
        Object.fromEntries(Object.entries(entries).map(([k, message]) => [k, { message }])),
      ),
    )
  }
  catalog('Default', '1.0_1', 'fr', { label: 'Different Profile' })
  catalog('Profile 2', '1.0_0', 'en', { label: 'Old copy' })
  catalog('Profile 2', '1.0_1', 'fr', { LaBeL: 'Cahier' })
  catalog('Profile 2', '1.0_1', 'en', { label: 'Notebook', tagline: 'Paper' })
  const selected = arcAddon + '/1.0_1'
  const testName = (path?: string, current_locale = 'fr_CA', name = '__MSG_label__') => {
    writeFileSync(
      secure,
      JSON.stringify({
        extensions: {
          settings: {
            [arcAddon]: {
              path,
              from_webstore: true,
              location: 1,
              state: 1,
              manifest: { name, version: '1.0', default_locale: 'en', current_locale },
            },
          },
        },
      }),
    )
    const before = hash()
    const result = read().profiles.find((p) => p.summary.directory === 'Profile 2')!.profile
      .extensions[0]
    assert.equal(result.id, arcAddon)
    assert.equal(result.pinned, true)
    assert.equal(result.store, true)
    assert.deepEqual(hash(), before)
    return result.name
  }
  assert.equal(testName(selected), 'Cahier')
  assert.equal(
    testName(selected.replaceAll('/', '\\'), 'fr-CA', '__MSG_label__ · __MSG_tagline__'),
    'Cahier · Paper',
  )
  assert.equal(testName(selected, 'es_419'), 'Notebook')
  for (const path of [
    undefined,
    '1.0_1',
    arcAddon + '/1.0_01',
    arcAddon + '/9.9_1',
    arcAddon + '/1.0_2',
    'b'.repeat(32) + '/1.0_1',
    '/outside/' + selected,
    arcAddon + '/../' + selected,
  ])
    assert.equal(testName(path), arcAddon)
  catalog('Profile 2', '1.0_1', 'fr_CA', { label: 'Papier' })
  assert.equal(testName(selected), 'Papier')
  assert.equal(testName(arcAddon + '/1.0_0'), 'Old copy')
  assert.equal(testName(selected, 'fr_CA', 'Ordinary name'), 'Ordinary name')
})

test('Switch uses only the fresh package to match message keys before a localized install', () => {
  const files: Record<string, Uint8Array> = {}
  const set = (lang: string, entries: Record<string, string>) => {
    files['_locales/' + lang + '/messages.json'] = Buffer.from(
      JSON.stringify(
        Object.fromEntries(Object.entries(entries).map(([k, message]) => [k, { message }])),
      ),
    )
  }
  set('en', { one: 'Paper', two: 'Notes' })
  set('fr', { one: 'Papier', two: 'Cahier' })
  set('fr_CA', { ONE: 'Feuille' })
  set('es_419', { one: 'Papel' })
  set('../fr', { one: 'Other' })
  const manifest = { name: '__MSG_One__ · __MSG_TWO__', default_locale: 'en', current_locale: 'fr' }
  assert.equal(packageTitle(manifest, files, 'fr-CA'), 'Feuille · Cahier')
  assert.equal(packageTitle(manifest, files, 'es-419'), 'Papel · Notes')
  assert.equal(packageTitle(manifest, files, 'en_US'), 'Paper · Notes')
  assert.equal(packageTitle(manifest, files, '../fr'), 'Paper · Notes')
  assert.equal(packageTitle({ ...manifest, name: 'New version' }, files, 'fr_CA'), 'New version')
  files['_locales/fr_CA/messages.json'] = Buffer.from([255, 0, 1])
  assert.equal(packageTitle(manifest, files, 'fr_CA'), 'Papier · Cahier')
})

test('Switch reconciles split extension entries without reviving removed, disabled or flagged packages', (t) => {
  const { root, hash, read, choice } = fixture(t)
  const folder = join(root, 'User Data', 'Profile 2')
  const rows = [
    // The disabled bit can be in either file, independent of the manifest.
    [{ disable_reasons: [1], open_side_panel_on_icon_click: true }, { state: 1 }],
    [{ disable_reasons: 8 }, { disable_reasons: [] }],
    [{ state: 1, withholding_permissions: true }, { state: 0 }],
    [{ state: 0 }, { state: 1 }],
    [{ from_webstore: true }, { state: 2 }],
    [{ state: 2 }, {}],
    [{}, {}], // in external_uninstalls
    [{ was_installed_by_default: true }, {}],
    [{ location: 5 }, { location: 1 }],
    [{ location: 4 }, { from_webstore: true, location: 1 }],
    [{ blacklist_state: 1 }, { blacklist_state: 0 }],
    [{}, { extension_telemetry_service_blocklist_state: 1 }],
    [{}, { omaha_blocklist_state: 4 }],
    [{ acknowledged_blocklist_state: 4 }, { disable_reasons: 0 }],
    [{}, { state: 99 }],
    [{}, { disable_reasons: 'unrecognized' }],
  ] as const
  const ids = [...'abcdefghijklmnop'].map((letter) => letter.repeat(32))
  for (const [part, file] of ['Preferences', 'Secure Preferences'].entries()) {
    const settings = Object.fromEntries(
      rows.map((pair, i) => {
        const identity = {
          manifest: { name: 'Extension ' + i, version: '2' },
          location: 1,
          from_webstore: true,
        }
        return [ids[i], { ...(i % 2 === part && identity), ...pair[part] }]
      }),
    )
    writeFileSync(
      join(folder, file),
      JSON.stringify({
        extensions: {
          settings,
          ...(part === 0 && { pinned_extensions: [ids[2], ids[0], ids[6]] }),
          ...(part === 1 && { external_uninstalls: [ids[6]] }),
        },
      }),
    )
  }
  const before = hash()
  const plan = read()
  const { report } = prepareSwitch(plan, {
    ...choice,
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    archiveTargets: undefined,
    categories: ['extensions'],
  })
  const results = report.profiles.find((p) => p.directory === 'Profile 2')!.extensions
  assert.deepEqual(
    results.map((e) => ids.indexOf(e.id)),
    [2, 0, 1, 3, 9, 10, 11, 12, 13, 14, 15],
  )
  assert.deepEqual(
    results.filter((e) => e.enabled).map((e) => e.id),
    [ids[9], ids[13]],
  )
  assert.deepEqual(
    results.filter((e) => e.safetyWarning).map((e) => e.id),
    ids.slice(10, 13),
  )
  for (const e of results) {
    const index = ids.indexOf(e.id)
    assert.equal(e.store, index !== 9 && !e.safetyWarning, e.name)
    assert.equal(e.name, 'Extension ' + index)
    assert.equal(e.pinned, index === 2 || index === 0)
    assert.equal(e.openPanel, index === 0 || undefined)
    assert.equal(e.limitedSites, index === 2 || undefined)
  }
  assert.deepEqual(hash(), before)
})

test('Switch carries site limits without copying extension grants or restricted website lists', (t) => {
  const { root, read, choice } = fixture(t)
  const folder = join(root, 'User Data', 'Profile 2')
  const secure = join(folder, 'Secure Preferences'),
    ordinary = join(folder, 'Preferences')
  const sibling = 'd'.repeat(32)
  function load(limited: boolean, restricted: boolean, permitted = false, specific = true) {
    const row = {
      from_webstore: true,
      location: 1,
      state: 1,
      manifest: { name: 'Reader', version: '1.2' },
    }
    const restricted_sites = restricted ? ['https://private.example'] : []
    const permitted_sites = permitted ? ['https://approved.example'] : []
    writeFileSync(
      ordinary,
      JSON.stringify({
        extensions: {
          settings: { [sibling]: row },
          user_permissions: { restricted_sites, permitted_sites },
        },
      }),
    )
    writeFileSync(
      secure,
      JSON.stringify({
        extensions: {
          settings: {
            [arcAddon]: {
              ...row,
              withholding_permissions: limited,
              runtime_granted_permissions: {
                scriptable_host: specific ? ['https://isolated.example/*'] : [],
              },
            },
          },
        },
      }),
    )
    const plan = read()
    const { report } = prepareSwitch(plan, {
      ...choice,
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      archiveTargets: undefined,
      categories: ['extensions'],
    })
    const exts = report.profiles.find((p) => p.directory === 'Profile 2')!.extensions
    assert.deepEqual(exts.map((e) => e.id).sort(), [arcAddon, sibling].sort())
    assert.ok(exts.every((e) => e.enabled))
    assert.ok(!JSON.stringify(report).match(/(private|approved|isolated)\.example/))
    assert.ok(!JSON.stringify(plan.preview).match(/(private|approved|isolated)\.example/))
    assert.deepEqual(
      exts.find((e) => e.id === arcAddon)!.siteLimits,
      limited || restricted
        ? {
            ...(limited && { extension: specific ? 'specific' : 'click' }),
            ...(restricted && { profile: true }),
          }
        : undefined,
    )
    assert.deepEqual(
      exts.find((e) => e.id === sibling)!.siteLimits,
      restricted ? { profile: true } : undefined,
    )
    return exts
      .filter((e) => e.limitedSites)
      .map((e) => e.id)
      .sort()
  }
  assert.deepEqual(load(true, false), [arcAddon])
  assert.deepEqual(load(true, false, false, false), [arcAddon])
  assert.deepEqual(load(true, true), [arcAddon, sibling].sort())
  assert.deepEqual(load(false, true), [arcAddon, sibling].sort())
  assert.deepEqual(load(false, false, true), [])
})

test('Switch previews action totals only and commits the selected Profiles independently of URL choices', (t) => {
  const { root, hash, read, choice, home, store, lib } = fixture(t)
  addActionUsage(root)
  const before = hash()
  const plan = read()
  const [personal, work] = plan.profiles
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.counts.actionUsage),
    [2, 2],
  )
  assert.ok(plan.preview.defaults.includes('actionUsage'))
  assert.ok(!JSON.stringify(plan.preview).includes('private-target'))
  assert.ok(!JSON.stringify(plan.preview).includes(String(base + 94500)))
  const options = {
    ...choice,
    ticket: plan.preview.ticket,
    profiles: [personal.id, work.id],
    archiveTargets: undefined,
  }
  const skip = prepareSwitch(plan, { ...options, categories: ['commands'] })
  assert.equal(skip.actions.size, 0)
  assert.equal(skip.choices.size, 1)
  assert.equal(skip.report.counts.actionUsage, undefined)
  const selected = prepareSwitch(plan, { ...options, profiles: [work.id], categories: ['actionUsage'] })
  assert.deepEqual([...selected.actions.keys()], [work.id])
  assert.equal(selected.report.counts.actionUsage, 2)
  const bundle = prepareSwitch(plan, { ...options, categories: ['actionUsage'] })
  assert.equal(bundle.choices.size, 0)
  const tx = new SwitchTransaction(home, store, lib, bundle)
  const report = tx.finish()
  assert.equal(report.counts.actionUsage, 4)
  assert.ok(!JSON.stringify(report).includes(String(base + 94500)))
  const mine = lib.commandMemory(personal.id, 'field', base + 200000)
  assert.equal(mine.choice, undefined)
  assert.deepEqual(mine.usage, { downloads: 37, history: 3 })
  assert.ok(mine.activity.downloads > mine.activity.history)
  assert.deepEqual(lib.commandMemory(work.id, '').usage, { newFolder: 61, sidebar: 5 })
  assert.deepEqual(lib.history(personal.id), [])
  assert.deepEqual(before, hash())
  lib.removeHistory(personal.id, undefined, base + 100000)
  assert.deepEqual(lib.commandMemory(personal.id, '').usage, { history: 3 })
  lib.clearProfile(work.id)
  assert.deepEqual(lib.commandMemory(work.id, '').usage, {})
})

test('incomplete action records fail before the switch publishes a new Profile', async (t) => {
  const { root, read, choice, home, store, lib } = fixture(t)
  addActionUsage(root)
  const plan = read()
  const id = plan.profiles[0].id
  const make = () =>
    prepareSwitch(plan, {
      ...choice,
      ticket: plan.preview.ticket,
      profiles: [id],
      archiveTargets: undefined,
      categories: ['actionUsage'],
    })
  const bundle = make()
  const tx = new SwitchTransaction(home, store, lib, bundle)
  bundle.actions.set(id, bundle.actions.get(id)!.slice(1))
  assert.throws(() => tx.finish(), /Command Bar/)
  await tx.cancel()
  assert.deepEqual(lib.commandMemory(id, '').usage, {})
  assert.ok(!store.data.profiles.some((p) => p.id === id))
  assert.equal(readReport(lib, store.data), undefined)

  const failed = new SwitchTransaction(home, store, lib, make())
  const publish = store.publishSwitch
  store.publishSwitch = () => {
    throw Error('Storage unavailable')
  }
  assert.throws(() => failed.finish(), /Storage unavailable/)
  store.publishSwitch = publish
  assert.deepEqual(lib.commandMemory(id, '').usage, { downloads: 37, history: 3 })
  await failed.cancel()
  assert.deepEqual(lib.commandMemory(id, '').usage, {})
  assert.ok(!store.data.profiles.some((p) => p.id === id))
  assert.equal(readReport(lib, store.data), undefined)
})

test('Arc menu aliases work in shortcuts as well as action history', () => {
  const override = (keyEquivalent: string) => ({
    shortcut: { deviceIndependentModifierFlags: 0x140000, keyEquivalent },
    priority: 'overrideWebView',
  })
  const prefs = readShortcuts({
    userOverrides: {
      showSidebar: override('b'),
      toggleDeveloperMode: override('l'),
      copyCurrentURLMarkdown: override('m'),
      capturePrettyScreenshot: override('p'),
      unknown: override('z'),
    },
  })
  assert.deepEqual(prefs.shortcuts, {
    sidebar: 'Mod+Ctrl+B',
    devMode: 'Mod+Ctrl+L',
    markdown: 'Mod+Ctrl+M',
    portrait: 'Mod+Ctrl+P',
  })
  assert.deepEqual(prefs.priorities, {
    sidebar: 'browser',
    devMode: 'browser',
    markdown: 'browser',
    portrait: 'browser',
  })
  assert.equal(prefs.skipped, 1)
})

test('recent switches resolve current Profile tabs and Split panes without loading or archiving a page', (t) => {
  const { root, read, choice, temp } = fixture(t)
  addRecentSwitches(root)
  const plan = read()
  const [home, work] = plan.profiles
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.counts.switches),
    [2, 1],
  )
  assert.ok(plan.preview.defaults.includes('switches'))
  assert.ok(!JSON.stringify(plan.preview).includes(String(base + 17500)))
  const options = {
    ...choice,
    profiles: [home.id, work.id],
    ticket: plan.preview.ticket,
    archiveTargets: undefined,
  }
  const now = Date.now()
  const { data, report, activity, choices } = prepareSwitch(
    plan,
    { ...options, categories: ['switches'] },
    now,
  )
  assert.equal(choices.size, 0)
  assert.deepEqual(report.counts, { switches: 3 })
  assert.equal(activity.length, 3)
  const [parent, split, project] = activity
  assert.equal(parent.id, data.spaces[0].today[1])
  assert.equal(parent.profileId, home.id)
  assert.deepEqual(parent.times, [base + 17500, base + 6000, base + 4000])
  assert.equal(tabById(data, parent.id)?.lastActive, base + 17500)
  assert.equal(tabById(data, parent.id)?.receivedAt, now)
  assert.equal(tabById(data, split.id)?.pages.length, 2)
  assert.deepEqual(split.times, [base + 10000, base + 9000, base + 8000, base + 5000])
  assert.equal(project.profileId, work.id)
  assert.equal(project.id, data.spaces[1].pinned[0])
  // A later sidebar timestamp wins over the switch.
  assert.equal(tabById(data, project.id)?.lastActive, base)
  assert.equal(tabById(data, data.spaces[1].today[0])?.lastActive, base)
  assert.ok(activity.every((a) => tabById(data, a.id)?.sleeping))
  assert.ok(data.spaces.every((s) => !s.activeId))
  assert.ok(!JSON.stringify({ data, report }).includes(String(base + 6000)))
  assert.deepEqual(autoArchive(data, now + 60000, new Set()), [])
  const skip = prepareSwitch(plan, { ...options, categories: ['commands'] })
  assert.equal(skip.activity.length, 0)
  assert.equal(skip.choices.size, 1)
  assert.equal(tabById(skip.data, skip.data.spaces[0].today[1])?.lastActive, base)
  assert.equal(skip.report.counts.switches, undefined)
  const personal = prepareSwitch(plan, {
    ...options,
    profiles: [home.id],
    categories: ['switches'],
    reopen: true,
  })
  assert.equal(personal.activity.length, 2)
  assert.equal(personal.data.spaces[0].activeId, personal.data.spaces[0].today[1])
  const backup = readSource({
    root,
    standard: join(temp, 'live'),
    preferences: '',
    ticket: uid(),
    setup: true,
    backupSidebar: join(root, 'StorableSidebar.json'),
  })
  assert.equal(backup.preview.sidebarSource, 'backup')
  assert.ok(backup.profiles.every((p) => !p.summary.counts.switches))
  assert.equal(backup.profiles[0].summary.counts.commands, 1)
})

test('nested Arc Boosts keep the host and Profile around InternalData and reject conflicting envelopes', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'StorableBoostsData.json')
  const paint = { css: 'p{color:#109}', font: { family: 'Georgia' }, js: 'inert content' }
  writeFileSync(
    path,
    JSON.stringify({
      boostData: [
        { value: 'outer' },
        { profile: 'Profile 2', hostPattern: 'Journal.Example', title: 'Nested', data: paint },
        { value: 'wrapped' },
        {
          boostData: {
            _0: {
              hostPattern: 'papers.example',
              profileID: 'Default',
              title: 'Saved',
              data: JSON.stringify(paint),
            },
          },
        },
        { value: 'shared' },
        { hostPattern: 'notes.example', data: paint },
        { value: 'ambiguous' },
        { profile: 'Default', hostPattern: 'bad.example', data: { ...paint, profileID: 'Profile 2' } },
        { value: 'redirected' },
        { hostPattern: 'one.example', data: { ...paint, host: 'other.example' } },
        { value: 'wide' },
        { hostPattern: '*.example', data: { ...paint, hostPattern: 'one.example' } },
        { value: 'other-id' },
        { id: 'wrong', hostPattern: 'wrong.example', data: paint },
        { value: 'invalid' },
        { hostPattern: 'invalid.example', data: '}{' },
        { value: 'orphan' },
      ],
    }),
  )
  const initial = hash()
  const plan = read()
  assert.deepEqual(hash(), initial)
  const [home, studio] = plan.profiles
  assert.deepEqual(
    plan.boosts.map((b) => [b.name, b.host, b.profileId]),
    [
      ['Nested', 'journal.example', studio.id],
      ['Saved', 'papers.example', home.id],
    ],
  )
  assert.equal(plan.preview.counts.boosts, 1)
  assert.equal(plan.sharedBoosts[0].host, 'notes.example')
  assert.doesNotMatch(JSON.stringify(plan.preview), /journal\.example|notes\.example|inert content|#109/)
  const { data } = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['boosts'],
    boostTarget: studio.id,
    reopen: false,
  })
  assert.equal(data.boosts.length, 3)
  assert.equal(data.boosts.find((b) => b.host === 'notes.example')!.profileId, studio.id)
  assert.ok(
    data.boosts.every((b) => b.css === 'p { color: #109; }' && !b.js && !b.jsEnabled && !b.enabled),
  )
  assert.deepEqual(hash(), initial)
})

test('personal CSS drafts preserve layout and media rules without granting site access or selecting JavaScript', (t) => {
  const { root, read, hash } = fixture(t)
  const host = 'www.sheets.example'
  const css = '/* personal layout */\n@media (min-width:40rem){ .sheet { display: grid; gap: 12px } }'
  const js = 'document.body.dataset.independent = "yes"'
  const planFile = join(root, 'StorableBoostsData.json')
  writeFileSync(
    planFile,
    JSON.stringify({
      boostData: [
        { profile: 'Default', host, title: 'Reader', data: { css, js, font: { family: 'Georgia' } } },
        {
          profile: 'Profile 2',
          host: 'book.example',
          title: 'Index',
          data: { css: 'nav{display:none}' },
        },
        { host: 'invalid.example', data: { css: 'x{width:7px}\u202e' } },
        { host: 'invalid.example', data: { css: 'é'.repeat(270000) } },
        { host: 'a.example', data: { host: 'b.example', css } },
        { host: 'one.example', data: { css: 'p{color:red}' } },
      ],
    }),
  )
  const initial = hash(),
    plan = read()
  const [a, b] = plan.profiles
  assert.equal(plan.preview.defaults.includes('boostCSS'), false)
  assert.equal(plan.boostCSS.length, 2)
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /sheets\.example|personal layout|dataset\.independent|book\.example/,
  )
  const [row] = reviewBoosts(plan.boostCSS, a.id, 0)
  assert.equal(row.host, host)
  assert.equal(row.bytes, Buffer.byteLength(css))
  assert.equal(row.design, true)
  const [other] = reviewBoosts(plan.boostCSS, b.id, 0)
  assert.equal(other.design, false)
  const base: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [a.id, b.id],
    categories: ['boosts', 'boostCSS', 'boostScripts'],
    reopen: false,
  }
  const choice = { ...base, boostCSS: { [a.id]: [row.id] } }
  const basic = prepareSwitch(plan, base)
  assert.equal(basic.report.counts.boostCSS, undefined)
  assert.doesNotMatch(JSON.stringify(basic.data), /personal layout|dataset\.independent/)
  const sheets = prepareSwitch(plan, choice)
  assert.equal(sheets.report.counts.boostCSS, 1)
  assert.doesNotMatch(JSON.stringify(sheets.report), /personal layout|dataset\.independent/)
  const first = sheets.data.boosts.find((b) => b.name === 'Reader')!
  assert.ok(first.font)
  assert.deepEqual(first.styleDraft, { host, text: css })
  assert.equal(first.css, '')
  assert.equal(first.cssOrigin, undefined)
  assert.equal(first.scriptDraft, undefined)
  const combined = prepareSwitch(plan, {
    ...choice,
    categories: ['boostCSS', 'boostScripts'],
    boostScripts: { [a.id]: [row.id] },
  })
  assert.equal(combined.data.boosts.length, 1)
  const both = combined.data.boosts[0]
  assert.deepEqual(both.styleDraft, { host, text: css })
  assert.deepEqual(both.scriptDraft, { host, text: js })
  assert.equal(both.font, '')
  assert.equal(both.css, '')
  assert.equal(both.js, '')
  assert.equal(both.enabled, false)
  assert.equal(combined.report.counts.boostCSS, 1)
  assert.equal(combined.report.counts.boostScripts, 1)
  assert.equal(plan.boosts[0].styleDraft, undefined)
  for (const change of [
    { profiles: [b.id] },
    { categories: ['boosts'] as const },
    { boostCSS: { [a.id]: [other.id] } },
    { boostScripts: { [b.id]: [other.id] } },
  ])
    assert.throws(
      () => prepareSwitch(plan, { ...choice, ...change } as SwitchChoice),
      /selected Boost drafts/,
    )
  assert.deepEqual(hash(), initial)
})

test('Boost JavaScript crosses only as inert drafts selected individually for this scan and Profile', (t) => {
  const { root, read, hash } = fixture(t)
  const js = "document.body.dataset.colorTheme = 'sunrise'"
  const lonely = 'document.body.dataset.style = "day"'
  const path = join(root, 'StorableBoostsData.json')
  writeFileSync(
    path,
    JSON.stringify({
      boosts: [
        {
          id: 'a',
          profile: 'Default',
          hostPattern: 'www.sheets.example',
          title: 'Sunrise',
          data: { css: 'p{color:#109}', js },
        },
        {
          id: 'b',
          profile: 'Profile 2',
          hostPattern: 'book.example',
          title: 'Page light',
          data: { js: lonely },
        },
        { id: 'c', hostPattern: 'broken.example', data: { js: 'a\u202eb' } },
        { id: 'd', hostPattern: 'large.example', data: { js: 'é'.repeat(270000) } },
        { id: 'e', hostPattern: 'malformed.example', data: { js: 'a\u0000b' } },
        { id: 'f', hostPattern: 'clash.example', data: { js: 'fork', javascript: 'different' } },
        { id: 'g', hostPattern: 'one.example', data: { host: 'other.example', js: 'other' } },
      ],
    }),
  )
  const initial = hash(),
    plan = read()
  assert.equal(plan.preview.defaults.includes('boostScripts'), false)
  assert.equal(plan.boostScripts.length, 2)
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /colorTheme|sunrise|Page light|sheets\.example|book\.example/i,
  )
  const [a, b] = plan.profiles
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.counts.boostScripts),
    [1, 1],
  )
  const entries = reviewBoosts(plan.boostScripts, a.id, 0)
  assert.deepEqual(entries, [
    {
      id: plan.boosts[0].id,
      host: 'www.sheets.example',
      name: 'Sunrise',
      design: true,
      bytes: Buffer.byteLength(js),
    },
  ])
  assert.deepEqual(reviewBoosts(plan.boostScripts, a.id, -1), [])
  assert.deepEqual(reviewBoosts(plan.boostScripts, a.id, 1), [])
  assert.deepEqual(reviewBoosts(plan.boostScripts, '', 0), [])
  assert.deepEqual(reviewBoosts(plan.boostScripts, 'missing', 0), [])
  const second = reviewBoosts(plan.boostScripts, b.id, 0)[0]
  assert.equal(second.design, false)
  const base: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [a.id, b.id],
    categories: ['boosts', 'boostScripts'],
    reopen: false,
  }
  const picked = entries[0].id
  for (const categories of [plan.preview.defaults, base.categories]) {
    const normal = prepareSwitch(plan, { ...base, categories })
    assert.equal(normal.data.boosts.length, 1)
    assert.equal(normal.data.boosts[0].scriptDraft, undefined)
    assert.doesNotMatch(JSON.stringify(normal.data), /dataset\.colorTheme/)
    assert.equal(normal.report.counts.boostScripts, undefined)
  }
  const both = prepareSwitch(plan, { ...base, boostScripts: { [a.id]: [picked], [b.id]: [second.id] } })
  assert.equal(both.report.counts.boostScripts, 2)
  assert.equal(both.report.counts.boosts, 1)
  assert.doesNotMatch(JSON.stringify(both.report), /dataset\.|sunrise|Page light/i)
  assert.equal(both.data.boosts.length, 2)
  const [one, two] = both.data.boosts
  assert.equal(one.css, 'p { color: #109; }')
  assert.deepEqual(one.scriptDraft, { host: 'www.sheets.example', text: js })
  assert.equal(two.css, '')
  assert.deepEqual(two.scriptDraft, { host: 'book.example', text: lonely })
  assert.ok(both.data.boosts.every((b) => !b.enabled && !b.js && !b.jsEnabled && !b.jsOrigin))
  const drafts = prepareSwitch(plan, {
    ...base,
    categories: ['boostScripts'],
    boostScripts: { [a.id]: [picked] },
  })
  assert.equal(drafts.data.boosts.length, 1)
  assert.equal(drafts.data.boosts[0].css, '')
  assert.equal(drafts.data.boosts[0].scriptDraft?.text, js)
  assert.equal(plan.boosts[0].scriptDraft, undefined)
  assert.equal(prepareSwitch(plan, base).data.boosts[0].scriptDraft, undefined)
  for (const change of [
    { boostScripts: { [a.id]: [second.id] } },
    { boostScripts: { '': [picked] } },
    { boostScripts: { [a.id]: [picked, picked] } },
    { boostScripts: { [a.id]: [uid()] } },
    { boostScripts: { [a.id]: [picked] }, profiles: [b.id] },
    { boostScripts: { [a.id]: [picked] }, categories: ['boosts'] as const },
    { boostScripts: [] },
    { boostScripts: null },
  ])
    assert.throws(
      () => prepareSwitch(plan, { ...base, ...change } as SwitchChoice),
      /selected Boost drafts/,
    )
  assert.deepEqual(hash(), initial)
})

test('a live Arc Boost cache contributes only current visual designs to one selected Profile', (t) => {
  const { temp, root, hash } = fixture(t)
  const cache = join(temp, 'firestore', 'Arc', 'bcny-arc-server', 'main')
  boostFolder(cache)
  const input = { root, standard: root, preferences: '', ticket: uid(), setup: true }
  assert.equal(readSource(input).sharedBoosts.length, 0)
  assert.equal(
    readSource({ ...input, boostCache: true, standard: join(temp, 'other') }).sharedBoosts.length,
    0,
  )
  const before = hash()
  const files = () =>
    readdirSync(cache).map((name) => [
      name,
      lstatSync(join(cache, name)).mtimeMs,
      readFileSync(join(cache, name)),
    ])
  const fixed = files()
  const plan = readSource({ ...input, boostCache: true })
  const [home, studio] = plan.profiles
  assert.deepEqual(hash(), before)
  assert.deepEqual(files(), fixed)
  assert.equal(plan.preview.counts.boosts, 2)
  assert.equal(plan.boosts.length, 1)
  // The repeated, conflicting host in Paperback cannot carry code. Only
  // the current standalone draft may be selected from this account.
  assert.equal(plan.preview.counts.boostScripts, 1)
  const drafts = reviewBoosts(plan.boostScripts, '', 0)
  assert.deepEqual(
    drafts.map((d) => d.name),
    ['No usable design'],
  )
  assert.doesNotMatch(JSON.stringify(drafts), /not imported/)
  const chosen = prepareSwitch(plan, {
    ticket: input.ticket,
    profiles: [home.id, studio.id],
    categories: ['boostScripts'],
    boostScripts: { '': [drafts[0].id] },
    boostTarget: studio.id,
    reopen: false,
  })
  assert.equal(chosen.data.boosts[0].profileId, studio.id)
  assert.equal(chosen.data.boosts[0].js, '')
  assert.equal(chosen.data.boosts[0].scriptDraft?.text, 'not imported')
  assert.equal(chosen.report.profiles[1].counts.boostScripts, 1)
  assert.match(plan.preview.problems.join(' '), /2 cached Boost records/)
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /hostPattern|Paperback|journal\.example|not imported|creatorID/,
  )
  const choice: SwitchChoice = {
    ticket: input.ticket,
    profiles: [home.id, studio.id],
    categories: ['boosts'],
    reopen: false,
  }
  const original = prepareSwitch(plan, choice)
  assert.equal(original.report.profiles[0].counts.boosts, 3)
  const next = prepareSwitch(plan, { ...choice, boostTarget: studio.id })
  assert.deepEqual(
    next.report.profiles.map((p) => p.counts.boosts),
    [1, 2],
  )
  assert.equal(next.report.counts.boosts, 3)
  const designs = next.data.boosts
  assert.deepEqual(designs.map((b) => b.name).sort(), ['Library', 'Paperback', 'Reading mode'])
  assert.ok(designs.every((b) => !b.enabled && !b.js && !b.jsEnabled))
  const changed = designs.find((b) => b.name === 'Paperback')!
  assert.equal(changed.profileId, studio.id)
  assert.equal(changed.host, 'journal.example')
  assert.equal(changed.font, '"Georgia"')
  assert.equal(changed.size, 125)
  assert.equal(changed.case, 'uppercase')
  assert.equal(changed.hue, 200.1)
  assert.equal(changed.strength, 0.67)
  assert.equal(changed.darkOffset, 16.8)
  assert.equal(changed.invert, true)
  assert.deepEqual([changed.contrast, changed.brightness, changed.saturation], [90, 68, 172])
  assert.deepEqual(changed.hidden, ['#promo'])
  assert.equal(changed.css, 'p { color: #109; }')
  assert.doesNotMatch(
    JSON.stringify(designs),
    /not imported|creatorID|paddingpadding|Obsolete|overridden\.invalid/,
  )
  assert.deepEqual(prepareSwitch(plan, { ...choice, categories: [] }).data.boosts, [])
  assert.throws(
    () => prepareSwitch(plan, { ...choice, profiles: [studio.id], boostTarget: home.id }),
    /selected Profile/,
  )
  assert.equal(prepareSwitch(plan, { ...choice, profiles: [studio.id] }).data.boosts.length, 2)
})

test('a copied Boost cache ignores obsolete tables and fails closed on missing, changed or linked live records', (t) => {
  const { temp, root } = fixture(t)
  const cache = join(root, 'Boosts')
  const read = () =>
    readSource({
      root,
      standard: join(temp, 'other'),
      preferences: '',
      ticket: uid(),
      setup: true,
      boostCache: true,
    })
  boostFolder(cache)
  const plan = read()
  assert.equal(plan.sharedBoosts.length, 2)
  for (const name of ['MANIFEST-000001', '000002.ldb', '000004.log']) {
    const path = join(cache, name)
    const good = readFileSync(path)
    const bad = Buffer.from(good)
    bad[Math.floor(bad.length / 2)] ^= 1
    writeFileSync(path, bad)
    const skipped = read()
    assert.equal(skipped.sharedBoosts.length, 0)
    assert.equal(skipped.boosts.length, 1)
    assert.match(skipped.preview.problems.join(' '), /Cached Boosts/)
    assert.equal(plan.sharedBoosts.length, 2)
    writeFileSync(path, good)
  }
  const log = join(cache, '000004.log')
  const copy = join(temp, 'other.log')
  writeFileSync(copy, readFileSync(log))
  rmSync(log)
  assert.equal(read().sharedBoosts.length, 0)
  symlinkSync(copy, log)
  const linked = read()
  assert.equal(linked.sharedBoosts.length, 0)
  assert.match(linked.preview.problems.join(' '), /links and special files/)
})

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
  assert.equal(p.counts.media, 0)
  assert.equal(plan.preview.counts.media, 1)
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
  assert.deepEqual(lib.get('panel-action-' + saved.profiles[1].id, {}), { [arcAddon]: true })
  assert.deepEqual(lib.get('panel-action-' + saved.profiles[0].id, {}), {})
  assert.deepEqual(
    report.profiles.flatMap((p) => p.extensions.filter((e) => e.openPanel).map((e) => e.id)),
    [arcAddon],
  )
  assert.deepEqual(lib.get('extension-notifications-' + saved.profiles[1].id, []), [arcAddon])
  assert.deepEqual(lib.get('extension-notifications-' + saved.profiles[0].id, []), [])
  assert.deepEqual(
    report.profiles.flatMap((p) => p.extensions.filter((e) => e.notificationsOff).map((e) => e.id)),
    [arcAddon],
  )
  assert.equal(saved.profiles[1].pinNewExtensions, true)
  assert.deepEqual(saved.profiles[1].extensionShortcuts, {
    [arcAddon]: 'Mod+Shift+9',
    [arcAddon + ':clip']: 'Alt+Shift+K',
  })
  assert.equal(saved.profiles[0].extensionShortcuts, undefined)
  assert.equal(q.counts.extensionKeys, 2)
  const skippedExt = prepareSwitch(plan, { ...choice, categories: ['extensionKeys'] })
  assert.equal(skippedExt.data.profiles[1].extensionShortcuts, undefined)
  assert.equal(skippedExt.report.counts.extensionKeys, undefined)
  assert.equal(skippedExt.report.profiles.flatMap((p) => p.extensions).length, 0)
  assert.equal(saved.profiles[1].defaultZoom, 0.9)
  assert.equal(saved.profiles[0].pageFonts, undefined)
  assert.deepEqual(saved.profiles[1].pageFonts, {
    size: 18,
    fixed: 14,
    minimum: 10,
    families: { standard: 'Georgia', monospace: 'Menlo' },
  })
  const plain = prepareSwitch(plan, { ...choice, categories: [] })
  assert.equal(plain.data.profiles[1].pageFonts, undefined)
  assert.deepEqual(saved.profiles[1].activeSites, ['mail.studio.example'])
  assert.equal(saved.profiles[0].activeSites, undefined)
  assert.equal(plain.data.profiles[1].activeSites, undefined)
  assert.deepEqual(saved.profiles[1].webLanguages, ['de-CH', 'fr-CA', 'it'])
  assert.equal(saved.profiles[0].webLanguages, undefined)
  assert.equal(plain.data.profiles[1].webLanguages, undefined)
  assert.equal(saved.profiles[1].spellcheck, false)
  assert.equal(saved.profiles[0].spellcheck, undefined)
  assert.equal(plain.data.profiles[1].spellcheck, undefined)
  assert.equal(saved.profiles[1].caretBrowsing, true)
  assert.equal(saved.profiles[1].skipCaretPrompt, true)
  assert.equal(saved.profiles[0].caretBrowsing, undefined)
  assert.equal(saved.profiles[0].skipCaretPrompt, undefined)
  assert.equal(plain.data.profiles[1].caretBrowsing, undefined)
  assert.equal(plain.data.profiles[1].skipCaretPrompt, undefined)
  assert.equal(saved.profiles[1].focusHighlight, true)
  assert.equal(saved.profiles[0].focusHighlight, undefined)
  assert.equal(plain.data.profiles[1].focusHighlight, undefined)
  assert.deepEqual(saved.profiles[1].translation, {
    target: 'de',
    never: ['de', 'it'],
    sites: ['studio.example'],
    suggestions: { fr: 'de' },
  })
  assert.equal(saved.profiles[0].translation, undefined)
  assert.equal(plain.data.profiles[1].translation, undefined)
  assert.equal(saved.profiles[1].referrers, false)
  assert.equal(saved.profiles[0].referrers, undefined)
  assert.equal(plain.data.profiles[1].referrers, undefined)
  assert.equal(saved.profiles[1].hyperlinkAuditing, false)
  assert.equal(saved.profiles[0].hyperlinkAuditing, undefined)
  assert.equal(plain.data.profiles[1].hyperlinkAuditing, undefined)
  assert.equal(saved.profiles[1].doNotTrack, true)
  assert.equal(saved.profiles[0].doNotTrack, undefined)
  assert.equal(plain.data.profiles[1].doNotTrack, undefined)
  assert.equal(saved.profiles[1].globalPrivacyControl, true)
  assert.equal(saved.profiles[0].globalPrivacyControl, undefined)
  assert.equal(plain.data.profiles[1].globalPrivacyControl, undefined)
  assert.equal(saved.profiles[1].downloadPDFs, true)
  assert.equal(saved.profiles[0].downloadPDFs, undefined)
  assert.deepEqual(saved.profiles[1].blockedPermissions, ['automatic-downloads', 'usb'])
  assert.deepEqual(saved.profiles[1].blockedSitePatterns, {
    'https://[*.]studio.example:*': ['javascript', 'images'],
  })
  assert.equal(plain.data.profiles[1].blockedSitePatterns, undefined)
  assert.equal(saved.profiles[0].blockedSitePatterns, undefined)
  assert.deepEqual(saved.profiles[1].sites['https://work.example'], {
    permissions: {
      notifications: 'deny',
      'automatic-downloads': 'deny',
      sensors: 'deny',
      'local-fonts': 'deny',
      'loopback-network': 'deny',
    },
    zoom: 1.2,
  })
  assert.deepEqual(saved.profiles[1].developerHosts, { 'work.example': true, localhost: false })
  // Arc keeps one Mac-wide developer file. Each imported Profile gets its own choice.
  assert.deepEqual(saved.profiles[0].developerHosts, saved.profiles[1].developerHosts)
  assert.notEqual(saved.profiles[0].developerHosts, saved.profiles[1].developerHosts)
  assert.equal(saved.profiles[1].sites['https://nevergrant.example'], undefined)
  assert.equal(
    saved.profiles[1].searches.find((s) => s.keyword === 'work')?.template,
    'https://work.example/search?q=%s',
  )
  assert.equal(one.icon, '🍊')
  assert.equal(one.theme.grain, 0.21)
  assert.equal(one.theme.intensity, 0.72)
  assert.deepEqual(one.theme.colors, ['#f7a342', '#69b3de'])
  assert.deepEqual(one.theme.extended, [
    [0.97, 0.64, 0.26],
    [0.41, 0.7, 0.87],
  ])
  assert.deepEqual(one.theme.darkFill?.extended, [
    [0.05, 0.08, 0.28],
    [0.13, 0.37, 0.31],
  ])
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

test('the switch resolves Little Arc’s scoped default and rules only through selected source Spaces', (t) => {
  const { root, read, choice } = fixture(t)
  const target = { littleArc: named(otherId).space }
  writeFileSync(
    join(root, 'StorableLinkRouting.json'),
    JSON.stringify({
      version: 1,
      rules: [rule('studio.test', target)],
      defaultDestination: target,
    }),
  )
  const plan = read()
  const run = (selected: number[]) => {
    const bundle = prepareSwitch(plan, {
      ...choice,
      ticket: plan.preview.ticket,
      profiles: selected.map((i) => plan.profiles[i].id),
      archiveTargets: undefined,
    })
    const data = combine(createWorkspace(), bundle)
    return { data, count: bundle.report.counts.routes }
  }
  const both = run([0, 1])
  const profileId = both.data.profiles[1].id
  assert.equal(both.count, 2)
  assert.deepEqual(linkDestination(both.data, 'https://studio.test'), { target: 'little', profileId })
  assert.deepEqual(linkDestination(both.data, 'https://else.test', true), {
    target: 'little',
    profileId,
  })
  const only = run([0])
  assert.equal(only.count, 0)
  assert.equal(only.data.settings.defaultLittleSpace, undefined)
  assert.equal(linkDestination(only.data, 'https://studio.test'), undefined)
})

test('the switch resolves direct route Profiles only within its own selection', (t) => {
  const { root, read, choice } = fixture(t)
  writeFileSync(
    join(root, 'StorableLinkRouting.json'),
    JSON.stringify({
      version: 1,
      rules: [
        rule('studio.test', profileDestination(business)),
        rule('preview.test', profileDestination(business, true)),
        rule('personal.test', profileDestination(original)),
      ],
      defaultDestination: profileDestination(business, true),
    }),
  )
  const plan = read()
  const run = (selected: number[]) => {
    const bundle = prepareSwitch(plan, {
      ...choice,
      ticket: plan.preview.ticket,
      profiles: selected.map((i) => plan.profiles[i].id),
      archiveTargets: undefined,
    })
    const before = createWorkspace()
    before.profiles[0].name = 'Profile 2'
    before.onboarded = true
    const data = combine(before, bundle)
    return { data, report: bundle.report }
  }
  const { data, report } = run([0, 1])
  const profileId = plan.profiles[1].id
  assert.equal(report.counts.routes, 4)
  assert.deepEqual(linkDestination(data, 'https://studio.test'), {
    target: data.spaces.find((s) => s.profileId === profileId)!.id,
  })
  assert.deepEqual(linkDestination(data, 'https://preview.test'), { target: 'little', profileId })
  assert.deepEqual(linkDestination(data, 'https://other.test', true), { target: 'little', profileId })
  assert.equal(data.settings.routes[2].profileId, plan.profiles[0].id)
  const only = run([0])
  assert.equal(only.report.counts.routes, 1)
  assert.ok(only.report.skipped.includes('3 routes had no selected destination.'))
  assert.equal(only.data.settings.defaultRouteProfile, undefined)
  assert.equal(linkDestination(only.data, 'https://preview.test'), undefined)
  assert.equal(linkDestination(only.data, 'https://studio.test'), undefined)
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

test('cancellation or interrupted staging discards only new rows and images, and failure to save never publishes the sidebar', async (t) => {
  const { home, lib, store, stage, plan } = fixture(t, 100)
  const prior = store.data
  const keep = prior.profiles[0].id
  const [target] = plan.profiles
  lib.visit(keep, { url: garden, title: 'Keep me' })
  lib.bookmarks.forProfile(keep).edit({ kind: 'create', entry: { title: 'Keep me', url: garden } })
  const file = join(home, 'Captures', plan.captures[0].data.id + '.png')
  for (const action of ['cancel', 'crash', 'failed', 'short']) {
    const { tx, copy } = stage()
    if (action === 'short') assert.throws(() => tx.finish(), /missing/)
    else {
      copy()
      assert.ok(existsSync(file))
      assert.equal(lib.history(target.id).length, 2)
    }
    if (action === 'crash') await recoverSwitch(home, store, lib)
    else {
      if (action === 'failed') {
        const original = store.publishSwitch
        store.publishSwitch = () => {
          throw Error('Storage unavailable')
        }
        assert.throws(() => tx.finish(), /Storage unavailable/)
        assert.equal(lib.bookmarks.forProfile(target.id).read('getChildren', '1').length, 1)
        store.publishSwitch = original
      }
      await tx.cancel()
    }
    assert.equal(store.data, prior)
    assert.equal(existsSync(file), false)
    assert.equal(lib.history(keep).length, 1)
    assert.equal(lib.bookmarks.forProfile(keep).read('getChildren', '2').length, 1)
    assert.equal(lib.bookmarks.forProfile(target.id).read('getChildren', '1').length, 0)
    for (const p of plan.profiles) {
      assert.deepEqual(lib.get('panel-action-' + p.id, {}), {})
      assert.deepEqual(lib.get('extension-notifications-' + p.id, []), [])
      assert.deepEqual(lib.get('extension-site-limits-' + p.id, []), [])
    }
    assert.equal(lib.history(target.id).length, 0)
    assert.equal(lib.downloads(target.id).length, 0)
    assert.equal(readReport(lib, store.data), undefined)
  }
})

test('after the final rename an interrupted report is recovered without removing committed visits', async (t) => {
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
  await recoverSwitch(home, reopened, lib)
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

test('Switch reads only referenced blocks of a formatted local Note and keeps text and links out of the preview', (t) => {
  const { root, read, hash, home, store, lib } = fixture(t)
  addScratchpad(root)
  const before = hash()
  const plan = read()
  const personal = plan.profiles[0]
  assert.equal(personal.summary.counts.notes, 1)
  assert.equal(plan.profiles[1].summary.counts.notes, 0)
  assert.doesNotMatch(JSON.stringify(plan.preview), /Seaside|Read the guide|guide\.test|private-account/)
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [personal.id],
    categories: ['notes'],
    reopen: false,
  }
  const declined = prepareSwitch(plan, { ...choice, categories: [] })
  assert.deepEqual(Object.keys(declined.data.docs), [])
  const bundle = prepareSwitch(plan, choice)
  const tx = new SwitchTransaction(home, store, lib, bundle)
  const report = tx.finish()
  assert.equal(report.counts.notes, 1)
  assert.doesNotMatch(JSON.stringify(report), /Seaside|Read the guide|guide\.test|private-account/)
  const records = Object.values(store.data.docs)
  assert.equal(records.length, 1)
  const doc = records[0]
  assert.ok(doc.type === 'note')
  assert.equal(doc.profileId, personal.id)
  assert.equal(doc.title, 'On the coast')
  assert.equal(doc.updated, base + 20000)
  assert.equal(doc.body, 'Seaside\n☀️ Read the guide\nPack lunch\nTake a map')
  assert.deepEqual(doc.formats, [
    { type: 'h2', location: 0, length: 7 },
    { type: 'bold', location: 11, length: 4 },
    { type: 'link', location: 16, length: 9, url: 'https://guide.test/shore' },
    { type: 'italic', location: 20, length: 5 },
    { type: 'orderedList', location: 26, length: 21 },
  ])
  assert.doesNotMatch(
    JSON.stringify(store.data),
    /Obsolete paragraph|unused-private-account|Private draft from another Profile/,
  )
  assert.deepEqual(hash(), before)
})

test('a document association needs one file, a matching Profile and an intact block graph', (t) => {
  const { root, read } = fixture(t)
  addScratchpad(root)
  const dir = join(root, 'StorableARCDocuments')
  const file = join(dir, 'local-note.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const check = (arcDocument: object, profile?: unknown) => {
    writeFileSync(file, JSON.stringify({ ...raw, profile, arcDocument }))
    const source = read()
    assert.equal(source.profiles[0].summary.counts.notes, 0)
    assert.equal(source.profiles[0].documents.notes.size, 0)
  }
  check({ ...raw.arcDocument, id: 'other-note' })
  check({ ...raw.arcDocument, profileID: { default: true, custom: { directoryBasename: 'Profile 2' } } })
  check(raw.arcDocument, 'Profile 2')
  check({
    ...raw.arcDocument,
    body: 'stale',
    data: { type: 'scratchpad', contents: { rootBlocks: ['gone'], blocks: {} } },
  })
  writeFileSync(join(dir, 'local-note'), JSON.stringify(raw))
  check(raw.arcDocument)
})

test('Switch keeps Note and Easel icons, activity and unread dots, including archived links', (t) => {
  const { root, read } = fixture(t)
  addDocumentFixture(root)
  addArchivedDocuments(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const items = raw.sidebar.containers[1].items
  const sec = base / 1000 - 978307200
  const customInfo = (emoji_v2: string) => ({ iconType: { emoji_v2 } })
  items.easel.data.easel.customInfo = customInfo('🎨')
  items.easel.data.easel.timeLastActiveAt = sec + 93
  items.easel.isUnread = true
  items.text.data.arcDocument = {
    _0: {
      arcDocumentID: 'local-note',
      customInfo: customInfo('🗒️'),
      timeLastActiveAt: new Date(base + 102000).toISOString(),
    },
  }
  items.text.createdAt = sec - 75
  items.cloud.customInfo = customInfo('🌊')
  items.cloud.data.arcDocument.customInfo = customInfo('🍎')
  items.right.data.easel.timeLastActiveAt = { _0: sec + 96 }
  items.duo.isUnread = true
  items.duo.data.splitView.customInfo = customInfo('🌗')
  writeFileSync(file, JSON.stringify(raw))
  const archived = join(root, 'StorableArchiveItems.json')
  const saved = JSON.parse(readFileSync(archived, 'utf8'))
  for (const { sidebarItem: row } of saved.items) {
    if (row.id === 'draft') row.data.arcDocument.customInfo = customInfo('✒️')
    if (row.id === 'board') {
      row.isUnread = true
      row.data.easel.customInfo = customInfo('🧩')
    }
  }
  writeFileSync(archived, JSON.stringify(saved))
  const source = read()
  const home = source.profiles[0]
  const choice: SwitchChoice = {
    ticket: source.preview.ticket,
    profiles: [home.id],
    categories: ['notes', 'archive'],
    reopen: false,
    archiveTargets: source.preview.archiveGroups.map(() => null),
  }
  const now = Date.now()
  const { data } = prepareSwitch(source, choice, now)
  validateWorkspace(data)
  const tab = (name: string) => {
    const row = Object.values(data.items).find((t) => t.kind === 'tab' && t.name === name)
    assert.ok(row?.kind === 'tab', name)
    return row
  }
  const board = tab('Pinned moodboard'),
    note = tab('Local draft'),
    split = tab('Side by side')
  assert.equal(board.icon, '🎨')
  assert.equal(note.icon, '🗒️')
  assert.equal(tab('Travel notes').icon, '🌊')
  assert.equal(split.icon, '🌗')
  assert.equal(board.unread, true)
  assert.equal(split.unread, true)
  assert.equal(board.lastActive, base + 93000)
  assert.equal(split.lastActive, base + 96000)
  assert.equal(note.lastActive, base + 102000)
  assert.equal(note.receivedAt, now)
  assert.ok(note.sleeping)
  const child = (title: string) => data.archive.find((row) => row.tab.pages[0].title === title)?.tab
  assert.equal(child('Travel notes')?.icon, '✒️')
  assert.equal(child('Moodboard')?.icon, '🧩')
  assert.equal(child('Moodboard')?.unread, true)
  const reopened = prepareSwitch(source, { ...choice, reopen: true }, now).data
  const current = tabById(reopened, reopened.spaces[0].activeId)!
  assert.equal(current.name, 'Local draft')
  assert.equal(current.sleeping, false)
  assert.match(current.pages[0].url, /^arc:\/\/note\//)
})

test('Switch restores each child’s label after separating a live or archived Split View', (t) => {
  const { root, read } = fixture(t)
  addArchivedDocuments(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const items = raw.sidebar.containers[1].items
  items.left.title = 'Outward'
  items.left.data.tab.customInfo = { iconType: { emoji_v2: '🛫' } }
  items.right.title = 'Homeward'
  items.right.data.tab.customInfo = { iconType: { emoji_v2: '🛬' } }
  writeFileSync(file, JSON.stringify(raw))
  const source = read()
  const home = source.profiles[0]
  const { data } = prepareSwitch(source, {
    ticket: source.preview.ticket,
    profiles: [home.id],
    categories: ['notes', 'archive'],
    reopen: false,
    archiveTargets: source.preview.archiveGroups.map(() => null),
  })
  const space = data.spaces[0]
  const split = Object.values(data.items).find((t) => t.kind === 'tab' && t.name === 'Side by side')
  assert.ok(split?.kind === 'tab')
  assert.deepEqual(
    split.pages.map((p) => p.title),
    ['Journal a', 'Journal b'],
  )
  assert.deepEqual(
    split.pages.map((p) => p.pane?.name),
    ['Outward', 'Homeward'],
  )
  assert.equal(titleOf(split), 'Side by side')
  const [a, b] = split.pages.map((p) => p.id)
  splitApart(data, split.id, space.id)
  const first = findPage(data, a)!.tab,
    second = findPage(data, b)!.tab
  assert.deepEqual([first.name, first.icon], ['Outward', '🛫'])
  assert.deepEqual([second.name, second.icon], ['Homeward', '🛬'])
  assert.equal(space.activeId, second.id)
  assert.equal(first.pages[0].pane, undefined)
  assert.equal(second.pages[0].home?.title, 'Journal b')
  const closed = data.archive.find((row) => row.tab.name === 'Coast study')!
  const note = closed.tab.pages[1].id
  assert.equal(closed.tab.pages[1].pane?.name, 'Field book')
  const restored = restore(data, closed.id, space.id, 'library')!
  assert.ok(restored)
  splitApart(data, restored, space.id)
  assert.equal(findPage(data, note)?.tab.name, 'Field book')
  validateWorkspace(data)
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

test('a saved Space and global sidebar supply defaults only where window settings are absent', () => {
  const prefs = { sidebarWidth: 266, sidebarMode: 'hidden' }
  const input = {
    sidebarViewPreferences: prefs,
    lastFocusedSpaceID: 'project',
    windows: [
      { id: 'one', focusedSpaceID: 'home', sidebarWidth: 220 },
      { id: 'two', focusedSpaceID: 'project', sidebarMode: 'anchored' },
    ],
  }
  const layout = readLayout(input)
  assert.equal(layout.id, 'two')
  assert.deepEqual(layout.layout, { sidebarHidden: false, sidebarWidth: 266 })
  assert.deepEqual(layout.windows[1].layout, { sidebarHidden: true, sidebarWidth: 220 })
  assert.equal(readLayout({ ...input, focusedWindowID: 'one' }).id, 'one')
  assert.equal(
    readLayout({ ...input, windows: [...input.windows, { id: 'three', focusedSpaceID: 'project' }] }).id,
    'one',
  )
  const fallback = readLayout({ ...input, windows: [] })
  assert.equal(fallback.focus, 'project')
  assert.deepEqual(fallback.layout, { sidebarHidden: true, sidebarWidth: 266 })
  assert.equal(readLayout({}).count, 0)
})

test('noChrome keeps a floating sidebar after switching, including when saved as the window default', () => {
  for (const mode of ['noChrome', { noChrome: {} }, { _0: 'noChrome' }, { rawValue: 'noChrome' }]) {
    const source = { sidebarViewPreferences: { sidebarMode: mode } }
    assert.deepEqual(readLayout(source).layout, { sidebarHidden: true })
    const frames = readLayout({
      ...source,
      windows: [
        { id: 'front', focusedSpaceID: 'project', sidebarMode: 'anchored' },
        { id: 'back', focusedSpaceID: 'project' },
        { id: 'private', focusedSpaceID: 'project', style: { incognito: {} }, sidebarMode: mode },
      ],
    })
    assert.deepEqual(
      frames.windows.map((w) => w.layout.sidebarHidden),
      [false, true],
    )
    assert.deepEqual(readLayout({ windows: [{ id: 'one', sidebarMode: mode }] }).layout, {
      sidebarHidden: true,
    })
  }
  for (const mode of [{ noChrome: {}, anchored: {} }, 'unrecognized', {}])
    assert.deepEqual(
      readLayout({ windows: [{ focusedSpaceID: 'project', sidebarMode: mode }] }).layout,
      {},
    )
})

test('window content maps, split focus and unique per-window bindings survive without importing History', (t) => {
  const { root, read } = fixture(t)
  contentLayouts(root)
  const source = read()
  assert.equal(source.preview.otherWindows, 1)
  assert.deepEqual(
    source.layout.windows.map((w) => w.id),
    ['front', 'back'],
  )
  assert.deepEqual([...source.layout.expanded], ['folder', 'inner'])
  assert.deepEqual([...source.layout.windows[1].open.keys()], ['child'])
  assert.equal(source.layout.active, 'parent')
  const choice: SwitchChoice = {
    ticket: source.preview.ticket,
    profiles: source.profiles.map((p) => p.id),
    categories: ['layout'],
    reopen: true,
    otherWindows: true,
  }
  const picked = prepareSwitch(source, choice)
  const a = picked.data.spaces[0]
  assert.equal(picked.navigation.length, 0)
  assert.deepEqual(
    picked.windows.map((w) => w.stayOnTop),
    [true, false],
  )
  assert.equal(a.activeId, a.today[1])
  assert.equal(picked.windows[0].selection[a.id], a.today[1])
  assert.equal(picked.windows[1].selection[a.id], a.today[0])
  const quiet = prepareSwitch(source, { ...choice, reopen: false })
  assert.equal(quiet.data.spaces[0].activeId, null)
  for (const window of quiet.windows)
    assert.ok(Object.values(window.selection).every((id) => id === null))
  const path = join(root, 'StorableWindows.json')
  const raw = JSON.parse(readFileSync(path, 'utf8'))
  const front = raw.windows.at(-1),
    back = raw.windows.at(-2)
  const map = front.contents.windowContentSidebarItemMap
  map.keysToValues[3] = { itemID: 'left' }
  back.itemLastActiveDates = ['parent', 123]
  writeFileSync(path, JSON.stringify(raw))
  const second = read()
  const changed = prepareSwitch(second, {
    ...choice,
    ticket: second.preview.ticket,
    profiles: second.profiles.map((p) => p.id),
  })
  const space = changed.data.spaces[0]
  const split = tabById(changed.data, space.activeId!)!
  assert.equal(split.pages.length, 2)
  assert.equal(split.activePage, split.pages[0].id)
  assert.equal(changed.windows[1].selection[space.id], space.today[1])
  map.keysToValues.push('last', 'child')
  writeFileSync(path, JSON.stringify(raw))
  assert.equal(read().layout.active, '')
  map.keysToValues.splice(-2)
  front.contents.splitViewState.windowContentIDs = ['first']
  writeFileSync(path, JSON.stringify(raw))
  assert.equal(read().layout.active, '')
  front.windowContentsState = front.contents
  delete front.contents
  assert.equal(readLayout(raw).active, '')
  front.windowContentsState.splitViewState.windowContentIDs.push('last')
  assert.equal(readLayout(raw).active, 'left')
  front.windowContentsState.incognito = {}
  assert.equal(readLayout(raw).id, 'back')
})

test('Switch restores the visible pane of a shared Favorite before background selections', (t) => {
  const { root, read } = fixture(t)
  const path = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(path, 'utf8'))
  const {
    items,
    spaceIDs: [first, work, reading],
  } = raw.sidebar.containers[1]
  items.apps.childrenIds = ['duo']
  items.inner.childrenIds = ['favorite']
  writeFileSync(path, JSON.stringify(raw))
  const visible = {
    id: 'front',
    focusedSpaceID: reading,
    lastActiveTabsPerSpace: [first, 'right', reading, 'right'],
    contents: {
      splitViewState: { windowContentIDs: ['a', 'b'], focusedContentID: 'a' },
      windowContentSidebarItemMap: { keysToValues: ['a', 'left', 'b', 'right'] },
    },
  }
  const background = { id: 'back', focusedSpaceID: first, focusedItemID: 'right' }
  function load(windows: object[]) {
    writeFileSync(
      join(root, 'StorableWindows.json'),
      JSON.stringify({ focusedWindowID: 'front', windows }),
    )
    const source = read()
    const { data, windows: frames } = prepareSwitch(source, {
      ticket: source.preview.ticket,
      profiles: source.profiles.map((p) => p.id),
      categories: ['layout'],
      reopen: true,
      otherWindows: true,
    })
    validateWorkspace(data)
    const favorite = tabById(
      data,
      data.profiles.find((p) => p.id === data.spaces[0].profileId)!.favorites[0],
    )!
    assert.equal(favorite.pages.length, 2)
    return { data, frames, favorite }
  }
  for (const windows of [[background, visible], [visible], [visible, background]]) {
    const { data, frames, favorite } = load(windows)
    assert.equal(data.lastSpaceId, data.spaces[2].id)
    assert.equal(frames[0].selection[data.spaces[0].id], favorite.id)
    assert.equal(frames[0].selection[data.spaces[2].id], favorite.id)
    assert.deepEqual(frames[0].selectedPanes, {
      [data.spaces[0].id]: favorite.pages[1].id,
      [data.spaces[2].id]: favorite.pages[0].id,
    })
    if (frames.length > 1)
      assert.equal(frames[1].selectedPanes?.[data.spaces[0].id], favorite.pages[1].id)
    assert.equal(favorite.activePage, favorite.pages[0].id)
  }
  // With the front window on a different Profile, the other visible
  // window takes precedence over that front window's hidden Spaces.
  const second = load([
    {
      id: 'front',
      focusedSpaceID: work,
      focusedItemID: 'task',
      lastActiveTabsPerSpace: [reading, 'left'],
    },
    background,
  ])
  assert.equal(second.favorite.activePage, second.favorite.pages[1].id)

  // Windows can save recency by child item ID without a focusedContentID.
  // Distinct per-window dates identify a pane. Equal dates leave the
  // sidebar's saved split focus alone.
  const dated = load([
    { id: 'front', focusedSpaceID: reading, itemLastActiveDates: ['right', 10, 'left', 12] },
    { id: 'back', focusedSpaceID: first, itemLastActiveDates: ['left', 11, 'right', 11] },
  ])
  const [left, right] = dated.favorite.pages
  assert.equal(dated.favorite.activePage, left.id)
  assert.equal(dated.frames[0].selectedPanes?.[dated.data.spaces[2].id], left.id)
  assert.equal(dated.frames[1].selectedPanes?.[dated.data.spaces[0].id], right.id)

  // An explicit choice of the whole split uses its saved focus even
  // when a hidden Space points to one of its individual panes.
  const group = load([
    {
      id: 'front',
      focusedSpaceID: reading,
      focusedItemID: 'duo',
      lastActiveTabsPerSpace: [first, 'left'],
    },
  ])
  assert.equal(group.favorite.activePage, group.favorite.pages[1].id)
})

test('an explicit collapsed item in a saved window follows its Today header through Switch', (t) => {
  const { root, read } = fixture(t)
  multipleLayouts(root)
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(file, 'utf8'))
  const items = sidebar.sidebar.containers[1].items
  items.topic = { data: { tabGroup: { title: 'Design' } }, childrenIds: items.today.childrenIds }
  items.today.childrenIds = ['topic']
  writeFileSync(file, JSON.stringify(sidebar))
  const path = join(root, 'StorableWindows.json')
  const saved = JSON.parse(readFileSync(path, 'utf8'))
  saved.windows.find((w: { id: string }) => w.id === 'second').expandedItems = [
    'topic',
    { collapsed: {} },
    'absent',
    { collapsed: {} },
  ]
  writeFileSync(path, JSON.stringify(saved))
  const plan = read()
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: plan.preview.profiles.map((p) => p.id),
    categories: ['layout'],
    reopen: true,
    otherWindows: true,
  }
  const { data, windows } = prepareSwitch(plan, choice)
  const first = tabById(data, data.spaces[0].today[0])!.todayGroup!
  assert.equal(first.title, 'Design')
  assert.notEqual(first.id, 'topic')
  assert.equal(windows[0].layout.foldedGroups, undefined)
  assert.deepEqual(windows[1].layout.foldedGroups, { [first.id]: true })
  assert.equal(prepareSwitch(plan, { ...choice, categories: [], otherWindows: false }).windows.length, 0)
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

test('Switch restores recognized browser pages without copying internal searches or dispatching actions', (t) => {
  const f = fixture(t)
  addBrowserPages(f.root)
  const before = f.hash()
  const plan = f.read()
  const { data, report } = prepareSwitch(plan, {
    ...f.choice,
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((profile) => profile.id),
    archiveTargets: undefined,
  })
  const tabs = Object.values(data.items).filter((it) => it.kind === 'tab')
  const pages = tabs.flatMap((it) => it.pages)
  const site = 'arc://settings/content/siteDetails?site=https%3A%2F%2Fjournal.test%3A8443'
  const pin = tabs.find((it) => it.name === 'Journal permissions')!
  assert.equal(pin.pages[0].url, site)
  assert.equal(pin.pages[0].home?.url, site)
  assert.equal(pin.pages[0].title, 'Settings – journal.test:8443')
  assert.equal(tabs.find((it) => it.name === 'Licenses')!.pages[0].url, 'arc://credits')
  for (const url of ['arc://version', 'arc://history/grouped', 'arc://bookmarks'])
    assert.ok(
      pages.some((page) => page.url === url),
      url,
    )
  assert.equal(
    tabs.find((it) => it.pages.length === 2)?.pages[1].url,
    'arc://password-manager/passwords',
  )
  const archive = data.archive.map((item) => item.tab.pages[0].url)
  assert.ok(archive.includes('arc://settings/content/siteDetails?site=https%3A%2F%2Fjournal.test'))
  assert.ok(archive.includes('arc://settings'))
  assert.doesNotMatch(
    JSON.stringify([data, plan.preview, report, plan.archive]),
    /Private[ +]sample|chrome:\/\//,
  )
  assert.doesNotMatch(JSON.stringify([plan.preview, report]), /journal\.test/)
  for (const invalid of [
    'arc://restart',
    'chrome://quit',
    'arc://downloads',
    'arc://share/',
    'arc://version/?q=unsafe',
    'arc://history/?q=bad%0Aquery',
    'chrome://extensions/?id=' + 'b'.repeat(32) + '#permissions',
    'arc://settings/content/siteDetails?site=https://test.test/extra',
    'arc://settings/content/siteDetails?site=https://user@test.test',
    'arc://settings/content/siteDetails?site=file:///private',
    'arc://settings/content/siteDetails?site=https://test.test&grant=camera',
    'arc://settings/content/siteDetails?site=javascript%3Aalert(1)',
    'chrome://settings/content/siteDetails?site=https://test.test%2F%3Fq%3Dlookup',
  ])
    assert.equal(switchLocalPage(invalid), undefined, invalid)
  validateWorkspace(data)
  assert.deepEqual(f.hash(), before)
})

test('local documents keep the pin and split with no file grant or source path, and invalid browser destinations stay out', (t) => {
  const f = fixture(t)
  addLocalFileLinks(f.root)
  const before = f.hash()
  const source = f.read()
  const [home, studio] = source.profiles
  assert.equal(home.summary.localFiles, 2)
  assert.equal(home.summary.easels, 0)
  const data = prepareSwitch(source, {
    ...f.choice,
    ticket: source.preview.ticket,
    profiles: [home.id, studio.id],
    archiveTargets: undefined,
  }).data
  const links = Object.entries(data.profiles[0].pendingDocuments!)
  assert.equal(links.length, 2)
  assert.equal(
    links.every(([, r]) => r.type === 'file' && !r.source),
    true,
  )
  const [id, pdf] = links.find(([, r]) => r.title === 'Design brief.PDF')!
  assert.equal(pdf.pdfPage, 3)
  const pages = Object.values(data.items).flatMap((it) => (it.kind === 'tab' ? it.pages : []))
  const local = pages.find((page) => page.url === 'arc://file/' + id)!
  assert.equal(local.home?.url, local.url)
  assert.deepEqual(
    pages
      .filter((p) => /^arc:\/\/(?:history|extensions|settings)/.test(p.url))
      .map((p) => p.url)
      .sort(),
    ['arc://extensions/shortcuts', 'arc://history', 'arc://settings/privacy'],
  )
  assert.doesNotMatch(
    JSON.stringify([data, source.preview]),
    /Sensitive|\/Users\/|javascript:|mounted-network|another%2F|\.hidden|siteDetails|unsafe|file:\/\//,
  )
  const file = fileAddress(uid(), 'Chosen.pdf')
  assert.equal(reconnectLocalFile(data, studio.id, id, file), false)
  assert.equal(reconnectLocalFile(data, home.id, id, 'file:///tmp/test.pdf'), false)
  assert.equal(reconnectLocalFile(data, home.id, id, file), true)
  assert.equal(local.url, file)
  assert.deepEqual([local.home?.url, local.title, local.home?.title], [file, 'Chosen.pdf', 'Chosen.pdf'])
  assert.equal(reconnectLocalFile(data, home.id, id, file), false)
  validateWorkspace(data)
  assert.deepEqual(f.hash(), before)
})

test('Switch reads Chromium Appearance choices within the source Profile and honors an explicit Mac quit preference', (t) => {
  const f = fixture(t)
  const path = join(f.root, 'User Data', 'Profile 2', 'Preferences')
  const state = join(f.root, 'User Data', 'Local State')
  const prefs = JSON.parse(readFileSync(path, 'utf8'))
  const local = JSON.parse(readFileSync(state, 'utf8'))
  local.browser = { confirm_to_quit: true }
  writeFileSync(state, JSON.stringify(local))
  prefs.webkit.webprefs.tabs_to_links = false
  prefs.intl = { ...prefs.intl, charset_default: 'SJIS' }
  prefs.disable_3d_apis = true
  prefs.browser.split_view_drag_and_drop_enabled = false
  prefs.side_panel = { is_right_aligned: false, alignment_overrides: { Other: true } }
  writeFileSync(path, JSON.stringify(prefs))
  const before = f.hash()
  const plan = f.read()
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: ['profile', 'preferences'],
    reopen: false,
  }
  const bundle = prepareSwitch(plan, choice)
  const [home, studio] = bundle.data.profiles
  assert.equal(studio.tabsToLinks, false)
  assert.equal(studio.defaultEncoding, 'shift_jis')
  assert.equal(studio.disableWebGL, true)
  assert.equal(home.defaultEncoding, undefined)
  assert.equal(home.disableWebGL, undefined)
  assert.equal(studio.splitViewDragAndDrop, false)
  assert.equal(studio.sidePanelRight, false)
  assert.equal(home.sidePanelRight, undefined)
  assert.equal(home.tabsToLinks, undefined)
  assert.equal(home.splitViewDragAndDrop, undefined)
  assert.ok(plan.preview.settings.includes('Warn before quitting · On'))
  const plain = prepareSwitch(plan, { ...choice, categories: ['preferences'] })
  assert.equal(plain.data.profiles[1].tabsToLinks, undefined)
  assert.equal(plain.data.profiles[1].defaultEncoding, undefined)
  assert.equal(plain.data.profiles[1].disableWebGL, undefined)
  assert.equal(plain.data.profiles[1].splitViewDragAndDrop, undefined)
  assert.equal(plain.data.profiles[1].sidePanelRight, undefined)
  assert.deepEqual(f.hash(), before)
  prefs.webkit.webprefs.tabs_to_links = 'false'
  prefs.browser.split_view_drag_and_drop_enabled = 1
  prefs.side_panel.is_right_aligned = 'false'
  writeFileSync(path, JSON.stringify(prefs))
  writeFileSync(
    join(f.root, 'company.thebrowser.Browser.plist'),
    '<plist version="1.0"><dict><key>shouldWarnBeforeQuitting</key><false/></dict></plist>',
  )
  const again = f.read()
  assert.equal(again.profiles[1].profile.changes.tabsToLinks, undefined)
  assert.equal(again.profiles[1].profile.changes.splitViewDragAndDrop, undefined)
  assert.equal(again.profiles[1].profile.changes.sidePanelRight, undefined)
  prefs.side_panel.is_right_aligned = true
  writeFileSync(path, JSON.stringify(prefs))
  assert.equal(f.read().profiles[1].profile.changes.sidePanelRight, true)
  assert.ok(again.preview.settings.includes('Warn before quitting · Off'))
})

test('Switch reads all three Memory Saver levels, including Off, independently of the older timer', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'User Data/Local State')
  const state = JSON.parse(readFileSync(path, 'utf8'))
  function change(values: Record<string, unknown>) {
    state.performance_tuning = { high_efficiency_mode: values }
    writeFileSync(path, JSON.stringify(state))
    const before = hash()
    const plan = read()
    assert.deepEqual(hash(), before)
    const apply = (preferences: boolean) => {
      const current = createWorkspace()
      current.settings.memorySaver = { level: 2, enabled: false }
      return combine(
        current,
        prepareSwitch(plan, {
          ticket: plan.preview.ticket,
          profiles: [plan.profiles[0].id],
          categories: preferences ? ['preferences'] : [],
          reopen: false,
        }),
      ).settings
    }
    return { apply, labels: plan.preview.settings.filter((s) => s.startsWith('Memory Saver')) }
  }
  for (const [level, title] of ['Moderate', 'Balanced', 'Maximum'].entries()) {
    const on = change({ state: 2, aggressiveness: level, time_before_discard_in_minutes: 15 })
    assert.deepEqual(on.labels, ['Memory Saver · ' + title])
    assert.deepEqual(on.apply(true).memorySaver, { level, enabled: true })
    assert.deepEqual(on.apply(false).memorySaver, { level: 2, enabled: false })
    const off = change({ state: 0, aggressiveness: level })
    assert.deepEqual(off.labels, ['Memory Saver · Off (' + title + ')'])
    assert.deepEqual(off.apply(true).memorySaver, { level, enabled: false })
  }
  const timed = change({ enabled: true, time_before_discard_in_minutes: 15 }).apply(true)
  assert.equal(timed.memorySaver, undefined)
  assert.equal(timed.sleepMinutes, 15)
  assert.deepEqual(change({ state: 2 }).apply(true).memorySaver, { level: 1, enabled: true })
  assert.deepEqual(change({ state: 1, aggressiveness: 0 }).apply(true).memorySaver, {
    level: 0,
    enabled: true,
  })
  assert.deepEqual(change({ state: 42, aggressiveness: 1 }).labels, [])
  assert.deepEqual(change({ state: '2', enabled: true }).labels, [])
  assert.deepEqual(change({ aggressiveness: 2 }).apply(true).memorySaver, { level: 2, enabled: false })
})

test('native appearance, performance, search triggers and separately reviewed app previews keep preferences scoped', (t) => {
  const f = fixture(t)
  const write = (path: string, edit: (v: Record<string, unknown>) => void) => {
    const file = join(f.root, path)
    const contents = JSON.parse(readFileSync(file, 'utf8'))
    edit(contents)
    writeFileSync(file, JSON.stringify(contents))
  }
  write('User Data/Local State', (v) => {
    v.settings = { toast: { alert_level: 1 } }
    v.performance_tuning = {
      intervention_notification: { enabled: true, last_shown: '9000', accept_history: [0, 1] },
      tab_freezing: { enabled: false },
      discard_ring_treatment: { enabled: true },
      battery_saver_mode: { state: 2 },
      high_efficiency_mode: { state: 2, time_before_discard_in_minutes: 120 },
    }
  })
  write('User Data/Profile 2/Preferences', (v) => {
    v.omnibox = { keyword_space_triggering_enabled: true }
  })
  writeFileSync(
    join(f.root, 'company.thebrowser.Browser.plist'),
    `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
 <key>appearance</key><string>NSAppearanceNameDarkAqua</string>
 <key>gmailPreviewEnabled</key><true/>
 <key>outlookEmailPreviewEnabled</key><false/>
 <key>calendarPreviewEnabled</key><true/>
 </dict></plist>`,
  )
  const src = f.read()
  assert.equal(src.preview.defaults.includes('previews'), false)
  assert.deepEqual(src.preview.previews, [
    'Google Mail · On',
    'Google Calendar · On',
    'Outlook Mail · Off',
  ])
  assert.ok(src.preview.settings.includes('Performance issue alerts · On'))
  assert.ok(src.preview.settings.includes('Pause busy background tabs · Off'))
  assert.ok(src.preview.settings.includes('Inactive tabs appearance · On'))
  assert.ok(src.preview.settings.includes('Memory Saver · 120 minutes'))
  assert.ok(src.preview.settings.includes('Copied to clipboard confirmations · Off'))
  const selected: SwitchChoice = {
    ticket: src.preview.ticket,
    profiles: src.profiles.map((v) => v.id),
    categories: src.preview.defaults,
    reopen: false,
  }
  const bundle = prepareSwitch(src, selected)
  const imported = combine(createWorkspace(), bundle)
  assert.equal(imported.settings.gmailPreview, false)
  assert.equal(imported.settings.googleCalendarPreview, false)
  assert.equal(imported.settings.saveWhenUnplugged, true)
  assert.equal(imported.settings.appearance, 'dark')
  assert.equal(imported.settings.sleepMinutes, 120)
  assert.equal(imported.settings.inactiveTabAppearance, true)
  assert.equal(imported.settings.performanceAlerts, true)
  assert.equal(imported.settings.freezeBackgroundTabs, false)
  assert.equal(imported.settings.clipboardConfirmations, false)
  assert.equal(imported.profiles[0].siteSearchSpace, undefined)
  assert.equal(imported.profiles[1].siteSearchSpace, true)
  const other = prepareSwitch(src, { ...selected, categories: ['previews'] })
  const opted = combine(createWorkspace(), other)
  assert.equal(opted.settings.gmailPreview, true)
  assert.equal(opted.settings.googleCalendarPreview, true)
  assert.equal(opted.settings.outlookMailPreview, false)
  assert.equal(other.report.counts.previews, 3)
  assert.equal(other.report.counts.preferences, undefined)
  assert.equal(opted.settings.sleepMinutes, 30)
  assert.equal(opted.settings.inactiveTabAppearance, false)
  assert.equal(opted.settings.performanceAlerts, false)
  assert.equal(opted.settings.freezeBackgroundTabs, true)
  assert.equal(opted.settings.clipboardConfirmations, true)
  assert.equal(opted.profiles[1].siteSearchSpace, undefined)
})

test('unassigned Markdown Spaces require a Profile decision and retain every different Favorites list in its Space', (t) => {
  const f = fixture(t)
  const path = join(f.temp, 'Arc Data Export.md')
  writeFileSync(path, arcMarkdown)
  const source = () =>
    readSource({
      root: f.root,
      standard: join(f.temp, 'live'),
      preferences: '',
      ticket: uid(),
      setup: true,
      backupSidebar: path,
    })
  const src = source()
  assert.equal(src.preview.sidebarSource, 'markdown')
  assert.deepEqual(
    src.preview.markdownSpaces!.map((s) => s.name),
    ['Atlas', 'Studio design', 'Trails'],
  )
  const [p, q] = src.profiles.map((p) => p.id)
  const choice: SwitchChoice = {
    ticket: src.preview.ticket,
    profiles: [p, q],
    categories: ['bookmarks'],
    reopen: false,
  }
  assert.throws(() => prepareSwitch(src, choice), /Profile for each exported/)
  assert.throws(
    () => prepareSwitch(src, { ...choice, spaceTargets: [p, q] }),
    /Profile for each exported/,
  )
  assert.throws(
    () => prepareSwitch(src, { ...choice, profiles: [p], spaceTargets: [p, q, p] }),
    /Profile for each exported/,
  )
  const result = prepareSwitch(src, { ...choice, spaceTargets: [p, q, p] })
  const d = result.data
  assert.deepEqual(
    d.spaces.map((s) => [s.name, s.profileId]),
    [
      ['Atlas', p],
      ['Studio design', q],
      ['Trails', p],
    ],
  )
  assert.equal(d.profiles[0].favorites.length, 0)
  assert.equal(d.profiles[1].favorites.length, 1)
  for (const i of [0, 2]) {
    const fav = d.items[d.spaces[i].pinned[0]]
    assert.ok(fav.kind === 'folder' && fav.name === 'Favorites')
    assert.equal(
      tabById(d, fav.children[0])?.pages[0].url,
      i ? 'https://three.example/' : 'https://one.example/',
    )
  }
  assert.equal(tabById(d, d.profiles[1].favorites[0])?.pages[0].url, 'https://two.example/')
  assert.equal(tabById(d, d.spaces[1].today[0])?.pages[0].url, 'https://two.example/today')
  assert.equal(d.spaces[1].id, src.preview.markdownSpaces![1].id)
  assert.deepEqual(
    result.report.profiles.map((p) => p.spaces),
    [2, 1],
  )
  const skipped = prepareSwitch(src, { ...choice, spaceTargets: [p, null, null] }).data
  assert.deepEqual(
    skipped.spaces.map((s) => s.name),
    ['Atlas', 'Studio'],
  )
  assert.equal(skipped.profiles[0].favorites.length, 1)
  assert.equal(skipped.profiles[1].favorites.length, 0)
  assert.doesNotMatch(JSON.stringify(skipped), /two\.example|three\.example/)
  writeFileSync(path, arcMarkdown.replace('three.example/', 'one.example/'))
  const same = source()
  const ids = same.profiles.map((p) => p.id)
  const merged = prepareSwitch(same, {
    ...choice,
    ticket: same.preview.ticket,
    profiles: ids,
    spaceTargets: [ids[0], null, ids[0]],
  }).data
  assert.deepEqual(
    merged.profiles.map((p) => p.favorites.length),
    [1, 0],
  )
  assert.equal(merged.spaces[0].pinned.length, 2)
  validateWorkspace(merged)
})
test('a local Profile with no remaining Space keeps its own Favorites while a deleted Profile stays out', (t) => {
  const { root, read } = fixture(t)
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(file, 'utf8'))
  const container = sidebar.sidebar.containers[1]
  container.spaces.splice(0, 2)
  container.spaceIDs.splice(1, 1)
  container.topAppsContainerIDs.push({ custom: { _0: { directoryBasename: 'Profile 99' } } }, 'old-apps')
  container.items['old-apps'] = { ...container.items['work-apps'], childrenIds: ['retired'] }
  container.items.retired = { data: { tab: { savedURL: 'https://old.example/' } } }
  writeFileSync(file, JSON.stringify(sidebar))
  const plan = read()
  assert.deepEqual(
    plan.preview.profiles.map((p) => [p.directory, p.favorites]),
    [
      ['Default', 1],
      ['Profile 2', 1],
    ],
  )
  const preview = plan.preview.profiles[1]
  assert.deepEqual(
    preview.spaces.map((s) => s.name),
    ['Studio'],
  )
  const { data } = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [preview.id],
    categories: [],
    reopen: false,
  })
  assert.equal(data.profiles.length, 1)
  assert.equal(data.spaces.length, 1)
  assert.equal(data.profiles[0].name, 'Studio')
  assert.equal(data.profiles[0].favorites.length, 1)
  assert.equal(tabById(data, data.profiles[0].favorites[0])?.pages[0].url, url + 'g')
  assert.equal(JSON.stringify(data).includes('old.example'), false)
})
test('website icons prefer the local 32 px bitmap, stay with their Profile, and follow data selection', (t) => {
  const { root, read } = fixture(t)
  const { historyIcon, saved } = addWebsiteIcons(root)
  const path = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(path, 'utf8'))
  sidebar.sidebar.containers[1].items.favorite.data.tab.savedURL += '#heading'
  writeFileSync(path, JSON.stringify(sidebar))
  const plan = read()
  const [first, second] = plan.profiles
  assert.equal(first.summary.counts.icons, 3)
  assert.equal(first.tables.icons.get(url + 'f#heading'), saved)
  assert.equal(first.tables.icons.get(garden), historyIcon)
  assert.equal(first.tables.icons.has('https://hidden.example/'), false)
  assert.equal(second.tables.icons.size, 0)
  assert.equal([...first.history!.rows(first.tables.icons)].filter((r) => !!r.favicon).length, 1)
  assert.equal([...first.history!.rows()].filter((r) => !!r.favicon).length, 0)
  function start(categories: SwitchChoice['categories']) {
    return prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [first.id],
      categories,
      reopen: false,
    })
  }
  assert.equal(start(['icons']).report.counts.icons, 1)
  assert.equal(start(['icons', 'history']).report.counts.icons, 2)
  assert.equal(start(['icons', 'bookmarks']).report.counts.icons, 2)
  assert.equal(start(['icons', 'history', 'bookmarks']).report.counts.icons, 3)
  const omitted = start(['history', 'bookmarks'])
  assert.equal(omitted.report.counts.icons, undefined)
  assert.equal(JSON.stringify(omitted.data).includes('data:image/'), false)
  const visible = start(['icons']).data
  assert.equal(tabById(visible, visible.profiles[0].favorites[0])?.pages[0].favicon, saved)
})
test('Switch fills a missing sidebar icon only from a single regular icon on that Profile and origin', (t) => {
  const { root, read, hash } = fixture(t)
  const { historyIcon, saved } = addWebsiteIcons(root)
  const path = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(path, 'utf8'))
  const items = sidebar.sidebar.containers[1].items
  const site = 'https://reader.example:8443'
  const favorite = site + '/unopened#saved'
  items.favorite.data.tab.savedURL = favorite
  items.studio.data.tab.savedURL = favorite
  items.left.data.tab.savedURL = site + '/left'
  items.right.data.tab.savedURL = 'https://reader.example/right'
  writeFileSync(path, JSON.stringify(sidebar))
  const edit = (sql: string) => {
    const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
    try {
      db.exec(sql)
    } finally {
      db.close()
    }
  }
  edit(`
    INSERT INTO icon_mapping VALUES('${site}/cached',2);
    INSERT INTO icon_mapping VALUES('${site}/left',2);
    INSERT INTO icon_mapping VALUES('http://reader.example:8443/',1);
    INSERT INTO icon_mapping VALUES('https://cdn.reader.example:8443/',1);
  `)
  assert.equal(read().profiles[0].tables.sidebarFallback.size, 0)
  edit(`
    ALTER TABLE icon_mapping ADD COLUMN page_url_type INTEGER DEFAULT 0;
    INSERT INTO icon_mapping VALUES('${site}/redirect',1,1);
    INSERT INTO icon_mapping VALUES('https://reader.example/redirect',1,1);
  `)
  const before = hash()
  const plan = read()
  const [first, second] = plan.profiles
  assert.deepEqual([...first.tables.sidebarFallback], [[favorite, saved]])
  assert.equal(first.tables.icons.has(favorite), false)
  assert.equal(first.tables.icons.has(site + '/cached'), false)
  assert.equal(second.tables.sidebarFallback.size, 0)
  const start = (categories: SwitchChoice['categories']) => {
    const bundle = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [first.id, second.id],
      categories,
      reopen: false,
    })
    return bundle.data.profiles.map((p) => tabById(bundle.data, p.favorites[0])?.pages[0])
  }
  const [home, studio] = start(['icons'])
  assert.equal(home?.favicon, saved)
  assert.equal(home?.home?.favicon, saved)
  assert.equal(studio?.favicon, undefined)
  assert.equal(start([])[0]?.favicon, undefined)
  assert.deepEqual(hash(), before)
  edit(`INSERT INTO icon_mapping VALUES('${site}/other',1,0)`)
  assert.equal(read().profiles[0].tables.sidebarFallback.has(favorite), false)
  edit(`INSERT INTO icon_mapping VALUES('${favorite}',1,0)`)
  assert.equal(read().profiles[0].tables.icons.get(favorite), historyIcon)
})

test('a corrupt 32 px favicon does not hide an intact smaller bitmap or become a site fallback', (t) => {
  const { root, read } = fixture(t)
  const { saved } = addWebsiteIcons(root)
  const bytes = Buffer.from(saved.split(',')[1], 'base64')
  bytes[bytes.length - 1] ^= 1
  const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
  try {
    db.prepare('UPDATE favicon_bitmaps SET image_data=? WHERE icon_id=2').run(bytes)
    db.exec('ALTER TABLE icon_mapping ADD COLUMN page_url_type INTEGER DEFAULT 0')
  } finally {
    db.close()
  }
  const [first] = read().profiles
  const best = first.tables.icons.get(url + 'f')!
  assert.equal(Buffer.from(best.split(',')[1], 'base64').readUInt32BE(16), 16)
  assert.equal(first.tables.icons.has(url + 'g'), false)
  assert.equal(first.tables.sidebarFallback.size, 0)
})

test('an older Space keeps Today tabs from its regular windows without borrowing private or stale tabs', (t) => {
  const { root, hash, read } = fixture(t)
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(file, 'utf8'))
  const container = sidebar.sidebar.containers[1]
  const space = container.spaces[5]
  const id = container.spaces[4]
  const items = container.items
  const windows = ['first', 'private', 'second', 'little', 'ambiguous', 'cross', 'standalone']
  space.newContainerIDs = windows.flatMap((name) => {
    const desktop = { machineID: 'local', windowID: { rawValue: name } }
    items[name] = {
      data: {
        itemContainer: { containerType: { spaceItems: { _0: name === 'cross' ? otherId : id } } },
      },
      childrenIds: [name + '-page'],
    }
    items[name + '-page'] = { data: { tab: { savedURL: url + name } } }
    return [{ unpinned: { _0: { desktop } } }, name]
  })
  const windowRows = windows.map((name) => ({
    id: { rawValue: name },
    focusedSpaceID: id,
    focusedItemID: name + '-page',
    isPrivate: name === 'private',
    style:
      name === 'little'
        ? { little: {} }
        : name === 'standalone'
          ? { standard: { sidebarContext: { standalone: {} } } }
          : { standard: {} },
  }))
  const windowFile = join(root, 'StorableWindows.json')
  writeFileSync(
    windowFile,
    JSON.stringify({
      focusedWindowID: 'second',
      windows: [...windowRows, { id: 'ambiguous', isIncognito: true, focusedSpaceID: id }],
    }),
  )
  const today = () => {
    writeFileSync(file, JSON.stringify(sidebar))
    const before = hash()
    const plan = read()
    const { data } = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: ['layout'],
      reopen: true,
    })
    assert.deepEqual(hash(), before)
    return data.spaces[0].today.map((key) => tabById(data, key)?.pages[0].url)
  }
  assert.deepEqual(today(), [url + 'first', url + 'second'])
  // A modern snapshot can still contain stale per-window sections.
  space.newContainerIDs.push({ unpinned: { _0: { shared: {} } } }, 'today')
  assert.deepEqual(today(), [url + 'child', url + 'parent'])
})

test('Switch previews only static artwork inside the verified extension package', () => {
  const logo = 'img/logo.png'
  const value = 'data:image/png;base64,' + pixel.toString('base64')
  const corrupt = Buffer.concat([pixel, pixel])
  const icons = { 128: 'broken.png', 48: logo }
  assert.equal(packageIcon({ icons }, { 'broken.png': corrupt, [logo]: pixel }), value)
  for (const path of ['https://x.example/a.png', '../a.png', '/a.png', 'a.svg', 'data:a.png'])
    assert.equal(packageIcon({ icons: { 128: path } }, { [path]: pixel }), undefined)
  assert.equal(packageIcon({ icons }, { [logo]: Buffer.from('<svg></svg>') }), undefined)
  assert.equal(packageIcon({ icons }, { [logo]: corrupt }), undefined)
})

test('embedded Arc icons and mute tags stay with their own pane, archived tab and Little Arc page', (t) => {
  const { root, read, hash } = fixture(t)
  const raw = pixel.toString('base64')
  const icon = 'data:image/png;base64,' + raw
  addWindowSidebars(root, [littleSnapshot('one', url + 'one')])
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(file, 'utf8'))
  const [, panel, , regular] = sidebar.sidebar.containers
  const items = regular.items
  const little = panel.items.at(-1).data.tab._0
  little.savedFaviconPNGData = raw
  Object.assign(items.favorite.data.tab, { savedMuteStatus: 'mute', savedFaviconPNGData: raw })
  Object.assign(items.left.data.tab, { savedMuteStatus: { mute: {} }, savedFaviconPNGData: { _0: raw } })
  items.right.data.tab.savedMuteStatus = { allowAudio: {} }
  items.right.data.tab.savedFaviconPNGData = 'https://other.example/icon.png'
  items.parent.data.tab.savedFaviconPNGData = Buffer.from('<svg></svg>').toString('base64')
  items.task.data.tab.savedFaviconPNGData = raw + '++++'
  const broken = Buffer.from(pixel)
  broken[42] ^= 1
  items.studio.data.tab.savedFaviconPNGData = broken.toString('base64')
  items.book.data.tab.savedFaviconPNGData = Buffer.concat([pixel, pixel]).toString('base64')
  const large = Buffer.from(pixel)
  large.writeUInt32BE(20000, 16)
  items.project.data.tab.savedFaviconPNGData = large.toString('base64')
  writeFileSync(file, JSON.stringify(sidebar))
  const archive = join(root, 'StorableArchiveItems.json')
  const rows = JSON.parse(readFileSync(archive, 'utf8'))
  rows.items[0].sidebarItem.data.tab = {
    pageInfoWhenSaved: { url: url + 'old', title: 'Saved' },
    savedMuteStatus: { mute: {} },
    savedFaviconPNGData: raw,
  }
  writeFileSync(archive, JSON.stringify(rows))
  const before = hash()
  const plan = read()
  assert.equal(plan.profiles[0].summary.counts.icons, 4)
  assert.equal(plan.profiles[0].summary.archiveIcons, 1)
  assert.equal(plan.profiles[1].summary.counts.icons, 0)
  assert.doesNotMatch(JSON.stringify(plan.preview), /iVBOR|other\.example/)
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: ['littlePages', 'archive', 'icons'],
    reopen: false,
  }
  const { data, report } = prepareSwitch(plan, choice)
  assert.equal(report.counts.icons, 4)
  const favorite = tabById(data, data.profiles[0].favorites[0])!.pages[0]
  assert.equal(favorite.home?.favicon, icon)
  assert.equal(favorite.favicon, icon)
  assert.equal(favorite.muted, true)
  const split = Object.values(data.items).find((t) => t.kind === 'tab' && t.pages.length === 2)
  assert.ok(split?.kind === 'tab')
  assert.deepEqual(
    split.pages.map((p) => [p.muted, p.favicon]),
    [
      [true, icon],
      [undefined, undefined],
    ],
  )
  for (const suffix of ['old', 'one']) {
    const page = data.archive.find((a) => a.tab.pages[0].url === url + suffix)?.tab.pages[0]
    assert.equal(page?.muted, true)
    assert.equal(page?.favicon, icon)
  }
  const off = prepareSwitch(plan, { ...choice, categories: ['littlePages', 'archive'] })
  assert.equal(off.report.counts.icons, undefined)
  assert.equal(JSON.stringify(off.data).includes('data:image/'), false)
  assert.deepEqual(hash(), before)
})

test('Arc item icon files stay with their own pin, split pane and archive group, including manually placed Little Arc tabs', (t) => {
  const { root, read, hash } = fixture(t)
  const { saved, historyIcon } = addWebsiteIcons(root)
  const archive = join(root, 'StorableArchiveItems.json')
  const rows = JSON.parse(readFileSync(archive, 'utf8'))
  rows.items[0].sidebarItem.id = 'archive-a'
  rows.items[2].id = 'archive-b'
  writeFileSync(archive, JSON.stringify(rows))
  const tabFolder = join(root, 'SidebarItemsFaviconCache'),
    closedFolder = join(root, 'ArchiveItemsFaviconCache')
  mkdirSync(tabFolder)
  mkdirSync(closedFolder)
  const cache = (id: string) => createHash('md5').update(id).digest('hex')
  const bytes = (data: string) => Buffer.from(data.split(',')[1], 'base64')
  writeFileSync(join(tabFolder, cache('favorite')), bytes(historyIcon))
  writeFileSync(join(tabFolder, cache('right') + '.png'), bytes(saved))
  symlinkSync(join(tabFolder, cache('favorite')), join(tabFolder, cache('left')))
  writeFileSync(join(closedFolder, cache('archive-a')), bytes(saved))
  writeFileSync(join(closedFolder, cache('archive-b')), bytes(historyIcon))
  const before = hash()
  const plan = read()
  const [a, b] = plan.profiles
  assert.equal(a.summary.counts.icons, 5)
  assert.equal(a.summary.archiveIcons, 1)
  assert.equal(plan.preview.archiveGroups[0].icons, 1)
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [a.id, b.id],
    categories: ['icons', 'archive'],
    reopen: false,
    archiveTargets: [b.summary.spaces[0].id],
  }
  const result = prepareSwitch(plan, choice)
  const w = result.data
  assert.equal(result.report.counts.icons, 4)
  assert.equal(tabById(w, w.profiles[0].favorites[0])?.pages[0].favicon, historyIcon)
  const split = Object.values(w.items).find((t) => t.kind === 'tab' && t.pages.length === 2)
  assert.ok(split?.kind === 'tab')
  assert.deepEqual(
    split.pages.map((p) => p.favicon),
    [undefined, saved],
  )
  assert.equal(w.archive.find((a) => a.tab.pages[0].url === url + 'old')?.tab.pages[0].favicon, saved)
  const little = w.archive.find((a) => a.reason === 'little')!
  assert.equal(little.profileId, b.id)
  assert.equal(little.tab.pages[0].favicon, historyIcon)
  assert.equal(prepareSwitch(plan, { ...choice, categories: ['icons'] }).report.counts.icons, 2)
  const none = prepareSwitch(plan, { ...choice, categories: ['archive'] })
  assert.equal(none.report.counts.icons, undefined)
  assert.equal(JSON.stringify(none.data).includes('data:image/'), false)
  assert.deepEqual(hash(), before)
})

test('dated, external and fallback sidebars keep their own icons when Arc reuses a current item ID', (t) => {
  const { root, temp, read, hash } = fixture(t)
  const { saved, historyIcon } = addWebsiteIcons(root)
  const name = 'StorableSidebar.2026-03-11-09-10-12-858.json'
  const live = join(root, 'StorableSidebar.json')
  const outside = join(temp, 'My Sidebar.json')
  const cached = join(root, 'SidebarItemsFaviconCache')
  mkdirSync(cached)
  for (const id of ['favorite', 'left', 'right']) {
    const filename = createHash('md5').update(id).digest('hex')
    writeFileSync(join(cached, filename), Buffer.from(historyIcon.split(',')[1], 'base64'))
  }
  const old = JSON.parse(readFileSync(live, 'utf8'))
  const items = old.sidebar.containers[1].items
  items.favorite.data.tab.savedURL = 'https://older.example/favorite'
  items.left.data.tab.savedFaviconPNGData = saved.split(',')[1]
  items.right.data.tab.savedURL = url + 'f'
  for (const path of [join(root, name), outside]) writeFileSync(path, JSON.stringify(old))

  const restored = (plan: ReturnType<typeof read>, icons = true) => {
    const { data } = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((profile) => profile.id),
      categories: icons ? ['icons'] : [],
      reopen: false,
    })
    const favorite = tabById(data, data.profiles[0].favorites[0])!.pages[0]
    const split = Object.values(data.items).find((tab) => tab.kind === 'tab' && tab.pages.length === 2)
    assert.ok(split?.kind === 'tab')
    return [favorite, ...split.pages].map((page) => page.favicon)
  }
  const before = hash()
  assert.deepEqual(restored(read()), [historyIcon, historyIcon, historyIcon])
  const source = { root, standard: '', preferences: '', ticket: uid(), setup: true }
  for (const plan of [
    readSource({ ...source, preferredSidebar: name }),
    readSource({ ...source, backupSidebar: outside }),
  ]) {
    // No match, embedded PNG, exact URL in the original Profile, respectively.
    assert.deepEqual(restored(plan), [undefined, saved, saved])
    assert.deepEqual(restored(plan, false), [undefined, undefined, undefined])
  }
  assert.deepEqual(hash(), before)
  writeFileSync(live, '{')
  assert.deepEqual(restored(read()), [undefined, saved, saved])
})

test('the current sidebar takes precedence, a dated alternative is explicit and other JSON is ignored', (t) => {
  const f = fixture(t)
  const older = 'StorableSidebar.2026-03-11-09-10-12-858.json'
  const later = 'StorableSidebar-2026-12-17-23-51-07-095.json'
  const original = readFileSync(join(f.root, 'StorableSidebar.json'), 'utf8')
  for (const name of [
    later,
    older,
    'StorableSidebar.2026-02-31-12-15-52-161.json',
    'StorableSidebar.2026-12-01-00-00-00-123.json.bak',
    'Elsewhere.json',
  ])
    writeFileSync(
      join(f.root, name),
      original.replace('Fieldwork', name === later ? 'December' : 'Spring'),
    )
  symlinkSync(join(f.root, later), join(f.root, 'StorableSidebar.2026-12-22-12-00-00-000.json'))
  const snapshot = f.hash()
  const current = f.read().preview
  assert.deepEqual(
    current.sidebarVersions?.map((v) => v.name),
    ['StorableSidebar.json', later, older],
  )
  assert.equal(current.sidebarFile, 'StorableSidebar.json')
  assert.equal(current.sidebarSource, undefined)
  const from = (preferredSidebar: string) =>
    readSource({
      root: f.root,
      standard: '',
      preferences: '',
      ticket: uid(),
      setup: true,
      preferredSidebar,
    })
  const plan = from(older)
  assert.equal(plan.preview.sidebarSource, 'dated')
  assert.equal(plan.preview.sidebarFile, older)
  assert.equal(plan.preview.sidebarVersions?.[2].date, '2026-03-11 09:10:12.858')
  assert.ok(plan.preview.profiles.flatMap((p) => p.spaces).some((s) => s.name === 'Spring'))
  assert.throws(() => from('Elsewhere.json'), /no longer available/)
  assert.throws(() => from('../StorableSidebar.json'), /no longer available/)
  assert.throws(() => from('StorableSidebar.2026-12-22-12-00-00-000.json'), /no longer available/)
  assert.throws(() => prepareSwitch(plan, f.choice), /Review the selected Profiles/)
  assert.deepEqual(f.hash(), snapshot)
})
test('on damaged Arc data, prefer the latest usable sidebar to Markdown and cap automatic reads', (t) => {
  const f = fixture(t)
  const path = join(f.root, 'StorableSidebar.json')
  const original = readFileSync(path, 'utf8')
  const name = (n: number) =>
    'StorableSidebar.2026-12-' + String(n).padStart(2, '0') + '-11-40-59-100.json'
  writeFileSync(join(f.root, 'Arc Data Export.md'), arcMarkdown)
  writeFileSync(path, '{"sidebar":')
  writeFileSync(join(f.root, name(22)), '{')
  writeFileSync(join(f.root, name(21)), original.replace('Fieldwork', 'Before Christmas'))
  writeFileSync(join(f.root, name(20)), original.replace('Fieldwork', 'Earlier'))
  const plan = f.read()
  assert.equal(plan.preview.sidebarSource, 'dated')
  assert.equal(plan.preview.sidebarFile, name(21))
  const recovered = plan.preview.profiles.flatMap((p) => p.spaces)
  assert.ok(recovered.some((s) => s.name === 'Before Christmas'))
  assert.ok(!recovered.some((s) => s.name === 'Earlier'))
  assert.ok(plan.preview.problems.some((p) => p.includes('2026-12-22')))
  assert.ok(plan.preview.profiles[0].counts.history)
  assert.equal(plan.preview.sidebarVersions?.at(-1)?.kind, 'markdown')
  const from = (preferredSidebar: string) =>
    readSource({
      root: f.root,
      standard: '',
      preferences: '',
      ticket: uid(),
      setup: true,
      preferredSidebar,
    })
  assert.equal(from('Arc Data Export.md').preview.sidebarSource, 'markdown')
  assert.throws(() => from(name(22)), /previous preview/)
  for (let n = 21; n >= 18; n--) writeFileSync(join(f.root, name(n)), '{}')
  writeFileSync(join(f.root, name(17)), original)
  for (let n = 1; n < 17; n++) writeFileSync(join(f.root, name(n)), '{}')
  for (let n = 1; n <= 6; n++) writeFileSync(join(f.root, name(n).replace('2026', '2025')), '{}')
  const final = f.read().preview
  assert.equal(final.sidebarSource, 'markdown')
  assert.equal(final.sidebarVersions?.filter((v) => v.kind === 'dated').length, 24)
  assert.equal(from(name(17)).preview.sidebarSource, 'dated')
})

test('short and disabled Arc archive intervals preserve their units on the switch preview', () => {
  const read = (little: string) =>
    decodePreferences(
      Buffer.from(
        localXml
          .toString()
          .replace('sevenDays', little)
          .replace('twelveHours', 'never')
          .replace('twentyFourHours', 'sixHours'),
      ),
    )
  const data = read('oneHour')
  assert.equal(data.settings.littleArchiveHours, 1)
  assert.deepEqual(
    [...data.hours],
    [
      ['Default', 0],
      ['Profile 2', 6],
    ],
  )
  assert.equal(read('thirtyMinutes').settings.littleArchiveHours, 0.5)
  assert.equal(read('debugTwentySeconds').settings.littleArchiveHours, undefined)
})

test('a custom download folder is suggested only in the matching Profile and only for selected preferences', (t) => {
  const { root, read, hash } = fixture(t)
  const file = join(root, 'User Data/Profile 2/Preferences')
  const prefs = JSON.parse(readFileSync(file, 'utf8'))
  prefs.download.default_directory = '/Users/Private Source Name/Archive PDFs'
  writeFileSync(file, JSON.stringify(prefs))
  const before = hash()
  const plan = read()
  const [home, studio] = plan.preview.profiles
  assert.equal(studio.downloadFolder, 'Archive PDFs')
  assert.equal(home.downloadFolder, undefined)
  assert.ok(!JSON.stringify(plan.preview).includes('Private Source Name'))
  const basic: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['profile'],
    reopen: false,
  }
  const choice = prepareSwitch(plan, basic)
  assert.equal(choice.report.profiles[1].downloadFolder, 'Archive PDFs')
  assert.equal(choice.data.profiles[1].askDownload, true)
  assert.ok(!JSON.stringify(choice).includes('Private Source Name'))
  assert.ok(!JSON.stringify(choice.data).includes('Archive PDFs'))
  assert.equal(
    prepareSwitch(plan, { ...basic, categories: ['downloads'] }).report.profiles[1].downloadFolder,
    undefined,
  )
  assert.deepEqual(hash(), before)
})

test('Switch restores fixed HTTPS shortcuts only in their own Profile and keeps them out of default search', (t) => {
  const { root, read, hash } = fixture(t)
  const folder = join(root, 'User Data/Profile 2')
  const template = 'https://garden.example/gallery/rome?view=grid'
  const db = new DatabaseSync(join(folder, 'Web Data'))
  try {
    db.exec('ALTER TABLE keywords ADD COLUMN is_active INTEGER DEFAULT 1')
    const add = db.prepare('INSERT INTO keywords VALUES(?,?,?,0,?)')
    add.run('Garden', 'flowers', template, 1)
    add.run('Fountains', 'fountain', 'https://garden.example/fountains', 2)
    add.run('Local', 'local', 'file:///local', 1)
    add.run('Insecure', 'plain', 'http://garden.example/home', 1)
    add.run('Shadow', 'garden.example', 'https://other.example/', 1)
    add.run('Macro', 'unknown', 'https://garden.example/{unknown}', 1)
  } finally {
    db.close()
  }
  const file = join(folder, 'Preferences')
  const prefs = JSON.parse(readFileSync(file, 'utf8'))
  prefs.default_search_provider_data.template_url_data = {
    short_name: 'Garden',
    keyword: 'flowers',
    url: template,
  }
  writeFileSync(file, JSON.stringify(prefs))
  const before = hash()
  const plan = read()
  const [home, studio] = plan.preview.profiles
  assert.equal(studio.searchOrigin, undefined)
  assert.ok(!JSON.stringify(plan.preview).includes('/gallery/rome'))
  const basic: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['profile'],
    reopen: false,
  }
  const switched = prepareSwitch(plan, basic)
  const [one, two] = switched.data.profiles
  assert.ok(!one.searches.some((s) => s.keyword === 'flowers'))
  assert.equal(two.defaultSearchId, undefined)
  assert.equal(two.searches.find((s) => s.keyword === 'flowers')?.template, template)
  assert.equal(two.searches.find((s) => s.keyword === 'fountain')?.inactive, true)
  assert.ok(
    !two.searches.some((s) => ['local', 'plain', 'garden.example', 'unknown'].includes(s.keyword)),
  )
  assert.ok(!navigateTo('search words', two)?.includes('garden.example'))
  const skipped = prepareSwitch(plan, { ...basic, categories: [] })
  assert.ok(!skipped.data.profiles[1].searches.some((s) => s.keyword === 'flowers'))
  assert.deepEqual(hash(), before)
})

test('Switch previews Site Search origins and binds each pause to an eligible row from this scan', (t) => {
  const { root, read, hash } = fixture(t)
  const folder = join(root, 'User Data/Profile 2')
  const template = 'https://garden.example:8443/private-path?view=grid&token=secret'
  const db = new DatabaseSync(join(folder, 'Web Data'))
  try {
    db.exec('ALTER TABLE keywords ADD COLUMN is_active INTEGER DEFAULT 1')
    const add = db.prepare('INSERT INTO keywords VALUES(?,?,?,0,?)')
    add.run('Private title', 'flowers', template, 1)
    add.run('Archive', '@altwork', 'https://work.example/search?q={searchTerms}', 1)
    add.run('Dormant', 'dormant', 'https://example.test/search?q={searchTerms}', 2)
    add.run('Pasted URL', 'test/path?hidden=1', 'https://example.test/?q={searchTerms}', 1)
  } finally {
    db.close()
  }
  const file = join(folder, 'Preferences')
  const prefs = JSON.parse(readFileSync(file, 'utf8'))
  prefs.default_search_provider_data.template_url_data = {
    short_name: 'Studio archive',
    keyword: 'work',
    url: 'https://work.example/search?q={searchTerms}',
  }
  writeFileSync(file, JSON.stringify(prefs))
  const before = hash()
  const plan = read()
  const [home, studio] = plan.preview.profiles
  const rows = studio.searchShortcuts!
  assert.equal(rows.length, 5)
  const [work, flowers, alias, dormant, pasted] = rows
  assert.deepEqual(work, {
    id: work.id,
    keyword: 'work',
    origin: 'https://work.example',
    defaultCandidate: true,
  })
  assert.deepEqual(flowers, {
    id: flowers.id,
    keyword: 'flowers',
    origin: 'https://garden.example:8443',
    fixed: true,
  })
  assert.equal(alias.defaultCandidate, undefined)
  assert.equal(dormant.inactive, true)
  assert.equal(pasted.keyword, undefined)
  const privateText = /private-path|view=grid|token=secret|Private title|hidden=1|search\?q=/
  assert.doesNotMatch(JSON.stringify(rows), privateText)
  const selection: SwitchChoice = {
    profiles: [studio.id],
    ticket: plan.preview.ticket,
    categories: ['profile'],
    reopen: false,
    pausedSearches: [flowers.id, alias.id],
    defaultSearchProfiles: [studio.id],
  }
  const copy = prepareSwitch(plan, selection)
  const [p] = copy.data.profiles
  assert.equal(copy.report.profiles[0].pausedSearchCount, 2)
  assert.doesNotMatch(JSON.stringify(copy.report.profiles), privateText)
  assert.equal(p.searches.find((s) => s.id === flowers.id)?.template, template)
  assert.deepEqual(
    p.searches.filter((s) => s.inactive).map((s) => s.keyword),
    ['flowers', '@altwork', 'dormant'],
  )
  assert.equal(p.defaultSearchId, work.id)
  const retry = prepareSwitch(plan, { ...selection, pausedSearches: [] })
  assert.equal(retry.report.profiles[0].pausedSearchCount, undefined)
  assert.equal(retry.data.profiles[0].searches.find((s) => s.id === flowers.id)?.inactive, undefined)
  const stale = read().preview.profiles[1].searchShortcuts![0].id
  for (const invalid of [
    { categories: ['history' as const], defaultSearchProfiles: [] },
    { profiles: [home.id], defaultSearchProfiles: [] },
    { pausedSearches: [flowers.id, flowers.id] },
    { pausedSearches: [work.id] },
    { pausedSearches: [dormant.id] },
    { pausedSearches: [stale] },
    { pausedSearches: ['https://example.test'] },
  ])
    assert.throws(() => prepareSwitch(plan, { ...selection, ...invalid }), /Site Search shortcuts/)
  const declined = prepareSwitch(plan, {
    ...selection,
    pausedSearches: [work.id],
    defaultSearchProfiles: [],
  })
  assert.equal(declined.data.profiles[0].searches.find((s) => s.id === work.id)?.inactive, true)
  assert.deepEqual(hash(), before)
})

test('a custom search recipient requires an explicit choice bound to one inspected Profile', (t) => {
  const { root, read, hash } = fixture(t)
  const file = join(root, 'User Data/Profile 2/Preferences')
  const prefs = JSON.parse(readFileSync(file, 'utf8'))
  prefs.default_search_provider_data.template_url_data = {
    short_name: 'Studio library',
    keyword: 'work',
    url: 'https://library.example:8443/find?q={searchTerms}&layout=list',
  }
  writeFileSync(file, JSON.stringify(prefs))
  const before = hash()
  const plan = read()
  const [home, studio] = plan.preview.profiles
  assert.equal(studio.searchOrigin, 'https://library.example:8443')
  assert.equal(home.searchOrigin, undefined)
  assert.ok(!JSON.stringify(plan.preview).includes('layout=list'))
  const basic: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['profile'],
    reopen: false,
  }
  const choice = { ...basic, defaultSearchProfiles: [studio.id] }
  const original = prepareSwitch(plan, basic)
  const declined = original.data.profiles[1]
  assert.equal(declined.defaultSearchId, undefined)
  assert.equal(declined.searches.find((s) => s.keyword === 'work-2')?.inactive, true)
  const accepted = prepareSwitch(plan, choice)
  const [one, two] = accepted.data.profiles
  assert.equal(accepted.report.profiles[1].searchOrigin, studio.searchOrigin)
  assert.equal(one.defaultSearchId, undefined)
  assert.equal(navigateTo('a garden', two), 'https://library.example:8443/find?q=a%20garden&layout=list')
  assert.equal(two.searches.find((s) => s.id === two.defaultSearchId)?.inactive, undefined)
  assert.equal(two.searches.find((s) => s.keyword === 'work')?.name, 'Studio archive')
  for (const invalid of [
    { categories: [] },
    { profiles: [home.id] },
    { defaultSearchProfiles: [home.id] },
    { defaultSearchProfiles: [studio.id, studio.id] },
  ])
    assert.throws(() => prepareSwitch(plan, { ...choice, ...invalid }), /search engines/)
  assert.deepEqual(hash(), before)
})

test('custom Arc defaults reuse the source site shortcut and skip incompatible providers', (t) => {
  const { root, read } = fixture(t)
  const file = join(root, 'User Data/Profile 2/Preferences')
  const inspect = (data: { url: string; search_url_post_params?: string }) => {
    writeFileSync(file, JSON.stringify({ default_search_provider_data: { template_url_data: data } }))
    return read()
  }
  const plan = inspect({ url: 'https://work.example/search?q={searchTerms}' })
  const studio = plan.preview.profiles[1]
  assert.equal(studio.searchOrigin, 'https://work.example')
  const { data } = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [studio.id],
    categories: ['profile'],
    reopen: false,
    defaultSearchProfiles: [studio.id],
  })
  const p = data.profiles[0]
  assert.equal(p.searches.filter((s) => s.template.includes('work.example')).length, 1)
  assert.equal(p.searches.find((s) => s.id === p.defaultSearchId)?.keyword, 'work')
  for (const bad of [
    { url: 'http://work.example/?q={searchTerms}' },
    { url: 'https://{searchTerms}.example/' },
    { url: 'https://work.example/?q={searchTerms}&lang={unsupported}' },
    { url: 'https://work.example/?q={searchTerms}', search_url_post_params: 'query={searchTerms}' },
  ])
    assert.equal(inspect(bad).preview.profiles[1].searchOrigin, undefined)
})

test('Back and Forward lists require chosen History and matching window, Profile, document and visits', (t) => {
  const { root, read, hash, store, lib, home } = fixture(t)
  addTabVisits(root)
  const before = hash()
  const plan = read()
  const profile = plan.profiles.find((p) => p.directory === 'Default')!
  const options: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [profile.id],
    categories: ['navigation', 'history'],
    reopen: false,
  }
  assert.equal(profile.summary.counts.navigation, 2)
  assert.deepEqual(hash(), before)
  assert.equal(plan.profiles.find((p) => p.directory === 'Profile 2')!.summary.counts.navigation, 0)
  for (const categories of [['navigation'], ['history'], []] as SwitchChoice['categories'][]) {
    const copy = prepareSwitch(plan, { ...options, categories })
    assert.equal(copy.navigation.length, 0)
    assert.equal(copy.report.counts.navigation, undefined)
  }
  const bundle = prepareSwitch(plan, options)
  assert.equal(bundle.report.counts.navigation, 2)
  assert.equal(bundle.navigation.length, 2)
  const [first, second] = bundle.navigation.sort((a, b) => a.url.localeCompare(b.url))
  const split = Object.values(bundle.data.items).find(
    (item) => item.kind === 'tab' && item.pages.length === 2,
  )
  assert.ok(split?.kind === 'tab')
  assert.equal(first.page, split.pages[0].id)
  assert.equal(first.url, url + 'a')
  assert.equal(second.url, url + 'parent')
  assert.deepEqual(
    second.stack.entries.map((e) => e.url),
    ['before', 'parent', 'after'].map((p) => url + p),
  )
  assert.equal(second.stack.index, 1)
  assert.equal(JSON.stringify(bundle.navigation).includes('private'), false)
  const tx = new SwitchTransaction(home, store, lib, bundle)
  tx.stage(profile.id, [...profile.history!.rows()])
  tx.finish()
  const saved = () => lib.navigation(profile.id, second.page, second.url)
  assert.deepEqual(saved(), second.stack)
  assert.deepEqual(lib.navigation(profile.id, first.page, first.url), first.stack)
  assert.equal(lib.navigation(profile.id, first.page, second.url), undefined)
  lib.removeHistory(profile.id, url + 'before')
  assert.equal(saved(), undefined)
  assert.deepEqual(lib.navigation(profile.id, first.page, first.url), first.stack)
  assert.deepEqual(hash(), before)
})

test('an optional visit inside a Favorite keeps its exact saved address and both history directions', (t) => {
  const { root, read, hash, store, lib, home } = fixture(t)
  addPinVisits(root)
  const before = hash()
  const plan = read()
  const profile = plan.profiles.find((p) => p.directory === 'Default')!
  const options: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [profile.id],
    categories: ['navigation', 'history', 'icons'],
    reopen: false,
  }
  assert.equal(profile.summary.pinVisits, 1)
  assert.equal(profile.summary.counts.navigation, 1)
  assert.ok(!JSON.stringify(plan.preview).includes('journal.example'))
  const match = profile.pinVisits.get('favorite')!
  assert.ok(match)
  const favorite = (copy: ReturnType<typeof prepareSwitch>) => {
    const id = copy.data.profiles.find((p) => p.id === profile.id)!.favorites[0]
    const tab = copy.data.items[id]
    assert.ok(tab?.kind === 'tab')
    assert.equal(tab.name, 'My Journal')
    assert.equal(tab.sleeping, true)
    assert.equal(tab.pages[0].home?.url, url + 'f')
    assert.equal(tab.pages[0].home?.title, 'Journal f')
    return tab.pages[0]
  }
  const ordinary = prepareSwitch(plan, options)
  assert.equal(favorite(ordinary).url, url + 'f')
  assert.equal(ordinary.report.counts.navigation, 1)
  const resumePins = { [profile.id]: [match.id] }
  for (const bad of [
    { categories: ['navigation'] },
    { categories: ['history'] },
    { resumePins: { [profile.id]: [match.id, match.id] } },
    { resumePins: { [profile.id]: ['favorite'] } },
    { profiles: [plan.profiles.find((p) => p.directory === 'Profile 2')!.id] },
  ] as Partial<SwitchChoice>[]) {
    assert.throws(() => prepareSwitch(plan, { ...options, resumePins, ...bad }), /pins/i)
  }
  const copy = prepareSwitch(plan, { ...options, resumePins })
  const page = favorite(copy)
  assert.equal(page.url, url + 'reading')
  assert.equal(page.title, match.stack.entries[1].title)
  assert.equal(copy.report.counts.navigation, 2)
  assert.equal(copy.navigation.length, 2)
  assert.equal(JSON.stringify(copy.report).includes('journal.example'), false)
  const transaction = new SwitchTransaction(home, store, lib, copy)
  transaction.stage(profile.id, [...profile.history!.rows()])
  transaction.finish()
  const saved = lib.navigation(profile.id, page.id, page.url)!
  assert.deepEqual(
    saved.entries.map((entry) => entry.url),
    ['f', 'reading', 'later'].map((p) => url + p),
  )
  assert.equal(saved.index, 1)
  assert.deepEqual(hash(), before)
})

test('resuming a named split pane leaves the saved icon, its neighbour and the other matching Favorite alone', (t) => {
  const { root, read } = fixture(t)
  const { saved, historyIcon } = addWebsiteIcons(root)
  const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
  try {
    db.prepare('INSERT INTO icon_mapping VALUES(?,1)').run(url + 'reading')
  } finally {
    db.close()
  }
  addPinVisits(root, url + 'f', url + 'reading', url + 'later', 'left')
  const plan = read()
  const profile = plan.profiles.find((p) => p.directory === 'Default')!
  const match = profile.pinVisits.get('left')!
  assert.ok(match)
  assert.equal(match.location, 'Fieldwork › Collection › Ideas · Pane 1 of 2')
  const options: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [profile.id],
    categories: ['navigation', 'history', 'icons'],
    reopen: false,
    resumePins: { [profile.id]: [match.id] },
  }
  for (const icons of [true, false]) {
    const copy = prepareSwitch(
      plan,
      icons ? options : { ...options, categories: ['navigation', 'history'] },
    )
    const split = Object.values(copy.data.items).find((t) => t.kind === 'tab' && t.pages.length === 2)
    assert.ok(split?.kind === 'tab')
    assert.equal(split.name, 'Side by side')
    assert.equal(split.activePage, split.pages[1].id)
    const [left, right] = split.pages
    assert.equal(left.home?.url, url + 'f')
    assert.equal(left.home?.favicon, icons ? saved : undefined)
    assert.equal(left.url, url + 'reading')
    assert.equal(left.favicon, icons ? historyIcon : undefined)
    assert.equal(right.url, url + 'b')
    assert.equal(right.home?.url, url + 'b')
    assert.equal(copy.navigation.length, 1)
    assert.equal(copy.navigation[0].page, left.id)
    const favorite = copy.data.items[copy.data.profiles.find((p) => p.id === profile.id)!.favorites[0]]
    assert.ok(favorite.kind === 'tab')
    assert.equal(favorite.pages[0].url, url + 'f')
    assert.equal(favorite.pages[0].favicon, icons ? saved : undefined)
  }
})

test('a resumed pin can use the icon for its article without mixing sections, queries or Profiles', (t) => {
  const { root, read, hash } = fixture(t)
  const { saved, historyIcon } = addWebsiteIcons(root)
  const article = url + 'reading?chapter=1'
  const section = article + '#where-I-stopped'
  addPinVisits(root, url + 'f', section, url + 'later')
  function map(page: string, id: number) {
    const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
    try {
      db.prepare('INSERT INTO icon_mapping VALUES(?,?)').run(page, id)
    } finally {
      db.close()
    }
  }
  map(url + 'reading', 2)
  map(article + '#other', 2)
  function inspect(expected: string | undefined) {
    const before = hash()
    const plan = read()
    const [profile, other] = plan.profiles
    const match = profile.pinVisits.get('favorite')!
    assert.equal(match.stack.entries[match.stack.index].url, section)
    assert.equal(profile.tables.icons.get(section), expected)
    assert.equal(other.tables.icons.has(section), false)
    const visits = [...profile.history!.rows(profile.tables.icons)]
    assert.equal(visits.find((visit) => visit.url === section)?.favicon, expected)
    for (const icons of [true, false]) {
      const copy = prepareSwitch(plan, {
        ticket: plan.preview.ticket,
        profiles: [profile.id],
        categories: icons ? ['navigation', 'history', 'icons'] : ['navigation', 'history'],
        resumePins: { [profile.id]: [match.id] },
        reopen: false,
      })
      const favorite = tabById(copy.data, copy.data.profiles[0].favorites[0])!.pages[0]
      assert.equal(favorite.home?.favicon, icons ? saved : undefined)
      assert.equal(favorite.url, section)
      assert.equal(favorite.favicon, icons ? expected : undefined)
    }
    assert.deepEqual(hash(), before)
  }
  inspect(undefined)
  map(article, 1)
  inspect(historyIcon)
  map(section, 2)
  inspect(saved)
})

test('a visit inside a pin requires a unique earlier home on a single origin and exact tab binding', (t) => {
  const { root, read } = fixture(t)
  const { path, first, second, third } = addPinVisits(root)
  const candidates = () => read().profiles.find((p) => p.directory === 'Default')!.pinVisits.size
  const edit = (sql: string) => {
    const db = new DatabaseSync(path)
    try {
      db.exec(sql)
    } finally {
      db.close()
    }
  }
  assert.equal(candidates(), 1)
  const update = (id: number, value: string) =>
    edit("UPDATE urls SET url='" + value + "' WHERE id=(SELECT url FROM visits WHERE id=" + id + ')')
  update(first, url + 'unrelated')
  assert.equal(candidates(), 0)
  update(first, url + 'f')
  update(third, 'https://different.example/later')
  assert.equal(candidates(), 0)
  update(third, url + 'f')
  assert.equal(candidates(), 0)
  update(third, url + 'later')
  assert.equal(candidates(), 1)
  edit('UPDATE visits SET from_visit=0 WHERE id=' + second)
  assert.equal(candidates(), 0)
  edit(
    'UPDATE visits SET from_visit=' +
      first +
      ' WHERE id=' +
      second +
      '; UPDATE context_annotations SET window_id=4 WHERE visit_id=' +
      third,
  )
  assert.equal(candidates(), 0)
  edit(
    'UPDATE context_annotations SET window_id=21 WHERE visit_id=' +
      third +
      '; UPDATE visits SET transition=7 WHERE id=' +
      second,
  )
  assert.equal(candidates(), 0)
})

test('an older address in a Today tab is not a pin to resume', (t) => {
  const { root, read } = fixture(t)
  addPinVisits(root, url + 'child', url + 'reading', url + 'later', 'child')
  assert.equal(read().profiles.find((p) => p.directory === 'Default')!.pinVisits.size, 0)
})

test('a different window earlier in a matched tab number invalidates even a plausible final stack', (t) => {
  const { root, read } = fixture(t)
  const { path, first } = addTabVisits(root)
  const db = new DatabaseSync(path)
  try {
    db.exec('UPDATE context_annotations SET window_id=9338 WHERE visit_id=' + first)
  } finally {
    db.close()
  }
  assert.equal(
    read()
      .profiles.find((p) => p.directory === 'Default')!
      .navigation?.has('parent'),
    false,
  )
})

test('Back and Forward collapse exact local server redirects but never expose their intermediate pages', (t) => {
  const { root, read, hash } = fixture(t)
  const { path, second, third } = addTabVisits(root, url + 'parent', url + 'before', url + 'after', {
    redirects: true,
  })
  const before = hash()
  const current = () => read().profiles.find((p) => p.directory === 'Default')!
  const profile = current()
  const stack = profile.navigation?.get('parent')
  assert.deepEqual(
    stack?.entries.map((p) => p.url),
    ['before', 'parent', 'after'].map((p) => url + p),
  )
  assert.equal(stack?.index, 1)
  assert.equal(JSON.stringify([...profile.history!.rows()]).includes('intermediate-'), false)
  assert.deepEqual(hash(), before)

  // A mismatch as small as one microsecond must break the chain, even
  // if the separately displayed millisecond timestamps would agree.
  const reject = (change: string, undo: string) => {
    const db = new DatabaseSync(path)
    try {
      db.exec(change)
      assert.equal(current().navigation?.get('parent'), undefined, change)
      db.exec(undo)
    } finally {
      db.close()
    }
  }
  const link = second - 1
  const edit = (value: string) => 'UPDATE visits SET ' + value + ' WHERE id=' + link
  reject(edit('visit_time=visit_time+1'), edit('visit_time=visit_time-1'))
  reject(edit('from_visit=' + link), edit('from_visit=' + (link - 1)))
  reject(edit("originator_cache_guid='another machine'"), edit('originator_cache_guid=NULL'))
  reject(edit('transition=0x40000000'), edit('transition=0x80000000'))
  reject(edit('transition=0x80000007'), edit('transition=0x80000000'))
  reject(edit('transition=0x180000000'), edit('transition=0x80000000'))
  const hidden = (flag: number) =>
    'UPDATE urls SET hidden=' + flag + ' WHERE id=(SELECT url FROM visits WHERE id=' + link + ')'
  reject(hidden(1), hidden(0))
  reject(
    'INSERT INTO context_annotations VALUES(' + link + ',21,33,302)',
    'DELETE FROM context_annotations WHERE visit_id=' + link,
  )
  reject(
    'UPDATE visits SET transition=0xA0000007 WHERE id=' + third,
    'UPDATE visits SET transition=0xA0000000 WHERE id=' + third,
  )
  reject(
    'UPDATE visits SET transition=0xA0000000 WHERE id=' + (third - 1),
    'UPDATE visits SET transition=0x10000000 WHERE id=' + (third - 1),
  )
  assert.deepEqual(current().navigation?.get('parent'), stack)
})

test('a stale visit, a missing predecessor or a disallowed middle page breaks the tab chain', (t) => {
  const { root, read } = fixture(t)
  const { path, first, second, third, back } = addTabVisits(root)
  const update = (sql: string) => {
    const db = new DatabaseSync(path)
    try {
      db.exec(sql)
    } finally {
      db.close()
    }
  }
  const saved = () =>
    read()
      .profiles.find((p) => p.directory === 'Default')!
      .navigation?.get('parent')
  assert.equal(saved()?.index, 1)
  update('DELETE FROM context_annotations WHERE visit_id=' + back)
  assert.equal(saved(), undefined)
  update(
    'INSERT INTO context_annotations VALUES(' +
      back +
      ',21,31,200); UPDATE visits SET from_visit=0 WHERE id=' +
      second,
  )
  assert.equal(saved()?.index, 0)
  assert.deepEqual(
    saved()?.entries.map((e) => e.url),
    [url + 'parent', url + 'after'],
  )
  update(
    'UPDATE visits SET from_visit=' +
      first +
      ' WHERE id=' +
      second +
      '; UPDATE visits SET transition=7 WHERE id=' +
      third,
  )
  assert.equal(saved(), undefined)
  update("UPDATE visits SET transition=0,originator_cache_guid='remote' WHERE id=" + third)
  assert.equal(saved(), undefined)
  update(
    'UPDATE visits SET originator_cache_guid=NULL; UPDATE context_annotations SET window_id=1234 WHERE visit_id=' +
      third,
  )
  assert.equal(saved(), undefined)
  update(
    'UPDATE context_annotations SET window_id=21; UPDATE context_annotations SET response_code=404 WHERE visit_id=' +
      third,
  )
  assert.equal(saved(), undefined)
  update(
    'UPDATE context_annotations SET response_code=200; UPDATE visits SET transition=0x40000000 WHERE id=' +
      third,
  )
  assert.equal(saved(), undefined)
})

test('ambiguous tab numbers and malformed bindings cannot attach visits to a different pane', (t) => {
  const { root, read } = fixture(t)
  addTabVisits(root)
  const path = join(root, 'StorableSessionRestorationData.json')
  const original = JSON.parse(readFileSync(path, 'utf8')).mapping.keysToValues
  const inspect = (keysToValues: unknown[]) => {
    writeFileSync(path, JSON.stringify({ mapping: { keysToValues } }))
    return read().profiles.find((p) => p.directory === 'Default')!.summary.counts.navigation
  }
  assert.equal(inspect(original), 2)
  assert.equal(inspect([...original, { ...original[0], itemId: 'wrong' }, 31]), 1)
  assert.equal(inspect([...original, original[0], 42]), 1)
  assert.equal(
    inspect([
      {
        ...original[0],
        browser: { windowID: 'main', contextID: { profile: { default: true }, isIncognito: true } },
      },
      31,
    ]),
    0,
  )
  assert.equal(inspect([original[0], 32, original[2], 31]), 0)
  assert.equal(inspect([original[0], 31, original[2]]), 0)
})

test('normal Arc browser contexts bind visits only to one unambiguous regular window', (t) => {
  const { root, read } = fixture(t)
  addTabVisits(root)
  const file = join(root, 'StorableSessionRestorationData.json')
  const locations = join(root, 'StorableWindows.json')
  const raw = JSON.parse(readFileSync(locations, 'utf8'))
  const main = raw.windows[1]
  const context = { profile: { initial: {} }, contextType: { normal: {} } }
  const browser = { windowID: { rawValue: 'main' }, contextID: context }
  const item = { itemId: { rawValue: 'parent' }, browser }
  const inspect = (entry: object) => {
    writeFileSync(file, JSON.stringify({ mapping: { keysToValues: [entry, 31] } }))
    return read().profiles.find((p) => p.directory === 'Default')!.summary.counts.navigation
  }
  assert.equal(inspect(item), 1)
  for (const contextType of ['normal', { normal: {} }, { rawValue: 'normal' }, { _0: { normal: {} } }])
    assert.equal(
      inspect({ ...item, browser: { ...browser, contextID: { profile: original, contextType } } }),
      1,
    )
  for (const contextType of [
    'incognito',
    { incognito: {} },
    { normal: {}, incognito: {} },
    { normal: { private: true } },
    { _0: 'normal', incognito: true },
    'unknown',
    { rawValue: 'normal', private: true },
    false,
    null,
  ])
    assert.equal(
      inspect({ ...item, browser: { ...browser, contextID: { ...context, contextType } } }),
      0,
    )
  const legacy = { ...browser, contextID: { profile: original, isIncognito: false } }
  assert.equal(inspect({ ...item, browser: legacy }), 1)
  for (const bad of [
    { ...item, browser: { ...legacy, isPrivate: true } },
    { ...item, browser: { ...legacy, contextID: { profile: original, unknown: false } } },
    { ...item, browser: legacy, isIncognito: true },
    { ...item, browser: legacy, itemID: 'left' },
  ])
    assert.equal(inspect(bad), 0)

  for (const windows of [
    [main, { ...main, isIncognito: true }],
    [{ ...main, windowID: 'private' }],
    [main, { ...main, id: 'guest', windowID: 'main', isPrivate: true }],
    { guest: main },
    ['private', main],
  ]) {
    writeFileSync(locations, JSON.stringify({ ...raw, windows }))
    assert.equal(inspect({ ...item, browser: legacy }), 0)
  }
  for (const windows of [{ main }, [{ rawValue: 'main' }, main], ['main', main]]) {
    writeFileSync(locations, JSON.stringify({ ...raw, windows }))
    assert.equal(inspect(item), 1)
  }
})

test('the Profile move warning defaults to on and understands Arc’s inverted preference', () => {
  assert.equal(createWorkspace().settings.warnBeforeProfileMove, true)
  const value = (encoded: string) =>
    decodePreferences(
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>shouldBypassConfirmInterProfileMoveDialog</key>' +
          encoded +
          '</dict></plist>',
      ),
    ).settings.warnBeforeProfileMove
  assert.equal(value('<false/>'), true)
  assert.equal(value('<true/>'), false)
  assert.equal(value('<string>true</string>'), undefined)
})

test('the last palette choice is a bounded Arc preset page, independent of the Space color', () => {
  const page = (encoded: string) =>
    decodePreferences(
      Buffer.from(
        '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>currentThemeEditorPresetPage</key>' +
          encoded +
          '</dict></plist>',
      ),
    ).settings.themePresetPage
  assert.equal(page('<integer>0</integer>'), 0)
  assert.equal(page('<integer>4</integer>'), 4)
  assert.equal(page('<integer>5</integer>'), undefined)
  assert.equal(page('<integer>-1</integer>'), undefined)
  assert.equal(page('<string>3</string>'), undefined)
})

test('an interrupted incremental rollback retains the marker and retries only unpublished Profiles', async (t) => {
  const { home, lib, store, stage, plan, hash, before } = fixture(t, 3200)
  const keep = store.data.profiles[0].id
  const target = plan.profiles[0].id
  const { tx, copy } = stage()
  copy()
  const original = lib.afterHistoryBatch
  let calls = 0
  lib.afterHistoryBatch = () => {
    if (++calls === 2) throw Error('Interrupted')
    return undefined
  }
  try {
    await assert.rejects(tx.cancel(), /Interrupted/)
  } finally {
    lib.afterHistoryBatch = original
  }
  assert.equal(calls, 2)
  assert.ok(lib.get('arc-switch-staging', null))
  assert.throws(() => tx.finish(), /closed/)
  assert.throws(() => stage(), /previous switch/)
  lib.visit(keep, { url: garden, title: 'Recent' })
  await recoverSwitch(home, store, lib)
  assert.equal(lib.get('arc-switch-staging', null), null)
  assert.equal(lib.history(target).length, 0)
  assert.equal(lib.history(keep).length, 1)
  assert.equal(lib.history(keep)[0].title, 'Recent')
  assert.deepEqual(hash(), before)
})

test('the browser accepts writes to an existing Profile between cancellation batches', async (t) => {
  const { lib, store, stage, plan } = fixture(t, 2500)
  const keep = store.data.profiles[0].id
  const target = plan.profiles[0].id
  const { tx, copy } = stage()
  copy()
  const pending = tx.cancel()
  await new Promise<void>((ready) => setImmediate(ready))
  assert.ok(lib.get('arc-switch-staging', null))
  assert.throws(() => tx.stage(target, []), /Invalid destination/)
  lib.visit(keep, { url: garden, title: 'Live browser' })
  await pending
  assert.equal(lib.get('arc-switch-staging', null), null)
  assert.equal(lib.history(target).length, 0)
  assert.equal(lib.history(keep)[0].title, 'Live browser')
  const retry = stage()
  retry.copy()
  assert.equal(retry.tx.finish().profiles[0].id, target)
  assert.equal(lib.history(target).length, 2)
})

test('Switch carries a seen Sidebar shortcut hint without rearming a dismissed hint', () => {
  const read = (value: string) =>
    decodePreferences(
      Buffer.from('<plist><dict><key>hasHiddenSidebarWithGesture</key>' + value + '</dict></plist>'),
    ).settings
  assert.deepEqual(read('<true/>'), { sidebarHintSeen: true })
  assert.deepEqual(preferenceLabels(read('<true/>')), ['Sidebar shortcut hint · Already shown'])
  for (const other of ['<false/>', '<string>true</string>', '<integer>1</integer>'])
    assert.equal(Object.hasOwn(read(other), 'sidebarHintSeen'), false)
})

test('Switch recognizes a prior Capture shortcut date without copying a timestamp', () => {
  const read = (value: string) =>
    decodePreferences(
      Buffer.from('<plist><dict><key>captureShortcutLastSeen</key>' + value + '</dict></plist>'),
      Date.UTC(2025, 6, 1),
    ).settings
  const seen = read('<date>2025-03-19T13:22:05Z</date>')
  assert.deepEqual(seen, { captureHintSeen: true })
  assert.deepEqual(preferenceLabels(seen), ['Capture gesture hint · Already shown'])
  for (const other of [
    '<true/>',
    '<string>2025-03-19T13:22:05Z</string>',
    '<date>2025-02-31T14:37:05Z</date>',
    '<date>2001-01-01T00:00:00Z</date>',
    '<date>2025-07-01T00:00:01Z</date>',
    '<integer>1</integer>',
  ])
    assert.equal(Object.hasOwn(read(other), 'captureHintSeen'), false)
})

test('only the current Arc Dock choice selects one of the seven built-in icons', () => {
  const read = (value: string) =>
    decodePreferences(
      Buffer.from(
        '<plist version="1.0"><dict><key>availableAppIconNames</key><array><string>arc.neon</string></array>' +
          '<key>currentAppIconName</key>' +
          value +
          '</dict></plist>',
      ),
    ).settings
  for (const [index, name] of [
    'original',
    'candy',
    'hologram',
    'neon',
    'flutedGlass',
    'schoolbook',
    'colorful',
    'canary',
    'earlyBirds',
  ].entries()) {
    assert.equal(read('<string>arc.' + name + '</string>').icon, index)
  }
  assert.deepEqual(preferenceLabels(read('<string>arc.schoolbook</string>')), ['App icon · Schoolbook'])
  for (const value of [
    '<integer>5</integer>',
    '<string>../icon.png</string>',
    '<string>dia.candy</string>',
    '<string>arc.dev</string>',
    '<false/>',
  ])
    assert.equal(read(value).icon, undefined)
})

test('a single unnamed Space honors the optional header setting only when Arc preferences are selected', (t) => {
  const { root, read } = fixture(t)
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(file, 'utf8'))
  const container = sidebar.sidebar.containers[1]
  container.spaces.splice(0, 4)
  container.spaceIDs.splice(1)
  const space = container.spaces[1]
  delete space.title
  delete space.customInfo.iconType
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    '<plist version="1.0"><dict><key>showSpaceHeaderOnSingleUnnamedSpaces</key><true/></dict></plist>',
  )
  function restored(prefs = false) {
    writeFileSync(file, JSON.stringify(sidebar))
    const plan = read()
    const first = plan.profiles.find((p) => p.summary.directory === 'Default')!
    const staged = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [first.summary.id],
      categories: prefs ? ['preferences'] : [],
      reopen: false,
    })
    const data = combine(createWorkspace(), staged)
    assert.equal(data.spaces.length, 1)
    assert.equal(data.spaces[0].name, 'Space 1')
    return hiddenSpaceHeader(data, data.spaces[0])
  }
  assert.equal(restored(), true)
  assert.equal(restored(true), false)
  space.customInfo.iconType = { emoji_v2: '🌵' }
  assert.equal(restored(), false)
  delete space.customInfo.iconType
  space.title = 'Space 1'
  assert.equal(restored(), false)
})

test('the Favorites invitation follows the original Profile, including a deliberate empty list', (t) => {
  const { root, read } = fixture(t)
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(file, 'utf8'))
  const container = sidebar.sidebar.containers[1]
  container.items.apps.childrenIds = []
  container.items['work-apps'].childrenIds = []
  writeFileSync(file, JSON.stringify(sidebar))
  const run = (setting: string, prefs = true) => {
    writeFileSync(
      join(root, 'company.thebrowser.Browser.plist'),
      '<plist version="1.0"><dict>' + setting + '</dict></plist>',
    )
    const plan = read()
    const { data } = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: prefs ? ['profile'] : [],
      reopen: false,
    })
    return data.profiles.map((p) => [p.favorites.length, p.dismissedFavorites])
  }
  const key = '<key>topAppsEmptyStateDismissedForProfiles</key>'
  const custom = { custom: { _0: { directoryBasename: 'Profile 2' } } }
  const packed = (v: unknown) =>
    key + '<data>' + Buffer.from(JSON.stringify(v)).toString('base64') + '</data>'
  assert.deepEqual(run(packed([custom])), [
    [0, false],
    [0, true],
  ])
  assert.deepEqual(run(packed([{ default: {} }, true, custom, false])), [
    [0, true],
    [0, false],
  ])
  assert.deepEqual(run(key + '<array/>'), [
    [0, false],
    [0, false],
  ])
  assert.deepEqual(run(key + '<array/>', false), [
    [0, true],
    [0, true],
  ])
  assert.deepEqual(run(packed([{}])), [
    [0, true],
    [0, true],
  ])
  assert.deepEqual(run('<key>topAppsEmptyStateDismissed</key><false/>'), [
    [0, false],
    [0, true],
  ])
})

test('the switch counts one restored split and two local icons, keeps the other Profile separate and leaves the archive intact', (t) => {
  const { root, read, hash } = fixture(t)
  const { saved, historyIcon } = addWebsiteIcons(root)
  const archive = join(root, 'StorableArchiveItems.json')
  const rows = JSON.parse(readFileSync(archive, 'utf8'))
  const a = rows.items[0]
  const first = { ...a, sidebarItem: { ...a.sidebarItem, id: 'first-pane' } }
  const second = {
    ...a,
    sidebarItem: { id: 'last-pane', data: { tab: { savedURL: url + 'second', savedTitle: 'Second' } } },
  }
  const together = {
    ...a,
    reason: 'clearButton',
    sidebarItem: {
      id: 'both-panes',
      childrenIds: ['last-pane', 'first-pane'],
      title: 'Research',
      data: { splitView: { focusItemID: 'first-pane', itemWidthFactors: ['last-pane', 0.67] } },
    },
  }
  rows.items.splice(0, 1, second, together, first)
  writeFileSync(archive, JSON.stringify(rows))
  const closed = join(root, 'ArchiveItemsFaviconCache')
  mkdirSync(closed)
  for (const [key, data] of [
    ['first-pane', saved],
    ['last-pane', historyIcon],
  ]) {
    const filename = createHash('md5').update(key).digest('hex')
    writeFileSync(join(closed, filename), Buffer.from(data.split(',')[1], 'base64'))
  }
  const before = hash()
  const plan = read()
  const [profile, other] = plan.profiles
  assert.equal(profile.summary.archiveIcons, 2)
  assert.equal(profile.summary.counts.archive, 1)
  assert.equal(other.summary.counts.archive, 1)
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [profile.id],
    categories: ['icons', 'archive'],
    reopen: false,
    archiveTargets: [null],
  }
  const result = prepareSwitch(plan, choice)
  assert.equal(result.report.counts.archive, 1)
  const [entry] = result.data.archive
  assert.equal(entry.profileId, profile.id)
  assert.equal(entry.reason, 'cleared')
  assert.equal(entry.tab.name, 'Research')
  assert.equal(entry.tab.activePage, entry.tab.pages[1].id)
  assert.deepEqual(
    entry.tab.pages.map((p) => p.favicon),
    [historyIcon, saved],
  )
  assert.equal(entry.tab.weights[0], 0.67)
  const plain = prepareSwitch(plan, { ...choice, categories: ['archive'] })
  assert.equal(plain.data.archive.length, 1)
  assert.ok(plain.data.archive[0].tab.pages.every((page) => !page.favicon))
  assert.equal(plain.report.counts.icons, undefined)
  const onlyIcons = prepareSwitch(plan, { ...choice, categories: ['icons'] })
  assert.equal((onlyIcons.report.counts.icons ?? 0) + 2, result.report.counts.icons)
  assert.deepEqual(hash(), before)
})

test('the full switch counts list records and keeps each folder and its pins in their chosen Profile', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'StorableArchiveItems.json')
  const records = JSON.parse(readFileSync(path, 'utf8'))
  const first = records.items[0]
  first.sidebarItem.id = 'archive-child'
  records.items.push({
    ...first,
    sidebarItem: {
      id: 'whole-list',
      title: 'Saved places',
      data: { list: {} },
      childrenIds: ['archive-child'],
    },
  })
  writeFileSync(path, JSON.stringify(records))
  const before = hash()
  const plan = read()
  const [profile, second] = plan.profiles
  assert.equal(profile.summary.counts.archive, 2)
  assert.equal(second.summary.counts.archive, 1)
  const staged = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [profile.id],
    categories: ['archive'],
    reopen: false,
    archiveTargets: [null],
  })
  assert.equal(staged.report.counts.archive, 2)
  const existing = createWorkspace()
  const next = combine(existing, staged)
  validateWorkspace(next)
  assert.equal(next.archive.length, 1)
  assert.equal(next.archiveFolders?.length, 1)
  assert.equal(next.archiveFolders![0].profileId, profile.id)
  assert.equal(next.archive[0].from.folderId, next.archiveFolders![0].id)
  assert.ok(!next.items[next.archiveFolders![0].id])
  assert.equal(existing.archiveFolders, undefined)
  assert.deepEqual(hash(), before)
})

test('Mac source-language choices follow each Profile, respect blocks and wait for approval', (t) => {
  const { root, read } = fixture(t)
  const choices = [
    'fr-CA',
    'always',
    'pt_BR',
    { always: {} },
    'it',
    'always',
    'es',
    { never: {} },
    'ES-mx',
    'always',
    'ja',
    { always: { unexpected: true } },
    'uk',
    { always: {}, never: {} },
    'zh-Hant',
    'never',
    'unknown-language',
    'always',
    'nl',
    0,
    'sv',
    false,
  ]
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    '<plist version="1.0"><dict><key>translateSourceLanguagesAlwaysOrNever</key><data>' +
      Buffer.from(JSON.stringify(choices)).toString('base64') +
      '</data></dict></plist>',
  )
  const plan = read()
  const accepted = (preferences: boolean) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: preferences ? ['profile'] : [],
      reopen: false,
    }).data.profiles.map((p) => p.translation)
  assert.deepEqual(accepted(false), [undefined, undefined])
  const [home, studio] = accepted(true)
  assert.deepEqual(home?.never, ['es', 'zh-Hant'])
  assert.deepEqual(home?.suggestions, { fr: '', pt: '', it: '' })
  assert.deepEqual(studio?.never, ['de', 'it', 'es', 'zh-Hant'])
  assert.deepEqual(studio?.suggestions, { fr: 'de', pt: '' })
  assert.equal(home?.automatic, undefined)
  assert.equal(studio?.automatic, undefined)
  assert.doesNotMatch(JSON.stringify(plan.preview), /translateSourceLanguages|unknown-language/)
  const single = decodePreferences(
    Buffer.from(
      '<plist><dict><key>translateSourceLanguagesAlwaysOrNever</key><dict><key>de</key><string>never</string><key>fr</key><string>always</string></dict></dict></plist>',
    ),
  )
  assert.deepEqual(
    [...single.languages],
    [
      ['de', 'never'],
      ['fr', 'always'],
    ],
  )
})

test('old Developer Mode and badge settings are fallbacks only when their replacements are missing', (t) => {
  const { root, read } = fixture(t)
  const plist = join(root, 'company.thebrowser.Browser.plist')
  const state = join(root, 'StorableDeveloperModeState.json')
  const xml = (more: string) =>
    '<plist><dict>' +
    '<key>developerModeEnabledForHosts</key><array><string>Build.Test</string><string>somewhere:443</string><string>*.test</string></array>' +
    '<key>whatsAppBadgeEnabled</key><false/><key>twitterBadgeEnabled</key><false/>' +
    '<key>commandBarSearchSuggestionsPrivacyHasBeenExplicitlyDismissed</key><true/>' +
    more +
    '</dict></plist>'
  const changes = () => read().profiles[0].profile.changes
  writeFileSync(plist, xml(''))
  assert.deepEqual(decodePreferences(readFileSync(plist)).settings, { suggestionsNoticeDismissed: true })
  assert.deepEqual(changes().developerHosts, { 'work.example': true, localhost: false })
  const badges = changes().badgingDisabledHosts ?? []
  assert.ok(
    badges.includes('web.whatsapp.com') && badges.includes('x.com') && badges.includes('twitter.com'),
  )
  assert.equal(badges.includes('mail.google.com'), false)
  writeFileSync(state, '{}')
  writeFileSync(plist, xml('<key>topAppsBadgingDisabledHosts</key><array/>'))
  assert.equal(changes().developerHosts, undefined)
  assert.equal(changes().badgingDisabledHosts, undefined)
  writeFileSync(state, 'bad')
  assert.equal(changes().developerHosts, undefined)
  rmSync(state)
  assert.deepEqual(changes().developerHosts, { 'build.test': true })
})

test('current Live Calendar IDs and host choices restore on the matching pins independently of service access', (t) => {
  const { root, read, hash } = fixture(t)
  addCalendarFixture(root)
  const before = hash()
  const plan = read()
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.counts.calendars),
    [1, 2],
  )
  assert.ok(plan.preview.defaults.includes('calendars'))
  assert.ok(!plan.preview.defaults.includes('previews'))
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /live-(home|studio)|calendar\.google\.com|fiveMinutesBefore/,
  )
  const copy = (enabled: boolean) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: enabled ? ['calendars'] : ['previews'],
      reopen: false,
    })
  const copied = copy(true)
  const { data, report } = copied
  const settings = combine(createWorkspace(), copied).settings
  assert.equal(report.counts.calendars, 3)
  assert.equal(settings.googleCalendarPreview, false)
  assert.equal(settings.notionCalendarPreview, false)
  assert.deepEqual(plan.preview.previews, ['Google Calendar · On', 'Notion Calendar · On'])
  const pins = data.profiles.map((p) => tabById(data, p.favorites[0]))
  assert.deepEqual(pins[0]?.calendar, { hover: false, countdown: false, lead: 5 })
  assert.deepEqual(pins[1]?.calendar, { hover: true, countdown: false, lead: 0 })
  assert.equal(pins[0]?.sleeping, true)
  assert.deepEqual(tabById(data, data.spaces[1].pinned[0])?.calendar, { lead: -1 })
  assert.doesNotMatch(JSON.stringify(data), /live-(home|studio|pin)|liveItemID/)
  const skipped = copy(false)
  assert.equal(skipped.report.counts.calendars, undefined)
  assert.equal(skipped.report.counts.previews, 2)
  const opted = combine(createWorkspace(), skipped)
  assert.equal(opted.settings.notionCalendarPreview, true)
  assert.ok(Object.values(skipped.data.items).every((item) => item.kind !== 'tab' || !item.calendar))
  assert.deepEqual(hash(), before)
})

test('Switch restores cloud Outlook calendar choices without enabling a service or waking its Favorite', (t) => {
  const { root, read, hash } = fixture(t)
  addCalendarFixture(root)
  const path = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(path, 'utf8'))
  const address = 'https://outlook.cloud.microsoft/calendar/3/view/day'
  raw.sidebar.containers[1].items.studio.data.tab.savedURL = address
  writeFileSync(path, JSON.stringify(raw))
  const before = hash()
  const plan = read()
  const work = plan.preview.profiles[1]
  assert.equal(work.counts.calendars, 2)
  const { data } = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [work.id],
    categories: ['calendars'],
    reopen: false,
  })
  assert.equal(data.settings.outlookCalendarPreview, false)
  const favorite = tabById(data, data.profiles[0].favorites[0])!
  assert.equal(favorite.pages[0].url, address)
  assert.equal(favorite.sleeping, true)
  assert.deepEqual(favorite.calendar, { hover: true, countdown: false, lead: 0 })
  assert.deepEqual(hash(), before)
})

test('repeated calendar IDs cannot connect preferences between Profiles', (t) => {
  const { root, read } = fixture(t)
  addCalendarFixture(root)
  const path = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(path, 'utf8'))
  raw.sidebar.containers[1].items.studio.data.tab.liveItemID = 'live-home'
  writeFileSync(path, JSON.stringify(raw))
  const plan = read()
  const { data } = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: ['calendars'],
    reopen: false,
  })
  const [first, second] = data.profiles.map((p) => tabById(data, p.favorites[0])?.calendar)
  assert.deepEqual(first, { countdown: false, lead: -1 })
  assert.deepEqual(second, { hover: true })
})

test('Switch restores Library and dismissed Archive education only after publication and survives an interrupted receipt', async (t) => {
  const { root, read, lib, store, home, hash } = fixture(t)
  writeFileSync(
    join(root, 'StorableHome.json'),
    JSON.stringify({
      currentPreferences: {
        lastSelectedHomePage: { _0: { easelsAndNotes: {} } },
        badgingPreferences: {
          dataSourcePreferences: [
            { capture: {} },
            false,
            'screenshot',
            true,
            { rawValue: 'desktop' },
            false,
          ],
        },
      },
      folderToPermissions: { '/no-access': true },
    }),
  )
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    '<plist version="1.0"><dict><key>eligibleToSeeAutoArchiveEducationBanner</key><false/>' +
      '<key>LittleBrowserWindow_size</key><string>{732, 510}</string></dict></plist>',
  )
  writeFileSync(
    join(root, 'IgnoredPaths.json'),
    JSON.stringify({
      ignoredFilePaths: [
        '/Users/Name/Downloads/private.png',
        'file:///Users/Name/Downloads/private.png',
        'named.png',
        'file://other/private.png',
      ],
      ignoredDirectoryPaths: ['/Users/Name/Desktop/Hidden/'],
    }),
  )
  const before = hash()
  lib.put('library-page', 'boosts')
  const old = { width: 691, height: 493 }
  const staleResize = deferLittleSize(lib, old)
  const bundle = (on = true) => {
    const plan = read()
    assert.ok(plan.preview.settings.includes('Last Library page · Easels'))
    assert.ok(plan.preview.settings.includes('Little Arc window · 732 × 510 pt'))
    assert.ok(plan.preview.settings.includes('Hide in Library · Desktop, Arc Captures'))
    assert.ok(plan.preview.settings.includes('Auto-Archive introduction · Already shown'))
    assert.ok(plan.preview.settings.includes('Hidden files and folders · 2'))
    assert.ok(plan.preview.problems.some((message) => message.includes('hidden Library paths')))
    assert.equal(JSON.stringify(plan.preview).includes('/no-access'), false)
    assert.equal(JSON.stringify(plan.preview).includes('private.png'), false)
    return prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: on ? ['preferences'] : [],
      reopen: false,
    })
  }
  assert.equal(bundle(false).report.device, undefined)
  assert.equal(bundle(false).hiddenPaths, undefined)
  const staged = bundle()
  assert.deepEqual(staged.report.device, {
    libraryPage: 'documents',
    littleWindowSize: { width: 732, height: 510 },
    archiveNoticeSeen: true,
    disabledMediaSources: ['desktop', 'captures'],
    hiddenMediaPaths: 2,
  })
  assert.equal(staged.hiddenPaths?.length, 2)
  assert.ok(
    staged.hiddenPaths?.every(
      (p) => /^[df][a-f0-9]{64}$/.test(p) && !JSON.stringify(staged.report).includes(p),
    ),
  )
  const cancelled = new SwitchTransaction(home, store, lib, staged)
  await cancelled.cancel()
  assert.equal(lib.get('library-page', null), 'boosts')
  applyMediaExclusions(lib, () => assert.fail('cancelled switch'))
  assert.deepEqual(preferredLittleSize(lib), old)
  assert.equal(lib.get('auto-archive-education', null), null)
  const tx = new SwitchTransaction(home, store, lib, bundle())
  const put = lib.put.bind(lib)
  lib.put = (key, value) => {
    if (key === 'auto-archive-education') throw Error('lost power')
    put(key, value)
  }
  const done = tx.finish()
  lib.put = put
  assert.equal(lib.get('library-page', null), 'documents')
  assert.equal(lib.get('auto-archive-education', null), null)
  const reopened = new WorkspaceStore(home)
  await recoverSwitch(home, reopened, lib)
  assert.equal(readReport(lib, reopened.data)?.id, done.id)
  assert.equal(lib.get('library-page', null), 'documents')
  assert.equal(lib.get('auto-archive-education', null), true)
  staleResize()
  assert.deepEqual(preferredLittleSize(lib), { width: 732, height: 510 })
  assert.throws(
    () =>
      applyMediaExclusions(lib, () => {
        throw Error('interrupted')
      }),
    /interrupted/,
  )
  let applied: string[] = []
  applyMediaExclusions(lib, (sources, paths) => {
    assert.deepEqual(paths, staged.hiddenPaths)
    applied = sources
  })
  assert.deepEqual(applied, ['desktop', 'captures'])
  applyMediaExclusions(lib, () => assert.fail('applied twice'))
  assert.deepEqual(hash(), before)
})

test('Switch reads only explicit Library exclusions and skips conflicts, odd arrays and grants', (t) => {
  const { root, read } = fixture(t)
  const file = join(root, 'StorableHome.json')
  const write = (dataSourcePreferences: unknown) =>
    writeFileSync(
      file,
      JSON.stringify({
        preferences: {
          badgingPreferences: { dataSourcePreferences },
          permissions: { desktop: false, documents: false, capture: false },
          isOnboardedToMediaPage: true,
        },
      }),
    )
  write({
    download: false,
    documents: true,
    desktop: 'false',
    screenshot: 0,
    capture: null,
    extra: false,
  })
  assert.deepEqual(read().device, { disabledMediaSources: ['downloads'] })
  write(['desktop', false, 'screenshot'])
  assert.deepEqual(read().device, {})
  write([
    { _0: { download: {} } },
    false,
    'documents',
    false,
    { capture: { ignored: true } },
    false,
    { rawValue: 'desktop' },
    true,
  ])
  writeFileSync(
    join(root, 'StorableLibrary.json'),
    JSON.stringify({ dataSourcePreferences: { documents: true, desktop: false, screenshot: false } }),
  )
  const plan = read()
  assert.deepEqual(plan.device, { disabledMediaSources: ['screenshots', 'downloads'] })
  assert.ok(plan.preview.settings.includes('Hide in Library · Screenshots, Downloads'))
})
test('Library page decoding limits accepted names and leaves conflicting choices alone', (t) => {
  const { root, read } = fixture(t)
  const path = join(root, 'StorableLibrary.json')
  for (const [input, expected] of [
    ['screenshotsAndCaptures', 'media'],
    [{ rawValue: 'downloads' }, 'downloads'],
    [{ spaces: {} }, 'spaces'],
    ['archive', 'archive'],
    ['history', undefined],
    ['__proto__', undefined],
    [{ archive: {}, boosts: {} }, undefined],
    [{ archive: { media: true } }, undefined],
  ] as const) {
    writeFileSync(
      path,
      JSON.stringify({
        lastSelectedHomePage: input,
        dataSourcePreferences: { lastSelectedHomePage: 'boosts' },
      }),
    )
    assert.equal(read().device.libraryPage, expected)
  }
  writeFileSync(path, JSON.stringify({ preferences: { lastSelectedHomePage: 'boosts' } }))
  writeFileSync(join(root, 'StorableHome.json'), JSON.stringify({ lastSelectedHomePage: 'spaces' }))
  const plan = read()
  assert.equal(plan.device.libraryPage, undefined)
  assert.ok(plan.preview.problems.some((s) => s.includes('different Library pages')))
})

test('only the saved launch animation flag can affect the shimmer, and only via Arc preferences', (t) => {
  const { root, read, store, hash } = fixture(t)
  const id = 'software-update-relaunch-animation-enabled'
  const unrelated = { id: 'Other private experiment', value: 'private value' }
  const file = join(root, 'StorableFeatureFlags.json')
  function saved(flags: unknown) {
    writeFileSync(file, JSON.stringify({ version: 1, flags }))
  }
  assert.equal(read().settings.launchShimmer, undefined)
  for (const flags of [
    [{ id, value: true }],
    [{ id, value: 1 }],
    [{ id, value: '1' }],
    [{ id, value: 'false ' }],
    [{ id: id + '-other', value: 'true' }],
    [
      { id, value: 'false' },
      { id, value: 'false' },
    ],
    [
      { id, value: 'true' },
      { id, value: 'false' },
    ],
    { [id]: 'false' },
  ]) {
    saved(flags)
    assert.equal(read().settings.launchShimmer, undefined)
  }
  for (const on of [false, true]) {
    saved([unrelated, { id, value: String(on) }])
    const before = hash()
    const plan = read()
    assert.equal(plan.settings.launchShimmer, on)
    assert.ok(
      plan.preview.settings.includes(
        'Launch animation · ' + (on ? 'Every launch' : 'After updates only'),
      ),
    )
    assert.doesNotMatch(JSON.stringify(plan.preview), /private value|Other private experiment/)
    const bundle = (...categories: SwitchChoice['categories']) =>
      prepareSwitch(plan, {
        ticket: plan.preview.ticket,
        profiles: [plan.profiles[0].id],
        categories,
        reopen: false,
      })
    assert.equal(bundle().settings.launchShimmer, undefined)
    const result = combine(store.data, bundle('preferences'))
    assert.equal(result.settings.launchShimmer, on)
    assert.equal(result.settings.animations, true)
    assert.doesNotMatch(JSON.stringify(result), /private value|Other private experiment/)
    assert.deepEqual(hash(), before)
  }
})

test('Switch previews only recorded Portrait Capture choices and merges them into the latest controls at commit', (t) => {
  const { root, read, store } = fixture(t)
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    `<plist version="1.0"><dict>
    <key>portraitCaptureBackground</key><integer>2</integer>
    <key>portraitCaptureHidesWatermark</key><false/>
  </dict></plist>`,
  )
  const plan = read()
  assert.ok(plan.preview.settings.includes('Portrait Capture · Desktop Wallpaper, Watermark on'))
  const stage = (apply: boolean) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: apply ? ['preferences'] : [],
      reopen: false,
    })
  const keep = stage(false)
  const apply = stage(true)
  store.data.settings.portrait = { mode: 'color', value: 0.62, watermark: false }
  const current = store.data.settings.portrait
  assert.deepEqual(combine(store.data, keep).settings.portrait, current)
  assert.equal(keep.report.counts.preferences, undefined)
  assert.deepEqual(combine(store.data, apply).settings.portrait, {
    mode: 'wallpaper',
    value: 0.62,
    watermark: true,
  })
  assert.equal(apply.report.counts.preferences, plan.preview.settings.length)
  assert.deepEqual(current, { mode: 'color', value: 0.62, watermark: false })
})

test('Portrait Capture rejects malformed keys independently and preserves both endpoints of the color slider', () => {
  const decode = (mode: string, value: string, hidden: string) =>
    decodePreferences(
      Buffer.from(`<plist version="1.0"><dict>
      <key>portraitCaptureBackground</key>${mode}
      <key>portraitCaptureColorPercentage</key>${value}
      <key>portraitCaptureHidesWatermark</key>${hidden}
    </dict></plist>`),
    ).settings.portrait
  assert.deepEqual(decode('<integer>0</integer>', '<real>0.0</real>', '<true/>'), {
    mode: 'site',
    value: 0,
    watermark: false,
  })
  assert.deepEqual(decode('<integer>1</integer>', '<integer>1</integer>', '<false/>'), {
    mode: 'color',
    value: 1,
    watermark: true,
  })
  assert.deepEqual(decode('<true/>', '<real>0.2525</real>', '<string>false</string>'), { value: 0.2525 })
  assert.deepEqual(decode('<integer>2</integer>', '<real>-0.1</real>', '<integer>0</integer>'), {
    mode: 'wallpaper',
  })
  assert.equal(decode('<integer>3</integer>', '<real>50</real>', '<integer>1</integer>'), undefined)
})

test('Switch offers a damaged or missing bookmark tree per Profile without silently reintroducing links', (t) => {
  const { root, lib, home, store, hash, read } = fixture(t)
  const file = join(root, 'User Data', 'Default', 'Bookmarks')
  const other = join(root, 'User Data', 'Profile 2', 'Bookmarks')
  const original = readFileSync(file)
  writeFileSync(file + '.bak', original)
  writeFileSync(file, '{"roots":')
  writeFileSync(
    other + '.bak',
    JSON.stringify({
      roots: { other: { children: [{ name: 'Previous studio', url: 'https://previous.example/' }] } },
    }),
  )
  addWebsiteIcons(root)
  const before = hash()
  const plan = read()
  const [main, work] = plan.preview.profiles
  assert.equal(main.bookmarkBackup, 'unreadable')
  assert.equal(work.bookmarkBackup, 'missing')
  const review = JSON.stringify(plan.preview)
  assert.ok(!review.includes('notes.example') && !review.includes('Previous studio'))
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [main.id, work.id],
    categories: ['bookmarks', 'icons'],
    reopen: false,
  }
  const icons = availableCounts(main, choice.categories)
  assert.equal(icons.bookmarks, 0)
  assert.equal(availableCounts(main, choice.categories, [main.id]).icons, (icons.icons ?? 0) + 1)
  const skip = prepareSwitch(plan, choice)
  assert.equal(skip.report.counts.bookmarks, undefined)
  assert.equal(skip.bookmarks.size, 0)
  const pins = (bundle: typeof skip) =>
    Object.values(bundle.data.items).filter(
      (item) => item.kind === 'folder' && item.name === 'Bookmarks',
    )
  assert.equal(pins(skip).length, 0)
  for (const changes of [
    { bookmarkBackups: [main.id, main.id] },
    { bookmarkBackups: [work.id], profiles: [main.id] },
    { bookmarkBackups: ['Default'] },
    { bookmarkBackups: [main.id], categories: [] },
    { bookmarkBackups: 'Default' },
  ])
    assert.throws(
      () => prepareSwitch(plan, { ...choice, ...changes } as SwitchChoice),
      /bookmark backups/,
    )
  const bundle = prepareSwitch(plan, { ...choice, bookmarkBackups: [main.id] })
  assert.equal(bundle.report.counts.bookmarks, 1)
  assert.equal(bundle.report.profiles[0].usedBookmarkBackup, true)
  assert.equal(bundle.report.profiles[1].usedBookmarkBackup, undefined)
  assert.equal(pins(bundle).length, 1)
  assert.deepEqual([...bundle.bookmarks.keys()], [main.id])
  new SwitchTransaction(home, store, lib, bundle).finish()
  assert.equal(lib.bookmarks.forProfile(main.id).read('search', 'notes.example')[0].title, 'Field notes')
  assert.deepEqual(lib.bookmarks.forProfile(work.id).read('search', 'previous.example'), [])
  assert.deepEqual(hash(), before)
})

test('current bookmarks including a valid empty tree take precedence over a stale backup', (t) => {
  const { root, read } = fixture(t)
  const path = join(root, 'User Data', 'Default', 'Bookmarks')
  writeFileSync(path + '.bak', readFileSync(path))
  const plan = read()
  const main = plan.preview.profiles[0]
  assert.equal(main.bookmarkBackup, undefined)
  assert.equal(main.counts.bookmarks, 1)
  assert.throws(
    () =>
      prepareSwitch(plan, {
        ticket: plan.preview.ticket,
        profiles: [main.id],
        categories: ['bookmarks'],
        bookmarkBackups: [main.id],
        reopen: false,
      }),
    /bookmark backups/,
  )
  writeFileSync(path, JSON.stringify({ roots: { bookmark_bar: { children: [] } } }))
  const empty = read()
  assert.equal(empty.profiles[0].bookmarks, undefined)
  assert.equal(empty.preview.profiles[0].bookmarkBackup, undefined)
  assert.equal(empty.preview.profiles[0].counts.bookmarks, 0)
})

test('a linked bookmark backup stays outside the recovery choices', (t) => {
  const { root, read } = fixture(t)
  symlinkSync(
    join(root, 'User Data', 'Default', 'Bookmarks'),
    join(root, 'User Data', 'Profile 2', 'Bookmarks.bak'),
  )
  const plan = read()
  assert.ok(
    plan.preview.problems.some(
      (text) => text.includes('Profile 2 Bookmarks.bak') && text.includes('links'),
    ),
  )
  assert.equal(plan.preview.profiles[1].bookmarkBackup, undefined)
  assert.equal(plan.profiles[1].bookmarks, undefined)
})

test('bookmark manager import is independent of pinning a copy and remains scoped to its exact Profile', (t) => {
  for (const [categories, pinBookmarks] of [
    [['bookmarks'], undefined],
    [['bookmarks'], false],
    [[], true],
  ] as const) {
    const { lib, plan, stage, hash, before } = fixture(t)
    const { tx, bundle } = stage({ categories: [...categories], pinBookmarks })
    tx.finish()
    const [main, other] = plan.profiles
    const pins = Object.values(bundle.data.items).filter(
      (item) => item.kind === 'folder' && item.name === 'Bookmarks',
    )
    assert.equal(pins.length, Number(categories.length > 0 && pinBookmarks !== false))
    const links = lib.bookmarks.forProfile(main.id).read('search', 'notes.example')
    assert.equal(links.length, categories.length)
    if (links.length) assert.equal(links[0].title, 'Field notes')
    assert.deepEqual(lib.bookmarks.forProfile(other.id).read('search', 'notes.example'), [])
    assert.deepEqual(hash(), before)
  }
})

test('Switch resolves bookmark-manager pins, panes and archived folders only inside their imported Profile', (t) => {
  for (const mode of ['included', 'unselected', 'ambiguous'] as const) {
    const { root, lib, store, hash, home, read } = fixture(t)
    addBookmarkManagerPages(root)
    const folder = (id: string, name: string) => ({ id, name, children: [] })
    for (const [directory, entries] of [
      [
        'Default',
        [
          folder('7618', 'Next trip'),
          folder('8391', 'Hotels'),
          ...(mode === 'ambiguous' ? [folder('7618', 'Duplicate')] : []),
        ],
      ],
      ['Profile 2', [folder('917', 'Studio bar'), folder('7618', 'Studio links')]],
    ] as const) {
      writeFileSync(
        join(root, 'User Data', directory, 'Bookmarks'),
        JSON.stringify({
          roots: { bookmark_bar: { id: '1', name: 'Bar', children: entries } },
        }),
      )
    }
    const before = hash()
    const plan = read()
    const [main, work] = plan.profiles
    const bundle = structuredClone(
      prepareSwitch(plan, {
        ticket: plan.preview.ticket,
        profiles: [main.id, work.id],
        categories: mode === 'unselected' ? ['archive'] : ['archive', 'bookmarks'],
        pinBookmarks: false,
        archiveTargets: plan.preview.archiveGroups.map(() => main.summary.spaces[0].id),
        reopen: false,
      }),
    )
    const manager = 'arc://bookmarks'
    assert.doesNotMatch(JSON.stringify(bundle.data), /bookmarks\/?\?id=(?:7618|8391|4)\b/)
    new SwitchTransaction(home, store, lib, bundle).finish()
    const tabs = Object.values(store.data.items).flatMap((t) => (t.kind === 'tab' ? [t] : []))
    const lookup = (name: string) => tabs.find((tab) => tab.name === name)!
    const archived = (name: string) =>
      store.data.archive.find((entry) => entry.tab.name === name)!.tab.pages[0].url
    const trip = lookup('Trip bookmarks')
    assert.ok(trip)
    const travel = mode === 'included' ? manager + '/?id=4' : manager
    const studio = mode === 'unselected' ? manager : manager + '/?id=5'
    const hotels = mode === 'unselected' ? manager : manager + '/?id=5'
    assert.equal(trip.pages[0].url, travel)
    assert.equal(trip.pages[0].home?.url, travel)
    assert.equal(lookup('Studio bookmarks').pages[0].url, studio)
    assert.equal(lookup('Side by side').pages[1].home?.url, hotels)
    assert.equal(lookup('Missing folder').pages[0].url, manager)
    assert.equal(archived('Archived trip'), travel)
    assert.equal(archived('Archived studio'), studio)
    assert.equal(archived('Unassigned'), manager)
    if (mode === 'included') {
      assert.equal(lib.bookmarks.forProfile(main.id).read('get', '5')[0].title, 'Hotels')
      assert.equal(lib.bookmarks.forProfile(work.id).read('get', '5')[0].title, 'Studio links')
    }
    assert.deepEqual(hash(), before)
  }
})

test('Switch previews only a local calendar day and applies it independently of the card and preferences', (t) => {
  const { root, read, hash } = fixture(t)
  const date = '2023-06-12T01:07:23Z'
  const day = localDay(new Date(date))
  const plist = join(root, 'company.thebrowser.Browser.plist')
  const xml = (value: string) =>
    Buffer.from(
      '<plist><dict><key>localSignupDate</key>' +
        value +
        '<key>lastUserAuthenticationDate</key><date>2024-07-14T01:07:23Z</date>' +
        '<key>account</key><dict><key>localSignupDate</key><date>2020-03-20T13:02:11Z</date></dict>' +
        '</dict></plist>',
    )
  const binary = Buffer.from(
    'YnBsaXN0MDDRAQJfEA9sb2NhbFNpZ251cERhdGUzQcUbU6WAAAAICx0AAAAAAAABAQAAAAAAAAADAAAAAAAAAAAAAAAAAAAAJg==',
    'base64',
  )
  assert.equal(decodePreferences(binary).cardDate, day)
  for (const value of [
    '<string>' + date + '</string>',
    '<real>711119243</real>',
    '<date>2022-02-31T12:00:00Z</date>',
    '<date>2024-05-01T12:00:00Z</date>',
    '<date>1970-01-01T00:00:00Z</date>',
    '<dict><key>date</key><date>' + date + '</date></dict>',
  ])
    assert.equal(decodePreferences(xml(value), Date.parse('2023-12-01')).cardDate, undefined)
  assert.throws(
    () =>
      decodePreferences(
        xml('<date>' + date + '</date><key>localSignupDate</key><date>' + date + '</date>'),
      ),
    /valid Arc preferences/,
  )
  writeFileSync(plist, xml('<date>' + date + '</date>'))
  const before = hash()
  const plan = read()
  assert.equal(plan.preview.card, undefined)
  assert.equal(plan.preview.cardDate, day)
  assert.equal(plan.preview.counts.cardDate, 1)
  assert.equal(plan.preview.defaults.includes('cardDate'), false)
  assert.doesNotMatch(JSON.stringify(plan.preview), /01:07:23|2020-03-20|2024-07-14|Authentication/)
  const stage = (on: boolean) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: on ? ['cardDate'] : ['preferences', 'card'],
      reopen: false,
    })
  const original = createWorkspace()
  original.settings.memberSince = '2021-08-03'
  const off = stage(false)
  assert.equal(combine(original, off).settings.memberSince, '2021-08-03')
  assert.equal(off.report.counts.cardDate, undefined)
  const on = stage(true)
  const applied = combine(original, on)
  assert.equal(applied.settings.memberSince, day)
  assert.equal(applied.settings.memberDesign, undefined)
  assert.equal(on.report.counts.cardDate, 1)
  assert.equal(on.report.counts.preferences, undefined)
  assert.ok(!JSON.stringify(on.report).includes(day))
  assert.deepEqual(hash(), before)
})

test('Switch previews card art separately and accepts only known settings without any account identity', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'StorableMembershipCard.json')
  const existing = createWorkspace()
  Object.assign(existing.settings, {
    accountName: 'Local Name',
    memberSince: '2021-08-03',
    memberNickname: 'Earlier',
    memberArt: 5,
  })
  const card = {
    shapeName: 'Shape2',
    paletteNumber: 4,
    title: 'The Birdwatcher',
    createdAt: '2020-06-11',
    name: 'Other Person',
    email: 'private@example.org',
    backgroundBlobInfo: ['private'],
  }
  writeFileSync(path, JSON.stringify({ version: 1, membershipCardState: { _0: card } }))
  const before = hash()
  const plan = read()
  assert.deepEqual(plan.preview.card, { design: { shape: 'Leaf', palette: 4 }, title: card.title })
  assert.equal(plan.preview.counts.card, 1)
  assert.ok(!plan.preview.defaults.includes('card'))
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /private@example|Other Person|2020-06-11|backgroundBlobInfo/,
  )
  const stage = (on: boolean) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: on ? ['card'] : ['preferences'],
      reopen: false,
    })
  const kept = combine(existing, stage(false))
  assert.equal(kept.settings.memberNickname, 'Earlier')
  assert.equal(kept.settings.memberDesign, undefined)
  const bundle = stage(true)
  const next = combine(existing, bundle)
  assert.equal(next.settings.memberNickname, card.title)
  assert.equal(next.settings.memberArt, 5)
  assert.deepEqual(next.settings.memberDesign, plan.preview.card.design)
  assert.equal(next.settings.accountName, 'Local Name')
  assert.equal(next.settings.memberSince, '2021-08-03')
  assert.equal(bundle.report.counts.card, 1)
  assert.equal(bundle.report.counts.preferences, undefined)
  assert.doesNotMatch(JSON.stringify(bundle.report), /The Birdwatcher|2021-08-03/)
  assert.deepEqual(hash(), before)
})

test('card designs use the four catalog names, drop unsafe titles and reject ambiguous or partial files', (t) => {
  const { root, read } = fixture(t)
  const path = join(root, 'StorableMembershipCard.json')
  const decode = (value: unknown) => {
    writeFileSync(path, JSON.stringify(value))
    return read().preview.card
  }
  for (const [index, shape] of ['Squiggle', 'Leaf', 'Curve', 'Arch'].entries()) {
    const item = { shapeName: 'Shape' + (index + 1), paletteNumber: index + 5, title: 'bad\u202etitle' }
    assert.deepEqual(decode({ value: item }), { design: { shape, palette: index + 5 } })
    assert.deepEqual(decode(item), { design: { shape, palette: index + 5 } })
    assert.equal(decode({ ...item, paletteNumber: 9 }), undefined)
    assert.equal(decode({ ...item, shapeName: 'Unknown' }), undefined)
    assert.equal(decode({ ...item, membershipCardState: { ...item, paletteNumber: 1 } }), undefined)
    assert.equal(decode({ unrelated: item }), undefined)
  }
})
test('Switch keeps extra settings independent, limits keys to the reviewed file and preserves old Shift-click choices', (t) => {
  const { root, read, store } = fixture(t)
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    `<plist version="1.0"><dict>
  <key>autoPIPOnAppSwitchDisabled</key><false/>
  <key>gptSiteSearchEnabled</key><true/>
  <key>arcMaxAutoOptInEnabled</key><true/>
  <key>disableShiftClickToOpenLinksInModal</key><true/>
  <key>themeToCSSSharingAllowed</key><true/>
  <key>globalLittleBrowserHotkeyEnabled</key><false/>
  <key>instantLinksEnabled</key><false/>
  <key>saveCaptureToLibrary</key><true/>
  <key>hoverCardsEnabled</key><true/>
  <key>automaticallyUpdateArc</key><true/>
  <key>unknown</key><true/>
  </dict></plist>`,
  )
  const src = read()
  assert.deepEqual(src.preview.optional, {
    values: {
      chatGPT: true,
      saveCaptureToLibrary: true,
      pictureOnAppSwitch: true,
      maxAutoOptIn: true,
      shiftPeek: false,
      shareTheme: true,
      globalLittle: false,
      hoverCards: true,
      autoCheckUpdates: true,
    },
    inferredShift: true,
  })
  const base: SwitchChoice = {
    ticket: src.preview.ticket,
    profiles: [src.profiles[0].id],
    categories: ['preferences'],
    reopen: false,
  }
  const defaultSettings = prepareSwitch(src, base).settings
  assert.equal(defaultSettings.instantLinks, false)
  for (const name of Object.keys(src.preview.optional!.values))
    assert.ok(!Object.hasOwn(defaultSettings, name))
  const bundle = prepareSwitch(src, {
    ...base,
    categories: [],
    optional: [
      'shareTheme',
      'chatGPT',
      'shiftPeek',
      'pictureOnAppSwitch',
      'saveCaptureToLibrary',
      'autoCheckUpdates',
    ],
  })
  assert.deepEqual(bundle.settings, {
    autoCheckUpdates: true,
    shareTheme: true,
    chatGPT: true,
    shiftPeek: false,
    pictureOnAppSwitch: true,
    saveCaptureToLibrary: true,
  })
  const merged = combine(store.data, bundle)
  assert.equal(merged.settings.shareTheme, true)
  assert.equal(merged.settings.autoCheckUpdates, true)
  assert.equal(merged.settings.pictureOnAppSwitch, true)
  assert.equal(merged.settings.saveCaptureToLibrary, true)
  assert.equal(merged.settings.shiftPeek, false)
  assert.equal(merged.settings.chatGPT, true)
  assert.equal(merged.settings.maxAutoOptIn, false)
  assert.equal(merged.settings.hoverCards, false)
  for (const optional of [
    ['shareTheme', 'shareTheme'],
    ['instantLinks'],
    ['__proto__'],
    ['unknown'],
    true,
    'chatGPT',
  ])
    assert.throws(
      () => prepareSwitch(src, { ...base, optional: optional as SwitchChoice['optional'] }),
      /additional Arc settings/,
    )
})

test('global Little Arc import binds only at publication and rolls back a failed save', async (t) => {
  const { home, lib, store, stage } = fixture(t)
  const calls: unknown[] = []
  const selected: Partial<SwitchChoice> = { categories: [], optional: ['globalLittle'] }
  const failed = stage(selected)
  const publish = store.publishSwitch
  store.publishSwitch = () => {
    throw Error('Storage unavailable')
  }
  assert.throws(
    () =>
      failed.tx.finish((enabled) => {
        calls.push(enabled)
        return (saved) => calls.push(saved ? 'enabled' : 'released')
      }),
    /Storage unavailable/,
  )
  store.publishSwitch = publish
  assert.deepEqual(calls, [true, 'released'])
  assert.equal(store.data.settings.globalLittle, false)
  await failed.tx.cancel()
  const fresh = stage(selected)
  const report = fresh.tx.finish((enabled) => {
    calls.push(enabled)
    return (saved) => calls.push(saved ? 'enabled' : 'released')
  })
  assert.equal(report.counts.preferences, 1)
  assert.deepEqual(calls, [true, 'released', true, 'enabled'])
  assert.equal(store.data.settings.globalLittle, true)
  assert.equal(new WorkspaceStore(home).data.settings.globalLittle, true)
  assert.equal(readReport(lib, store.data, report.id)?.id, report.id)
})

test('an unavailable global shortcut leaves local commands intact and does not lose the switch', (t) => {
  const { stage, store } = fixture(t)
  const source = store.data.settings.shortcuts
  const { tx } = stage({ categories: [], optional: ['globalLittle', 'tidyTitles'] })
  const report = tx.finish(() => undefined)
  assert.equal(store.data.settings.globalLittle, false)
  assert.deepEqual(store.data.settings.shortcuts, source)
  assert.equal(store.data.settings.tidyTitles, true)
  assert.equal(report.counts.preferences, 1)
  assert.ok(report.skipped.some((line) => line.includes('Little Arc shortcut')))
})

test('only Profile preferences restore a temporary Picture in Picture pause', (t) => {
  const { root, read } = fixture(t)
  const until = Date.now() + 3600000
  const pause =
    '<key>autoPipDisabledDeadlines</key><dict><key>film.example</key><date>' +
    new Date(until).toISOString() +
    '</date></dict>'
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    localXml.toString().replace('</dict></plist>', pause + '</dict></plist>'),
  )
  const plan = read()
  assert.doesNotMatch(JSON.stringify(plan.preview), /film\.example/)
  const restore = (profile: boolean) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: profile ? ['profile'] : ['preferences'],
      reopen: false,
    }).data.profiles
  for (const p of restore(false)) assert.equal(p.sites['https://film.example'], undefined)
  const profiles = restore(true)
  assert.equal(profiles.length, 2)
  for (const p of profiles)
    for (const scheme of ['http://', 'https://']) {
      assert.deepEqual(p.sites[scheme + 'film.example'], { picturePausedUntil: until })
      assert.equal(p.sites[scheme + 'example.test']?.pictureInPicture, false)
    }
})

test('folder preview reads the global Spaces, Profiles and Favorites even when Little Arc has more tabs', (t) => {
  const { root, read, plan } = fixture(t)
  const file = join(root, 'StorableSidebar.json')
  const source = JSON.parse(readFileSync(file, 'utf8'))
  const tabs = Array.from({ length: 50 }, (_, i) => 'little-' + i)
  const little = {
    spaces: ['small', { title: 'Little Arc', containerIDs: ['unpinned', 'today'] }],
    items: {
      today: { childrenIds: tabs },
      ...Object.fromEntries(
        tabs.map((id) => [id, { data: { tab: { savedURL: 'https://little.example/' + id } } }]),
      ),
    },
  }
  source.sidebar.containers.unshift({ littleBrowser: {} }, little)
  const bytes = JSON.stringify(source)
  writeFileSync(file, bytes)
  const profiles = (value: typeof plan) =>
    value.preview.profiles.map(({ directory, spaces, favorites }) => ({
      directory,
      names: spaces.map((s) => s.name),
      favorites,
    }))
  assert.deepEqual(profiles(read()), profiles(plan))
  assert.equal(readFileSync(file, 'utf8'), bytes)
})

test('unassigned Captures use a reviewed destination, never another selected Profile by accident', (t) => {
  const { plan, choice, hash, before } = fixture(t)
  const [home, studio] = choice.profiles
  const arrange = (patch: Partial<SwitchChoice>) =>
    prepareSwitch(plan, { ...choice, categories: ['media'], archiveTargets: undefined, ...patch })
  const shared = arrange({})
  assert.equal(shared.data.media[0].profileId, home)
  assert.equal(shared.data.media[0].url, url)
  assert.deepEqual(shared.data.media[0].layout, {
    viewport: { width: 1280, height: 720 },
    scroll: { x: 0, y: 441 },
    rect: { x: 20, y: 80, width: 144, height: 144 },
  })
  assert.equal(shared.report.counts.media, 1)
  assert.equal(shared.report.profiles[0].counts.media, 1)
  assert.equal(arrange({ profiles: [studio] }).data.media.length, 0)
  assert.equal(arrange({ captureTarget: null }).data.media.length, 0)
  const custom = arrange({ captureTarget: studio, profiles: [studio] })
  assert.equal(custom.data.media[0].profileId, studio)
  assert.equal(custom.report.profiles[0].counts.media, 1)
  assert.equal(custom.report.counts.media, 1)
  assert.equal(plan.captures[0].data.profileId, undefined)
  assert.throws(() => arrange({ profiles: [studio], captureTarget: home }), /selected Profile/)
  assert.throws(() => arrange({ captureTarget: 'unknown' }), /selected Profile/)
  assert.deepEqual(before, hash())
})

test('Capture assignments respect explicit owners and never follow a path or fetch a source URL', (t) => {
  const { root, read, hash } = fixture(t)
  for (const name of ['two words', 'three', 'four', 'five', 'six'])
    writeFileSync(join(root, 'Captures', name + '.png'), pixel)
  const layout = {
    webContentSize: { width: 900, height: 600 },
    webContentOffset: { x: 3, y: 9 },
    frameRelativeToViewport: { origin: { x: 1, y: 5 }, size: { width: 6, height: 6 } },
  }
  writeFileSync(
    join(root, 'StorableCaptures.json'),
    JSON.stringify({
      items: [
        {
          imagePath: 'file:///Volumes/Missing/two%20words.png',
          title: 'Plain URL',
          profileID: 'Default',
          url,
          captureLayoutInfo: layout,
        },
        {
          imagePath: 'three.png',
          profileID: 'Profile 2',
          title: 'Wrong frame',
          pageURL: url,
          captureLayoutInfo: {
            ...layout,
            frameRelativeToViewport: [
              [1, 0],
              [900, 63],
            ],
          },
        },
        { imagePath: 'four.png', profileID: 'Profile 88', sourceURL: url, title: 'Unknown Profile' },
        {
          imagePath: 'five.png',
          sourceURL: 'https://test:private@journal.example/',
          captureLayoutInfo: layout,
          title: 'No URL',
        },
        { imagePath: 'file:///outside/..%2Fsix.png', sourceURL: url, title: 'Invalid path' },
      ],
    }),
  )
  const before = hash()
  const plan = read()
  const [home, studio] = plan.profiles
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['media'],
    reopen: false,
    captureTarget: studio.id,
  }
  const { data, report } = prepareSwitch(plan, choice)
  assert.equal(report.profiles[0].counts.media, 1)
  assert.equal(report.profiles[1].counts.media, 4)
  assert.equal(report.counts.media, 5)
  assert.equal(data.media.find((i) => i.name === 'Plain URL')?.layout?.scroll.y, 9)
  assert.equal(data.media.find((i) => i.name === 'Plain URL')?.profileId, home.id)
  assert.equal(data.media.find((i) => i.name === 'Wrong frame')?.layout, undefined)
  assert.equal(data.media.find((i) => i.name === 'Wrong frame')?.url, url)
  assert.equal(data.media.find((i) => i.name === 'No URL')?.url, '')
  assert.equal(data.media.find((i) => i.name === 'No URL')?.layout, undefined)
  assert.doesNotMatch(JSON.stringify(data.media), /Unknown Profile|Invalid path|private|Volumes|outside/)
  assert.deepEqual(
    prepareSwitch(plan, { ...choice, profiles: [studio.id], captureTarget: null }).data.media.map(
      (i) => i.name,
    ),
    ['Wrong frame'],
  )
  assert.deepEqual(before, hash())
})

test('Archive preserves matching Notes, web panes, folder links and safe internal pages only with the guided switch', (t) => {
  const { root, read, hash } = fixture(t)
  addArchivedDocuments(root)
  const before = hash()
  const plan = read()
  const {
    ticket,
    profiles: [home, studio],
    archiveGroups,
  } = plan.preview
  assert.equal(home.archiveNotes, 1)
  assert.equal(availableCounts(home, ['notes']).notes, 0)
  assert.equal(availableCounts(home, ['archive', 'notes']).notes, 1)
  assert.equal(home.localFiles, 1)
  assert.equal(home.easels, 1)
  assert.equal(studio.counts.notes, 0)
  const choice: SwitchChoice = {
    ticket,
    profiles: [home.id, studio.id],
    categories: ['archive', 'notes'],
    reopen: false,
    archiveTargets: archiveGroups.map((g) => (g.label === 'Blank Window' ? home.spaces[0].id : null)),
  }
  const { data, report } = prepareSwitch(plan, choice)
  assert.deepEqual(hash(), before)
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /Private shoreline|Sensitive|Local sketch|study|Dunes/,
  )
  assert.doesNotMatch(
    JSON.stringify(plan.archive),
    /Sensitive|restart|ambiguous\.test|file:\/\/|arc:\/\/note\/dunes/,
  )
  assert.equal(report.counts.notes, 1)
  const docs = Object.values(data.docs)
  assert.equal(docs.length, 1)
  assert.ok(
    docs[0].type === 'note' &&
      docs[0].body === 'Private shoreline measurements' &&
      docs[0].profileId === home.id,
  )
  const split = data.archive.find((a) => a.tab.name === 'Coast study')!
  assert.equal(split.profileId, home.id)
  assert.equal(split.tab.axis, 'vertical')
  assert.deepEqual(split.tab.weights, [0.38, 0.62])
  assert.deepEqual(
    split.tab.pages.map((p) => p.url),
    ['https://guide.test/shore', 'arc://note/' + docs[0].id],
  )
  assert.equal(split.tab.activePage, split.tab.pages[1].id)
  assert.ok(data.archive.some((a) => a.tab.pages[0].url === 'arc://settings/privacy'))
  const drawer = data.archiveFolders!.find((row) => row.name === 'Scraps')!
  const inside = data.archive
    .filter((row) => row.from.folderId === drawer.id)
    .sort((a, b) => a.from.index! - b.from.index!)
  assert.deepEqual(
    inside.map((row) => row.tab.pages[0].title),
    ['Travel notes', 'Moodboard', 'Local sketch.txt'],
  )
  assert.equal(inside[2].tab.name, undefined)
  const links = remainingDocuments(data, home.id)
  assert.equal(links.length, 4)
  assert.ok(links.every((link) => link.where === 'Archive'))
  const studioLinks = remainingDocuments(data, studio.id)
  assert.equal(studioLinks.length, 1)
  assert.equal(studioLinks[0].source, 'dunes')
  assert.notEqual(studioLinks[0].id, docs[0].id)
  const unassigned = links.find((link) => link.source === 'dunes')!
  assert.notEqual(unassigned.id, docs[0].id)
  assert.notEqual(unassigned.id, studioLinks[0].id)
  const file = links.find((link) => link.type === 'file')!
  const address = fileAddress(uid(), 'Sketch.txt')
  assert.ok(reconnectLocalFile(data, home.id, file.id, address))
  assert.equal(inside[2].tab.pages[0].url, address)
  assert.equal(remainingDocuments(data, home.id).length, 3)
  assert.equal(restore(data, split.id, studio.spaces[0].id, 'library', studio.id), undefined)
  const result = restore(data, split.id)!
  assert.equal(tabById(data, result)?.pages[1].url, 'arc://note/' + docs[0].id)
  validateWorkspace(data)

  const plain = readArchivedTabs(readFileSync(join(root, 'StorableArchiveItems.json'), 'utf8'))
  assert.doesNotMatch(
    JSON.stringify(plain),
    /arc:\/\/(?:note|easel|file|settings)\/|Sensitive|Local sketch/,
  )
})

test('Archive and Notes choices are independent and archive links share a pin only in the same Profile', (t) => {
  const { root, read } = fixture(t)
  addArchivedDocuments(root)
  addDocumentFixture(root)
  const source = read()
  const [home, studio] = source.profiles
  const options: SwitchChoice = {
    ticket: source.preview.ticket,
    profiles: [home.id],
    categories: ['notes'],
    reopen: false,
  }
  const active = prepareSwitch(source, options)
  const both = prepareSwitch(source, { ...options, categories: ['notes', 'archive'] })
  assert.equal(active.report.counts.notes, 1)
  assert.equal(both.report.counts.notes, 2)
  assert.equal(active.data.archive.length, 0)
  assert.doesNotMatch(JSON.stringify(active.data), /Dunes|Private shoreline|Local sketch/)
  const pending = remainingDocuments(both.data, home.id)
  assert.equal(pending.length, 3)
  for (const source of ['online', 'sample-board']) {
    const ref = pending.find((link) => link.source === source)!
    assert.notEqual(ref.where, 'Archive')
    const url = 'arc://' + ref.type + '/' + ref.id
    assert.ok(both.data.archive.some((row) => row.tab.pages.some((p) => p.url === url)))
    assert.ok(
      Object.values(both.data.items).some((t) => t.kind === 'tab' && t.pages.some((p) => p.url === url)),
    )
  }
  const links = prepareSwitch(source, { ...options, categories: ['archive'] })
  assert.equal(Object.keys(links.data.docs).length, 0)
  assert.ok(!links.report.counts.notes)
  assert.ok(
    remainingDocuments(links.data, home.id).some((r) => r.source === 'dunes' && r.where === 'Archive'),
  )
  const other = prepareSwitch(source, {
    ...options,
    profiles: [studio.id],
    categories: ['archive', 'notes'],
  })
  assert.doesNotMatch(JSON.stringify(other.data), /Private shoreline|Coast study|First line/)
  assert.equal(Object.keys(other.data.docs).length, 0)
})

test('saved Live Folder cards require the original Profile, the exact pin and a separate choice', (t) => {
  const { root, read, hash } = fixture(t)
  addSavedPulls(root)
  const before = hash()
  const source = read()
  const {
    ticket,
    profiles: [home, studio],
    defaults,
  } = source.preview
  assert.equal(studio.counts.pulls, 2)
  assert.ok(!home.counts.pulls)
  assert.ok(!defaults.includes('pulls'))
  assert.doesNotMatch(
    JSON.stringify(source.preview),
    /hidden-viewer|Prepare the guide|wrong-owner|desktop|Private conversation|private-job|Mac desktop/,
  )
  const base: SwitchChoice = { ticket, profiles: [studio.id], categories: ['pulls'], reopen: false }
  const ordinary = prepareSwitch(source, { ...base, categories: [] }).data
  assert.doesNotMatch(JSON.stringify(ordinary), /savedPull|Prepare the guide|hidden-viewer/)
  const { data, report } = prepareSwitch(source, base)
  assert.equal(report.counts.pulls, 2)
  const group = Object.values(data.items).find((t) => t.kind === 'folder' && t.pendingGitHub)
  assert.ok(group?.kind === 'folder')
  assert.ok(!group.github)
  const [entry, mine, manual] = group.children.map((id) => tabById(data, id)!)
  assert.equal(entry.pages[0].url, 'https://github.com/sample-org/demo/pull/42')
  assert.equal(entry.name, 'Original')
  assert.equal(entry.unread, true)
  assert.equal(entry.pull, undefined)
  assert.equal(sidebarPull(data, entry, studio.id)?.author, 'lee')
  assert.equal(sidebarPull(data, mine, studio.id)?.author, 'dan')
  assert.equal(sidebarPull(data, entry, home.id), undefined)
  assert.equal(mine.pages[0].url, 'https://github.com/sample-org/demo/pull/43')
  assert.equal(mine.pages[0].title, 'My change')
  assert.equal(mine.pages[0].muted, true)
  assert.equal(mine.savedPull?.mine, true)
  assert.equal(mine.savedPull?.state, 'draft')
  assert.equal(mine.savedPull?.number, 43)
  assert.equal(mine.savedPull?.decision, 'approved')
  assert.equal(mine.savedPull?.myDecision, 'commented')
  assert.equal(mine.savedPull?.stackSize, 4)
  assert.equal(mine.savedPull?.unresolved, true)
  assert.doesNotMatch(JSON.stringify(data), /private-source-branch/)
  assert.equal(sidebarPull(data, manual, studio.id), undefined)
  assert.equal(entry.savedPull?.decision, 'changesRequested')
  assert.deepEqual(entry.savedPull?.checks, {
    passed: 6,
    failed: 2,
    waiting: 0,
    failures: ['Mac desktop', 'Release tests'],
  })
  assert.deepEqual(entry.savedPull?.stats, { additions: 98, deletions: 21, files: 7 })
  assert.doesNotMatch(
    JSON.stringify(data),
    /hidden-viewer|wrong-owner|Private conversation|private-job|ci\.test/,
  )
  const copied = duplicate(data, entry.id)!
  assert.ok(!tabById(data, copied)?.savedPull)
  assert.ok(moveItems(data, [entry.id], { spaceId: data.spaces[0].id, zone: 'pinned' }))
  assert.ok(!tabById(data, entry.id)?.savedPull)
  validateWorkspace(data)
  assert.deepEqual(hash(), before)
})

test('only a canonical URL ID in a GitHub Live Folder supplies a missing saved address', (t) => {
  const { root, read } = fixture(t)
  const { cache } = addSavedPulls(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const rows = raw.sidebar.containers[1].items
  const url = 'https://github.com/Sample-Org/Demo/pull/43'
  const pin = (liveItemID: unknown, fields: object = {}) => ({
    data: { tab: { liveItemID, savedTitle: 'Live pin', ...fields } },
  })
  rows.mine = pin({ url: url + '/' })
  rows.pull.data.tab.liveItemID = { url }
  const rejected = [
    { placeholder: url },
    { url, placeholder: 'opaque' },
    { url: { _0: url, other: url } },
    { _0: { url }, other: 'opaque' },
    { url: [url] },
    url,
    ...[
      url + '?ref=tracking',
      url + '#comment',
      url + '/files',
      url + '/checks',
      url + ' ',
      url + '\n',
      url.replace('github.com', 'user@github.com'),
      url.replace('github.com', 'github.com.evil.example'),
      url.replace('github.com', 'github.com:443'),
      url.replace('/pull/', '/secret/../pull/'),
      url.replace('https:', 'http:'),
      url.replace('/43', '/043'),
      'javascript:alert(1)',
    ].map((url) => ({ url })),
  ]
  for (const [i, id] of rejected.entries()) {
    rows['reject' + i] = pin(id)
    rows.prs.childrenIds.push('reject' + i)
  }
  rows.unsafe = pin({ url }, { savedURL: 'data:text/plain,ignored' })
  rows.prs.childrenIds.push('unsafe')
  for (const [i, dataSource] of [
    { github: {}, gitlab: {} },
    { github: [] },
    { github: 'false' },
    { gitlab: {} },
    undefined,
    null,
  ].entries()) {
    rows.board.childrenIds.push('other' + i)
    rows['other' + i] = {
      data: { list: dataSource === null ? {} : { automaticLiveFolderData: { dataSource } } },
      title: 'Folder ' + i,
      childrenIds: ['loose' + i],
    }
    rows['loose' + i] = pin({ url })
  }
  writeFileSync(file, JSON.stringify(raw))
  // A missing cache or declining saved previews must not cost us a sidebar pin.
  writeFileSync(cache, '{}')
  const source = read()
  const { data } = prepareSwitch(source, {
    ticket: source.preview.ticket,
    profiles: [source.profiles[1].id],
    categories: [],
    reopen: false,
  })
  const folder = Object.values(data.items).find((t) => t.kind === 'folder' && t.name === 'Code Review')
  assert.ok(folder?.kind === 'folder' && !folder.github)
  assert.deepEqual(
    folder.children.map((id) => tabById(data, id)!.pages[0].url),
    ['https://github.com/sample-org/demo/pull/42', url, 'https://github.com/sample-org/demo/pull/44'],
  )
  const pins = Object.values(data.items).filter(
    (t) => t.kind === 'tab' && t.pages[0].title === 'Live pin',
  )
  assert.equal(pins.length, 1)
  assert.doesNotMatch(JSON.stringify(data), /savedPull|liveItemID|opaque|tracking/)
})

test('a stale, duplicated or mismatched GitHub cache never changes the pins or authorizes a feed', (t) => {
  const { root, read } = fixture(t)
  const { cache, items, state } = addSavedPulls(root)
  const check = (body: unknown, expected: number) => {
    writeFileSync(cache, JSON.stringify(body))
    const source = read()
    const studio = source.profiles[1]
    assert.equal(studio.summary.counts.pulls ?? 0, expected)
    const { data } = prepareSwitch(source, {
      ticket: source.preview.ticket,
      profiles: [studio.id],
      categories: ['pulls'],
      reopen: false,
    })
    const group = Object.values(data.items).find((t) => t.kind === 'folder' && t.pendingGitHub)
    assert.ok(group?.kind === 'folder' && !group.github)
    assert.equal(group.children.length, 3)
  }
  const owner = state.liveDataPerProfile[2]
  const live = (entries: unknown[]) => ({ version: 1, liveDataPerProfile: [owner, { items: entries }] })
  check({ ...state, version: 99 }, 0)
  for (const ambiguous of [
    { custom: { _0: { directoryBasename: 'Profile 2' } }, default: false },
    { custom: { directoryBasename: 'Profile 2' }, directoryBasename: 'Profile 2' },
    { directoryBasename: 'Profile 2', profileID: 'Default' },
    { directoryBasename: 'Profile 2 ' },
  ])
    check({ version: 1, liveDataPerProfile: [ambiguous, { items }] }, 0)
  const bot = JSON.parse(JSON.stringify(items[1]))
  bot.data.github.pullRequest.author = { login: 'dependabot[bot]' }
  check(live([items[0], bot]), 1)
  check({ ...state, liveDataPerProfile: [...state.liveDataPerProfile, owner, { items }] }, 0)
  check(live([...items, items[0], items[1]]), 1)
  check(live([items[0], items[3]]), 0)
  check(live([items[0], items[1], items[2]]), 0)
  for (const change of [
    ...[
      '',
      '0',
      '0042',
      '42.0',
      '+42',
      '42e0',
      '42 ',
      ' 42',
      '43',
      42.3,
      true,
      [42],
      '42\n',
      '42/commits',
    ].map((number) => ({ number })),
    { number: 43 },
    { repo: { owner: 'different', name: 'demo', provider: 'github' } },
    { author: 'https://test.example/' },
    { status: 'invalid' },
  ]) {
    const entry = JSON.parse(JSON.stringify(items[1]))
    Object.assign(entry.data.github.pullRequest, change)
    check(live([items[0], entry]), 0)
  }
})

test('saved pulls follow a folder in the same Profile and stay out of Archive and other Profiles', (t) => {
  const { root, read } = fixture(t)
  addSavedPulls(root)
  const source = read()
  const {
    ticket,
    profiles: [home, studio],
  } = source.preview
  const { data } = prepareSwitch(source, {
    ticket,
    profiles: [home.id, studio.id],
    categories: ['pulls'],
    reopen: false,
  })
  const group = Object.values(data.items).find((t) => t.kind === 'folder' && t.pendingGitHub)
  assert.ok(group?.kind === 'folder')
  const [pin] = group.children
  const old = locate(data, group.id)!.spaceId
  const other = data.spaces.find((s) => s.profileId === home.id)!
  const next = newSpace('Review', studio.id)
  data.spaces.push(next)
  assert.ok(moveItems(data, [group.id], { spaceId: next.id, zone: 'pinned' }))
  assert.ok(tabById(data, pin)?.savedPull)
  assert.notEqual(old, next.id)
  const switched = structuredClone(data)
  changeProfile(switched, next.id, home.id)
  assert.equal(tabById(switched, pin)?.savedPull, undefined)
  validateWorkspace(switched)
  const closed = structuredClone(data)
  closeItem(closed, pin, next.id, 'removed')
  assert.equal(closed.archive[0].tab.id, pin)
  assert.equal(closed.archive[0].tab.savedPull, undefined)
  assert.ok(moveItems(data, [group.id], { spaceId: other.id, zone: 'pinned' }))
  assert.ok(tabById(data, pin))
  assert.equal(tabById(data, pin)?.savedPull, undefined)
  validateWorkspace(data)
})

test('reconnected public results update only Arc live cards, preserving original pins even when closed', (t) => {
  const { root, read } = fixture(t)
  addSavedPulls(root)
  const source = read()
  const {
    ticket,
    profiles: [, studio],
  } = source.preview
  const { data } = prepareSwitch(source, {
    ticket,
    profiles: [studio.id],
    categories: [],
    reopen: false,
  })
  const folder = Object.values(data.items).find((t) => t.kind === 'folder' && t.pendingGitHub)
  assert.ok(folder?.kind === 'folder')
  const original = [...folder.children]
  const [one, mine, manual] = original.map((id) => tabById(data, id)!)
  const contents = structuredClone(one)
  assert.equal(one.originalPull?.url, 'https://github.com/sample-org/demo/pull/42')
  assert.equal(manual.originalPull, undefined)
  assert.equal(one.savedPull, undefined)
  assert.equal(one.pull, undefined)
  folder.github = { login: 'dan', authors: true, reviews: true }
  delete folder.pendingGitHub
  delete folder.pendingFilters
  const key = feedKey(folder.github)
  const row = (number: number) => ({
    repo: 'sample-org/demo',
    number,
    url: 'https://github.com/sample-org/demo/pull/' + number,
    title: 'Updated ' + number,
    author: 'lee',
    updated: Date.now(),
    comments: 3,
    draft: false,
    review: true,
  })
  assert.ok(syncPulls(data, folder.id, key, [row(44), row(43), row(42)]))
  assert.equal(sidebarPull(data, one, studio.id)?.title, 'Updated 42')
  assert.equal(sidebarPull(data, mine, studio.id)?.title, 'Updated 43')
  assert.equal(sidebarPull(data, manual, studio.id), undefined)
  assert.equal(one.name, 'Original')
  assert.deepEqual(one.pages, contents.pages)
  assert.deepEqual(folder.children, original)
  assert.ok(syncPulls(data, folder.id, key, []))
  assert.deepEqual(folder.children, original)
  assert.equal(one.pull, undefined)
  assert.ok(syncPulls(data, folder.id, key, [row(42)]))
  assert.ok(moveItems(data, [one.id], { spaceId: data.spaces[0].id, zone: 'pinned' }))
  assert.equal(one.originalPull, undefined)
  assert.equal(one.pull, undefined)
  validateWorkspace(data)
})

test('a damaged global sidebar can recover from a dated file without exposing window-only tabs', (t) => {
  const f = fixture(t)
  const file = join(f.root, 'StorableSidebar.json')
  const good = readFileSync(file, 'utf8')
  const dated = 'StorableSidebar.2026-03-11-09-10-12-858.json'
  writeFileSync(join(f.root, dated), good)
  const only = {
    spaces: ['s', { title: 'Window only', containerIDs: ['unpinned', 'today'] }],
    items: {
      today: { childrenIds: ['tab'] },
      tab: { data: { tab: { savedURL: 'https://scope.example/' } } },
    },
  }
  writeFileSync(
    file,
    JSON.stringify({
      sidebar: {
        containers: [
          { global: {} },
          { spaces: [], items: [] },
          { incognito: { _0: 'local' } },
          only,
          { littleBrowser: { _0: 'little' } },
          only,
          { standalone: { _0: 'b' } },
          only,
        ],
      },
    }),
  )
  const before = f.hash()
  const plan = f.read()
  assert.equal(plan.preview.sidebarFile, dated)
  assert.equal(plan.preview.sidebarSource, 'dated')
  assert.doesNotMatch(JSON.stringify(plan.preview), /Window only|scope\.example/)
  assert.throws(
    () =>
      readSource({
        root: f.root,
        standard: '',
        preferences: '',
        ticket: uid(),
        setup: true,
        backupSidebar: file,
      }),
    /no readable Arc sidebar/,
  )
  assert.deepEqual(f.hash(), before)
})

test('only global regular windows supply selected tabs, dates and layout on switch', () => {
  const row = { focusedSpaceID: 'desk', sidebarWidth: 260 }
  const windows = [
    { id: 'private', ...row, style: { standard: { _0: { sidebarContext: { incognito: {} } } } } },
    { id: 'standalone', ...row, style: { standard: { _0: { sidebarContext: { standalone: {} } } } } },
    { id: 'mini', ...row, style: { little: { _0: {} } } },
    { id: 'legacy', ...row, style: 'littleBrowser' },
    { id: 'nested', ...row, style: { standard: { isPrivate: true } } },
    { id: 'wrapped', ...row, contents: { _0: { isIncognito: true } } },
    { id: 'context', ...row, windowContentsState: { contextType: { incognito: {} } } },
    { id: 'main', ...row, style: { standard: { _0: { sidebarContext: { global: {} } } } } },
  ]
  const layout = readLayout({ windows, focusedWindowID: 'private' })
  assert.equal(layout.id, 'main')
  assert.equal(layout.count, 1)
  assert.equal(readLayout({ windows: windows.slice(0, 4) }).count, 0)
})

test('conflicting window IDs and repeated selections cannot supply another window’s focus', () => {
  const clean = { id: 'editor', focusedSpaceID: 'first', focusedItemID: 'writing' }
  const guest = { id: 'guest', focusedSpaceID: 'second', focusedItemID: 'reading' }
  for (const extra of [
    { ...guest, isIncognito: true },
    { ...guest, isPrivate: true },
    { ...guest, id: 'private', windowID: 'guest' },
    { ...guest, id: { rawValue: 'guest' }, style: { standalone: {} } },
  ]) {
    const saved = readLayout({ windows: [guest, extra, clean], focusedWindowID: 'guest' })
    assert.deepEqual(
      saved.windows.map((w) => w.id),
      ['editor'],
    )
    assert.equal(saved.active, 'writing')
  }
  for (const lastActiveTabsPerSpace of [
    ['second', 'one', 'second', 'two'],
    ['second', 'one', { rawValue: 'second' }, 'two', 'second', 'three'],
    ['second', 'two', 'orphan'],
  ]) {
    const saved = readLayout({ windows: [{ ...clean, lastActiveTabsPerSpace }] })
    assert.deepEqual([...saved.recent], [['first', 'writing']])
  }
})

test('Blank Windows require consent and stay out of the committed workspace, receipt and Archive', (t) => {
  const { root, hash, read, home, store, lib } = fixture(t)
  const studio = blankSnapshot('Review', url + 'confidential', business)
  studio.add('second', url + 'second-draft')
  addWindowSidebars(root, [blankSnapshot('Essay', url + 'essay'), studio])
  const folder = join(root, 'SidebarItemsFaviconCache')
  mkdirSync(folder)
  const icon = createHash('md5').update('Review-tab').digest('hex')
  writeFileSync(join(folder, icon), pixel)
  const before = hash()
  const plan = read()
  const [personal, work] = plan.profiles
  assert.equal(plan.layout.windows.length, 1)
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.blankTabs),
    [1, 2],
  )
  assert.equal(plan.preview.defaults.includes('blankWindows'), false)
  const secret = /Draft Review|confidential|second-draft|Draft Essay/
  assert.doesNotMatch(JSON.stringify(plan.preview), secret)
  assert.equal(work.summary.blankIcons, 1)
  const plain = availableCounts(work.summary, ['icons']).icons!
  assert.equal(availableCounts(work.summary, ['icons', 'blankWindows']).icons, plain + 1)
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [work.id],
    categories: ['blankWindows'],
    reopen: false,
  }
  const off = prepareSwitch(plan, { ...choice, categories: ['icons'] })
  assert.equal(off.report.counts.icons ?? 0, plain)
  assert.equal(off.report.counts.blankWindows, undefined)
  assert.deepEqual(off.blankWindows, [])
  const asleep = prepareSwitch(plan, choice)
  assert.equal(asleep.report.counts.blankWindows, 1)
  assert.equal(asleep.blankWindows.length, 1)
  const { blank, layout } = asleep.blankWindows[0]
  assert.equal(layout.sidebarWidth, 276)
  assert.equal(blank.profileId, work.id)
  assert.equal(blank.active, null)
  assert.deepEqual(
    blank.tabs.map((t) => t.pages[0].url),
    [url + 'confidential', url + 'second-draft'],
  )
  assert.ok(blank.tabs.every((t) => t.sleeping && t.pages[0].muted && !t.pages[0].favicon))
  assert.equal(blank.tabs[0].lastActive, base + 73000)
  const awake = prepareSwitch(plan, {
    ...choice,
    profiles: [personal.id, work.id],
    categories: ['blankWindows', 'icons'],
    reopen: true,
  })
  assert.equal(awake.report.counts.blankWindows, 2)
  const restored = awake.blankWindows.find((w) => w.blank.profileId === work.id)!.blank
  assert.equal(restored.active, restored.tabs[0].id)
  assert.ok(restored.tabs[0].pages[0].favicon)
  assert.ok(!restored.tabs[0].sleeping && restored.tabs[1].sleeping)
  const main = awake.data
  const local = separateWorkspace(main, 'blank', work.id, restored)
  assert.equal(local.spaces[0].activeId, restored.active)
  assert.deepEqual(
    local.spaces[0].today,
    restored.tabs.map((t) => t.id),
  )
  assert.deepEqual(separateWorkspace(main, 'incognito', work.id, restored).items, {})
  assert.deepEqual(separateWorkspace(main, 'blank', personal.id, restored).items, {})
  assert.deepEqual(separateWorkspace(main, 'blank', 'unknown', restored).items, {})
  assert.doesNotMatch(JSON.stringify(main), secret)
  const report = new SwitchTransaction(home, store, lib, awake).finish()
  assert.doesNotMatch(JSON.stringify(report), secret)
  const saved = new WorkspaceStore(home)
  assert.doesNotMatch(JSON.stringify(saved.data), secret)
  assert.deepEqual(saved.data.archive, [])
  assert.deepEqual(hash(), before)
  assert.ok(
    readSource({
      root,
      standard: '',
      preferences: '',
      ticket: uid(),
      setup: true,
      backupSidebar: join(root, 'StorableSidebar.json'),
    }).preview.profiles.every((p) => !p.counts.blankWindows),
  )
})

test('Blank Window opener links, split selection and labels use fresh IDs within each window', (t) => {
  const { root, read } = fixture(t)
  const pair = blankSplit('Compare', url)
  const second = blankSnapshot('Other', url + 'other')
  Object.assign(second.tab, { referrerID: pair.left.id })
  addWindowSidebars(root, [pair, second])
  const plan = read()
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [plan.profiles[0].id],
    categories: ['blankWindows'],
    reopen: true,
  }
  const { blankWindows } = prepareSwitch(plan, choice)
  const { blank } = blankWindows[0]
  const [unread, split] = blank.tabs
  assert.equal(blank.active, split.id)
  assert.equal(unread.unread, true)
  assert.equal(unread.sleeping, true)
  assert.equal(unread.referrerId, split.id)
  assert.equal(unread.pages[0].referrerPageId, split.pages[1].id)
  assert.equal(split.pages[1].referrerPageId, split.pages[0].id)
  assert.equal(split.activePage, split.pages[1].id)
  assert.equal(split.pages[0].pane?.name, 'Left panel')
  assert.equal(split.name, 'Both gardens')
  assert.equal(split.pages[1].muted, true)
  assert.equal(split.axis, 'vertical')
  assert.deepEqual(split.weights, [0.4, 0.6])
  assert.ok(!split.sleeping)
  assert.equal(blankWindows[1].blank.tabs[0].referrerId, undefined)
  assert.equal(blankWindows[1].blank.tabs[0].pages[0].referrerPageId, undefined)
  const closed = prepareSwitch(plan, { ...choice, reopen: false }).blankWindows[0].blank
  assert.equal(closed.active, null)
  assert.ok(closed.tabs.every((t) => t.sleeping))
  assert.equal(closed.tabs[1].activePage, closed.tabs[1].pages[1].id)
})

test('Blank Windows restore Today groups, folds and activity within each individual window', (t) => {
  const { root, read } = fixture(t)
  const first = blankWithGroup('First', url)
  const second = blankWithGroup('Second', url + 'other')
  Object.assign(second.window, { expandedItemIDs: [second.group.id] })
  Object.assign(second.split.data, { splitView: {} })
  addWindowSidebars(root, [first, second])
  const plan = read()
  const profile = plan.profiles[0]
  assert.equal(plan.preview.profiles[0].counts.blankWindows, 2)
  assert.doesNotMatch(JSON.stringify(plan.preview), /Garden visits/)
  const staged = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [profile.id],
    categories: ['blankWindows'],
    reopen: false,
  })
  const [a, b] = staged.blankWindows
  const [tab, pair] = a.blank.tabs
  const group = tab.todayGroup!
  assert.equal(group.title, 'Garden visits')
  assert.notEqual(group.id, first.group.id)
  assert.deepEqual(pair.todayGroup, group)
  assert.deepEqual(a.layout.foldedGroups, { [group.id]: true })
  assert.equal(pair.lastActive, base + 88000)
  // Two conflicting visits leave only the creation date for this member.
  assert.equal(tab.lastActive, base + 76000)
  assert.equal(tab.unread, true)
  assert.equal(pair.activePage, pair.pages[1].id)
  assert.equal(b.blank.tabs[1].pages.length, 2)
  assert.notEqual(b.blank.tabs[0].todayGroup?.id, group.id)
  assert.equal(b.layout.foldedGroups, undefined)
  assert.doesNotMatch(JSON.stringify([staged.report, staged.data]), /Garden visits/)
})

test('temporary Today group recovery never traverses private or ambiguous wrappers', (t) => {
  const { root, read } = fixture(t)
  const privateGroup = blankWithGroup('Hidden', url)
  Object.assign(privateGroup.group.data.tabGroup, { isIncognito: true })
  const foreign = blankWithGroup('Foreign', url)
  Object.assign(foreign.group, { profile: business })
  const mixed = blankWithGroup('Mixed', url)
  Object.assign(mixed.group.data, { folder: {} })
  const repeated = blankWithGroup('Repeated', url)
  repeated.section.childrenIds.push(repeated.tab.id)
  const boxed = blankWithGroup('HiddenTag', url)
  Object.assign(boxed.group.data, { tabGroup: { _0: { title: 'Private' }, isPrivate: true } })
  addWindowSidebars(root, [privateGroup, foreign, mixed, repeated, boxed])
  assert.ok(read().preview.profiles.every((p) => !p.counts.blankWindows))
})

test('open Little Arc pages remain separate from Spaces, need consent and follow only the selected source Profile', (t) => {
  const { root, hash, read, home, store, lib } = fixture(t)
  addWindowSidebars(root, [
    littleSnapshot('one', url + 'one'),
    littleSnapshot('two', url + 'two', business),
    littleSnapshot('unsafe', 'file:///tmp/Draft'),
    littleSnapshot('userpass', 'https://user:test@journal.example/title'),
  ])
  const before = hash()
  const plan = read()
  assert.equal(plan.layout.windows.length, 1)
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.counts.littlePages),
    [1, 1],
  )
  assert.equal(plan.preview.defaults.includes('littlePages'), false)
  assert.doesNotMatch(JSON.stringify(plan.preview), /Little (one|two)|Draft|userpass/)
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: [],
    reopen: false,
  }
  const off = prepareSwitch(plan, choice)
  assert.deepEqual(off.data.archive, [])
  assert.deepEqual(
    off.data.spaces.map((s) => s.name),
    ['Fieldwork', 'Client work', 'Reading'],
  )
  const picked = prepareSwitch(plan, {
    ...choice,
    profiles: [choice.profiles[1]],
    categories: ['littlePages'],
  })
  assert.equal(picked.report.counts.littlePages, 1)
  assert.equal(picked.report.counts.archive, undefined)
  assert.equal(picked.data.archive.length, 1)
  const [entry] = picked.data.archive
  assert.equal(entry.tab.pages[0].url, url + 'two')
  assert.equal(entry.tab.pages[0].muted, true)
  assert.equal(entry.reason, 'little')
  assert.equal(entry.profileId, choice.profiles[1])
  assert.equal(entry.from.spaceId, picked.data.spaces[0].id)
  assert.equal(entry.when, base + 73000)
  assert.equal(picked.data.spaces[0].activeId, null)
  const both = prepareSwitch(plan, { ...choice, categories: ['littlePages', 'archive'] })
  assert.equal(both.report.counts.littlePages, 2)
  assert.equal(both.data.archive.filter((entry) => entry.reason === 'little').length, 2)
  assert.ok(both.report.counts.archive)
  assert.deepEqual(
    both.data.archive.map((e) => e.when),
    both.data.archive.map((e) => e.when).sort((a, b) => b - a),
  )
  new SwitchTransaction(home, store, lib, picked).finish()
  const live = new WorkspaceStore(home)
  assert.deepEqual(live.data.archive, JSON.parse(JSON.stringify(picked.data.archive)))
  assert.deepEqual(hash(), before)
  assert.equal(
    readSource({
      root,
      standard: '',
      preferences: '',
      ticket: uid(),
      setup: true,
      backupSidebar: join(root, 'StorableSidebar.json'),
    }).preview.profiles.some((p) => p.counts.littlePages),
    false,
  )
})

test('Blank Window visits need all three choices and an exact window, pane and Profile match', (t) => {
  const { root, hash, read, home, store, lib } = fixture(t)
  const { binding, write } = addWindowVisits(root, url + 'plan', url + 'step', url + 'final', 'split')
  const before = hash()
  const plan = read()
  const [owner] = plan.profiles
  assert.equal(owner.summary.blankNavigation, 1)
  assert.equal(availableCounts(owner.summary, ['history', 'navigation']).navigation, 0)
  assert.equal(availableCounts(owner.summary, ['blankWindows', 'navigation']).navigation, 0)
  const copy = (...categories: SwitchChoice['categories']) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [owner.id],
      categories,
      reopen: false,
    })
  for (const stage of [
    copy('blankWindows', 'navigation'),
    copy('history', 'navigation'),
    copy('blankWindows', 'history'),
    copy('littlePages', 'history', 'navigation'),
  ]) {
    assert.equal(stage.report.counts.navigation, undefined)
    assert.equal(stage.navigation.length, 0)
    assert.equal(stage.blankWindows[0]?.pendingNavigation.size ?? 0, 0)
  }
  const picked = copy('blankWindows', 'history', 'navigation')
  assert.equal(picked.report.counts.navigation, 1)
  assert.equal(picked.navigation.length, 0)
  const [{ blank, pendingNavigation }] = picked.blankWindows
  const [left, right] = blank.tabs[1].pages
  assert.equal(pendingNavigation.size, 1)
  assert.equal(pendingNavigation.get(right.id), undefined)
  const row = pendingNavigation.get(left.id)!
  assert.equal(row.profile, owner.id)
  assert.equal(row.stack.index, 1)
  assert.deepEqual(
    row.stack.entries.map((e) => e.url),
    [url + 'step', url + 'plan', url + 'final'],
  )
  const tx = new SwitchTransaction(home, store, lib, picked)
  tx.stage(owner.id, [...owner.history!.rows()])
  tx.finish()
  assert.equal(lib.navigation(owner.id, left.id, left.url), undefined)
  assert.deepEqual(hash(), before)
  for (const rows of [
    [binding, 31, binding, 31],
    [{ ...binding, browser: { ...binding.browser, contextID: { profile: business } } }, 31],
    [
      { ...binding, browser: { ...binding.browser, contextID: { profile: original, isPrivate: true } } },
      31,
    ],
    [{ ...binding, browser: { ...binding.browser, windowID: 'main' } }, 31],
    [{ ...binding, itemId: 'Travel-pair' }, 31],
    [{ ...binding, itemId: 'Travel-right' }, 31],
    [
      binding,
      31,
      { itemId: 'parent', browser: { windowID: 'main', contextID: { profile: original } } },
      31,
    ],
  ]) {
    write(rows)
    assert.ok(
      read().profiles.every((p) => !p.summary.blankNavigation),
      JSON.stringify(rows),
    )
  }
})

test('Little Arc icons and page history follow both category choices and the exact temporary window binding', (t) => {
  const { root, hash, read, home, store, lib } = fixture(t)
  const { binding, write } = addWindowVisits(root)
  const folder = join(root, 'SidebarItemsFaviconCache')
  mkdirSync(folder)
  const icon = createHash('md5').update('Travel-tab').digest('hex')
  writeFileSync(join(folder, icon), pixel)
  const before = hash()
  const plan = read()
  const [owner] = plan.profiles
  assert.equal(owner.summary.littleNavigation, 1)
  assert.equal(owner.summary.littleIcons, 1)
  const copy = (...categories: SwitchChoice['categories']) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [owner.id],
      categories,
      reopen: false,
    })
  const off = copy('history', 'navigation', 'icons')
  assert.equal(off.report.counts.icons, undefined)
  assert.equal(off.report.counts.navigation, undefined)
  assert.equal(off.navigation.length, 0)
  assert.equal(off.data.archive.length, 0)
  const links = copy('littlePages', 'navigation')
  assert.equal(links.report.counts.navigation, undefined)
  assert.equal(links.data.archive[0].tab.pages[0].favicon, undefined)
  const on = copy('history', 'navigation', 'icons', 'littlePages')
  assert.equal(on.report.counts.icons, 1)
  assert.equal(on.report.counts.navigation, 1)
  const page = on.data.archive[0].tab.pages[0]
  assert.equal(page.favicon, 'data:image/png;base64,' + pixel.toString('base64'))
  assert.equal(on.navigation.length, 1)
  assert.equal(on.navigation[0].page, page.id)
  const tx = new SwitchTransaction(home, store, lib, on)
  tx.stage(owner.id, [...owner.history!.rows()])
  tx.finish()
  const stored = lib.navigation(owner.id, page.id, page.url)
  assert.deepEqual(
    stored?.entries.map((item) => item.url),
    [url + 'step', url + 'plan', url + 'final'],
  )
  assert.equal(stored?.index, 1)
  assert.equal(lib.navigation(plan.profiles[1].id, page.id, page.url), undefined)
  assert.deepEqual(hash(), before)
  const contextID = { profile: { initial: {} }, contextType: { normal: {} } }
  write([{ ...binding, browser: { ...binding.browser, contextID } }, 31])
  assert.equal(read().profiles[0].summary.littleNavigation, 1)
  for (const rows of [
    [
      {
        ...binding,
        browser: { ...binding.browser, contextID: { ...contextID, contextType: 'incognito' } },
      },
      31,
    ],
    [{ ...binding, browser: { ...binding.browser, windowID: 'main' } }, 31],
    [{ ...binding, browser: { ...binding.browser, contextID: { profile: business } } }, 31],
    [
      { ...binding, browser: { ...binding.browser, contextID: { profile: original, incognito: true } } },
      31,
    ],
    [{ ...binding, itemId: 'parent' }, 31],
    [binding, 31, binding, 31],
    [
      binding,
      31,
      { itemId: 'parent', browser: { windowID: 'main', contextID: { profile: original } } },
      31,
    ],
  ]) {
    write(rows)
    const home = read().profiles[0]
    assert.equal(home.summary.counts.navigation, 0)
    assert.equal(home.summary.littleNavigation, undefined)
  }
})

test('Switch preserves removed, inactive and explicitly empty Site Search lists per Profile', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'User Data/Profile 2/Web Data')
  const db = new DatabaseSync(path)
  try {
    db.exec('ALTER TABLE keywords ADD COLUMN is_active INTEGER DEFAULT 1')
    const add = db.prepare('INSERT INTO keywords VALUES(?,?,?,0,?)')
    add.run('Inactive', 'git', 'https://inactive.example/?q={searchTerms}', 0)
    add.run('Projects', 'git', 'https://git.example/?q={searchTerms}', 1)
    add.run('Auto', 'git', 'https://auto.example/?q={searchTerms}', 2)
    add.run('Reddit', 'reddit.com', 'https://reddit.com/search/?q={searchTerms}', 2)
  } finally {
    db.close()
  }
  function imported(skip = false) {
    const before = hash()
    const plan = read()
    const { data } = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.preview.profiles.map((p) => p.id),
      categories: skip ? [] : ['profile'],
      reopen: false,
    })
    assert.deepEqual(hash(), before)
    return data.profiles
  }
  const [home, studio] = imported()
  const youtube = (p: typeof home) => p.searches.some((s) => s.keyword === 'youtube.com')
  assert.equal(youtube(home), true)
  assert.deepEqual(
    studio.searches.map((s) => [s.keyword, s.name, !!s.inactive]),
    [
      ['work', 'Studio archive', false],
      ['git', 'Projects', false],
      ['reddit.com', 'Reddit', true],
    ],
  )
  assert.equal(youtube(imported(true)[1]), true)
  const clear = new DatabaseSync(path)
  try {
    clear.exec('DELETE FROM keywords')
  } finally {
    clear.close()
  }
  assert.deepEqual(imported()[1].searches, [])
  const missing = new DatabaseSync(path)
  try {
    missing.exec('DROP TABLE keywords')
  } finally {
    missing.close()
  }
  assert.equal(youtube(imported()[1]), true)
  const invalid = new DatabaseSync(path)
  try {
    invalid.exec('CREATE TABLE keywords(unusable)')
  } finally {
    invalid.close()
  }
  assert.equal(youtube(imported()[1]), true)
})

test('DNS review recognizes only explicit modes and exact public provider templates', () => {
  const match = (mode: unknown, templates?: unknown) =>
    dnsReview({ dns_over_https: { mode, templates } })
  assert.equal(dnsReview({}), undefined)
  assert.equal(match('automatic'), 'automatic')
  assert.equal(match('off', 'https://private.test/secret'), 'off')
  assert.equal(match('automatic', 'https://private.test/secret'), 'custom')
  assert.equal(match('secure'), 'custom')
  assert.equal(match('broken'), undefined)
  for (const { endpoint, id } of dnsProviders) {
    assert.equal(match('secure', endpoint), id)
    for (const extra of [
      endpoint + 'x',
      endpoint + ' ' + endpoint,
      [endpoint],
      { servers: [{ template: endpoint }] },
    ])
      assert.equal(match('secure', extra), 'custom')
  }
})

test('cookie reminders stay with approved Profiles and never carry exception addresses or change settings', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const original = JSON.parse(readFileSync(path, 'utf8'))
  const rules = {
    content_settings: { exceptions: { cookies: { 'https://private.example,*': { setting: 4 } } } },
  }
  const blocked = { cookie_controls_mode: 1 }
  for (const [profile, expected] of [
    [{ cookie_controls_mode: '1' }, undefined],
    [{ cookie_controls_mode: 2 }, undefined],
    [{ default_content_setting_values: { cookies: 1 } }, undefined],
    [{ default_content_setting_values: { cookies: 2 } }, 'rules'],
    [{ default_content_setting_values: { cookies: 4 } }, 'rules'],
    [rules, 'rules'],
    [blocked, 'third-party'],
    [{ ...blocked, ...rules }, 'both'],
  ] as const) {
    writeFileSync(path, JSON.stringify({ ...original, profile }))
    const before = hash()
    const plan = read()
    const studio = plan.preview.profiles.find((p) => p.directory === 'Profile 2')!
    const home = plan.preview.profiles.find((p) => p.directory === 'Default')!
    assert.equal(studio.cookieReview, expected)
    assert.equal(home.cookieReview, undefined)
    const choice: SwitchChoice = {
      ticket: plan.preview.ticket,
      profiles: [home.id, studio.id],
      categories: ['profile'],
      reopen: false,
    }
    const regular = prepareSwitch(plan, choice)
    assert.ok(regular.report.profiles.every((p) => !p.cookieReview))
    const select = (ids: string[], profiles = choice.profiles) =>
      prepareSwitch(plan, { ...choice, profiles, reviewCookieProfiles: ids })
    assert.throws(() => select([home.id]), /cookie settings/)
    assert.throws(() => select([studio.id, studio.id]), /cookie settings/)
    assert.throws(() => select([studio.id], [home.id]), /cookie settings/)
    if (!expected) assert.throws(() => select([studio.id]), /cookie settings/)
    else {
      const reminder = select([studio.id])
      assert.equal(reminder.report.profiles.find((p) => p.id === studio.id)?.cookieReview, expected)
      assert.equal(reminder.report.profiles.find((p) => p.id === home.id)?.cookieReview, undefined)
      assert.deepEqual(reminder.report.counts, regular.report.counts)
      assert.deepEqual(reminder.settings, regular.settings)
      for (const value of [plan.preview, reminder.report, reminder.data, reminder.settings])
        assert.ok(!JSON.stringify(value).includes('private.example'))
    }
    assert.deepEqual(hash(), before)
  }
})

test('the switch can retain a DNS reminder without copying templates or applying a global setting', (t) => {
  const { root, hash, read, plan: original } = fixture(t)
  assert.equal(original.preview.dnsReview, undefined)
  const path = join(root, 'User Data/Local State')
  const state = JSON.parse(readFileSync(path, 'utf8'))
  for (const [template, expected] of [
    [dnsProviders[1].endpoint, 'google'],
    ['https://example.test/secret-token{?dns}', 'custom'],
  ]) {
    writeFileSync(
      path,
      JSON.stringify({ ...state, dns_over_https: { mode: 'secure', templates: template } }),
    )
    const before = hash()
    const plan = read()
    assert.equal(plan.preview.dnsReview, expected)
    const choice: SwitchChoice = {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: ['preferences'],
      reopen: false,
    }
    const regular = prepareSwitch(plan, choice)
    assert.equal(regular.report.dnsReview, undefined)
    const requested = prepareSwitch(plan, { ...choice, reviewDNS: true })
    assert.equal(requested.report.dnsReview, expected)
    assert.deepEqual(requested.report.counts, regular.report.counts)
    assert.deepEqual(requested.settings, regular.settings)
    for (const value of [plan.preview, requested.report, requested.data, requested.settings])
      assert.ok(!JSON.stringify(value).includes(template))
    assert.throws(() => prepareSwitch(plan, { ...choice, reviewDNS: 'custom' as unknown as boolean }))
    assert.deepEqual(hash(), before)
  }
})

test('Switch reads only fixed ad blocker IDs and selected host exceptions, preserving both the source and preview', (t) => {
  const { root, hash, read, plan: original } = fixture(t)
  assert.equal(original.preview.blockLists, undefined)
  const file = join(root, 'BlockList.json')
  const privateText = 'private.feed.invalid'
  const snapshot = {
    version: 3,
    blockListData: { EasyList: { contents: ['https://' + privateText, { text: '##.secret' }] } },
    enabledBlockLists: [
      'de',
      { id: 'EasyList' },
      'AdGuardCookies',
      { id: 'de' },
      'EasyPrivacy',
      { id: privateText },
      { id: 'BCNYBlocklists' },
    ],
    excludedHosts: [
      'IGNORE.invalid',
      'ignore.invalid',
      'keep.invalid',
      '*.invalid',
      'https://' + privateText,
      'user@' + privateText,
      'mixed.invalid:8000',
    ],
    blockListsPerProfile: ['Default', ['CookieMonster']],
    excludedDomains: ['Default', [privateText]],
  }
  writeFileSync(file, JSON.stringify(snapshot))
  const before = hash()
  const plan = read()
  const saved = { ids: ['ads', 'trackers', 'adguard', 'de'], skipped: 2 }
  assert.deepEqual(plan.preview.blockLists, saved)
  assert.deepEqual(plan.preview.blockExceptions, ['ignore.invalid', 'keep.invalid'])
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: ['preferences', 'profile'],
    reopen: false,
  }
  const ordinary = prepareSwitch(plan, choice)
  assert.equal(ordinary.report.blockLists, undefined)
  const requested = prepareSwitch(plan, {
    ...choice,
    reviewBlockLists: true,
    blockExceptions: ['ignore.invalid'],
  })
  assert.deepEqual(requested.report.blockLists, saved)
  assert.deepEqual(requested.settings, ordinary.settings)
  assert.equal(requested.report.blockExceptionCount, 1)
  for (const p of requested.data.profiles) {
    for (const scheme of ['http://', 'https://']) {
      assert.equal(p.sites[scheme + 'ignore.invalid'].blockAds, false)
      assert.equal(p.sites[scheme + 'keep.invalid'], undefined)
      assert.equal(p.sites[scheme + 'more.ignore.invalid'], undefined)
    }
  }
  assert.ok(!JSON.stringify(requested.report).includes('ignore.invalid'))
  assert.ok(!JSON.stringify(prepareSwitch(plan, choice).data).includes('ignore.invalid'))
  for (const area of [plan.preview, requested.data, requested.report, requested.settings]) {
    assert.ok(!JSON.stringify(area).includes(privateText))
    assert.ok(!JSON.stringify(area).includes('##.secret'))
  }
  for (const invalid of [['unseen.invalid'], ['ignore.invalid', 'ignore.invalid'], '*']) {
    assert.throws(() => prepareSwitch(plan, { ...choice, blockExceptions: invalid as string[] }))
  }
  assert.throws(() => prepareSwitch(plan, { ...choice, reviewBlockLists: 1 as unknown as boolean }))
  assert.deepEqual(hash(), before)
})

test('only an explicit empty filter set proposes turning off all blocking', (t) => {
  const { root } = fixture(t)
  const read = (raw: unknown) => {
    writeFileSync(join(root, 'BlockList.json'), JSON.stringify(raw))
    return readBlockLists(new SourceFolder(root))
  }
  for (const enabledBlockLists of [
    null,
    undefined,
    {},
    false,
    ['BCNYBlocklists'],
    [{ id: 'ads' }],
    ['constructor'],
    Array(257).fill('EasyList'),
  ]) {
    assert.deepEqual(read({ enabledBlockLists }), {})
  }
  assert.deepEqual(
    read({ blockListsPerProfile: ['Default', []], excludedDomains: ['Default', ['example.org']] }),
    {},
  )
  assert.deepEqual(read({ enabledBlockLists: [] }), { blockLists: { ids: [], skipped: 0 } })
  assert.deepEqual(read({ enabledBlockLists: ['CookieMonster', 'AdGuardCookies'] }), {
    blockLists: { ids: ['fanboy', 'adguard'], skipped: 0 },
  })
})

test('Profile order follows the complete Mac list without changing Space order or assigning a different Profile', (t) => {
  const { root, choice, read, hash, home, store, lib } = fixture(t)
  const plist = join(root, 'company.thebrowser.Browser.plist')
  const state = join(root, 'User Data', 'Local State')
  const local = JSON.parse(readFileSync(state, 'utf8'))
  local.profile.profiles_order = ['Default', 'Profile 2']
  writeFileSync(state, JSON.stringify(local))
  const saved = Buffer.from(JSON.stringify([business, original])).toString('base64')
  writeFileSync(
    plist,
    '<plist version="1.0"><dict><key>profileOrdering</key><data>' + saved + '</data></dict></plist>',
  )
  const before = hash()
  const plan = read()
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.name),
    ['Studio', 'Home'],
  )
  assert.deepEqual(
    plan.profiles.map((p) => p.directory),
    ['Profile 2', 'Default'],
  )
  const bundle = prepareSwitch(plan, {
    ...choice,
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id).reverse(),
    categories: ['profile', 'layout'],
    archiveTargets: undefined,
  })
  const tx = new SwitchTransaction(home, store, lib, bundle)
  const report = tx.finish()
  const { profiles, spaces, lastSpaceId } = new WorkspaceStore(home).data
  assert.deepEqual(
    profiles.map((p) => p.name),
    ['Studio', 'Home'],
  )
  assert.deepEqual(
    report.profiles.map((p) => p.id),
    profiles.map((p) => p.id),
  )
  assert.deepEqual(
    spaces.map((s) => s.name),
    ['Fieldwork', 'Client work', 'Reading'],
  )
  const [studio, homeProfile] = profiles
  assert.deepEqual(
    spaces.map((s) => s.profileId),
    [homeProfile.id, studio.id, homeProfile.id],
  )
  assert.equal(lastSpaceId, spaces[1].id)
  assert.equal(homeProfile.favorites.length, 1)
  assert.equal(studio.engine, 'DuckDuckGo')
  assert.deepEqual(hash(), before)
})

test('incomplete or conflicting Profile preferences cannot create Profiles, hide one or sort by a shortened name', (t) => {
  const { root, read } = fixture(t)
  const state = join(root, 'User Data', 'Local State')
  const local = JSON.parse(readFileSync(state, 'utf8'))
  const inspect = () => read().preview.profiles.map((p) => p.directory)
  const write = (list: unknown[]) => {
    local.profile.profiles_order = list
    writeFileSync(state, JSON.stringify(local))
  }
  write(['Profile 2', 'Default'])
  assert.deepEqual(inspect(), ['Profile 2', 'Default'])
  const plist = join(root, 'company.thebrowser.Browser.plist')
  function saved(value: unknown) {
    const data = Buffer.from(JSON.stringify(value)).toString('base64')
    writeFileSync(
      plist,
      '<plist version="1.0"><dict><key>profileOrdering</key><data>' + data + '</data></dict></plist>',
    )
  }
  saved([{ initial: {} }, business])
  assert.deepEqual(inspect(), ['Default', 'Profile 2'])
  saved([{ _0: 'Default', ...business }, business])
  assert.deepEqual(inspect(), ['Profile 2', 'Default'])
  saved([{ ...business, default: true }, business])
  assert.deepEqual(inspect(), ['Profile 2', 'Default'])
  for (const key of [
    ['Profile 2'],
    ['Profile 2', 'Profile 2'],
    ['Profile 2', 'Missing'],
    ['Studio', 'Home'],
    ['Profile 2', 'Default '],
    ['../Profile 2', 'Default'],
    [business, original],
  ]) {
    write(key)
    assert.deepEqual(inspect(), ['Default', 'Profile 2'])
  }
})

test('damaged ownership can recover selected Spaces into independent quiet Profiles only', (t) => {
  const { root, read, hash, plan: original, home, store, lib } = fixture(t)
  const path = join(root, 'StorableSidebar.json')
  const file = JSON.parse(readFileSync(path, 'utf8'))
  const row = file.sidebar.containers[1]
  row.spaces[5].profileID = business
  row.spaces[3].profile = { default: false }
  row.spaces.push('private-id', {
    title: 'Private reading',
    profile: '../Default',
    isIncognito: true,
    containerIDs: ['pinned', 'unused'],
  })
  row.items.unused = { ...row.items.books, childrenIds: ['never'] }
  row.items.never = { title: 'Secret', data: { tab: { savedURL: 'https://private.example' } } }
  row.items.today.childrenIds.push('local', 'app')
  row.items.local = { data: { tab: { savedURL: 'file:///private/memo.pdf' } } }
  row.items.app = {
    data: { tab: { savedURL: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/panel' } },
  }
  writeFileSync(path, JSON.stringify(file))
  const before = hash()
  const plan = read()
  const candidates = plan.preview.recoverable!
  assert.deepEqual(
    candidates?.map((s) => s.name),
    ['Fieldwork', 'Reading'],
  )
  assert.deepEqual(candidates[0].theme, original.order[0].theme)
  assert.deepEqual(
    candidates.map((s) => [s.pins, s.today, s.folders, s.splits]),
    [
      [1, 2, 2, 1],
      [1, 0, 0, 0],
    ],
  )
  assert.doesNotMatch(JSON.stringify(candidates), /Secret|private|memo|https?:|Campaign brief/)
  const ids = candidates.map((s) => s.id)
  const options = {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: plan.preview.defaults,
    reopen: true,
  }
  const none = prepareSwitch(plan, options)
  assert.ok(!none.data.spaces.some((s) => ids.includes(s.id)))
  const some = prepareSwitch(plan, { ...options, recover: [ids[0]] })
  assert.equal(some.data.spaces[0].name, 'Fieldwork')
  assert.ok(!some.data.spaces.some((s) => s.name === 'Reading'))
  assert.ok(some.data.spaces[1].name === 'Client work')
  const one = some.report.profiles.find((p) => p.recovered)!
  assert.ok(one)
  assert.equal(one.spaceId, ids[0])
  assert.equal(one.folders, 2)
  assert.equal(one.pages, 4)
  assert.deepEqual(one.counts, {})
  assert.equal(some.data.spaces[0].activeId, null)
  assert.ok(!some.data.boosts.some((b) => b.profileId === one.id))
  assert.ok(!some.data.media.some((m) => m.profileId === one.id))
  assert.ok(!some.bookmarks.has(one.id))
  assert.ok(!some.choices.has(one.id))
  assert.ok(!some.navigation.some((v) => v.profile === one.id))
  assert.throws(() => prepareSwitch(plan, { ...options, recover: [ids[0], ids[0]] }))
  assert.throws(() => prepareSwitch(plan, { ...options, recover: [uid()] }))
  assert.throws(() =>
    prepareSwitch(plan, {
      ...options,
      recover: [ids[0]],
      archiveTargets: plan.preview.archiveGroups.map(() => ids[0]),
    }),
  )
  const result = prepareSwitch(plan, { ...options, profiles: [], recover: ids })
  const { data } = result
  assert.deepEqual(
    data.spaces.map((s) => s.name),
    ['Fieldwork', 'Reading'],
  )
  assert.deepEqual(
    data.spaces.map((s) => s.icon),
    ['🍊', ''],
  )
  assert.deepEqual(data.spaces[0].theme, original.order[0].theme)
  assert.deepEqual(
    data.spaces.map((s) => s.profileId),
    data.profiles.map((p) => p.id),
  )
  assert.equal(new Set(data.spaces.map((s) => s.profileId)).size, 2)
  assert.deepEqual(
    data.profiles.map((p) => p.favorites),
    [[], []],
  )
  assert.ok(data.spaces.every((s) => !s.arcSpaceId && !s.activeId))
  const tabs = Object.values(data.items).filter((t) => t.kind === 'tab')
  assert.ok(tabs.every((t) => t.sleeping && t.pages.every((p) => !p.favicon)))
  const split = tabs.find((t) => t.pages.length === 2)!
  assert.equal(split.axis, 'vertical')
  assert.deepEqual(split.weights, [0.4, 0.6])
  assert.doesNotMatch(
    JSON.stringify(data),
    /Secret|My Journal|private\.example|memo\.pdf|Campaign brief|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/,
  )
  assert.deepEqual(result.settings, {})
  assert.equal(result.windows.length, 0)
  assert.equal(result.routes, undefined)
  const report = new SwitchTransaction(home, store, lib, result).finish()
  assert.deepEqual(
    report.profiles.map((p) => p.pages),
    [4, 1],
  )
  assert.deepEqual(
    readReport(lib, store.data)?.profiles.map((p) => p.recovered),
    [true, true],
  )
  assert.deepEqual(hash(), before)
})

test('unreadable Profile keys never attach Spaces, Favorites, Boosts or Captures to another Profile', (t) => {
  const { root, read, hash } = fixture(t)
  const update = (name: string, change: (data: any) => void) => {
    const path = join(root, name + '.json')
    const data = JSON.parse(readFileSync(path, 'utf8'))
    change(data)
    writeFileSync(path, JSON.stringify(data))
  }
  update('StorableSidebar', ({ sidebar }) => {
    const row = sidebar.containers[1]
    row.spaces[1].profile = { custom: { _0: { directoryBasename: 'Profile 2 ' } } }
    row.spaces[3].profile = { default: false }
    row.spaces[5].profile = { _0: { profile: { default: {} } } }
    row.topAppsContainerIDs[2] = { default: true, ...business }
  })
  update('StorableBoostsData', ({ boosts }) => {
    boosts[0].profileID = 'Profile 2'
  })
  update('StorableCaptures', ({ items }) => {
    items[0].profile = { _0: original, custom: business.custom }
  })
  const before = hash()
  const plan = read()
  assert.deepEqual(
    plan.order.map((s) => s.name),
    ['Fieldwork', 'Studio'],
  )
  assert.deepEqual(plan.order[1].pinned, [])
  assert.deepEqual(plan.order[1].today, [])
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.favorites),
    [1, 0],
  )
  assert.match(JSON.stringify(plan.order[0].favorites), /My Journal/)
  assert.doesNotMatch(JSON.stringify(plan.order[0].favorites), /Work dashboard/)
  assert.equal(plan.boosts.length, 0)
  assert.equal(plan.captures.length, 0)
  assert.match(plan.preview.problems.join(' '), /Profile identifiers/)
  assert.deepEqual(hash(), before)
})

test('Little Arc imports only approved sites in selected Profiles and keeps local choices on conflict', (t) => {
  const { root, read, home, store, lib, hash } = fixture(t)
  const plist = join(root, 'company.thebrowser.Browser.plist')
  writeFileSync(
    plist,
    `<plist version="1.0"><dict>
    <key>domainToProfilePreferences</key>
    <dict>
      <key>www.assign.example</key><string>Default</string>
      <key>other.assign.example</key><string>Profile 2</string>
      <key>existing.example</key><string>Profile 2</string>
      <key>refused.example</key><string>Profile 2</string>
      <key>bad.example</key><string>Profile 2 </string>
      <key>unknown.example</key><string>Profile 3</string>
      <key>cannot.example</key><string>Default</string>
      <key>WWW.CANNOT.EXAMPLE</key><string>Profile 2</string>
      <key>https://private.example/path</key><string>Default</string>
      <key>*.broad.example</key><string>Default</string>
      <key>blocked.example:8080</key><string>Default</string>
      <key>other@host.example</key><string>Default</string>
    </dict>
    <key>shouldBypassConfirmLittleBrowserProfileDialog</key><true/>
    <key>shouldBypassConfirmInterProfileMoveDialog</key><false/>
  </dict></plist>`,
  )
  const before = hash()
  const plan = read()
  const [personal, studio] = plan.preview.profiles
  assert.deepEqual(personal.littleSites, ['assign.example'])
  assert.deepEqual(studio.littleSites, ['existing.example', 'other.assign.example', 'refused.example'])
  assert.equal(plan.preview.askLittleProfile, false)
  assert.equal(plan.settings.warnBeforeProfileMove, true)
  assert.match(plan.preview.problems.join(' '), /Little Arc sites/)
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /unknown\.example|cannot\.example|private\.example\/path/,
  )
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [personal.id, studio.id],
    categories: ['preferences'],
    reopen: false,
  }
  const check = (args: Partial<SwitchChoice>) => prepareSwitch(plan, { ...choice, ...args })
  const defaultCopy = check({})
  assert.equal(defaultCopy.littleSites.size, 0)
  assert.equal(defaultCopy.report.askLittleProfile, undefined)
  assert.throws(() => check({ profiles: [studio.id], littleSites: personal.littleSites }), /Little Arc/)
  assert.throws(() => check({ littleSites: ['assign.example', 'assign.example'] }), /Little Arc/)
  assert.throws(() => check({ littleSites: ['unlisted.example'] }), /Little Arc/)
  const approved = check({
    restoreLittlePrompt: true,
    littleSites: ['assign.example', 'other.assign.example', 'existing.example'],
  })
  lib.rememberProfile('https://existing.example/local', 'local')
  const tx = new SwitchTransaction(home, store, lib, approved)
  assert.equal(lib.askLittleProfile, true)
  const report = tx.finish()
  assert.equal(lib.askLittleProfile, false)
  assert.equal(lib.profileForLink('http://www.assign.example/path'), personal.id)
  assert.equal(lib.profileForLink('https://other.assign.example:8443/path'), studio.id)
  assert.equal(lib.profileForLink('https://existing.example/'), 'local')
  assert.equal(lib.profileForLink('https://refused.example/'), undefined)
  assert.equal(lib.profileForLink('https://unknown.example/'), undefined)
  assert.equal(lib.profileForLink('https://extra.assign.example/'), undefined)
  assert.deepEqual(
    report.profiles.map((p) => p.littleSiteCount),
    [1, 1],
  )
  assert.match(report.skipped.join(' '), /Profile choices kept · 1/)
  assert.doesNotMatch(
    JSON.stringify([readReport(lib, store.data), store.data]),
    /assign\.example|existing\.example|refused\.example/,
  )
  assert.deepEqual(hash(), before)
})

test('an unpublished Switch discards Little Arc picks and leaves the local prompt alone', async (t) => {
  const { root, read, home, store, lib } = fixture(t)
  const raw = Buffer.from(JSON.stringify({ 'approved.example': 'Default' })).toString('base64')
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    `<plist version="1.0"><dict>
    <key>domainToProfilePreferences</key><data>${raw}</data>
    <key>shouldBypassConfirmLittleBrowserProfileDialog</key><false/>
  </dict></plist>`,
  )
  const plan = read()
  lib.askLittleProfile = false
  const bundle = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [plan.profiles[0].id],
    categories: [],
    reopen: false,
    restoreLittlePrompt: true,
    littleSites: ['approved.example'],
  })
  assert.equal(bundle.report.askLittleProfile, true)
  const tx = new SwitchTransaction(home, store, lib, bundle)
  t.mock.method(store, 'publishSwitch', () => {
    throw Error('Interrupted publication')
  })
  assert.throws(() => tx.finish(), /Interrupted publication/)
  await tx.cancel()
  assert.equal(lib.profileForLink('https://approved.example/'), undefined)
  assert.equal(lib.askLittleProfile, false)
})

test('Reading List copies only live entries and merges title and read edits within one Profile', (t) => {
  const { root, home, lib, store, hash, read } = fixture(t)
  addReadingLists(root, true)
  const before = hash()
  const plan = read()
  const [homeProfile, studio] = plan.profiles
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.counts.readingList),
    [2, 2],
  )
  assert.ok(plan.preview.defaults.includes('readingList'))
  assert.match(plan.preview.problems.join(' '), /Reading List entries skipped · 4/)
  assert.doesNotMatch(JSON.stringify(plan.preview), /reading\.example|Haru|offline-content/)
  const options = { profiles: [homeProfile.id, studio.id], ticket: plan.preview.ticket, reopen: false }
  const bookmarks = prepareSwitch(plan, { ...options, categories: ['bookmarks'] })
  assert.equal(bookmarks.readingList.size, 0)
  assert.equal(bookmarks.report.counts.readingList, undefined)
  const one = prepareSwitch(plan, { ...options, profiles: [studio.id], categories: ['readingList'] })
  assert.deepEqual([...one.readingList.keys()], [studio.id])
  assert.equal(one.report.counts.readingList, 2)
  const bundle = prepareSwitch(plan, { ...options, categories: ['readingList'] })
  assert.equal(bundle.bookmarks.size, 0)
  assert.equal(bundle.report.counts.readingList, 4)
  assert.doesNotMatch(JSON.stringify(bundle.data), /reading\.example/)
  const tx = new SwitchTransaction(home, store, lib, bundle)
  tx.finish()
  const saved = lib.readingList.query(homeProfile.id)
  assert.deepEqual(
    saved.map((item) => item.url),
    [savedStory, nextStory],
  )
  assert.deepEqual(saved[0], {
    url: savedStory,
    title: 'Haru · 春',
    hasBeenRead: true,
    seen: true,
    creationTime: savedTime,
    lastUpdateTime: savedTime + 2,
    firstReadTime: savedTime + 2,
    titleUpdateTime: savedTime + 3,
    estimatedReadSeconds: 130,
  })
  assert.equal(saved[1].title, 'Sketches')
  assert.equal(saved[1].seen, false)
  assert.doesNotMatch(JSON.stringify(saved), /offline-content|Removed|Unrelated|Invalid state/)
  const other = lib.readingList.get(studio.id, savedStory)!
  assert.equal(other.hasBeenRead, false)
  assert.equal(other.title, 'Work copy')
  assert.equal(lib.history(homeProfile.id).length, 0)
  assert.equal(readReport(lib, store.data)?.counts.readingList, 4)
  lib.clearProfile(studio.id)
  assert.deepEqual(lib.readingList.query(studio.id), [])
  assert.deepEqual(lib.readingList.query(homeProfile.id), saved)
  assert.deepEqual(hash(), before)
})

test('incomplete or interrupted Reading List staging cannot replace a live Profile’s articles', async (t) => {
  const { root, home, store, lib, read } = fixture(t)
  addReadingLists(root)
  const keep = store.data.profiles[0].id
  lib.readingList.add(keep, { url: savedStory, title: 'My copy', hasBeenRead: false })
  const plan = read()
  const id = plan.profiles[0].id
  for (const fail of ['different-count', 'publish', 'resume']) {
    const bundle = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [id],
      categories: ['readingList'],
      reopen: false,
    })
    const tx = new SwitchTransaction(home, store, lib, bundle)
    if (fail === 'different-count') {
      bundle.readingList.get(id)!.pop()
      assert.equal(plan.profiles[0].readingList.length, 2)
      assert.throws(() => tx.finish(), /Reading List/)
    } else {
      const publish = store.publishSwitch
      store.publishSwitch = () => {
        throw Error('No more storage')
      }
      try {
        assert.throws(() => tx.finish(), /No more storage/)
      } finally {
        store.publishSwitch = publish
      }
      assert.equal(lib.readingList.query(id).length, 2)
    }
    if (fail === 'resume') await recoverSwitch(home, store, lib)
    else await tx.cancel()
    assert.equal(lib.readingList.query(id).length, 0)
    assert.equal(lib.readingList.get(keep, savedStory)?.title, 'My copy')
    assert.ok(!store.data.profiles.some((p) => p.id === id))
  }
})

test('a damaged or linked Reading List cannot hide a valid sidebar or another Profile’s list', (t) => {
  const { root, read, temp } = fixture(t)
  const where = addReadingLists(root)
  const path = join(where, '000003.log')
  const good = readFileSync(path)
  const corrupt = Buffer.from(good)
  corrupt[22] ^= 17
  writeFileSync(path, corrupt)
  const damaged = read()
  assert.deepEqual(
    damaged.profiles.map((p) => p.readingList.length),
    [0, 2],
  )
  assert.match(damaged.preview.problems.join(' '), /Reading List.*database/)
  assert.equal(damaged.profiles[0].summary.counts.bookmarks, 1)
  const other = join(temp, 'other.log')
  writeFileSync(other, good)
  rmSync(path)
  symlinkSync(other, path)
  const linked = read()
  assert.equal(linked.profiles[0].readingList.length, 0)
  assert.match(linked.preview.problems.join(' '), /Reading List.*links and special files/)
})

test('Reading List images follow both choices and shared bookmark images only count once', (t) => {
  const { root, home, lib, store, hash, read } = fixture(t)
  addReadingLists(root)
  const { saved, historyIcon } = addWebsiteIcons(root)
  const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
  try {
    const link = db.prepare('INSERT INTO icon_mapping VALUES(?, ?)')
    link.run(savedStory.split('#')[0], 2)
    link.run(nextStory, 1)
  } finally {
    db.close()
  }
  const bookmarks = join(root, 'User Data/Default/Bookmarks')
  const contents = readFileSync(bookmarks, 'utf8').replace('https://notes.example/reading', nextStory)
  writeFileSync(bookmarks, contents)
  const before = hash()
  const plan = read()
  const profile = plan.profiles[0].id
  const bundle = (...categories: SwitchChoice['categories']) =>
    prepareSwitch(plan, {
      profiles: [profile],
      ticket: plan.preview.ticket,
      categories,
      reopen: false,
    })
  assert.equal(bundle('icons').report.counts.icons, 1)
  assert.equal(bundle('icons', 'bookmarks').report.counts.icons, 2)
  assert.equal(bundle('icons', 'readingList').report.counts.icons, 3)
  assert.equal(bundle('icons', 'bookmarks', 'readingList').report.counts.icons, 3)
  assert.equal(bundle('icons', 'bookmarks', 'readingList', 'history').report.counts.icons, 4)
  assert.ok(
    bundle('readingList')
      .readingList.get(profile)!
      .every((row) => !row.icon),
  )
  const staged = bundle('icons', 'readingList')
  const tx = new SwitchTransaction(home, store, lib, staged)
  tx.finish()
  assert.equal(lib.readingList.image(profile, savedStory), saved)
  assert.equal(lib.readingList.image(profile, nextStory), historyIcon)
  assert.doesNotMatch(JSON.stringify(lib.readingList.query(profile)), /data:image/)
  lib.readingList.update(profile, { url: savedStory, title: 'A new title', hasBeenRead: false })
  assert.equal(lib.readingList.image(profile, savedStory), saved)
  lib.readingList.remove(profile, savedStory)
  assert.equal(lib.readingList.image(profile, savedStory), undefined)
  lib.clearProfile(profile)
  assert.equal(lib.readingList.image(profile, nextStory), undefined)
  assert.deepEqual(hash(), before)
})
test('Switch reads active Mac shortcut states and keeps all three shortcut priorities', () => {
  const valid = (keyEquivalent: string, deviceIndependentModifierFlags = 0x140000) => ({
    valid: { _0: { keyEquivalent, deviceIndependentModifierFlags } },
  })
  const shortcut = (identifier: string, state: unknown, priority: string) => ({
    action: { identifier, name: 'Never use source display text' },
    priority: { [priority]: {} },
    source: { userDefined: {} },
    state,
  })
  const prefs = readShortcuts({
    version: 1,
    userOverrides: [
      shortcut('item1', valid('4'), 'promptAfterConsumedByWebView'),
      shortcut('space2', valid('5'), 'low'),
      shortcut('showSidebar', valid('b'), 'overrideWebView'),
      shortcut('openExtensionsPicker', valid('\uf711', 0x800000), 'low'),
      shortcut('newTab', { unset: {} }, 'overrideWebView'),
      shortcut('goBack_Alternate', valid('['), 'low'),
      shortcut('viewLibrary', { conflict: { shortcut: valid('n').valid._0 } }, 'overrideWebView'),
      shortcut('toggleToolbar', { valid: {}, unset: {} }, 'low'),
      shortcut('viewHistory', valid('q', 0x100000), 'overrideWebView'),
      shortcut('newWindow', { valid: { _0: {} } }, 'low'),
      shortcut('unknown', valid('q'), 'low'),
    ],
  })
  assert.deepEqual(prefs.shortcuts, {
    'index:1': 'Mod+Ctrl+4',
    'space:2': 'Mod+Ctrl+5',
    sidebar: 'Mod+Ctrl+B',
    openExtensions: 'F14',
    newTab: '',
    'alternate:back': 'Mod+Ctrl+[',
  })
  assert.deepEqual(prefs.priorities, {
    'index:1': 'both',
    'space:2': 'web',
    sidebar: 'browser',
    openExtensions: 'web',
    'alternate:back': 'web',
  })
  assert.equal(prefs.skipped, 5)
  assert.equal(prefs.labels.length, 6)
  assert.ok(prefs.labels.some((label) => label.includes('Use Both') && label.includes('⌘4')))
  assert.ok(prefs.labels.includes('New Tab — Remove shortcut'))
  assert.ok(!JSON.stringify(prefs).includes('Never use source'))
})

test('Switch previews unassignments before applying swaps and keeps active local and global keys intact', (t) => {
  const { root, hash, read, choice } = fixture(t)
  const custom = (identifier: string, keyEquivalent?: string) => ({
    action: { identifier },
    source: { userDefined: {} },
    priority: 'promptAfterConsumedByWebView',
    state: keyEquivalent
      ? { valid: { _0: { keyEquivalent, deviceIndependentModifierFlags: 0x100000 } } }
      : { unset: {} },
  })
  writeFileSync(
    join(root, 'StorableKeyBindings.json'),
    JSON.stringify({
      userOverrides: [
        custom('newWindow', 't'),
        custom('newTab', 'n'),
        custom('item1'),
        custom('showLittleArc'),
        custom('toggleSidebar', 'w'),
        custom('space3'),
      ],
    }),
  )
  const before = hash()
  const plan = read()
  assert.equal(plan.preview.shortcuts.length, 6)
  assert.ok(!plan.preview.defaults.includes('shortcuts'))
  const bundle = prepareSwitch(plan, {
    ...choice,
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    archiveTargets: undefined,
    categories: ['shortcuts'],
  })
  const existing = createWorkspace()
  existing.settings.globalLittle = true
  existing.settings.shortcuts['index:1'] = 'Mod+Ctrl+1'
  const next = combine(existing, bundle)
  assert.deepEqual(next.settings.shortcuts, {
    'index:1': 'Mod+Ctrl+1',
    newWindow: 'Mod+T',
    newTab: 'Mod+N',
    'space:3': '',
  })
  assert.deepEqual(next.settings.priorities, { newWindow: 'both', newTab: 'both' })
  assert.equal(bundle.report.counts.shortcuts, 3)
  assert.ok(bundle.report.skipped.some((s) => s.includes('global shortcut')))
  assert.deepEqual(hash(), before)
})
test('Switch keeps the numeric keypad distinct from ordinary shortcuts and ignores fn-only equivalents', () => {
  const alt = (keyEquivalent: string, mask = 0x300000) => ({
    shortcut: { keyEquivalent, deviceIndependentModifierFlags: { rawValue: mask } },
    priority: 'overrideWebView',
  })
  const prefs = readShortcuts({
    userOverrides: {
      viewHistory: alt('5'),
      toggleSidebar: alt('+'),
      viewArchive: alt('\x03'),
      item4: alt('\uf702', 0xb00000),
      item5: alt('\uf703', 0x900000),
      item6: alt(' ', 0x900000),
      item7: alt('a', 0x900000),
      item8: alt('+', 0x900000),
      item9: alt('=', 0x100000),
    },
  })
  assert.deepEqual(prefs.shortcuts, {
    history: 'Mod+Numpad5',
    sidebar: 'Mod+NumpadAdd',
    archive: 'Mod+NumpadEnter',
    'index:4': 'Mod+Left',
    'index:5': 'Mod+Right',
    'index:9': 'Mod+=',
  })
  assert.equal(prefs.skipped, 3)
})

test('Switch rejects ambiguous shortcut aliases and unsupported flags without activating fallback keys', () => {
  const alt = (keyEquivalent: string, mask = 0x180000) => ({
    shortcut: { keyEquivalent, deviceIndependentModifierFlags: { rawValue: mask } },
    priority: 'overrideWebView',
  })
  const prefs = readShortcuts({
    userOverrides: {
      toggleSidebar: alt('b'),
      showSidebar: alt('s'),
      viewDownloads: alt('f', 0x180003),
      viewArchive: alt('ı'),
      viewHistory: alt('z', 0x300000),
      space4: { ...alt('t'), state: { conflict: {} } },
      space5: { ...alt('t'), state: null },
      item6: { state: { unset: {} }, source: 'default' },
      item7: { state: { unset: {} }, source: {} },
      item8: alt('y'),
      muteAllTabs: alt('m'),
      unmuteAllTabs: alt('u'),
    },
  })
  assert.deepEqual(prefs.shortcuts, {
    'index:8': 'Mod+Alt+Y',
    muteAll: 'Mod+Alt+M',
    unmuteAll: 'Mod+Alt+U',
  })
  assert.equal(prefs.skipped, 9)
  assert.equal(prefs.labels.length, 3)
})

test('Switch follows the recorded Profile and leaves a private Favorites root untouched', (t) => {
  const { root, hash, read } = fixture(t)
  const file = join(root, 'StorableSidebar.json')
  const source = JSON.parse(readFileSync(file, 'utf8'))
  const container = source.sidebar.containers[1]
  const { items } = container
  items.apps.isPrivate = true
  items.pin.childrenIds.unshift('project')
  items.project.parentID = { rawValue: 'board' }
  writeFileSync(file, JSON.stringify(source))
  const before = hash()
  const plan = read()
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.favorites),
    [0, 1],
  )
  assert.match(plan.preview.problems.join(' '), /conflicting locations/)
  assert.doesNotMatch(JSON.stringify(plan.order.filter((s) => !s.profile)), /Campaign brief|My Journal/)
  assert.match(
    JSON.stringify(plan.order.find((s) => s.profile === 'Profile 2')?.pinned),
    /Campaign brief/,
  )
  assert.deepEqual(hash(), before)
})

test('A repeated Space ID cannot pick a Profile even when only one copy is selected', (t) => {
  const { root, read, choice } = fixture(t)
  const file = join(root, 'StorableSidebar.json')
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  saved.sidebar.containers[1].spaces.push(otherId.toLowerCase(), { title: 'Same ID', profile: original })
  writeFileSync(file, JSON.stringify(saved))
  const plan = read()
  const { profiles, ticket } = plan.preview
  assert.match(plan.preview.problems.join(' '), /conflicting locations/)
  for (const p of profiles) {
    const { data } = prepareSwitch(plan, {
      ...choice,
      ticket,
      profiles: [p.id],
      archiveTargets: undefined,
    })
    assert.ok(!data.spaces.some((s) => s.arcSpaceId === otherId.toLowerCase()))
    assert.ok(!JSON.stringify(data.archive).includes('journal.example/other'))
  }
  assert.equal(plan.preview.archiveGroups.length, 2)
})

test('A private Space never offers its archived pages for another Profile', (t) => {
  const { root, read, hash } = fixture(t)
  const file = join(root, 'StorableSidebar.json')
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  saved.sidebar.containers[1].spaces[1].isIncognito = true
  writeFileSync(file, JSON.stringify(saved))
  const before = hash()
  const plan = read()
  assert.ok(!JSON.stringify(plan.archive).includes('journal.example/other'))
  assert.deepEqual(
    plan.preview.archiveGroups.map((g) => g.label),
    ['Little Arc'],
  )
  assert.deepEqual(hash(), before)
})

test('An older Space assignment cannot move current archived pages into a different Profile', (t) => {
  const { root, temp, choice, hash } = fixture(t)
  const current = JSON.parse(readFileSync(join(root, 'StorableSidebar.json'), 'utf8'))
  current.sidebar.containers[1].spaces[1].profile = original
  const older = 'StorableSidebar.2026-03-11-09-10-12-858.json'
  const backupSidebar = join(root, older)
  writeFileSync(backupSidebar, JSON.stringify(current))
  const before = hash()
  for (const pick of [{ backupSidebar }, { preferredSidebar: older }]) {
    const plan = readSource({
      root,
      standard: join(temp, 'live'),
      preferences: '',
      ticket: uid(),
      setup: true,
      ...pick,
    })
    const { ticket, profiles, archiveGroups } = plan.preview
    const home = profiles.find((p) => p.directory === 'Default')!
    const staged = prepareSwitch(plan, {
      ...choice,
      ticket,
      profiles: [home.id],
      archiveTargets: undefined,
    })
    assert.ok(staged.data.spaces.some((s) => s.name === 'Client work'))
    assert.ok(!JSON.stringify(staged.data.archive).includes('journal.example/other'))
    assert.equal(staged.data.archive.length, 1)
    assert.equal(archiveGroups.length, 2)
    const group = archiveGroups.find((g) => g.label === 'Client work')
    assert.ok(group?.needsChoice)
    const selected = home.spaces.find((s) => s.name === 'Client work')!
    const explicit = prepareSwitch(plan, {
      ...choice,
      ticket,
      profiles: [home.id],
      archiveTargets: archiveGroups.map((g) => (g === group ? selected.id : null)),
    })
    assert.equal(explicit.data.archive.length, 2)
    assert.equal(
      explicit.data.archive.find((t) => t.tab.pages[0].url.endsWith('/other'))?.from.spaceId,
      selected.id,
    )
    assert.match(plan.preview.problems.join(' '), /different Profile/)
  }
  assert.deepEqual(hash(), before)
})

test('Switch previews only the saved graphics choice, with a separate reminder and no automatic change', (t) => {
  const { root, hash, read, plan: original } = fixture(t)
  assert.equal(original.preview.graphicsReview, undefined)
  const path = join(root, 'User Data/Local State')
  const state = JSON.parse(readFileSync(path, 'utf8'))
  for (const enabled of [false, true, 'false', 0, undefined]) {
    writeFileSync(
      path,
      JSON.stringify({
        ...state,
        hardware_acceleration_mode: { enabled, extra: 'extra-renderer-data' },
        hardware_acceleration_mode_previous: !enabled,
        hardware_acceleration_enabled: !enabled,
      }),
    )
    const before = hash()
    const plan = read()
    const expected = typeof enabled === 'boolean' ? enabled : undefined
    assert.equal(plan.preview.graphicsReview, expected)
    const choice: SwitchChoice = {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: ['preferences'],
      reopen: false,
    }
    const regular = prepareSwitch(plan, choice)
    assert.equal(regular.report.graphicsReview, undefined)
    const requested = prepareSwitch(plan, { ...choice, reviewGraphics: true })
    assert.equal(requested.report.graphicsReview, expected)
    assert.deepEqual(requested.settings, regular.settings)
    for (const value of [plan.preview, requested.report, requested.settings])
      assert.ok(!JSON.stringify(value).includes('extra-renderer-data'))
    assert.throws(() =>
      prepareSwitch(plan, { ...choice, reviewGraphics: 'false' as unknown as boolean }),
    )
    assert.deepEqual(hash(), before)
  }
})

test('dated Archive files are opt-in, separate from the current Archive and assigned explicitly even for reused Space IDs', (t) => {
  const { root, hash, read, home, store, lib } = fixture(t)
  const file = join(root, 'StorableArchiveItems.json')
  const current = JSON.parse(readFileSync(file, 'utf8'))
  const newest = 'StorableArchiveItems.2026-03-11-09-10-12-858.json'
  const legacy = 'StorableArchive-2025-11-01-11-14-50.json'
  const item = current.items[0]
  item.sidebarItem.data.tab.savedURL = 'https://journal.example/from-backup'
  const rows = {
    items: [
      item,
      current.items[2],
      {
        ...item,
        source: 'incognito',
        sidebarItem: { data: { tab: { savedURL: 'https://private.invalid/' } } },
      },
    ],
  }
  const from = (preferredArchive: string) =>
    readSource({
      root,
      standard: '',
      preferences: '',
      ticket: uid(),
      setup: true,
      preferredArchive,
    })
  for (const name of [
    legacy,
    newest,
    'StorableArchiveItems.2026-04-31-12-54-12-015.json',
    'StorableArchiveItems.2026-12-23-14-14-20-849.json.bak',
    'Elsewhere.json',
  ])
    writeFileSync(join(root, name), JSON.stringify(rows))
  symlinkSync(join(root, legacy), join(root, 'StorableArchiveItems.2026-12-24-14-14-20-849.json'))
  const snapshot = hash()
  const plan = read()
  assert.deepEqual(
    plan.preview.archiveVersions?.map((v) => v.name),
    [newest, legacy],
  )
  assert.equal(plan.preview.archiveBackup, undefined)
  assert.ok(plan.preview.defaults.includes('archive'))
  assert.ok(!JSON.stringify(plan.archive).includes('from-backup'))
  assert.throws(() => from('../' + newest), /no longer available/)
  assert.throws(() => from('Elsewhere.json'), /no longer available/)
  const saved = from(legacy)
  assert.equal(saved.preview.archiveBackup?.date, '2025-11-01 11:14:50.000')
  const backup = from(newest)
  const p = backup.preview
  assert.deepEqual(p.archiveBackup, { name: newest, date: '2026-03-11 09:10:12.858' })
  assert.equal(p.defaults.includes('archive'), false)
  assert.ok(!JSON.stringify(p).includes('from-backup'))
  assert.equal(p.counts.archive, 2)
  assert.equal(p.archiveGroups.length, 2)
  assert.ok(p.archiveGroups.every((group) => group.needsChoice))
  assert.ok(!JSON.stringify(backup.archive).includes('private.invalid'))
  const choice: SwitchChoice = {
    ticket: p.ticket,
    profiles: p.profiles.map((row) => row.id),
    categories: ['archive'],
    reopen: false,
  }
  const unassigned = prepareSwitch(backup, choice)
  assert.equal(unassigned.data.archive.length, 0)
  assert.equal(unassigned.report.archiveDate, undefined)
  const again = from(newest)
  const target = again.preview.profiles[0].spaces[0]
  const dest = prepareSwitch(again, {
    ...choice,
    ticket: again.preview.ticket,
    profiles: again.preview.profiles.map((row) => row.id),
    archiveTargets: again.preview.archiveGroups.map((g) =>
      g.label === 'Little Arc' ? null : target.id,
    ),
  })
  assert.equal(dest.report.archiveDate, p.archiveBackup.date)
  assert.deepEqual(
    dest.data.archive.map((row) => [row.from.spaceId, row.tab.pages[0].url]),
    [[target.id, 'https://journal.example/from-backup']],
  )
  const report = new SwitchTransaction(home, store, lib, dest).finish()
  assert.equal(readReport(lib, store.data)?.archiveDate, p.archiveBackup.date)
  lib.clearProfile(again.profiles[0].id)
  const remaining = readReport(lib, store.data, report.id)!
  assert.equal(remaining.profiles.length, 1)
  assert.equal(remaining.counts.archive, undefined)
  assert.equal(remaining.archiveDate, undefined)
  assert.deepEqual(hash(), snapshot)
  writeFileSync(join(root, newest), '{')
  assert.throws(() => from(newest), /read this Archive/)
  assert.equal(read().preview.archiveBackup, undefined)
})

test('a cleared or missing Archive stays empty even with older copies beside it', (t) => {
  const { root, read } = fixture(t)
  const current = join(root, 'StorableArchiveItems.json')
  const seed = readFileSync(current)
  const name = (n: number) =>
    'StorableArchiveItems.2026-03-11-09-10-12-' + String(n).padStart(3, '0') + '.json'
  for (let n = 0; n < 28; n++) writeFileSync(join(root, name(n)), seed)
  writeFileSync(current, '{"items":[]}')
  const empty = read()
  assert.equal(empty.archive, undefined)
  assert.equal(empty.preview.archiveVersions?.length, 24)
  assert.equal(empty.preview.archiveVersions?.at(-1)?.name, name(4))
  assert.ok(empty.preview.problems.some((message) => message.includes('24 newest dated Archive')))
  rmSync(current)
  const missing = read()
  assert.equal(missing.archive, undefined)
  assert.equal(missing.preview.archiveVersions?.[0].name, name(27))
  assert.equal(missing.preview.archiveBackup, undefined)
})

test('dated Archive groups keep split panes and document links without reading a present-day Note with the same ID', (t) => {
  const { root, hash } = fixture(t)
  addArchivedDocuments(root)
  const preferredArchive = 'StorableArchiveItems.2026-03-11-09-10-12-858.json'
  writeFileSync(join(root, preferredArchive), readFileSync(join(root, 'StorableArchiveItems.json')))
  const before = hash()
  const plan = readSource({
    root,
    standard: '',
    preferences: '',
    ticket: uid(),
    setup: true,
    preferredArchive,
  })
  const {
    profiles: [home],
    ticket,
    archiveGroups,
  } = plan.preview
  assert.ok(!home.archiveNotes)
  const group = archiveGroups.find((g) => g.label.endsWith(' · Fieldwork'))!
  const review = reviewArchiveGroup(plan, group.index, 0)
  assert.equal(review.find((r) => r.title === 'Coast study')?.detail, 'guide.test · Note')
  assert.equal(review.find((r) => r.title === 'Scraps')?.detail, 'Folder')
  assert.doesNotMatch(
    JSON.stringify(review),
    /Private shoreline measurements|Sensitive|ambiguous\.test|file:\/\//,
  )
  const { data, report } = prepareSwitch(plan, {
    ticket,
    profiles: [home.id],
    categories: ['archive', 'notes', 'icons'],
    reopen: false,
    archiveTargets: archiveGroups.map((g) =>
      g.label.endsWith(' · Fieldwork') ? home.spaces[0].id : null,
    ),
  })
  assert.doesNotMatch(
    JSON.stringify({ data, report }),
    /Private shoreline measurements|Sensitive|ambiguous\.test|file:\/\//,
  )
  const split = data.archive.find((row) => row.tab.name === 'Coast study')!
  assert.equal(split.profileId, home.id)
  assert.equal(split.tab.axis, 'vertical')
  assert.deepEqual(split.tab.weights, [0.38, 0.62])
  assert.equal(split.tab.pages[0].url, 'https://guide.test/shore')
  const note = remainingDocuments(data, home.id).find((v) => v.source === 'dunes')!
  assert.equal(note.where, 'Archive')
  assert.equal(split.tab.pages[1].url, 'arc://note/' + note.id)
  assert.equal(data.docs[note.id], undefined)
  assert.ok(data.archiveFolders?.some((row) => row.name === 'Scraps'))
  assert.deepEqual(hash(), before)
})

test('unmatched Archive review pages stay inside one group and omit paths, searches and private tabs', (t) => {
  const { root, hash, read } = fixture(t)
  const path = join(root, 'StorableArchiveItems.json')
  const rows = JSON.parse(readFileSync(path, 'utf8'))
  const little = rows.items.pop()
  const file = 'file:///Users/june/Family%20finances/Invoices.pdf#page=42'
  const sensitive = 'https://museum.example:8020/back-room?secret=value#notes'
  rows.items.push(
    ...Array.from({ length: 10 }, (_, i) => ({
      ...little,
      archivedAt: little.archivedAt + i,
      sidebarItem: {
        data: {
          tab: {
            savedURL: i === 8 ? file : sensitive,
            savedTitle: i === 9 ? sensitive : 'Gallery ' + i,
          },
        },
      },
    })),
    {
      ...little,
      source: 'incognito',
      sidebarItem: { data: { tab: { savedURL: 'https://private.invalid/' } } },
    },
  )
  writeFileSync(path, JSON.stringify(rows))
  const before = hash()
  const plan = read()
  const [unmatched] = plan.preview.archiveGroups
  assert.equal(unmatched.label, 'Little Arc')
  assert.equal(unmatched.count, 10)
  assert.doesNotMatch(JSON.stringify(plan.preview), /museum\.example|Invoices\.pdf|Gallery [0-9]/)
  const review = (offset: number) => reviewArchiveGroup(plan, unmatched.index, offset)
  const first = review(0),
    last = review(8)
  assert.equal(first.length, 8)
  assert.equal(first[0].title, 'museum.example:8020')
  assert.equal(first[1].title, 'Invoices.pdf')
  assert.equal(first[1].detail, 'Local file')
  assert.equal(first[2].when, Math.round((little.archivedAt + 7 + 978307200) * 1000))
  assert.deepEqual(
    last.map((row) => row.title),
    ['Gallery 1', 'Gallery 0'],
  )
  assert.doesNotMatch(
    JSON.stringify([first, last]),
    /back-room|secret|#page|Users|finances|invalid|https?:|file:/,
  )
  for (const offset of [-1, 0.25, 10, NaN, Infinity]) assert.deepEqual(review(offset), [])
  const matched = plan.archive!.sources.findIndex((s) => s.original)
  assert.ok(matched >= 0)
  for (const index of [matched, -1, 0.25, 500, NaN, Infinity])
    assert.deepEqual(reviewArchiveGroup(plan, index, 0), [])
  assert.deepEqual(hash(), before)
})

test('restart removes unpublished records before yielding, accepts ordinary browsing and resumes after a second interruption', async (t) => {
  const { home, lib, store, stage, plan, hash, before } = fixture(t, 4608)
  const keep = store.data.profiles[0].id
  const target = plan.profiles[0].id
  const { tx, copy } = stage()
  copy()
  const publish = store.publishSwitch
  store.publishSwitch = () => {
    throw Error('interrupted')
  }
  try {
    assert.throws(() => tx.finish(), /interrupted/)
  } finally {
    store.publishSwitch = publish
  }
  assert.ok(lib.downloads(target).length > 0)
  const capture = join(home, 'Captures', plan.captures[0].data.id + '.png')
  assert.ok(existsSync(capture))
  const batch = lib.afterHistoryBatch
  let calls = 0
  lib.afterHistoryBatch = () => {
    if (++calls === 3) throw Error('second interruption')
    return undefined
  }
  try {
    const running = recoverSwitch(home, store, lib)
    // The failed transfer's downloads and images must disappear before a
    // window can ask for them. History is scoped by Profile and can yield.
    assert.equal(lib.downloads().length, 0)
    assert.equal(existsSync(capture), false)
    assert.equal(lib.readingList.query(target).length, 0)
    assert.equal(lib.bookmarks.forProfile(target).read('getChildren', '1').length, 0)
    assert.ok(lib.get('arc-switch-staging', null))
    assert.equal(recoverSwitch(home, store, lib), running)
    await new Promise<void>((ready) => setImmediate(ready))
    lib.visit(keep, { url: garden, title: 'During launch' })
    assert.throws(() => stage(), /previous switch/)
    await assert.rejects(running, /second interruption/)
    assert.equal(calls, 3)
    assert.ok(lib.get('arc-switch-staging', null))
  } finally {
    lib.afterHistoryBatch = batch
  }
  await recoverSwitch(home, store, lib)
  await recoverSwitch(home, store, lib)
  assert.equal(lib.get('arc-switch-staging', null), null)
  assert.equal(lib.history(target).length, 0)
  assert.equal(lib.history(keep)[0].title, 'During launch')
  const db = new DatabaseSync(join(home, 'Library.sqlite'), { readOnly: true })
  try {
    for (const p of plan.profiles) {
      assert.equal(db.prepare('SELECT count(*) n FROM prefs WHERE instr(key,?)>0').get(p.id)?.n, 0)
    }
  } finally {
    db.close()
  }
  assert.deepEqual(hash(), before)
})

test('Switch reports unsupported Site Search fields and POST requests without disclosing their contents', (t) => {
  const { root, read, hash } = fixture(t)
  const db = new DatabaseSync(join(root, 'User Data/Profile 2/Web Data'))
  try {
    db.exec('ALTER TABLE keywords ADD COLUMN search_url_post_params TEXT')
    const add = db.prepare('INSERT INTO keywords VALUES(?,?,?,?,?)')
    add.run('Not in preview', 'n1', 'https://rejected.example/?q={searchTerms}&x={custom?}', 0, '')
    add.run(
      'Another skipped row',
      'n2',
      'https://dropped.example/?q={searchTerms}',
      0,
      'body_marker={searchTerms}',
    )
    add.run('One bundled preset', 'n3', 'https://builtin.example/?q={searchTerms}', 1, 'body_marker')
    add.run(
      'Accepted library',
      'collection',
      'https://shelves.example/?q={searchTerms?}&n={count}',
      0,
      '',
    )
  } finally {
    db.close()
  }
  const before = hash()
  const plan = read()
  const problems = plan.preview.problems.filter((line) => line.includes('Site Search'))
  assert.match(problems.join(' '), /Profile 2 · 2 Site Search shortcuts/)
  assert.doesNotMatch(
    JSON.stringify(plan.preview),
    /rejected\.example|dropped\.example|body_marker|Not in preview/,
  )
  const { data, report } = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    categories: ['profile'],
    reopen: false,
  })
  assert.deepEqual(
    data.profiles[1].searches.map((s) => s.keyword),
    ['work', 'collection'],
  )
  assert.deepEqual(
    report.skipped.filter((line) => line.includes('Site Search')),
    problems,
  )
  assert.doesNotMatch(
    JSON.stringify({ data, report }),
    /rejected\.example|dropped\.example|body_marker|Not in preview/,
  )
  assert.deepEqual(hash(), before)
})

test('Switch separates the Extensions page controls from installation, pins and site developer tools', (t) => {
  const { root, read, hash } = fixture(t)
  const folder = join(root, 'User Data', 'Default')
  const file = join(folder, 'Preferences')
  const secure = join(folder, 'Secure Preferences')
  const set = (path: string, value: unknown, pin: unknown) =>
    writeFileSync(
      path,
      JSON.stringify({ extensions: { ui: { developer_mode: value }, pinned_by_default: pin } }),
    )
  set(file, true, true)
  const before = hash()
  const plan = read()
  const [a, b] = plan.profiles
  assert.equal(a.summary.counts.extensions, 0)
  assert.equal(a.summary.counts.pinNewExtensions, 1)
  assert.equal(b.summary.counts.pinNewExtensions, 1)
  assert.equal(a.summary.counts.extensionDeveloperMode, 1)
  assert.equal(b.summary.counts.extensionDeveloperMode, undefined)
  const choices = { ticket: plan.preview.ticket, profiles: [a.id, b.id], reopen: false }
  const ordinary = prepareSwitch(plan, { ...choices, categories: plan.preview.defaults })
  assert.equal(ordinary.data.profiles[0].pinNewExtensions, true)
  assert.equal(ordinary.data.profiles[0].extensionDeveloperMode, undefined)
  assert.equal(ordinary.report.counts.pinNewExtensions, 2)
  assert.equal(ordinary.report.counts.extensionDeveloperMode, undefined)
  const explicit = prepareSwitch(plan, { ...choices, categories: ['extensionDeveloperMode'] })
  assert.equal(explicit.report.counts.extensionDeveloperMode, 1)
  assert.equal(explicit.data.profiles[0].extensionDeveloperMode, true)
  assert.equal(explicit.data.profiles[0].pinNewExtensions, undefined)
  assert.equal(explicit.data.profiles[0].developerHosts, undefined)
  assert.equal(explicit.data.profiles[1].extensionDeveloperMode, undefined)
  assert.equal(explicit.data.profiles[1].pinnedExtensions, undefined)
  assert.deepEqual(explicit.report.profiles[1].extensions, [])
  const listOnly = prepareSwitch(plan, { ...choices, categories: ['extensions'] })
  assert.equal(listOnly.data.profiles[0].extensionDeveloperMode, undefined)
  assert.equal(listOnly.data.profiles[1].pinNewExtensions, undefined)
  assert.deepEqual(listOnly.data.profiles[1].pinnedExtensions, [arcAddon])
  assert.deepEqual(hash(), before)
  set(secure, true, true)
  for (const off of [false, null, 1, 'true', [], {}]) {
    set(file, off, off)
    const p = read().profiles[0].summary.counts
    assert.equal(p.extensionDeveloperMode, undefined)
    assert.equal(p.pinNewExtensions, undefined)
  }
  set(file, undefined, undefined)
  assert.equal(read().profiles[0].summary.counts.extensionDeveloperMode, 1)
})

test('Switch previews both built-in Profile pictures but restores only the ones selected with Profile preferences', (t) => {
  const { root, read, hash } = fixture(t)
  const local = join(root, 'User Data', 'Local State')
  const state = JSON.parse(readFileSync(local, 'utf8'))
  state.profile.info_cache.Default.avatar_icon = 'chrome://theme/IDR_PROFILE_AVATAR_25'
  state.profile.info_cache['Profile 2'].avatar_icon = 'chrome://theme/IDR_PROFILE_AVATAR_28'
  writeFileSync(local, JSON.stringify(state))
  writeFileSync(
    join(root, 'User Data', 'Default', 'Preferences'),
    JSON.stringify({ profile: { avatar_index: 31 } }),
  )
  const before = hash()
  const plan = read()
  const options = {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    reopen: false,
  }
  const avatars = (rows: { name: string; avatarIndex?: number }[]) =>
    rows.map((p) => [p.name, p.avatarIndex])
  const both = [
    ['Home', 31],
    ['Studio', 28],
  ]
  assert.deepEqual(avatars(plan.preview.profiles), both)
  const chosen = prepareSwitch(plan, { ...options, categories: ['profile'] })
  assert.deepEqual(avatars(chosen.data.profiles), both)
  const onlyHome = prepareSwitch(plan, {
    ...options,
    categories: ['profile'],
    profiles: [options.profiles[0]],
  })
  assert.deepEqual(avatars(onlyHome.data.profiles), both.slice(0, 1))
  const omitted = prepareSwitch(plan, { ...options, categories: [] })
  assert.deepEqual(avatars(omitted.data.profiles), [
    ['Home', 26],
    ['Studio', 26],
  ])
  assert.deepEqual(hash(), before)
})

test('Switch keeps two variants of one Profile seed separate, including the Profile with an Arc emoji', (t) => {
  const { root, read, hash } = fixture(t)
  const profileStore = join(root, 'StorableProfiles.json')
  const store = JSON.parse(readFileSync(profileStore, 'utf8'))
  store.profiles[1].emoji = '🌼'
  writeFileSync(profileStore, JSON.stringify(store))
  for (const [directory, variant] of [
    ['Default', 1],
    ['Profile 2', 2],
  ] as const) {
    writeFileSync(
      join(root, 'User Data', directory, 'Preferences'),
      JSON.stringify({
        profile: { avatar_index: 26 },
        browser: { theme: { user_color2: -806210, color_variant2: variant } },
      }),
    )
  }
  const before = hash()
  const plan = read()
  const options = {
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    reopen: false,
  }
  const expected = [
    { seed: 0xf3b2be, variant: 1 },
    { seed: 0xf3b2be, variant: 2 },
  ]
  const chosen = prepareSwitch(plan, { ...options, categories: ['profile'] })
  assert.deepEqual(
    plan.preview.profiles.map((p) => p.profileColor),
    expected,
  )
  assert.deepEqual(
    chosen.data.profiles.map((p) => p.profileColor),
    expected,
  )
  assert.equal(chosen.data.profiles[0].icon, '🌼')
  assert.equal(chosen.data.profiles[0].avatarIndex, undefined)
  assert.equal(chosen.data.profiles[1].avatarIndex, 26)
  const skipped = prepareSwitch(plan, { ...options, categories: [] })
  assert.deepEqual(
    skipped.data.profiles.map((p) => p.profileColor),
    [undefined, undefined],
  )
  assert.deepEqual(
    chosen.data.spaces.map((s) => s.theme),
    skipped.data.spaces.map((s) => s.theme),
  )
  assert.deepEqual(hash(), before)
})

test('a chosen window backup restores matching layouts without importing old activity or changing tabs', (t) => {
  const { root, hash, read, temp } = fixture(t)
  const current = join(root, 'StorableWindows.json')
  const normal = readFileSync(current)
  multipleLayouts(root)
  const backup = 'StorableWindows.2026-03-11-09-10-12-858.json'
  const saved = JSON.parse(readFileSync(current, 'utf8'))
  const main = saved.windows.find((w: { id: string }) => w.id === 'main')
  main.itemLastActiveDates = ['child', 231231100]
  main.itemCreatedDates = ['child', 231231000]
  main.expandedItems.push('not-here', { expanded: {} })
  saved.windows.unshift({ id: 'moved', focusedSpaceID: uid(), sidebarWidth: 299 })
  writeFileSync(join(root, backup), JSON.stringify(saved))
  writeFileSync(current, normal)
  const before = hash()
  const original = read()
  assert.equal(original.preview.windowBackup, undefined)
  assert.equal(original.layout.layout.sidebarWidth, 276)
  assert.ok(original.preview.defaults.includes('layout'))
  const source = readSource({
    root,
    standard: join(temp, 'live'),
    preferences: '',
    ticket: uid(),
    setup: true,
    preferredWindows: backup,
  })
  const { preview, layout } = source
  assert.equal(preview.windowBackup?.date, '2026-03-11 09:10:12.858')
  assert.equal(preview.windowBackup?.focus, 'Fieldwork')
  assert.equal(preview.windowBackup?.count, 2)
  assert.equal(preview.windowBackup?.width, 235)
  assert.equal(preview.otherWindows, 1)
  assert.equal(preview.defaults.includes('layout'), false)
  assert.deepEqual(
    layout.windows.map((w) => w.id),
    ['main', 'second'],
  )
  assert.equal(layout.dates.size, 0)
  assert.equal(layout.created.size, 0)
  const choice: SwitchChoice = {
    ticket: preview.ticket,
    profiles: preview.profiles.map((p) => p.id),
    categories: [],
    reopen: false,
  }
  const skipped = prepareSwitch(source, choice)
  assert.equal(skipped.report.windowDate, undefined)
  assert.equal(skipped.report.layout, undefined)
  assert.equal(skipped.windows.length, 0)
  const quiet = prepareSwitch(source, { ...choice, categories: ['layout'], otherWindows: true })
  assert.equal(quiet.report.windowDate, preview.windowBackup?.date)
  assert.equal(quiet.windows.length, 2)
  assert.deepEqual(
    quiet.windows.map((w) => w.layout.sidebarWidth),
    [235, 310],
  )
  assert.ok(quiet.windows.every((w) => Object.values(w.selection).every((v) => v === null)))
  const live = prepareSwitch(source, {
    ...choice,
    categories: ['layout'],
    reopen: true,
    otherWindows: true,
  })
  const space = live.data.spaces[0]
  assert.deepEqual(
    live.windows.map((w) => w.selection[space.id]),
    [space.today[0], space.today[1]],
  )
  assert.equal(live.windows[1].layout.folders![space.pinned[0]], false)
  assert.deepEqual(hash(), before)
})

test('window backup selection rejects private, conflicting, missing, invalid and out-of-scope files', (t) => {
  const { root, temp, read } = fixture(t)
  const current = join(root, 'StorableWindows.json')
  const original = JSON.parse(readFileSync(current, 'utf8'))
  const space = original.windows[0].focusedSpaceID
  const layout = 'StorableWindows-2026-03-11-09-10-12.json'
  const retry = (name: string) =>
    readSource({
      root,
      standard: join(temp, 'live'),
      preferences: '',
      ticket: uid(),
      setup: true,
      preferredWindows: name,
    })
  writeFileSync(
    current,
    JSON.stringify({
      windows: [{ id: 'now-private', focusedSpaceID: space, style: { incognito: {} } }],
    }),
  )
  const frame = { id: 'saved', focusedSpaceID: space, sidebarWidth: 241 }
  for (const rows of [
    [{ ...frame, style: { incognito: {} } }],
    [{ ...frame, id: 'now-private' }],
    [frame, frame],
    [{ ...frame, focusedSpaceID: uid() }],
    [{ ...frame, windowContents: { little: { profile: original } } }],
  ]) {
    writeFileSync(
      join(root, layout),
      JSON.stringify({
        windows: rows,
        lastFocusedSpaceID: space,
        sidebarViewPreferences: { sidebarWidth: 270 },
      }),
    )
    assert.throws(() => retry(layout), /previous preview/)
  }
  for (const raw of ['{', 'null', '{}', '[]', '{"windows":"bad"}']) {
    writeFileSync(join(root, layout), raw)
    assert.throws(() => retry(layout), /previous preview/)
  }
  const other = 'StorableWindows.2026-04-04-10-30-10-432.json'
  symlinkSync(current, join(root, other))
  writeFileSync(join(root, 'StorableWindows.2026-02-31-01-02-03.json'), '{}')
  assert.deepEqual(read().preview.windowVersions, [{ name: layout, date: '2026-03-11 09:10:12.000' }])
  for (const name of [
    other,
    '../' + layout,
    'StorableWindows.json',
    'StorableArchiveItems.json',
    'StorableWindows.2026-03-02-01-02-03.json',
  ])
    assert.throws(() => retry(name), /previous preview/)
  const filename = (d: number) =>
    'StorableWindows.2026-05-' + String(d).padStart(2, '0') + '-09-00-00-100.json'
  for (let i = 1; i <= 27; i++)
    writeFileSync(join(root, filename(i)), JSON.stringify({ windows: [frame] }))
  const versions = read().preview.windowVersions!
  assert.equal(versions.length, 24)
  assert.equal(versions[0].name, filename(27))
  assert.equal(versions.at(-1)?.name, filename(4))
  assert.throws(() => retry(filename(3)), /no longer available/)
  assert.equal(retry(filename(27)).layout.layout.sidebarWidth, 241)
})

test('a saved folder preview cannot wake an unrelated tab that is no longer in the folder', (t) => {
  const { root, read } = fixture(t)
  multipleLayouts(root)
  const file = join(root, 'StorableWindows.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const main = raw.windows.find((w: { id: string }) => w.id === 'main')
  main.expandedItems = ['folder', { expanded: {} }, 'inner', { peeked: { _0: ['duo', 'parent'] } }]
  writeFileSync(file, JSON.stringify(raw))
  const source = read()
  const { data, windows } = prepareSwitch(source, {
    ticket: source.preview.ticket,
    profiles: source.profiles.map((p) => p.id),
    categories: ['layout'],
    reopen: true,
  })
  const space = data.spaces[0]
  const folder = data.items[space.pinned[0]]
  assert.ok(folder.kind === 'folder')
  const inner = data.items[folder.children[0]]
  assert.ok(inner.kind === 'folder')
  assert.deepEqual(windows[0].layout.peeked?.[inner.id], [inner.children[0]])
  assert.equal(tabById(data, space.today[1])!.sleeping, true)
})

test('Save dialog hints and Chromium page formats switch by Profile without transferring source paths', (t) => {
  const { root, read, hash, home, store, lib } = fixture(t)
  for (const [directory, name, type] of [
    ['Default', 'Proposals', 0],
    ['Profile 2', 'Artwork', 2],
  ] as const) {
    const file = join(root, 'User Data', directory, 'Preferences')
    const prefs = directory === 'Default' ? {} : JSON.parse(readFileSync(file, 'utf8'))
    prefs.savefile = { default_directory: '/Users/Private Source Name/Projects/' + name, type }
    writeFileSync(file, JSON.stringify(prefs))
  }
  const before = hash()
  const plan = read()
  const [first, second] = plan.preview.profiles
  assert.equal(first.saveFolder, 'Proposals')
  assert.equal(first.saveFormat, 'HTMLOnly')
  assert.equal(second.saveFolder, 'Artwork')
  assert.equal(second.saveFormat, 'MHTML')
  assert.ok(!JSON.stringify(plan.preview).includes('Private Source Name'))
  const basic: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [first.id, second.id],
    categories: ['profile'],
    reopen: false,
  }
  const without = prepareSwitch(plan, { ...basic, categories: ['downloads'] })
  for (const p of without.report.profiles) {
    assert.equal(p.saveFolder, undefined)
    assert.equal(p.saveFormat, undefined)
  }
  const bundle = prepareSwitch(plan, basic)
  assert.ok(!JSON.stringify(bundle).includes('Private Source Name'))
  assert.ok(!JSON.stringify(bundle.data).includes('Proposals'))
  const result = new SwitchTransaction(home, store, lib, bundle).finish()
  const [a, b] = result.profiles
  assert.equal(a.saveFolder, 'Proposals')
  assert.equal(b.saveFolder, 'Artwork')
  // Menu order is Complete, Single File, HTML Only. The values in
  // Chromium Preferences use a different order.
  assert.equal(lib.get('webpage-format-' + a.id, -1), 2)
  assert.equal(lib.get('webpage-format-' + b.id, -1), 1)
  assert.equal(lib.get('save-directory-' + a.id, null), null)
  assert.equal(lib.get('save-directory-' + b.id, null), null)
  lib.clearProfile(a.id)
  assert.equal(lib.get('webpage-format-' + a.id, -1), -1)
  assert.equal(lib.get('webpage-format-' + b.id, -1), 1)
  assert.deepEqual(hash(), before)
})

test('a failed switch removes the staged webpage format on rollback', async (t) => {
  const { root, read, home, store, lib } = fixture(t)
  writeFileSync(join(root, 'User Data/Default/Preferences'), JSON.stringify({ savefile: { type: 1 } }))
  const plan = read()
  const id = plan.preview.profiles[0].id
  const bundle = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [id],
    categories: ['profile'],
    reopen: false,
  })
  const tx = new SwitchTransaction(home, store, lib, bundle)
  const publish = store.publishSwitch
  store.publishSwitch = () => {
    throw Error('Storage unavailable')
  }
  try {
    assert.throws(() => tx.finish(), /Storage unavailable/)
    assert.equal(lib.get('webpage-format-' + id, -1), 0)
  } finally {
    store.publishSwitch = publish
    await tx.cancel()
  }
  assert.equal(lib.get('webpage-format-' + id, -1), -1)
})

test('Switch previews each Today timer, preserves Never and leaves out unselected Profile preferences', (t) => {
  const { root, plan, choice, read, hash } = fixture(t)
  const periods = (profiles: { archiveHours?: number }[]) => profiles.map((p) => p.archiveHours)
  assert.deepEqual(periods(plan.preview.profiles), [168, 720])
  assert.deepEqual(periods(prepareSwitch(plan, choice).report.profiles), [168, 720])
  const skip = prepareSwitch(plan, { ...choice, categories: ['preferences'] })
  assert.deepEqual(periods(skip.data.profiles), [12, 12])
  assert.deepEqual(periods(skip.report.profiles), [undefined, undefined])
  const plist = join(root, 'company.thebrowser.Browser.plist')
  writeFileSync(
    plist,
    `<plist version="1.0"><dict>
    <key>autoArchiveTimeThresholdsPerProfile</key><array>
      <string>Default</string><dict><key>_0</key><dict><key>never</key><dict/></dict></dict>
      <string>Profile 2</string><dict><key>rawValue</key><string>sixHours</string></dict>
      <string>Profile 2</string><string>sixHours</string>
    </array>
    <key>autoArchiveTimeThreshold</key><string>oneHour</string>
    <key>autoArchiveLittleArcTimeThreshold</key><string>thirtyMinutes</string>
  </dict></plist>`,
  )
  const before = hash()
  const next = read()
  assert.deepEqual(periods(next.preview.profiles), [0, 6])
  const saved = prepareSwitch(next, {
    ticket: next.preview.ticket,
    profiles: next.profiles.map((p) => p.id),
    categories: ['profile', 'preferences'],
    reopen: false,
  })
  assert.deepEqual(periods(saved.data.profiles), [0, 6])
  assert.deepEqual(periods(saved.report.profiles), [0, 6])
  assert.equal(saved.settings.littleArchiveHours, 0.5)
  assert.deepEqual(hash(), before)
})

test('conflicting Auto-Archive records cannot shorten a Profile timer through key order or inheritance', (t) => {
  const { root, read } = fixture(t)
  const plist = join(root, 'company.thebrowser.Browser.plist')
  for (const [a, b] of [
    ['oneHour', 'never'],
    ['never', 'oneHour'],
  ]) {
    writeFileSync(
      plist,
      `<plist version="1.0"><dict>
      <key>autoArchiveTimeThresholdsPerProfile</key><array>
        <string>Default</string><dict><key>${a}</key><dict/><key>${b}</key><dict/></dict>
        <string>Profile 2</string><string>${a}</string>
        <string>Profile 2</string><string>${b}</string>
      </array>
      <key>autoArchiveTimeThreshold</key><string>sixHours</string>
    </dict></plist>`,
    )
    const plan = read()
    assert.deepEqual(
      plan.preview.profiles.map((p) => p.archiveHours),
      [0, 0],
    )
    assert.equal(plan.preview.problems.filter((s) => s.includes('Auto-Archive interval')).length, 2)
    const result = prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: ['profile'],
      reopen: false,
    })
    assert.deepEqual(
      result.data.profiles.map((p) => p.archiveHours),
      [0, 0],
    )
    assert.deepEqual(autoArchive(result.data, Date.now() + 365 * 86400000, new Set()), [])
  }
  writeFileSync(
    plist,
    `<plist version="1.0"><dict>
    <key>autoArchiveTimeThreshold</key><string>oneHour</string>
  </dict></plist>`,
  )
  const profileStore = join(root, 'StorableProfiles.json')
  const rows = JSON.parse(readFileSync(profileStore, 'utf8'))
  Object.assign(rows.profiles[1], { archiveTiming: 'never' })
  rows.profiles[3].archiveThreshold = { twelveHours: false }
  writeFileSync(profileStore, JSON.stringify(rows))
  assert.deepEqual(
    read().preview.profiles.map((p) => p.archiveHours),
    [0, 0],
  )
})

test('a switch can name new copies without changing source identity, data or destination IDs', (t) => {
  const { plan, choice, stage, store, lib, hash, before } = fixture(t)
  const [a, b] = plan.profiles
  assert.deepEqual([a.name, b.name], ['Home', 'Studio'])
  const copyNames = { [a.id]: '  Studio  ', [b.id]: 'Home 🎒' }
  const { tx, copy, bundle } = stage({ copyNames })
  assert.deepEqual(
    bundle.report.profiles.map((p) => [p.id, p.name, p.sourceName, p.directory]),
    [
      [a.id, 'Studio', 'Home', 'Default'],
      [b.id, 'Home 🎒', 'Studio', 'Profile 2'],
    ],
  )
  copy()
  const receipt = tx.finish()
  assert.deepEqual(
    store.data.profiles.map((p) => [p.id, p.name]),
    [
      [a.id, 'Studio'],
      [b.id, 'Home 🎒'],
    ],
  )
  assert.deepEqual(
    store.data.spaces.map((s) => s.profileId),
    [a.id, b.id, a.id],
  )
  assert.ok(lib.history(a.id).length > 0)
  assert.equal(lib.history(b.id).length, 0)
  assert.deepEqual(
    readReport(lib, store.data, receipt.id)?.profiles,
    JSON.parse(JSON.stringify(receipt.profiles)),
  )
  assert.deepEqual(hash(), before)
  assert.equal(a.name, 'Home')
  const fallback = prepareSwitch(plan, { ...choice, copyNames: { [a.id]: '   ', [b.id]: 'Studio' } })
  assert.deepEqual(
    fallback.report.profiles.map((p) => [p.name, p.sourceName]),
    [
      ['Home', undefined],
      ['Studio', undefined],
    ],
  )
  const simple = prepareSwitch(plan, { ...choice, copyNames, categories: [] })
  assert.deepEqual(
    simple.data.profiles.map((p) => p.name),
    ['Studio', 'Home 🎒'],
  )
})

test('switch names are limited to clean, selected Profiles from the current scan', (t) => {
  const { plan, choice, read } = fixture(t)
  const [a, b] = plan.profiles
  for (const bad of [
    false,
    null,
    [],
    42,
    'x',
    { [uid()]: 'Other' },
    { [read().profiles[0].id]: 'Other' },
    ...[
      'a'.repeat(65),
      '\0',
      'alert\nname',
      '\u2067hidden\u2069',
      '\u202e',
      '\u2028one',
      '\ud800',
      42,
      null,
      [],
      {},
    ].map((name) => ({ [a.id]: name })),
  ]) {
    assert.throws(
      () => prepareSwitch(plan, { ...choice, copyNames: bad as SwitchChoice['copyNames'] }),
      /names of the new Profiles/,
    )
  }
  assert.throws(
    () => prepareSwitch(plan, { ...choice, profiles: [a.id], copyNames: { [b.id]: 'Excluded' } }),
    /names of the new Profiles/,
  )
})

test('Switch resolves extension settings only for the selected source Profile and category', (t) => {
  const f = fixture(t)
  addExtensionPages(f.root)
  const initial = f.hash()
  const plan = f.read()
  const restore = (include: boolean) => {
    const { data, report } = prepareSwitch(plan, {
      ...f.choice,
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      categories: f.choice.categories.filter((c) => include || c !== 'extensions'),
      archiveTargets: undefined,
    })
    validateWorkspace(data)
    const tabs = Object.values(data.items).filter((t) => t.kind === 'tab')
    const managers = tabs.filter((t) => t.pages.some((p) => p.url.startsWith('arc://extensions')))
    assert.equal(managers.length, 6)
    const root = 'arc://extensions'
    const view = (id: string) => (include ? root + '/?id=' + id : root)
    const permissions = include ? view(arcAddon) + '#permissions' : root
    const pin = managers.find((t) => t.name === 'Clipper permissions')!.pages[0]
    assert.equal(pin.url, permissions)
    assert.equal(pin.home?.url, permissions)
    assert.equal(pin.title, 'Extensions')
    assert.equal(managers.find((t) => t.name === 'Clipper setup')!.pages[0].url, view(arcAddon))
    assert.equal(managers.find((t) => t.name === 'Side by side')!.pages[1].url, root)
    const split = managers.find((t) => t.name === 'Review clipper')!
    assert.equal(split.pages.length, 2)
    assert.equal(split.activePage, split.pages[1].id)
    assert.equal(split.pages[1].pane?.name, 'Details pane')
    assert.equal(split.pages[1].url, view(arcAddon))
    assert.equal(split.pages[1].home?.url, view(arcAddon))
    const other = managers.filter((t) => t.pages.length === 1 && !t.name)
    assert.equal(other.length, 2)
    assert.ok(other.every((t) => t.pages[0].url === root && t.pages[0].home?.url === root))
    const archive = data.archive.map((row) => row.tab.pages[0].url)
    assert.deepEqual(
      archive.sort(),
      include ? [root, permissions, view('b'.repeat(32))].sort() : [root, root],
    )
    assert.doesNotMatch(JSON.stringify(data), /chrome:\/\/extensions|extensionPage|install=1|o{32}/)
    if (!include) {
      assert.ok(report.profiles.every((p) => !p.extensions.length))
      assert.doesNotMatch(JSON.stringify(data), new RegExp(arcAddon + '|b{32}'))
    }
  }
  restore(false)
  restore(true)
  restore(false)
  const studio = plan.preview.profiles.find((p) => p.name === 'Studio')!
  const manual = prepareSwitch(plan, {
    ...f.choice,
    ticket: plan.preview.ticket,
    profiles: [studio.id],
    archiveTargets: plan.preview.archiveGroups.map(() => studio.spaces[0].id),
  })
  assert.equal(
    manual.data.archive.find((t) => t.reason === 'little')!.tab.pages[0].url,
    'arc://extensions',
  )
  for (const raw of [
    '#settings',
    '#permissions?install=1',
    '&id=' + arcAddon,
    '&enable=1',
    '%00',
    '\n',
  ]) {
    assert.equal(switchLocalPage('chrome://extensions/?id=' + arcAddon + raw, 'stage'), undefined)
  }
  assert.deepEqual(f.hash(), initial)
})

test('Saved options pages use the matching manifest and keep no package path or private route', (t) => {
  const f = fixture(t)
  addExtensionOptions(f.root)
  const initial = f.hash()
  const plan = f.read()
  for (const include of [true, false]) {
    const { data, report } = prepareSwitch(plan, {
      ...f.choice,
      ticket: plan.preview.ticket,
      profiles: plan.profiles.map((p) => p.id),
      archiveTargets: undefined,
      categories: f.choice.categories.filter((c) => include || c !== 'extensions'),
    })
    validateWorkspace(data)
    const output = JSON.stringify([data, report])
    assert.doesNotMatch(
      output,
      /chrome-extension|#old-section|old-mode|private-word|legacy\.html|dashboard\.html|draft-options\.html|Bad settings|external\.js|\?options=/,
    )
    const tabs = Object.values(data.items).filter((t) => t.kind === 'tab')
    const find = (name: string) => tabs.find((tab) => tab.name === name)!.pages[0]
    const root = 'arc://extensions'
    const details = include ? root + '/?id=' + arcAddon : root
    const target = include ? details + '#options' : root
    const pin = find('Clipper options')
    assert.equal(pin.url, target)
    assert.equal(pin.home?.url, target)
    assert.equal(find('Options dialog').url, target)
    assert.equal(
      find('Draft options').url,
      include ? root + '/?id=' + 'b'.repeat(32) + '#options' : root,
    )
    assert.equal(find('Old tool').url, details)
    assert.equal(find('Other options').url, root)
    assert.ok(tabs.some((t) => !t.name && t.pages[0].url === target))
    assert.ok(data.archive.some((t) => t.tab.pages[0].url === target))
    if (!include) assert.doesNotMatch(output, new RegExp(arcAddon + '|b{32}'))
  }
  const base = 'chrome-extension://' + arcAddon + '/'
  for (const path of [
    'a/../old.html',
    'foo/%2e%2e/settings.html',
    'foo%2Fsettings.html',
    '/settings.html',
    'path\\foo.html',
    'script.js',
    'api.json',
    'login.html\n',
  ]) {
    assert.equal(switchLocalPage(base + path, 'stage'), undefined)
  }
  assert.equal(switchLocalPage('chrome://extensions/?options=' + arcAddon), undefined)
  assert.equal(switchLocalPage(base + 'settings/legacy.html'), undefined)
  assert.deepEqual(f.hash(), initial)
})
test('Switch carries edited engine names and shortcuts without using Web Data to redirect searches', (t) => {
  const { root, read, hash } = fixture(t)
  const file = join(root, 'User Data/Profile 2/Preferences')
  const prefs = JSON.parse(readFileSync(file, 'utf8'))
  const google = '{google:baseURL}search?q={searchTerms}&{google:RLZ}{google:originalQueryForSuggestion}'
  prefs.default_search_provider_data.template_url_data = { prepopulate_id: 1, url: google }
  writeFileSync(file, JSON.stringify(prefs))
  const db = new DatabaseSync(join(root, 'User Data/Profile 2/Web Data'))
  try {
    db.exec(
      'ALTER TABLE keywords ADD COLUMN safe_for_autoreplace INTEGER;ALTER TABLE keywords ADD COLUMN is_active INTEGER DEFAULT 1;ALTER TABLE keywords ADD COLUMN search_url_post_params TEXT',
    )
    const add = db.prepare('INSERT INTO keywords VALUES(?,?,?,?,?,0,?)')
    add.run('Spoof', 'wrong', 'https://unrelated.test/?q={searchTerms}', 1, 0, '')
    add.run('Mountain', 'mtn', google, 1, 0, '')
    add.run('Microsoft Bing', 'bing.com', 'https://www.bing.com/search?q={searchTerms}', 3, 1, '')
    add.run('Postal', 'post', 'https://www.bing.com/search?q={searchTerms}', 3, 0, 'q={searchTerms}')
    add.run('Selected', 'work', 'https://search.brave.com/search?q={searchTerms}', 4, 0, '')
    add.run(
      'My Yahoo',
      'yh',
      'https://search.yahoo.com/search{google:pathWildcard}?ei={inputEncoding}&p={searchTerms}',
      2,
      0,
      '',
    )
  } finally {
    db.close()
  }
  const before = hash()
  const plan = read()
  const [home, studio] = plan.preview.profiles
  assert.equal(studio.searchOrigin, undefined)
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['profile'],
    reopen: false,
  }
  const [one, two] = prepareSwitch(plan, choice).data.profiles
  assert.equal(one.engineAliases, undefined)
  assert.deepEqual(two.engineAliases, {
    Google: { name: 'Mountain', keyword: 'mtn' },
    Yahoo: { name: 'My Yahoo', keyword: 'yh' },
  })
  assert.equal(two.searches.find((s) => s.keyword === 'work')?.name, 'Studio archive')
  assert.equal(navigateTo('a garden', two), 'https://www.google.com/search?q=a%20garden')
  assert.equal(
    prepareSwitch(plan, { ...choice, categories: [] }).data.profiles[1].engineAliases,
    undefined,
  )
  assert.deepEqual(hash(), before)
})

test('custom result pages at a built-in engine still require explicit Switch approval', (t) => {
  const { root, read } = fixture(t)
  const file = join(root, 'User Data/Profile 2/Preferences')
  const prefs = JSON.parse(readFileSync(file, 'utf8'))
  prefs.default_search_provider_data.template_url_data = {
    short_name: 'Garden pictures',
    keyword: 'gardenpics',
    url: 'https://www.google.com/search?q={searchTerms}&tbm=isch',
  }
  writeFileSync(file, JSON.stringify(prefs))
  const plan = read()
  const studio = plan.preview.profiles[1]
  assert.equal(studio.searchOrigin, 'https://www.google.com')
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [studio.id],
    categories: ['profile'],
    reopen: false,
  }
  const approved = prepareSwitch(plan, { ...choice, defaultSearchProfiles: [studio.id] }).data
    .profiles[0]
  assert.equal(navigateTo('a garden', approved), 'https://www.google.com/search?q=a%20garden&tbm=isch')
  assert.equal(prepareSwitch(plan, choice).data.profiles[0].defaultSearchId, undefined)
})

test('Switch resolves exchanged engine shortcuts as a set and skips collisions with unchanged engines', (t) => {
  const { root, read } = fixture(t)
  const db = new DatabaseSync(join(root, 'User Data/Profile 2/Web Data'))
  try {
    db.exec('ALTER TABLE keywords ADD COLUMN safe_for_autoreplace INTEGER')
    const add = db.prepare('INSERT INTO keywords VALUES(?,?,?,?,0)')
    add.run('First', 'bing.com', 'https://www.google.com/search?q={searchTerms}', 1)
    add.run('Second', 'google.com', 'https://www.bing.com/search?q={searchTerms}', 3)
    add.run('Collision', 'ecosia.org', 'https://duckduckgo.com/?q={searchTerms}', 5)
    add.run(
      'Depends on collision',
      'duckduckgo.com',
      'https://search.brave.com/search?q={searchTerms}',
      6,
    )
  } finally {
    db.close()
  }
  const plan = read()
  const profile = prepareSwitch(plan, {
    ticket: plan.preview.ticket,
    profiles: [plan.preview.profiles[1].id],
    categories: ['profile'],
    reopen: false,
  }).data.profiles[0]
  assert.deepEqual(profile.engineAliases, {
    Google: { name: 'First', keyword: 'bing.com' },
    Bing: { name: 'Second', keyword: 'google.com' },
  })
  // A custom default from Preferences alone gets an unused keyword.
  const file = join(root, 'User Data/Profile 2/Preferences')
  const prefs = JSON.parse(readFileSync(file, 'utf8'))
  prefs.default_search_provider_data.template_url_data = {
    short_name: 'Garden pictures',
    keyword: 'bing.com',
    url: 'https://garden.example/search?q={searchTerms}',
  }
  writeFileSync(file, JSON.stringify(prefs))
  const review = read()
  const studio = review.preview.profiles[1].id
  const allowed = prepareSwitch(review, {
    ticket: review.preview.ticket,
    profiles: [studio],
    categories: ['profile'],
    reopen: false,
    defaultSearchProfiles: [studio],
  }).data.profiles[0]
  assert.deepEqual(allowed.engineAliases, profile.engineAliases)
  assert.equal(allowed.searches.find((s) => s.id === allowed.defaultSearchId)?.keyword, 'bing.com-2')
  assert.equal(navigateTo('a garden', allowed), 'https://garden.example/search?q=a%20garden')
})

test('reviewed content exceptions require this scan and Profile and never change their source', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const original = JSON.parse(readFileSync(path, 'utf8'))
  const exact = 'https://work.example:443,*'
  const exceptions = original.profile.content_settings.exceptions
  exceptions.javascript[exact] = { setting: 1 }
  exceptions.images[exact] = { setting: 1 }
  exceptions.popups = { 'https://unselected.example:443,*': { setting: 1 } }
  original.profile.default_content_setting_values.javascript = 2
  writeFileSync(path, JSON.stringify(original))
  const before = hash()
  const plan = read()
  const home = plan.preview.profiles.find((p) => p.directory === 'Default')!
  const studio = plan.preview.profiles.find((p) => p.directory === 'Profile 2')!
  assert.equal(home.contentRules, undefined)
  const [script, image, popup] = studio.contentRules!
  assert.equal(script.key, 'javascript')
  assert.equal(image.key, 'images')
  assert.equal(popup.key, 'popups')
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['profile'],
    reopen: false,
  }
  const stage = (values: Partial<SwitchChoice>) => prepareSwitch(plan, { ...choice, ...values })
  const origin = script.origin
  const regular = stage({})
  const old = regular.data.profiles.find((p) => p.id === studio.id)!.sites[origin]
  assert.equal(old.permissions?.javascript, undefined)
  assert.equal(old.permissions?.notifications, 'deny')
  const stale = read().preview.profiles.find((p) => p.directory === studio.directory)!
  for (const bad of [[script.id, script.id], [origin], [stale.contentRules![0].id], [image.id, 'bad']])
    assert.throws(() => stage({ contentRules: bad }), /site exceptions/)
  assert.throws(() => stage({ profiles: [home.id], contentRules: [script.id] }), /site exceptions/)
  const reviewed = stage({ contentRules: [script.id, image.id] })
  const saved = reviewed.data.profiles.find((p) => p.id === studio.id)!
  const site = saved.sites[origin]
  assert.equal(saved.blockedPermissions?.includes('javascript'), true)
  assert.equal(site.permissions?.javascript, 'allow')
  assert.equal(site.permissions?.images, 'allow')
  assert.equal(site.permissions?.notifications, 'deny')
  assert.ok(site.permissionChanges?.javascript)
  assert.equal(site.zoom, old.zoom)
  assert.equal(saved.sites[popup.origin], undefined)
  assert.equal(reviewed.data.profiles.find((p) => p.id === home.id)!.sites[origin], undefined)
  assert.equal(reviewed.report.profiles.find((p) => p.id === studio.id)?.contentRuleCount, 2)
  assert.ok(!JSON.stringify(reviewed.report).includes('unselected.example'))
  assert.ok(!JSON.stringify(reviewed.report).includes(script.id))
  assert.equal(old.permissions?.javascript, undefined)
  const solo = stage({ categories: [], contentRules: [image.id] })
  assert.deepEqual(solo.data.profiles.find((p) => p.id === studio.id)!.sites[origin].permissions, {
    images: 'allow',
  })
  assert.deepEqual(stage({}).data.profiles.find((p) => p.id === studio.id)!.sites[origin], old)
  assert.deepEqual(hash(), before)
})

test('Switch preloading uses only a reviewed source preference and never enables another Profile', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const original = JSON.parse(readFileSync(path, 'utf8'))
  for (const [value, expected] of [
    [0, 'standard'],
    [1, 'standard'],
    [2, undefined],
    [3, 'extended'],
    ['3', undefined],
    [4, undefined],
    [true, undefined],
  ] as const) {
    writeFileSync(path, JSON.stringify({ ...original, net: { network_prediction_options: value } }))
    const before = hash()
    const plan = read()
    const studio = plan.preview.profiles.find((p) => p.directory === 'Profile 2')!
    const home = plan.preview.profiles.find((p) => p.directory === 'Default')!
    assert.equal(studio.preloadPages, expected)
    const choice: SwitchChoice = {
      ticket: plan.preview.ticket,
      profiles: [home.id, studio.id],
      categories: ['profile'],
      reopen: false,
    }
    const originalChoice = prepareSwitch(plan, choice)
    assert.equal(
      originalChoice.data.profiles.find((p) => p.id === studio.id)?.preloadPages,
      expected || value === 2 ? 'off' : undefined,
    )
    const selected = (ids: string[]) => prepareSwitch(plan, { ...choice, preloadProfiles: ids })
    assert.throws(() => selected([home.id]), /preloading/)
    assert.throws(() => selected([studio.id, studio.id]), /preloading/)
    assert.throws(
      () => prepareSwitch(plan, { ...choice, profiles: [home.id], preloadProfiles: [studio.id] }),
      /preloading/,
    )
    assert.throws(
      () => prepareSwitch(plan, { ...choice, categories: ['history'], preloadProfiles: [studio.id] }),
      /preloading/,
    )
    if (expected) {
      const result = selected([studio.id])
      assert.equal(result.data.profiles.find((p) => p.id === studio.id)?.preloadPages, expected)
      assert.equal(result.data.profiles.find((p) => p.id === home.id)?.preloadPages, undefined)
    } else assert.throws(() => selected([studio.id]), /preloading/)
    assert.deepEqual(hash(), before)
  }
})

test('discarding a Switch removes only the site scores staged with selected History visits', async (t) => {
  const { root, store, home, lib, choice, read, hash } = fixture(t)
  const folder = join(root, 'User Data', 'Default')
  const visit = Date.now() - 3000
  const setting = { rawScore: 29, pointsAddedToday: 2, lastEngagementTime: Number(chromiumTime(visit)) }
  const site_engagement = { 'https://gardens.example:443,*': { setting } }
  writeFileSync(
    join(folder, 'Preferences'),
    JSON.stringify({ profile: { content_settings: { exceptions: { site_engagement } } } }),
  )
  const source = new DatabaseSync(join(folder, 'History'))
  try {
    source
      .prepare('INSERT INTO visits(url,visit_time,transition) VALUES(1,?,0)')
      .run(chromiumTime(visit))
  } finally {
    source.close()
  }
  const before = hash()
  const keep = store.data.profiles[0].id
  lib.visit(keep, { url: garden, title: 'Botanica' }, true, visit, 'typed')
  const db = new DatabaseSync(join(home, 'Library.sqlite'), { readOnly: true })
  t.after(() => db.close())
  const scores = () =>
    db
      .prepare('SELECT points FROM visitScores ORDER BY points')
      .all()
      .map((row) => row.points)
  assert.deepEqual(scores(), [3])
  for (const mode of ['omit', 'cancel', 'restart'] as const) {
    const plan = read()
    const owner = plan.profiles[0]
    const bundle = prepareSwitch(plan, {
      ...choice,
      ticket: plan.preview.ticket,
      profiles: [owner.id],
      categories: mode === 'omit' ? ['profile'] : ['history'],
      archiveTargets: [owner.summary.spaces[0].id],
    })
    const tx = new SwitchTransaction(home, store, lib, bundle)
    assert.doesNotMatch(
      JSON.stringify([plan.preview, bundle.report]),
      /site_engagement|lastEngagementTime|rawScore|siteScore/,
    )
    if (mode === 'omit') {
      assert.equal(bundle.report.profiles[0].counts.history, undefined)
    } else {
      tx.stage(owner.id, [...owner.history!.rows()])
      assert.deepEqual(scores(), [3, 29])
    }
    if (mode === 'restart') await recoverSwitch(home, store, lib)
    else await tx.cancel()
    assert.deepEqual(scores(), [3])
    assert.equal(lib.history(owner.id).length, 0)
    assert.deepEqual(hash(), before)
  }
})

test('Cron and Notion Calendar preview defaults collapse to one separately reviewed service choice', () => {
  const read = (...entries: string[]) =>
    decodePreferences(Buffer.from('<plist version="1.0"><dict>' + entries.join('') + '</dict></plist>'))
  const older = '<key>cronPreviewEnabled</key>'
  const newer = '<key>notionCalendarPreviewEnabled</key>'
  const on = { notionCalendarPreview: true }
  const off = { notionCalendarPreview: false }
  for (const name of [older, newer]) {
    const choice = read(name + '<true/>')
    assert.deepEqual(choice.previews, on)
    assert.equal(choice.settings.notionCalendarPreview, undefined)
    assert.deepEqual(read(name + '<false/>').previews, off)
    assert.deepEqual(read(name + '<integer>1</integer>').previews, {})
  }
  assert.deepEqual(read(older + '<true/>', newer + '<true/>').previews, on)
  assert.deepEqual(read(newer + '<true/>', older + '<false/>').previews, off)
  assert.deepEqual(read(older + '<true/>', newer + '<false/>').previews, off)
  assert.deepEqual(read(older + '<true/>', newer + '<string>false</string>').previews, {})
})

test('Switch previews WebRTC routing for the right Profile and warns about site rules without copying them', (t) => {
  const { root, read, hash } = fixture(t)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const original = JSON.parse(readFileSync(path, 'utf8'))
  original.webrtc = {
    ip_handling_policy: 'disable_non_proxied_udp',
    ip_handling_url: [{ url: 'https://call.private.example', handling: 'default' }],
  }
  writeFileSync(path, JSON.stringify(original))
  const before = hash()
  const plan = read()
  const studio = plan.preview.profiles.find((p) => p.directory === 'Profile 2')!
  const home = plan.preview.profiles.find((p) => p.directory === 'Default')!
  assert.equal(studio.rtcPolicy, 'disable_non_proxied_udp')
  assert.equal(home.rtcPolicy, undefined)
  assert.match(plan.preview.problems.join(' '), /Profile 2 · Site-specific WebRTC/)
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [home.id, studio.id],
    categories: ['profile'],
    reopen: false,
  }
  const picked = prepareSwitch(plan, choice).data.profiles
  assert.equal(picked.find((p) => p.id === studio.id)?.rtcPolicy, 'disable_non_proxied_udp')
  assert.equal(picked.find((p) => p.id === home.id)?.rtcPolicy, undefined)
  const skipped = prepareSwitch(plan, { ...choice, categories: [] }).data.profiles
  assert.equal(skipped.find((p) => p.id === studio.id)?.rtcPolicy, undefined)
  assert.doesNotMatch(JSON.stringify([plan.preview, picked]), /call\.private\.example/)
  assert.deepEqual(hash(), before)
})

test('Archive pages use only exact Profile icons, after saved images and before the category decisions', (t) => {
  const { root, read, hash } = fixture(t)
  const { saved, historyIcon } = addWebsiteIcons(root)
  const file = join(root, 'StorableArchiveItems.json')
  const rows = JSON.parse(readFileSync(file, 'utf8'))
  const first = rows.items[0]
  const other = rows.items[1]
  const preview = rows.items[2]
  const address = url + 'old'
  // On the sidebar the document's icon is a valid fallback for an
  // anchor. An older Archive page still needs an exact match.
  const sidebar = join(root, 'StorableSidebar.json')
  const container = JSON.parse(readFileSync(sidebar, 'utf8'))
  container.sidebar.containers[1].items.favorite.data.tab.savedURL = address + '#title'
  writeFileSync(sidebar, JSON.stringify(container))
  other.sidebarItem.data.tab.savedURL = address
  preview.sidebarItem.data.tab.savedURL = address
  const extra = (name: string, suffix: string) => ({
    ...first,
    archivedAt: first.archivedAt + rows.items.length,
    sidebarItem: { id: name, data: { tab: { savedURL: address + suffix, savedTitle: name } } },
  })
  rows.items.push(extra('new section', '#title'), extra('other query', '?t=2'))
  const embedded = extra('personalized', '?t=3')
  Object.assign(embedded.sidebarItem.data.tab, { savedFaviconPNGData: saved.split(',')[1] })
  rows.items.push(embedded)
  writeFileSync(file, JSON.stringify(rows))
  const backup = 'StorableArchiveItems.2026-03-11-09-10-12-858.json'
  writeFileSync(join(root, backup), JSON.stringify(rows))
  const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
  try {
    const insert = db.prepare('INSERT INTO icon_mapping VALUES(?, ?)')
    insert.run(address, 1)
    insert.run(address + '?t=3', 1)
    db.exec('ALTER TABLE icon_mapping ADD COLUMN page_url_type INTEGER DEFAULT 0')
  } finally {
    db.close()
  }
  const before = hash()
  const plan = read()
  const [a, b] = plan.profiles
  assert.equal(a.tables.icons.get(address + '#title'), historyIcon)
  assert.equal(a.summary.archiveIcons, 2)
  assert.equal(b.summary.archiveIcons, undefined)
  assert.equal(plan.preview.archiveGroups[0].icons, undefined)
  assert.equal(JSON.stringify(plan.preview).includes(historyIcon), false)
  function start(categories: SwitchChoice['categories']) {
    return prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [a.id, b.id],
      categories,
      reopen: false,
      archiveTargets: [a.summary.spaces[0].id],
    })
  }
  const both = start(['icons', 'archive'])
  const find = (suffix: string) =>
    both.data.archive.find(
      (row) =>
        row.profileId === a.id && row.tab.pages[0].url === address + suffix && row.reason !== 'little',
    )
  assert.equal(find('')?.tab.pages[0].favicon, historyIcon)
  assert.equal(find('#title')?.tab.pages[0].favicon, undefined)
  assert.equal(find('?t=2')?.tab.pages[0].favicon, undefined)
  assert.equal(find('?t=3')?.tab.pages[0].favicon, saved)
  assert.equal(both.data.archive.filter((r) => r.tab.pages[0].favicon).length, 2)
  assert.equal(both.report.counts.icons, (start(['icons']).report.counts.icons ?? 0) + 2)
  assert.ok(start(['archive']).data.archive.every((row) => !row.tab.pages[0].favicon))
  assert.equal(start(['icons']).data.archive.length, 0)
  const older = readSource({
    root,
    standard: '',
    preferences: '',
    ticket: uid(),
    setup: true,
    preferredArchive: backup,
  })
  assert.equal(
    older.preview.archiveGroups.reduce((sum, g) => sum + (g.icons ?? 0), 0),
    1,
  )
  assert.deepEqual(hash(), before)
})

test('Switch reads only selected Profiles’ site autofill limits and leaves patterns out of the preview', (t) => {
  const { root, read, hash } = fixture(t)
  const saved = 'https://[*.]private.example.test:443'
  writeFileSync(
    join(root, 'User Data/Default/Preferences'),
    JSON.stringify({
      autofill: {
        types_blocked: [
          { url_pattern: saved, blocked_types: ['contact_info'] },
          { url_pattern: 'https://other.example.test/path', blocked_types: ['all'] },
        ],
      },
    }),
  )
  const before = hash()
  const plan = read()
  const [a, b] = plan.profiles
  assert.match(plan.preview.problems.join(' '), /site-specific autofill limits/)
  assert.doesNotMatch(JSON.stringify(plan.preview), /private\.example\.test|other\.example\.test/)
  const run = (id: string, profile: boolean) =>
    prepareSwitch(plan, {
      ticket: plan.preview.ticket,
      profiles: [id],
      categories: profile ? ['profile'] : ['preferences'],
      reopen: false,
    })
  const switched = run(a.id, true)
  assert.deepEqual(switched.data.profiles[0].fillBlocks, { [saved]: ['addresses'] })
  assert.doesNotMatch(JSON.stringify(switched.report), /private\.example\.test|other\.example\.test/)
  assert.equal(run(a.id, false).data.profiles[0].fillBlocks, undefined)
  assert.equal(run(b.id, true).data.profiles[0].fillBlocks, undefined)
  assert.deepEqual(hash(), before)
})

test('reviewing an Easels export keeps the source and unpublished pictures apart until the switch commits', async (t) => {
  const { root, home, store, lib, read, hash } = fixture(t)
  addDocumentFixture(root)
  const before = hash()
  const plan = read()
  const [first, other] = plan.profiles
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [first.id, other.id],
    categories: [],
    reopen: false,
  }
  const image = plan.captures[0].bytes
  const frame = { x: 0.1, y: 0.2, width: 0.35, height: 0.3 }
  const input = {
    zip: false,
    name: 'easel.json',
    data: Buffer.from(
      JSON.stringify({
        easelID: 'sample-board',
        title: 'New board title',
        objects: [
          { frame, content: { type: 'image', src: 'images/1.png' } },
          { frame, content: { type: 'image', src: 'images/1.png' } },
        ],
      }),
    ),
    images: [['images/1.png', image] as [string, Uint8Array]],
  }
  const { source, images } = reviewBoards(choice.ticket, plan.profiles, input)
  const { preview } = source
  assert.deepEqual(boardTargets(preview, choice, []), [''])
  assert.deepEqual(boardTargets(preview, { ...choice, profiles: [first.id] }, []), [first.id])
  assert.deepEqual(boardTargets(preview, { ...choice, profiles: [other.id] }, [first.id]), [''])
  assert.equal(images.length, 1)
  assert.deepEqual(preview.documents[0].pictures, [0])
  assert.equal(Object.keys(store.data.docs).length, 0)
  const selected = { token: preview.token, targets: [first.id], pictures: images }
  function stage() {
    const bundle = prepareSwitch(plan, choice)
    const assets = stageBoards(bundle, source, selected)
    assert.equal(assets.size, 1)
    assert.equal(bundle.data.media.length, 0)
    const [picture] = assets
    const path = join(home, 'Captures', picture[0] + '.png')
    assert.ok(!existsSync(path))
    const tx = new SwitchTransaction(home, store, lib, bundle)
    return { tx, bundle, path, picture }
  }
  const short = stage()
  assert.throws(() => short.tx.finish(), /capture/i)
  await short.tx.cancel()
  const interrupted = stage()
  interrupted.tx.picture(...interrupted.picture)
  assert.ok(existsSync(interrupted.path))
  await recoverSwitch(home, store, lib)
  assert.ok(!existsSync(interrupted.path))
  assert.equal(Object.keys(store.data.docs).length, 0)
  const { tx, path, picture, bundle } = stage()
  tx.picture(...picture)
  tx.finish()
  const board = Object.values(store.data.docs)[0]
  assert.ok(board.type === 'easel' && board.profileId === first.id)
  assert.equal(board.objects.length, 2)
  assert.ok(board.objects.every((obj) => obj.href === 'arc-media://' + picture[0]))
  assert.ok(existsSync(path))
  assert.deepEqual(bundle.report.profiles[0].easels, {
    imported: 1,
    attached: 1,
    recovered: 0,
    missing: 0,
  })
  assert.equal(bundle.report.profiles[1].easels, undefined)
  assert.ok(
    Object.values(store.data.profiles.find((p) => p.id === other.id)!.pendingDocuments!).some(
      (v) => v.type === 'easel',
    ),
  )
  assert.deepEqual(hash(), before)
  validateWorkspace(store.data)
})

test('Easels from another selection cannot enter a switch or choose a destination outside its Profiles', (t) => {
  const { plan, store } = fixture(t)
  const [first, other] = plan.profiles
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [first.id],
    categories: [],
    reopen: false,
  }
  const bundle = prepareSwitch(plan, choice)
  const { source } = reviewBoards(choice.ticket, plan.profiles, {
    zip: false,
    name: 'board.json',
    data: Buffer.from(JSON.stringify({ title: 'No matching pin', objects: [] })),
  })
  const selection = { token: source.preview.token, targets: [first.id], pictures: [] }
  for (const targets of [[], [''], [other.id], [first.id, first.id], [store.data.profiles[0].id]])
    assert.throws(() => stageBoards(bundle, source, { ...selection, targets }), /selection changed/)
  assert.throws(() => stageBoards(bundle, source, { ...selection, token: uid() }), /selection changed/)
  assert.throws(() => stageBoards(bundle, { ...source, ticket: uid() }, selection), /selection changed/)
  assert.throws(() => stageBoards(bundle, undefined, selection), /selection changed/)
  assert.deepEqual(Object.keys(bundle.data.docs), [])
  const row = source.preview.documents[0]
  row.matches = [{ owner: other.id, archive: false, byTitle: false }]
  assert.deepEqual(boardTargets(source.preview, choice, []), [''])
  row.matches = [{ owner: first.id, archive: true, byTitle: false }]
  assert.deepEqual(boardTargets(source.preview, choice, []), [''])
  assert.deepEqual(boardTargets(source.preview, { ...choice, categories: ['archive'] }, []), [first.id])
  assert.deepEqual(boardTargets(source.preview, { ...choice, categories: ['archive'] }, ['']), [''])
})

test('Switch avoids choosing between duplicate Easels and accounts for missing pictures only in selected boards', (t) => {
  const { root, read } = fixture(t)
  addDocumentFixture(root)
  const plan = read()
  const owner = plan.profiles[0].id
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [owner],
    categories: [],
    reopen: false,
  }
  const board = (name: string, src: string) => ({
    name,
    data: Buffer.from(
      JSON.stringify({
        easelID: 'sample-board',
        title: name,
        objects: [
          { frame: { x: 0.1, y: 0.2, width: 0.35, height: 0.3 }, content: { type: 'image', src } },
        ],
      }),
    ),
  })
  const { source } = reviewBoards(choice.ticket, plan.profiles, {
    name: 'Collection',
    boards: [board('April/easel.json', 'images/april.png'), board('May/easel.json', 'images/may.png')],
  })
  assert.deepEqual(boardTargets(source.preview, choice, []), ['', ''])
  const bundle = prepareSwitch(plan, choice)
  stageBoards(bundle, source, { token: source.preview.token, targets: [owner, owner], pictures: [] })
  assert.deepEqual(bundle.report.profiles[0].easels, {
    imported: 2,
    attached: 0,
    recovered: 0,
    missing: 2,
  })
  assert.equal(Object.keys(bundle.data.docs).length, 2)
  const again = prepareSwitch(plan, choice)
  stageBoards(again, source, { token: source.preview.token, targets: [owner, ''], pictures: [] })
  assert.deepEqual(again.report.profiles[0].easels, {
    imported: 1,
    attached: 1,
    recovered: 0,
    missing: 1,
  })
})

test('a Notes export is matched against the selected local copies and does not send bodies or paths to the review', (t) => {
  const { read, root, home, store, lib } = fixture(t)
  addDocumentFixture(root)
  const plan = read()
  const [first, other] = plan.profiles
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [first.id, other.id],
    categories: ['notes'],
    reopen: false,
  }
  const files = {
    skipped: 0,
    notes: [
      { name: 'Packing.md', title: 'Travel notes', body: 'Private packing list' },
      { name: 'Local draft.md', title: 'Local draft', body: 'First line\nSecond line' },
      { name: 'Studio.md', title: 'Plans', body: 'Unpublished text' },
    ],
  }
  const draft = reviewSwitchNotes(plan, choice, files)
  assert.doesNotMatch(JSON.stringify(draft.preview), /Private packing list|First line|Unpublished text/)
  const [pin, repeat, extra] = draft.preview.items
  assert.ok(draft.preview.links.some((link) => link.id === pin.target && link.profileId === first.id))
  assert.ok(repeat.repeated && !repeat.target)
  assert.equal(extra.target, '')
  const bundle = prepareSwitch(plan, choice)
  const noteExport = { token: draft.preview.ticket, targets: [pin.target, first.id, other.id] }
  const target = { ...choice, noteExport }
  const changed: SwitchChoice = { ...target, categories: [] }
  assert.throws(() => stageSwitchNotes(bundle, changed, draft), /destinations changed/)
  assert.throws(
    () => stageSwitchNotes(bundle, { ...choice, noteExport: { ...noteExport, token: uid() } }, draft),
    /destinations changed/,
  )
  assert.throws(
    () =>
      stageSwitchNotes(
        bundle,
        {
          ...choice,
          noteExport: { ...noteExport, targets: [pin.target, first.id, store.data.profiles[0].id] },
        },
        draft,
      ),
    /changed/,
  )
  assert.equal(Object.keys(bundle.data.docs).length, 1)
  stageSwitchNotes(bundle, target, draft)
  assert.equal(Object.keys(store.data.docs).length, 0)
  assert.deepEqual(bundle.report.profiles[0].noteExport, { imported: 1, attached: 1, repeated: 1 })
  assert.deepEqual(bundle.report.profiles[1].noteExport, { imported: 1, attached: 0, repeated: 0 })
  assert.equal(bundle.data.docs[pin.target].title, 'Travel notes')
  assert.equal(bundle.data.docs[pin.target].profileId, first.id)
  assert.equal(Object.values(bundle.data.docs).find((d) => d.title === 'Plans')?.profileId, other.id)
  assert.equal(Object.values(bundle.data.docs).filter((d) => d.title === 'Local draft').length, 1)
  const tx = new SwitchTransaction(home, store, lib, bundle)
  tx.finish()
  assert.equal(store.data.docs[pin.target].title, 'Travel notes')
  validateWorkspace(store.data)
})

test('changing the switch selection rechecks Note suggestions and keeps deliberate overrides inside their chosen Profile', (t) => {
  const { read, root } = fixture(t)
  addDocumentFixture(root)
  const plan = read()
  const [first, other] = plan.profiles
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [first.id, other.id],
    categories: ['notes'],
    reopen: false,
  }
  const file = {
    skipped: 0,
    notes: [
      { name: 'Packing.md', title: 'Travel notes', body: 'Cameras' },
      { name: 'Local draft.md', title: 'Local draft', body: 'First line\nSecond line' },
      { name: 'Studio.md', title: 'Plans', body: 'Sunday' },
    ],
  }
  const current = reviewSwitchNotes(plan, choice, file).preview
  const updated = reviewSwitchNotes(plan, { ...choice, categories: [] }, file).preview
  assert.ok(current.items[1].repeated)
  const link = updated.items[1].target
  assert.ok(link && link !== first.id)
  assert.deepEqual(
    revisedTargets(updated, { ...current, targets: ['', '', other.id] }, choice.profiles),
    ['', link, other.id],
  )
  const removed = reviewSwitchNotes(plan, { ...choice, profiles: [first.id] }, file).preview
  assert.deepEqual(revisedTargets(removed, { ...current, targets: ['', '', other.id] }, [first.id]), [
    '',
    '',
    '',
  ])
  assert.equal(
    noteScope(choice),
    noteScope({ ...choice, categories: ['notes', 'history'], reopen: true }),
  )
  assert.notEqual(noteScope(choice), noteScope({ ...choice, categories: ['notes', 'archive'] }))
})

test('an explicit Mac Option Shift Command N binding for New Folder survives a switch', () => {
  const { shortcuts, labels, skipped } = readShortcuts({
    userOverrides: {
      newFolder: { shortcut: { deviceIndependentModifierFlags: 0x1a0000, keyEquivalent: 'n' } },
    },
  })
  assert.equal(skipped, 0)
  assert.deepEqual(shortcuts, { newFolder: 'Mod+Alt+Shift+N' })
  assert.equal(labels.length, 1)
  assert.match(labels[0], /New Folder/)
})

test('a picture-only Easel must have normalized pixels to reconnect a pin during Switch', async (t) => {
  const { root, read, hash } = fixture(t)
  addDocumentFixture(root)
  const plan = read()
  const profile = plan.profiles[0].id
  const choice: SwitchChoice = {
    ticket: plan.preview.ticket,
    profiles: [profile],
    categories: [],
    reopen: false,
  }
  const photo = join(root, 'Moodboard.png')
  const image = plan.captures[0].bytes
  writeFileSync(photo, image)
  const before = hash()
  const input = await readEaselSource([photo])
  const { source } = reviewBoards(choice.ticket, plan.profiles, input)
  assert.equal(source.preview.documents[0].imageOnly, true)
  const bundle = prepareSwitch(plan, choice)
  const selected = { token: source.preview.token, targets: [profile] }
  assert.throws(
    () => stageBoards(bundle, source, { ...selected, pictures: [null] }),
    /could not be opened/,
  )
  assert.equal(bundle.boardAssets, undefined)
  assert.deepEqual(Object.keys(bundle.data.docs), [])
  const assets = stageBoards(bundle, source, { ...selected, pictures: [image] })
  assert.equal(assets.size, 1)
  assert.deepEqual(bundle.report.profiles[0].easels, {
    imported: 1,
    recovered: 0,
    attached: 1,
    missing: 0,
    imageBoards: 1,
  })
  assert.deepEqual(hash(), before)
})

test('Switch previews the live JSON Formatter theme in each Profile and can apply it without installing an extension', (t) => {
  const { root, read, hash } = fixture(t)
  addFormatter(root, 'Default', 'force_dark')
  addFormatter(root, 'Profile 2', 'force_light')
  const before = hash()
  const plan = read()
  const [a, b] = plan.profiles
  assert.ok(!plan.preview.defaults.includes('jsonFormatter'))
  assert.equal(a.summary.jsonFormatter, 'dark')
  assert.equal(b.summary.jsonFormatter, 'light')
  assert.equal(a.summary.counts.jsonFormatter, 1)
  assert.equal(b.summary.counts.jsonFormatter, 1)
  const choices = { ticket: plan.preview.ticket, profiles: [a.id, b.id], reopen: false }
  const ordinary = prepareSwitch(plan, { ...choices, categories: ['extensions', 'profile'] })
  assert.equal(ordinary.data.profiles[0].jsonDisplay, undefined)
  assert.equal(ordinary.report.counts.jsonFormatter, undefined)
  const only = prepareSwitch(plan, { ...choices, categories: ['jsonFormatter'] })
  assert.equal(only.report.counts.jsonFormatter, 2)
  assert.deepEqual(
    only.data.profiles.map((p) => p.jsonDisplay),
    ['dark', 'light'],
  )
  assert.deepEqual(
    only.report.profiles.map((p) => p.extensions),
    [[], []],
  )
  const one = prepareSwitch(plan, { ...choices, profiles: [b.id], categories: ['jsonFormatter'] })
  assert.equal(one.report.counts.jsonFormatter, 1)
  assert.deepEqual(
    one.data.profiles.map((p) => p.jsonDisplay),
    ['light'],
  )
  assert.doesNotMatch(
    JSON.stringify([plan.preview, only.data, only.report]),
    /only in the fixture|unrelated formatter data|user_prefs_v3|force_dark|force_light/,
  )
  assert.deepEqual(hash(), before)
})

test('Switch ignores deleted, invalid, restricted and non-store formatter preferences and never repairs a damaged database', (t) => {
  const { root, read, hash } = fixture(t)
  const selection = () => read().profiles[0].summary.jsonFormatter
  for (const [mode, row, expected] of [
    ['system', {}, 'device'],
    ['force_dark', { state: 0 }, 'off'],
    ['force_dark', { state: 2 }, undefined],
    ['force_dark', { location: 4 }, undefined],
    ['force_light', { withholding_permissions: true }, undefined],
    [undefined, {}, undefined],
    ['not_a_theme', {}, undefined],
    [true, {}, undefined],
  ] as const) {
    addFormatter(root, 'Default', mode, row)
    assert.equal(selection(), expected)
  }
  addFormatter(root, 'Default', 'force_light', { was_installed_by_default: true })
  const bundled = read().profiles[0].summary
  assert.equal(bundled.jsonFormatter, 'light')
  assert.equal(bundled.counts.extensions, 0)
  addFormatter(root, 'Default', 'force_dark', { was_installed_by_default: true, blacklist_state: 1 })
  assert.equal(selection(), undefined)
  const folder = addFormatter(root, 'Default', 'force_light')
  writeFileSync(join(folder, 'CURRENT'), 'bad')
  const before = hash()
  const plan = read()
  assert.equal(plan.profiles[0].summary.jsonFormatter, undefined)
  assert.equal(plan.profiles[0].summary.counts.jsonFormatter, undefined)
  assert.equal(plan.profiles[0].summary.counts.extensions, 1)
  assert.match(JSON.stringify(plan.preview), /Default · JSON Formatter/)
  assert.deepEqual(hash(), before)
})

function littleSwap(t: TestContext) {
  const { root, hash, store, home, lib, read, choice } = fixture(t)
  const shortcut = (keyEquivalent: string, deviceIndependentModifierFlags: number) => ({
    shortcut: { deviceIndependentModifierFlags, keyEquivalent },
    priority: 'overrideWebView',
  })
  writeFileSync(
    join(root, 'StorableKeyBindings.json'),
    JSON.stringify({
      userOverrides: {
        showLittleArc: shortcut('u', 0x1a0000),
        toggleSidebar: shortcut('n', 0x180000),
        newTab: shortcut('y', 0x1a0000),
      },
    }),
  )
  const before = hash()
  store.data.settings.globalLittle = true
  const plan = read()
  assert.equal(plan.preview.littleKey, 'Mod+Alt+Shift+U')
  const review: SwitchChoice = {
    ...choice,
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    archiveTargets: undefined,
    categories: ['shortcuts'],
    rebindLittle: plan.preview.littleKey,
  }
  const stage = (request = review) =>
    new SwitchTransaction(home, store, lib, prepareSwitch(plan, request))
  return { store, home, stage, plan, review, check: () => assert.deepEqual(hash(), before) }
}

test('Switch must see the exact Little Arc key again before replacing a system binding', (t) => {
  const { store, plan, review, stage, check } = littleSwap(t)
  for (const changes of [{ rebindLittle: 'Mod+Alt+Z' }, { categories: [] }, { rebindLittle: '' }])
    assert.throws(() => prepareSwitch(plan, { ...review, ...changes }), /Little Arc shortcut/)
  const tx = stage({ ...review, rebindLittle: undefined })
  const report = tx.finish(() => assert.fail('Unexpected global reservation'))
  assert.deepEqual(store.data.settings.shortcuts, { newTab: 'Mod+Alt+Shift+Y' })
  assert.deepEqual(store.data.settings.priorities, { newTab: 'browser' })
  assert.equal(report.counts.shortcuts, 1)
  assert.ok(report.skipped.some((s) => s.includes('global shortcut')))
  check()
})

test('an occupied global key also leaves its dependent shortcut and priority intact', (t) => {
  const { store, home, stage, check } = littleSwap(t)
  const report = stage().finish((enabled, keys) => {
    assert.equal(enabled, true)
    assert.equal(keys.little, 'Mod+Alt+Shift+U')
    assert.equal(keys.sidebar, 'Mod+Alt+N')
    return undefined
  })
  const reloaded = new WorkspaceStore(home).data.settings
  assert.deepEqual(reloaded.shortcuts, { newTab: 'Mod+Alt+Shift+Y' })
  assert.deepEqual(store.data.settings.priorities, { newTab: 'browser' })
  assert.equal(reloaded.globalLittle, true)
  assert.equal(report.counts.shortcuts, 1)
  assert.ok(report.skipped.some((s) => s.includes('Little Arc shortcut')))
  assert.ok(report.skipped.some((s) => s.includes('1 shortcut conflicts')))
  check()
})

test('a saved global key swap takes effect only after publication, including retrying a failed write', async (t) => {
  const { store, home, stage, check } = littleSwap(t)
  const expected = { little: 'Mod+Alt+Shift+U', sidebar: 'Mod+Alt+N', newTab: 'Mod+Alt+Shift+Y' }
  const calls: boolean[] = []
  const reserve = (enabled: boolean, keys: Record<string, string>) => {
    assert.equal(enabled, true)
    assert.deepEqual(store.data.settings.shortcuts, {})
    assert.deepEqual(keys, expected)
    return (saved: boolean) => {
      assert.deepEqual(store.data.settings.shortcuts, saved ? expected : {})
      calls.push(saved)
    }
  }
  const first = stage()
  const publish = store.publishSwitch
  store.publishSwitch = () => {
    throw Error('Could not write')
  }
  assert.throws(() => first.finish(reserve), /Could not write/)
  store.publishSwitch = publish
  await first.cancel()
  const report = stage().finish(reserve)
  assert.equal(report.counts.shortcuts, 3)
  assert.deepEqual(calls, [false, true])
  assert.deepEqual(new WorkspaceStore(home).data.settings.shortcuts, expected)
  assert.equal(store.data.settings.priorities.little, 'browser')
  check()
})

test('turning off a global binding restores the local Little Arc key only after saving', (t) => {
  const { root, read, choice, store, home, lib } = fixture(t)
  store.data.settings.globalLittle = true
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    '<plist version="1.0"><dict><key>globalLittleBrowserHotkeyEnabled</key><false/></dict></plist>',
  )
  writeFileSync(
    join(root, 'StorableKeyBindings.json'),
    JSON.stringify({
      userOverrides: {
        showLittleArc: { shortcut: { deviceIndependentModifierFlags: 0x1a0000, keyEquivalent: 'u' } },
      },
    }),
  )
  const plan = read()
  const bundle = prepareSwitch(plan, {
    ...choice,
    ticket: plan.preview.ticket,
    profiles: plan.profiles.map((p) => p.id),
    archiveTargets: undefined,
    categories: ['shortcuts'],
    optional: ['globalLittle'],
  })
  const settled: boolean[] = []
  const report = new SwitchTransaction(home, store, lib, bundle).finish((enabled, assignments) => {
    assert.equal(enabled, false)
    assert.equal(store.data.settings.globalLittle, true)
    assert.equal(assignments.little, 'Mod+Alt+Shift+U')
    return (saved) => {
      settled.push(saved)
      assert.equal(store.data.settings.globalLittle, false)
    }
  })
  assert.deepEqual(settled, [true])
  assert.equal(report.counts.shortcuts, 1)
  assert.equal(report.counts.preferences, 1)
  assert.equal(new WorkspaceStore(home).data.settings.shortcuts.little, 'Mod+Alt+Shift+U')
})

test('an in-browser collision cannot silently activate a different global shortcut', (t) => {
  const { store, stage, review, check } = littleSwap(t)
  store.data.settings.globalLittle = false
  store.data.settings.shortcuts.history = 'Mod+Alt+Shift+U'
  const report = stage({ ...review, optional: ['globalLittle'] }).finish(() =>
    assert.fail('A different key would have been registered'),
  )
  assert.equal(report.counts.preferences, 0)
  assert.equal(report.counts.shortcuts, 1)
  assert.equal(store.data.settings.globalLittle, false)
  assert.deepEqual(store.data.settings.shortcuts, {
    history: 'Mod+Alt+Shift+U',
    newTab: 'Mod+Alt+Shift+Y',
  })
  check()
})

test('Arc’s Exit key can keep Escape with a priority, change keys or be cleared without claiming it for other actions', () => {
  const saved = (identifier: string, keyEquivalent: string, deviceIndependentModifierFlags: number) => ({
    action: { identifier },
    state: { valid: { _0: { keyEquivalent, deviceIndependentModifierFlags } } },
    priority: 'promptAfterConsumedByWebView',
  })
  const original = readShortcuts({
    userOverrides: [saved('exit', '\x1b', 0), saved('newTab', '\x1b', 0)],
  })
  assert.equal(original.skipped, 1)
  assert.deepEqual(original.shortcuts, {})
  assert.deepEqual(original.priorities, { escape: 'both' })
  const changed = readShortcuts({ userOverrides: [saved('exit', '\x1b', 0x100000)] })
  assert.equal(changed.skipped, 0)
  assert.deepEqual(changed.shortcuts, { escape: 'Mod+Escape' })
  assert.match(changed.labels[0], /Exit — ⌘⎋/)
  const cleared = readShortcuts({
    userOverrides: [{ action: { identifier: 'exit' }, state: { unset: {} } }],
  })
  assert.deepEqual(cleared.shortcuts, { escape: '' })
})
