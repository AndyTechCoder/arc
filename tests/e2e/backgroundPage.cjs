// Electron entry point used only by backgroundPage.spec.ts. Keeping
// automation off the page preserves Chromium's native visibility state.
const { app, BaseWindow, nativeImage, webContents } = require('electron')
const { resolve } = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')
const {
  ARC_TEST_PROFILE,
  ARC_FIXTURE_URL: url,
  ARC_FIRST_TAB: first,
  ARC_SECOND_TAB: second,
  ARC_PREVIEW_ID: page,
} = process.env
if (
  app.isPackaged ||
  !ARC_TEST_PROFILE ||
  !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url) ||
  ![first, second, page].every((id) => id && /^[a-z0-9-]+$/.test(id))
)
  throw Error('Missing temporary browser fixture')
let loadedShell
app.on('web-contents-created', (_event, contents) => {
  contents.once('did-finish-load', () => {
    if (contents.getURL().includes('dist/index.html')) loadedShell = performance.now()
  })
})
require(resolve('dist/main.cjs'))

async function until(get, label) {
  for (let i = 0; i < 200; i++) {
    const value = await get()
    if (value) return value
    await pause(25)
  }
  throw Error('Timed out waiting for ' + label)
}

async function run() {
  const opening = until(
    () => BaseWindow.getAllWindows().some((w) => w.isVisible()),
    'window visibility',
  ).then(() => Math.round(performance.now() - loadedShell))
  const loaded = (address) =>
    until(
      () =>
        webContents.getAllWebContents().find((w) => w.getURL() === address && !w.isLoadingMainFrame()),
      address,
    )
  const guest = await loaded(url)
  const shown = await opening
  const shell = BaseWindow.getAllWindows().find(
    (w) => w.isVisible() && w.webContents?.getURL().includes('dist/index.html'),
  ).webContents
  const throttling = shell.getBackgroundThrottling()
  const select = (id) => shell.executeJavaScript(`document.querySelector('[data-item="${id}"]').click()`)
  const preview = () =>
    shell.executeJavaScript(
      `window.arc.request("previews", {ids:["${page}"]}).then(images=>images["${page}"])`,
    )
  const read = () => guest.executeJavaScript('window.activity')

  // Leave enough time after the initial thumbnail for a fresh capture
  // to be requested as this tab goes into the background.
  await until(
    async () => await guest.executeJavaScript('document.visibilityState==="visible"'),
    'initial visibility',
  )
  const initial = await until(preview, 'initial preview')
  await guest.executeJavaScript(`(()=>{
  document.documentElement.style.background = 'rgb(40, 165, 94)'
  window.activity = { frames:0, changes:[] }
  document.addEventListener('visibilitychange', () => activity.changes.push(document.visibilityState))
  function tick() { activity.frames++; requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
 })()`)
  await until(async () => (await read()).frames > 4, 'active animation')
  await pause(1100)
  await select(second)
  await loaded(url + 'next')
  await until(async () => (await read()).changes.includes('hidden'), 'background tab')
  const image = await until(async () => {
    const current = await preview()
    return current !== initial && current
  }, 'background preview')
  const [blue, green, red] = nativeImage
    .createFromDataURL(image)
    .crop({ x: 6, y: 6, width: 1, height: 1 })
    .toBitmap()
  const refreshed = Math.abs(green - 165) + Math.abs(red - 40) + Math.abs(blue - 94) < 15
  await pause(120)
  const hidden = await read()
  await pause(360)
  const stopped = hidden.frames === (await read()).frames
  await select(first)
  await until(async () => (await read()).frames > hidden.frames + 4, 'resumed animation')
  const { changes } = await read()
  console.log('ARC-VISIBILITY ' + JSON.stringify({ changes, stopped, refreshed, shown, throttling }))
  app.quit()
}
app
  .whenReady()
  .then(run)
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
