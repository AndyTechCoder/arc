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
  const guest = await until(
    () =>
      webContents
        .getAllWebContents()
        .find((g) => g.getURL() === url && !g.isLoading() && g.getTitle() === 'Document rules'),
    'document',
  )
  win.focus()
  await until(() => win.isFocused(), 'browser focus')
  const fixture = require(join(root, 'event_fixture.node'))
  const formats =
    process.env.ARC_TEST_SAVE_IMAGE === '1'
      ? [await saveImage(win, guest, fixture)]
      : await savePage(win, fixture)
  await until(() => win.isFocused(), 'focus after Cancel')
  const count = await win.webContents.executeJavaScript(
    'window.arc.request("bootstrap",undefined).then(b=>b.downloads.length)',
  )
  console.log('ARC-SAVE ' + JSON.stringify({ formats, count }))
  setImmediate(() => app.quit())
}

async function saveImage(win, guest, fixture) {
  const point = await guest.executeJavaScript(`(async () => {
    const photo = document.getElementById('picture')
    await photo.decode()
    photo.width = 120
    photo.height = 120
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const {x,y}=photo.getBoundingClientRect()
    return {x:Math.round(x+50),y:Math.round(y+50)}
  })()`)
  const popup = Menu.prototype.popup
  let selected, state
  guest.session.once('will-download', (_event, item) => {
    console.error('Download suggestion', item.getFilename())
    item.once('done', (_event, result) => {
      state = result
    })
  })
  Menu.prototype.popup = function () {
    Menu.prototype.popup = popup
    const action = this.items.find((item) => item.label === 'Save Image As…')
    if (!action?.enabled) return
    selected = true
    Reflect.apply(action.click, action, [{}, win, win.webContents])
  }
  guest.focus()
  await until(() => guest.isFocused(), 'image focus')
  for (const type of ['mouseDown', 'mouseUp'])
    guest.sendInputEvent({ type, button: 'right', clickCount: 1, ...point })
  await until(() => selected, 'Save Image As')
  const result = await fixture.imageSheet()
  if (!result) throw Error('Image Save panel unavailable')
  await until(() => state, 'cancelled image download')
  if (state !== 'cancelled') throw Error('Image download ended as ' + state)
  return result
}

async function savePage(win, fixture) {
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
  Reflect.apply(entry.click, entry, [{}, win, win.webContents])
  // Give AppKit its own turn to establish the connection to the system
  // file chooser before inspecting the accessory.
  await pause(500)
  const formats = await fixture.pageFormat()
  console.error('Format check completed')
  if (!(result instanceof Promise) || (await result) !== null)
    throw Error('The native sheet did not report Cancel')
  return formats.split('\n')
}
app
  .whenReady()
  .then(run)
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
