// Exercise the exact worker in the mounted distribution, with no test
// hook, debugging switch or alternate entry point in the shipping browser.
const { app } = require('electron')
const { Worker } = require('node:worker_threads')
const { once } = require('node:events')
const { zipSync, strToU8 } = require('fflate')
const { join, resolve } = require('node:path')
const { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const assert = require('node:assert/strict')
const temp = mkdtempSync(join(tmpdir(), 'arc-packaged-switch-'))
app.setPath('userData', temp)
let worker
let finished = false
function finish(error) {
  if (finished) return
  finished = true
  if (error) console.error(error)
  else
    console.log(
      'The packaged switch workers preserved the originals and restored a synthetic Space, tab, Note and keyboard shortcuts on ' +
        process.arch +
        '.',
    )
  const exit = () => {
    rmSync(temp, { recursive: true, force: true })
    app.exit(error ? 1 : 0)
  }
  if (worker) void worker.terminate().then(exit, exit)
  else exit()
}
setTimeout(() => finish(new Error('The packaged switch worker took too long.')), 30000)
app
  .whenReady()
  .then(async () => {
    const archive = resolve(process.argv[2])
    assert.ok(archive.endsWith('.asar'))
    const files = readdirSync(join(archive, 'dist'))
    for (let i = 0; i < 56; i++) {
      const file = 'avatars/' + i + '.png'
      assert.deepEqual(
        readFileSync(join(archive, 'dist', file)),
        readFileSync(join(__dirname, '..', 'assets', 'webui', file)),
        'Bundled Profile ' + file,
      )
    }
    for (const name of [
      'main.cjs',
      'arc-switch.cjs',
      'note-import.cjs',
      'spelling-import.cjs',
      'history-worker.cjs',
      'history-checkpoint.cjs',
      'history-import.cjs',
      'index.html',
      'shell.cjs',
      'manager.html',
      'manager.js',
      'saved-data.cjs',
      'easel-worker.js',
    ])
      assert.ok(files.includes(name), name)
    const dictionary = join(temp, 'Custom Dictionary.txt')
    const learned = 'Giardino\n新幹線\nGiardino\n'
    writeFileSync(dictionary, learned)
    worker = new Worker(join(archive, 'dist', 'spelling-import.cjs'), {
      workerData: { path: dictionary, profileId: 'original', profile: 'Fixture' },
    })
    const [spelling] = await once(worker, 'message')
    await worker.terminate()
    assert.deepEqual(spelling.words, ['Giardino', '新幹線'])
    assert.equal(spelling.repeated, 1)
    assert.equal(readFileSync(dictionary, 'utf8'), learned)
    const notes = join(temp, 'Arc-Notes-Export-1.zip')
    const bytes = zipSync({
      'Notes/Home.md': strToU8('# Home\n\nFrom a ZIP'),
      'Notes/Coast.html': strToU8('<p><b>Sunshine</b></p>'),
    })
    writeFileSync(notes, bytes)
    worker = new Worker(join(archive, 'dist', 'note-import.cjs'), {
      workerData: { paths: [notes], receipt: 'fixture', profileId: 'original' },
    })
    const [review] = await once(worker, 'message')
    await worker.terminate()
    assert.deepEqual(review, {
      receipt: 'fixture',
      profileId: 'original',
      skipped: 0,
      notes: [
        { name: 'Notes/Home.md', title: 'Home', body: 'From a ZIP' },
        {
          name: 'Notes/Coast.html',
          title: 'Coast',
          body: 'Sunshine',
          formats: [{ type: 'bold', location: 0, length: 8 }],
        },
      ],
    })
    assert.deepEqual(readFileSync(notes), Buffer.from(bytes))
    const root = mkdtempSync(join(temp, 'Arc-'))
    const address = 'https://fixture.example.test/page'
    const sidebar = JSON.stringify({
      spaces: {
        'ACD27DEE-5DB1-4CC4-A3CF-62BFC1A808BD': {
          title: 'Fixture',
          profile: { default: true },
          containerIDs: ['pinned', 'pin'],
        },
      },
      items: {
        pin: { childrenIds: ['project'] },
        project: {
          title: 'Pinned title',
          data: { tab: { savedURL: address, savedTitle: 'Fixture page' } },
        },
      },
    })
    const path = join(root, 'StorableSidebar.json')
    writeFileSync(path, sidebar)
    const bindings = join(root, 'StorableKeyBindings.json')
    const keys = JSON.stringify({
      userOverrides: [
        {
          action: { identifier: 'item3' },
          state: { valid: { _0: { keyEquivalent: '4', deviceIndependentModifierFlags: 0x140000 } } },
          source: { userDefined: {} },
          priority: { promptAfterConsumedByWebView: {} },
        },
        { action: { identifier: 'space2' }, state: { unset: {} }, source: { userDefined: {} } },
      ],
    })
    writeFileSync(bindings, keys)
    const preferences = join(root, 'company.thebrowser.Browser.plist')
    const plist =
      '<plist version="1.0"><dict><key>LittleBrowserWindow_size</key><array><integer>814</integer><integer>609</integer></array></dict></plist>'
    writeFileSync(preferences, plist)
    const ticket = 'mac-verification'
    worker = new Worker(join(archive, 'dist', 'arc-switch.cjs'), {
      workerData: {
        root,
        standard: join(temp, 'Unused'),
        preferences: '',
        ticket,
        setup: true,
      },
    })
    worker.once('error', finish)
    worker.once('exit', () => finish(new Error('The packaged switch worker exited early.')))
    let checked = false
    worker.on('message', (message) => {
      try {
        if (message.error) throw new Error(message.error)
        if (message.preview) {
          const { profiles } = message.preview
          assert.equal(profiles.length, 1)
          assert.equal(profiles[0].spaces[0].name, 'Fixture')
          assert.ok(message.preview.settings.includes('Little Arc window · 814 × 609 pt'))
          assert.equal(message.preview.shortcutRemovals, 1)
          assert.equal(message.preview.shortcuts.length, 2)
          assert.ok(!message.preview.defaults.includes('shortcuts'))
          worker.postMessage({
            choice: {
              ticket,
              profiles: [profiles[0].id],
              categories: ['preferences', 'shortcuts'],
              reopen: false,
            },
          })
        } else if (message.bundle) {
          const { data } = message.bundle
          assert.deepEqual(message.bundle.keys.shortcuts, { 'index:3': 'Mod+Ctrl+4', 'space:2': '' })
          assert.deepEqual(message.bundle.keys.priorities, { 'index:3': 'both' })
          assert.deepEqual(message.bundle.report.device.littleWindowSize, { width: 814, height: 609 })
          const space = data.spaces[0]
          assert.equal(space.name, 'Fixture')
          assert.equal(space.activeId, null)
          const tab = data.items[space.pinned[0]]
          assert.equal(tab.pages[0].url, address)
          assert.equal(tab.name, 'Pinned title')
          checked = true
          worker.postMessage('next')
        } else if (message.complete) {
          assert.ok(checked)
          assert.deepEqual(readdirSync(root).sort(), [
            'StorableKeyBindings.json',
            'StorableSidebar.json',
            'company.thebrowser.Browser.plist',
          ])
          assert.equal(readFileSync(preferences, 'utf8'), plist)
          assert.equal(readFileSync(path, 'utf8'), sidebar)
          assert.equal(readFileSync(bindings, 'utf8'), keys)
          finish()
        }
      } catch (e) {
        finish(e)
      }
    })
  })
  .catch(finish)
