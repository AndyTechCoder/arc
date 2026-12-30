import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { LibraryDB } from '../../src/main/storage'
import { saveDirectory, setDownloadsDirectory } from '../../src/main/saveDirectory'
import type { WindowContext } from '../../src/main/windows'

function folders(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'arc-saves-'))
  const home = join(root, 'Home')
  const work = join(root, 'Work')
  const downloads = join(root, 'Downloads')
  for (const dir of [home, work, downloads]) mkdirSync(dir)
  let db = new LibraryDB(root)
  t.after(() => {
    db.close()
    rmSync(root, { force: true, recursive: true })
  })
  const ctx = {
    library: db,
    window: { isDestroyed: () => false },
    options: { mode: 'browser' },
    store: { data: { profiles: [{ id: 'one' }, { id: 'two' }] } },
  } as unknown as WindowContext
  const picker = (id = 'one') => saveDirectory(ctx, id, downloads)
  const restart = () => {
    db.close()
    ctx.library = db = new LibraryDB(root)
  }
  return { ctx, home, work, downloads, restart, picker }
}

test('last Save folders survive a restart, stay local to a Profile and never set automatic paths', (t) => {
  const { ctx, picker, home, work, downloads, restart } = folders(t)
  assert.equal(picker().directory, downloads)
  picker().remember(home)
  picker('two').remember(work)
  restart()
  assert.equal(picker().directory, home)
  assert.equal(picker('two').directory, work)
  assert.equal(ctx.library.get('directory-one', ''), '')
  ctx.options.mode = 'incognito'
  assert.equal(picker().directory, downloads)
  picker().remember(work)
  ctx.options.mode = 'browser'
  assert.equal(picker().directory, home)
  ctx.library.clearProfile('one')
  assert.equal(picker().directory, downloads)
  assert.equal(picker('two').directory, work)
})

test('an absent, moved, replaced or linked folder falls back without recreating a directory', (t) => {
  const { picker, home, work, downloads } = folders(t)
  picker().remember(home)
  const elsewhere = home + '-other'
  renameSync(home, elsewhere)
  assert.equal(picker().directory, downloads)
  mkdirSync(home)
  assert.equal(picker().directory, downloads)
  renameSync(home, home + '-new')
  symlinkSync(elsewhere, home, 'dir')
  assert.equal(picker().directory, downloads)
  picker().remember(home)
  const file = join(work, 'document.pdf')
  writeFileSync(file, 'sample')
  picker().remember(file)
  assert.equal(picker().directory, downloads)
})

test('a late selection cannot undo a folder reset or resurrect a removed Profile', (t) => {
  const { ctx, picker, home, work, downloads } = folders(t)
  picker().remember(work)
  const delayed = picker()
  setDownloadsDirectory(ctx.library, 'one', downloads)
  delayed.remember(home)
  assert.equal(picker().directory, downloads)
  const last = picker()
  ctx.store.data.profiles.shift()
  last.remember(home)
  assert.equal(picker().directory, downloads)
})

test('clearing download history also clears a matching last Save folder, even without any rows', (t) => {
  const { ctx, picker, home, work, downloads } = folders(t)
  const start = Date.now()
  picker().remember(home)
  picker('two').remember(work)
  ctx.library.forgetDownloads('one', Date.now() + 1_000)
  assert.equal(picker().directory, home)
  ctx.library.forgetDownloads('one', start)
  assert.equal(picker().directory, downloads)
  assert.equal(picker('two').directory, work)
})

test('only well-formed local Save hints and known webpage formats are offered during a switch', () => {
  const hint = (folder: unknown, type: unknown, automatic?: string) =>
    profilePreferences(
      {
        savefile: { default_directory: folder, type },
        download: { default_directory: automatic },
      },
      {},
    )
  for (const [path, value] of [
    ['/Volumes/Work/Images', 1],
    ['~/Projects/Images', 1],
    ['/Users/Alex/Images/', 1],
  ] as const) {
    const saved = hint(path, value)
    assert.equal(saved.saveFolder, 'Images')
    assert.equal(saved.saveFormat, 'HTMLComplete')
  }
  for (const folder of [
    '/Users/Alex/../Invoices',
    '/Users/Alex/Download.app/Contents',
    '/Users/Alex/.Private/Invoices',
    '/private/Invisible',
    '/Volumes/Work',
    '~/Downloads',
    'https://example.org/documents',
    ['/Users/Alex/Bills'],
    '/Users/Alex/Expense\u202eText',
  ])
    assert.equal(hint(folder, 1).saveFolder, undefined)
  assert.equal(hint('~/Downloads', 1, '~/Invoices').saveFolder, 'Downloads')
  assert.equal(hint('~/Projects/', 1, '~/Projects').saveFolder, undefined)
  for (const type of [false, null, {}, '1', -1, 0.1, 3])
    assert.equal(hint('~/Files', type).saveFormat, undefined)
})
