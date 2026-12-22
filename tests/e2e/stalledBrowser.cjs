// Playwright disables Chromium's hang monitor. Keep the actual page
// outside the inspector and let a disposable local server release it.
const { app, BaseWindow, webContents } = require('electron')
const { resolve } = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')
const { ARC_TEST_PROFILE: root, ARC_FIXTURE_URL: url } = process.env
if (app.isPackaged || !root || !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url))
  throw Error('Missing local page recovery fixture')
require(resolve('dist/main.cjs'))

async function until(get, label, timeout = 8000) {
  const end = performance.now() + timeout
  while (performance.now() < end) {
    const value = await get()
    if (value) return value
    await pause(50)
  }
  throw Error('Timed out waiting for ' + label)
}

async function run() {
  const owner = await until(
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
        .find((g) => g.getURL() === url && !g.isLoading() && g.getTitle() === 'Waiting for response'),
    'test document',
  )
  owner.focus()
  await until(() => owner.isFocused(), 'native focus')
  guest.focus()
  const shell = owner.webContents
  const read = () =>
    shell.executeJavaScript('document.querySelector("dialog.stalled[open] h2")?.textContent || ""')
  const events = []
  guest.on('unresponsive', () => events.push('stalled'))
  guest.on('responsive', () => events.push('recovered'))
  if (app.commandLine.hasSwitch('disable-hang-monitor')) throw Error('Missing Chromium hang monitor')
  await until(
    async () =>
      guest.isFocused() && (await guest.executeJavaScript('document.visibilityState')) === 'visible',
    'visible test document',
  )
  await guest.executeJavaScript(
    'document.getElementById("field").focus();setTimeout(()=>{const request=new XMLHttpRequest();request.open("GET","/hold",false);request.send();document.title=request.responseText},40);true',
  )
  await pause(300)
  for (const type of ['mouseMove', 'mouseDown', 'mouseUp'])
    guest.sendInputEvent({ type, x: 45, y: 18, button: 'left', clickCount: 1 })
  await pause(500)
  for (const type of ['keyDown', 'keyUp']) guest.sendInputEvent({ type, keyCode: 'Right' })
  const title = await until(read, 'Page Unresponsive', 36000)
  console.log('ARC-RESUME')
  await until(async () => !(await read()) && events.includes('recovered'), 'sheet to dismiss')
  const value = await guest.executeJavaScript('document.getElementById("field").value')
  console.log('ARC-RECOVERED ' + JSON.stringify({ title, events, value }))
  setImmediate(() => app.quit())
}
app
  .whenReady()
  .then(run)
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
