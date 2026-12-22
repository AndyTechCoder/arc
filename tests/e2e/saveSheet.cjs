// Run the actual browser with a disposable profile and no V8 inspector.
// Do not load this fixture inside a release or with an external URL.
const { app, BaseWindow, Menu, webContents } = require('electron')
const { join, resolve } = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')
const { ARC_TEST_PROFILE: root, ARC_FIXTURE_URL: url } = process.env
if (app.isPackaged || !root || !/^http:\/\/127\.0\.0\.1:\d+\/content-sample$/.test(url))
  throw Error('Missing local Save Page fixture')
require(resolve('dist/main.cjs'))
async function until(get, label) {
  for (let i = 0; i < 220; i++) {
    const result = await get()
    if (result) return result
    await pause(25)
  }
  throw Error('Timed out waiting for ' + label)
}
async function run() {
  app.setPath('downloads', join(root, 'documents'))
  const win = await until(
    () =>
      BaseWindow.getAllWindows().find(
        (w) => w.isVisible() && w.webContents?.getURL().includes('dist/index.html'),
      ),
    'browser',
  )
  await until(
    () =>
      webContents
        .getAllWebContents()
        .find((g) => g.getURL() === url && !g.isLoading() && g.getTitle() === 'Document rules'),
    'document',
  )
  win.focus()
  await until(() => win.isFocused(), 'browser focus')
  const entry = await until(() => {
    const item = Menu.getApplicationMenu()?.getMenuItemById('save')
    return item?.enabled && item.visible && item
  }, 'File menu')
  // Only watch entry/exit. Use the original native binding and its actual
  // result so a missed cancellation cannot pass as an empty destination.
  const binding = require(resolve('dist/window.node'))
  const show = binding.savePagePanel
  let result
  binding.savePagePanel = (...args) => {
    console.error('Presenting the Save Page sheet')
    result = show(...args)
    console.error('Native presenter returned', result instanceof Promise)
    return result
  }
  console.error('Opening File → Save Page As')
  const fixture = require(join(root, 'event_fixture.node'))
  Reflect.apply(entry.click, entry, [{}, win, win.webContents])
  // Give AppKit its own turn to establish the connection to the system
  // file chooser before inspecting the accessory.
  await pause(500)
  const formats = await fixture.pageFormat()
  console.error('Format check completed')
  if (!(result instanceof Promise) || (await result) !== null)
    throw Error('The native sheet did not report Cancel')
  await until(() => win.isFocused(), 'focus after Cancel')
  const count = await win.webContents.executeJavaScript(
    'window.arc.request("bootstrap",undefined).then(b=>b.downloads.length)',
  )
  console.log('ARC-SAVE ' + JSON.stringify({ formats: formats.split('\n'), count }))
  setImmediate(() => app.quit())
}
app
  .whenReady()
  .then(run)
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
