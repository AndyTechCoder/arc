import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { allSwitches, mixedTypes } from '../arcPreferences'
import { switchChanges, suggestedSwitches, type ArcSwitch } from '../../src/shared/arcPreferences'
import { defaults } from '../../src/shared/workspace'
import { WorkspaceStore } from '../../src/main/storage'
import { maxPreferencesSize, readArcPreferences } from '../../src/main/preferenceReader'
import { cancelSettings, importSettings, previewSettings } from '../../src/main/preferenceImport'
import type { WindowContext } from '../../src/main/windows'

function context() {
  return { store: new WorkspaceStore(), options: { mode: 'browser' } } as WindowContext
}
function plist(content: string) {
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>${content}</dict></plist>`)
}

test('binary preferences keep only matching top-level Booleans and favor explicit Shift-click', () => {
  const read = readArcPreferences(allSwitches)
  assert.deepEqual(read, {
    values: {
      peek: false,
      shiftPeek: false,
      optionLittle: false,
      globalLittle: true,
      tidyTabs: true,
      tidyTitles: true,
      tidyDownloads: true,
      hoverCards: true,
      instantLinks: true,
      maxAutoOptIn: true,
    },
    inferredShift: false,
  })
  const preview = { ticket: '', ...read }
  assert.equal(switchChanges(defaults(), preview.values).length, 10)
  assert.deepEqual(suggestedSwitches(defaults(), preview), [
    'peek',
    'shiftPeek',
    'optionLittle',
    'tidyTabs',
  ])
  const fallback = readArcPreferences(mixedTypes)
  assert.deepEqual(fallback, { values: { shiftPeek: false }, inferredShift: true })
  assert.deepEqual(suggestedSwitches(defaults(), { ticket: '', ...fallback }), [])
})

test('the app switching preference is inverted, opt-in and separate from automatic tab entry', () => {
  const key = '<key>autoPIPOnAppSwitchDisabled</key>'
  const off = readArcPreferences(plist(key + '<true/>'))
  assert.deepEqual(off.values, { pictureOnAppSwitch: false })
  const on = readArcPreferences(
    plist(key + '<false/><key>autoPictureInPictureOnWindowOccluded</key><false/>'),
  )
  assert.deepEqual(on.values, { pictureOnAppSwitch: true })
  assert.deepEqual(suggestedSwitches(defaults(), { ticket: '', ...on }), [])
  assert.deepEqual(
    suggestedSwitches({ ...defaults(), pictureOnAppSwitch: true }, { ticket: '', ...off }),
    ['pictureOnAppSwitch'],
  )
  assert.deepEqual(readArcPreferences(plist(key + '<integer>0</integer>')).values, {})
})

test('XML ignores absent, nested and non-Boolean switches and unknown names including special property names', () => {
  const data = plist(`
    <key>account</key><string>Personal data</string>
    <key>archive</key><array><dict><key>tidyTabsEnabled</key><true/></dict></array>
    <key>tidyTabsEnabled</key><integer>1</integer>
    <key>renameDownloadsEnabled</key><string>true</string>
    <key>__proto__</key><true/>
    <key>modalEnabled</key><false/>
    <key>shiftClickModalEntryPointEnabled</key><integer>0</integer>
    <key>disableShiftClickToOpenLinksInModal</key><true/>
    <key>hoverCardsEnabled</key><true/>`)
  const expected = { values: { peek: false, hoverCards: true }, inferredShift: false }
  assert.deepEqual(readArcPreferences(data), expected)
  assert.deepEqual(
    readArcPreferences(Buffer.from('\uFEFF' + data.toString().replace('UTF-8', 'UTF-16'), 'utf16le')),
    expected,
  )
  assert.deepEqual(readArcPreferences(plist('<key>unrelated</key><true/>')).values, {})
  if (process.platform === 'darwin') {
    const binary = execFileSync('/usr/bin/plutil', ['-convert', 'binary1', '-o', '-', '-'], {
      input: data,
    })
    assert.deepEqual(readArcPreferences(binary), expected)
  }
})

test('invalid, ambiguous, oversized and truncated preferences have a generic error', () => {
  const badOffset = Buffer.from(allSwitches)
  badOffset[badOffset.length - 1] = 0
  for (const data of [
    badOffset,
    allSwitches.subarray(0, 32),
    mixedTypes.subarray(0, -1),
    Buffer.from('not a plist'),
    Buffer.alloc(maxPreferencesSize + 1),
    Buffer.from('<plist><array/></plist>'),
    plist('<key>modalEnabled</key><true><false/></true>'),
    plist('<key>modalEnabled</key>'),
    plist('<key>modalEnabled</key><true/><key>modalEnabled</key><false/>'),
    plist('<key>Private data</key><string>unclosed'),
    Buffer.from('<!DOCTYPE plist [<!ENTITY text "Private data">]><plist><dict/></plist>'),
  ])
    assert.throws(() => readArcPreferences(data), /^Error: Choose a (valid Arc )?preferences file /)
})

test('imports bind a copied selection to one regular window and cannot replay or change other settings', () => {
  const first = context()
  const other = context()
  const before = structuredClone(first.store.data.settings)
  const preview = previewSettings(first, allSwitches)
  const selection = {
    ticket: preview.ticket,
    selected: ['tidyTabs', 'autoCheckUpdates', 'chatGPT', 'peek'] as ArcSwitch[],
  }
  preview.values.peek = true
  preview.values.tidyTabs = false
  const register = () => assert.fail('shortcut was not selected')
  assert.throws(() => importSettings(other, selection, register), /expired/)
  assert.equal(importSettings(first, selection, register), 2)
  assert.deepEqual(first.store.data.settings, { ...before, tidyTabs: true, peek: false })
  assert.equal(first.store.revision, 1)
  assert.throws(() => importSettings(first, selection, register), /expired/)
  const cancelled = previewSettings(first, allSwitches)
  cancelSettings(first, cancelled.ticket)
  assert.throws(
    () => importSettings(first, { ...selection, ticket: cancelled.ticket }, register),
    /expired/,
  )
  first.options.mode = 'incognito'
  assert.throws(() => previewSettings(first, allSwitches), /regular window/)
})

test('a busy system shortcut fails the whole import and lets the user deselect or retry', () => {
  const ctx = context()
  const { ticket } = previewSettings(ctx, allSwitches)
  const selected: ArcSwitch[] = ['globalLittle', 'hoverCards']
  assert.throws(() => importSettings(ctx, { ticket, selected }, () => false), /Another app/)
  assert.equal(ctx.store.revision, 0)
  assert.equal(ctx.store.data.settings.hoverCards, false)
  assert.equal(
    importSettings(ctx, { ticket, selected }, (enabled) => enabled),
    2,
  )
  assert.equal(ctx.store.data.settings.globalLittle, true)
  const next = previewSettings(ctx, plist('<key>globalLittleBrowserHotkeyEnabled</key><false/>'))
  assert.equal(
    importSettings(ctx, { ticket: next.ticket, selected }, (enabled) => !enabled),
    1,
  )
  assert.equal(ctx.store.data.settings.globalLittle, false)
  assert.equal(ctx.store.data.settings.hoverCards, true)
})

test('reading an Arc capture preference never silently starts saving page images', () => {
  const read = (value: string) => readArcPreferences(plist('<key>saveCaptureToLibrary</key>' + value))
  assert.equal(defaults().saveCaptureToLibrary, false)
  const on = read('<true/>')
  assert.deepEqual(on.values, { saveCaptureToLibrary: true })
  assert.deepEqual(suggestedSwitches(defaults(), { ticket: '', ...on }), [])
  const off = read('<false/>')
  assert.deepEqual(off.values, { saveCaptureToLibrary: false })
  assert.deepEqual(
    suggestedSwitches({ ...defaults(), saveCaptureToLibrary: true }, { ticket: '', ...off }),
    ['saveCaptureToLibrary'],
  )
  for (const other of [
    '<integer>1</integer>',
    '<string>true</string>',
    '<dict><key>saveCaptureToLibrary</key><true/></dict>',
  ])
    assert.deepEqual(read(other).values, {})
})

test('the Arc Live Folder opt-out suppresses suggestions without connecting a folder', () => {
  const read = (value: string) =>
    readArcPreferences(plist('<key>hasTurnedOffGithubLiveFolder</key>' + value))
  const off = read('<true/>')
  assert.deepEqual(off.values, { offerGitHubFolder: false })
  assert.deepEqual(suggestedSwitches(defaults(), { ticket: '', ...off }), ['offerGitHubFolder'])
  const on = read('<false/>')
  assert.deepEqual(on.values, { offerGitHubFolder: true })
  assert.deepEqual(
    suggestedSwitches({ ...defaults(), offerGitHubFolder: false }, { ticket: '', ...on }),
    [],
  )
  assert.deepEqual(read('<string>true</string>').values, {})
})

test('Arc automatic updates require a separate check-only choice in either direction', () => {
  const key = '<key>automaticallyUpdateArc</key>'
  for (const enabled of [true, false]) {
    const read = readArcPreferences(plist(key + (enabled ? '<true/>' : '<false/>')))
    assert.deepEqual(read.values, { autoCheckUpdates: enabled })
    const current = { ...defaults(), autoCheckUpdates: !enabled }
    assert.deepEqual(switchChanges(current, read.values), ['autoCheckUpdates'])
    assert.deepEqual(suggestedSwitches(current, { ticket: '', ...read }), [])
  }
  assert.deepEqual(
    readArcPreferences(
      plist(
        '<key>autoCheckUpdates</key><true/><key>nested</key><dict>' +
          key +
          '<true/></dict>' +
          '<key>shouldAutomaticallyUpdateArc</key><true/>' +
          key +
          '<integer>1</integer>',
      ),
    ).values,
    {},
  )
})
