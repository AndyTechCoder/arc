// Electron entry point used only by backgroundPage.spec.ts. Keeping
// automation off the page preserves Chromium's native visibility state.
const { app, BaseWindow, BrowserWindow, nativeImage, webContents } = require('electron')
const { resolve } = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')
const {
  ARC_TEST_PROFILE,
  ARC_FIXTURE_URL: url,
  ARC_FIRST_TAB: first,
  ARC_SECOND_TAB: second,
  ARC_PREVIEW_ID: page,
  ARC_CPU_EDITOR: editor,
  ARC_CPU_KEPT: kept,
  ARC_CPU_REVIEW: reviewPath,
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

async function until(get, label, timeout = 5000) {
  for (let i = 0; i < timeout / 25; i++) {
    const value = await get()
    if (value) return value
    await pause(25)
  }
  const states = webContents
    .getAllWebContents()
    .map((w) => [
      w.getType(),
      w.getURL().startsWith(url) ? w.getURL() : w.getURL().split(':')[0],
      w.isLoadingMainFrame(),
    ])
  throw Error('Timed out waiting for ' + label + ' ' + JSON.stringify(states))
}

async function run() {
  // A cold GPU process can take several seconds to fall back to software
  // rendering. The show-time assertion still starts at the shell's load event.
  const opening = until(
    () => BaseWindow.getAllWindows().some((w) => w.isVisible()),
    'window visibility',
    15_000,
  ).then(() => Math.round(performance.now() - loadedShell))
  const loaded = (address) =>
    until(
      () =>
        webContents.getAllWebContents().find((w) => w.getURL() === address && !w.isLoadingMainFrame()),
      address,
      address === url ? 15_000 : 5000,
    )
  const [guest, shown] = await Promise.all([loaded(url), opening])
  const shell = BaseWindow.getAllWindows().find(
    (w) => w.isVisible() && w.webContents?.getURL().includes('dist/index.html'),
  ).webContents
  const throttling = shell.getBackgroundThrottling()
  const select = (id) => shell.executeJavaScript(`document.querySelector('[data-item="${id}"]').click()`)
  if (process.env.ARC_HIDDEN_MOVIE_URL) {
    await backgroundMovie(guest, shell, loaded, process.env.ARC_HIDDEN_MOVIE_URL)
    app.quit()
    return
  }
  if (editor) {
    if (!/^[a-z0-9-]+$/.test(editor)) throw Error('Missing editor tab')
    if (!/^[a-z0-9-]+$/.test(kept)) throw Error('Missing exempt tab')
    await highCPU(guest, loaded, select, shell)
    app.quit()
    return
  }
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
  const sleep = process.platform === 'darwin' ? await displaySleep(read) : undefined
  console.log(
    'ARC-VISIBILITY ' + JSON.stringify({ changes, stopped, refreshed, shown, throttling, sleep }),
  )
  app.quit()
}
app
  .whenReady()
  .then(run)
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })

// Test the active, unobstructed document with Chromium's real Mac
// occlusion detector. Hiding or minimizing its window would mask a
// renderer that keeps painting through display sleep.
async function displaySleep(read) {
  const fixture = require(resolve(ARC_TEST_PROFILE, 'event_fixture.node'))
  const start = await read()
  let asleep, stopped
  try {
    if (!fixture.displaySleep(true)) throw Error('Could not simulate display sleep')
    await until(async () => (await read()).changes.at(-1) === 'hidden', 'display sleep')
    await pause(120)
    asleep = await read()
    await pause(360)
    stopped = asleep.frames === (await read()).frames
  } finally {
    fixture.displaySleep(false)
  }
  await until(async () => (await read()).frames > asleep.frames + 4, 'display wake')
  const awake = await read()
  return {
    changes: awake.changes.slice(start.changes.length),
    stopped,
    resumed: awake.frames > asleep.frames,
  }
}

// Keep the actual browser clock, process ownership and lifecycle events.
// Substitute only CPU samples to avoid burning a core for a minute in CI.
async function highCPU(guest, loaded, select, shell) {
  const ext = await guest.session.extensions.loadExtension(resolve(ARC_TEST_PROFILE, 'State reporter'))
  const reporter = new BrowserWindow({
    show: false,
    webPreferences: {
      session: guest.session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  await reporter.loadURL('chrome-extension://' + ext.id + '/state.html')
  const state = (source) => reporter.webContents.executeJavaScript(source)
  await state(`window.tabSignals=[]
    chrome.tabs.onUpdated.addListener((id, change,tab) => {
      if(id===${guest.id} && typeof change.frozen==='boolean')
        tabSignals.push([change.frozen,tab.frozen])
    })
    true`)
  const listed = () =>
    state(`chrome.tabs.query({frozen:true}).then(tabs=>tabs.some(t=>t.id===${guest.id}))`)
  const events = `window.events=[]
  for(const name of ['freeze','resume'])document.addEventListener(name,()=>{
    events.push(name)
    if(name==='freeze')console.log('fixture frozen')
  })
  true`
  await guest.executeJavaScript(events)
  await guest.executeJavaScript(`
    document.body.style.height='3000px'
    scrollTo(0,600)
    window.marker=Symbol('kept')
    document.addEventListener('visibilitychange',()=>events.push(document.visibilityState))
    true
  `)
  let frozen = false
  guest.on('console-message', (event) => {
    if (event.message === 'fixture frozen') frozen = true
  })
  await select(kept)
  const exempt = await loaded(url + 'keep')
  await exempt.executeJavaScript(events)
  await select(editor)
  const editing = await loaded(url + 'editor')
  await editing.executeJavaScript(events)
  editing.focus()
  await editing.executeJavaScript('document.querySelector("input").select()')
  await editing.insertText('working text')
  await until(
    () => editing.executeJavaScript('document.querySelector("input").value==="working text"'),
    'interactive edit',
  )
  await select(second)
  const active = await loaded(url + 'next')
  await active.executeJavaScript(events)
  await until(
    async () =>
      (await guest.executeJavaScript('document.hidden')) &&
      (await exempt.executeJavaScript('document.hidden')) &&
      (await editing.executeJavaScript('document.hidden')),
    'three background tabs',
  )
  const original = app.getAppMetrics.bind(app)
  const pid = guest.getOSProcessId()
  const counter = Number.isFinite(original().find((m) => m.pid === pid)?.cpu.cumulativeCPUUsage)
  const ids = new Set([pid, editing.getOSProcessId(), active.getOSProcessId(), exempt.getOSProcessId()])
  let samples = 0
  const start = performance.now()
  app.getAppMetrics = () => {
    samples++
    const busy = (performance.now() - start) / 1000
    return original().map((m) =>
      ids.has(m.pid) ? { ...m, cpu: { ...m.cpu, cumulativeCPUUsage: busy } } : m,
    )
  }
  let review
  if (reviewPath) {
    const frame = BaseWindow.getAllWindows().find((w) => w.webContents === shell)
    if (process.platform === 'darwin') app.focus({ steal: true })
    frame.focus()
    const run = (script) => shell.executeJavaScript(script)
    while (samples < 4 && performance.now() - start < 65000) await pause(100)
    await until(
      () => run(`document.querySelector('.toast')?.textContent.includes('Performance Issue Alert')`),
      'CPU notice',
      9000,
    )
    await run(`document.querySelector('.toast button').click()`)
    await until(
      () => run(`!!document.querySelector('dialog.performance[open] .busy-tab')`),
      'review dialog',
    )
    review = await run(`(() => {
      const tabs=document.querySelectorAll('dialog.performance .busy-tab')
      return {eligible:tabs.length,title:tabs[0]?.textContent}
    })()`)
    review.before = frozen || (await listed())
    // Opening the modal inserts the DOM before Chromium paints its first
    // frame. Allow the same settling interval as the normal window captures.
    await run(`(async () => {
      const dialog=document.querySelector('dialog.performance')
      await Promise.allSettled(dialog.getAnimations().map(m=>m.finished))
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    })()`)
    const { writeFileSync } = require('node:fs')
    writeFileSync(reviewPath, (await shell.capturePage()).toPNG())
    const checkbox = `document.querySelector('dialog.performance .busy-tab input')`
    await run(checkbox + '.click()')
    review.off = await until(
      () => run(`document.querySelector('dialog.performance .sheet-submit')?.disabled`),
      'unselected review',
    )
    await run(checkbox + '.click()')
    await until(
      () => run(`document.querySelector('dialog.performance .sheet-submit')?.disabled===false`),
      'selected review',
    )
    await run(`document.querySelector('dialog.performance .sheet-submit').click()`)
  }
  while (!frozen && performance.now() - start < 70_000) await pause(100)
  const waited = performance.now() - start
  const pending = guest.executeJavaScript('Boolean(window.marker)')
  const still = await Promise.race([pending.then(() => false), pause(350, true)])
  const editorEvents = await Promise.race([editing.executeJavaScript('events'), pause(500, 'frozen')])
  const activeEvents = await active.executeJavaScript('events')
  const keptEvents = await Promise.race([exempt.executeJavaScript('events'), pause(500, 'frozen')])
  const foundFrozen = await until(listed, 'frozen tab in the extension')
  // Adding a site resumes a previously frozen page without selecting it.
  await shell.executeJavaScript(`(async () => {
    const {revision}=await window.arc.request('bootstrap')
    window.arc.commit(revision,[{op:'replace',path:['profiles',0,'activeSites'],value:['127.0.0.1']}])
  })()`)
  const resumedHidden = await Promise.race([
    guest.executeJavaScript('document.hidden && events.includes("resume")'),
    pause(4500, false),
  ])
  await select(first)
  await until(() => guest.executeJavaScript('!document.hidden'), 'resumed page')
  await until(() => state('tabSignals.length>=2'), 'both extension transitions')
  const tabSignals = await state('tabSignals')
  const stillFrozen = await listed()
  reporter.destroy()
  const retained =
    (await pending) && (await guest.executeJavaScript('scrollY===600 && typeof marker==="symbol"'))
  console.log(
    'ARC-VISIBILITY ' +
      JSON.stringify({
        counter,
        review,
        tabSignals,
        foundFrozen,
        stillFrozen,
        waited,
        samples,
        still,
        activeEvents,
        editorEvents,
        keptEvents,
        resumedHidden,
        retained,
        events: await guest.executeJavaScript('events'),
        detached: !guest.debugger.isAttached(),
      }),
  )
}

async function backgroundMovie(guest, shell, loaded, address) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(address)) throw Error('Missing local movie')
  const state = (child) =>
    child.executeJavaScript('({events:surfaces,playing:starts,time:film.currentTime})')
  async function queue(id) {
    await until(() => guest.executeJavaScript('!document.hidden && innerWidth>40'), 'visible source')
    await guest.executeJavaScript(
      'new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))',
    )
    const { x, y } = await guest.executeJavaScript(`(()=>{
      const a=document.getElementById('link')
      a.href='${address}${id}'
      const r=a.getBoundingClientRect()
      return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
    })()`)
    guest.focus()
    const modifiers = [process.platform === 'darwin' ? 'meta' : 'control']
    guest.sendInputEvent({ type: 'mouseMove', x, y, modifiers })
    guest.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, x, y, modifiers })
    guest.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x, y, modifiers })
    const child = await loaded(address + id)
    await until(
      () => child.executeJavaScript('document.readyState==="complete"'),
      'loaded background movie',
    )
    return child
  }
  async function open(child, id) {
    const find =
      '[...document.querySelectorAll(".today .tab")].find(el=>el.textContent.includes("Background cinema ' +
      id +
      '"))'
    await until(() => shell.executeJavaScript('!!' + find), 'background row')
    await shell.executeJavaScript(find + '.click()')
    await until(() => child.executeJavaScript('!document.hidden'), 'selected movie')
  }
  const firstMovie = await queue(1)
  const secondMovie = await queue(2)
  await pause(750)
  const before = await state(firstMovie)
  const pending = await state(secondMovie)
  await open(firstMovie, 1)
  await until(
    () => firstMovie.executeJavaScript('film.currentTime>0.1 && starts.length>0'),
    'movie playback',
  )
  const after = await state(firstMovie)
  // Returning to the source must leave the other video waiting.
  await shell.executeJavaScript(`document.querySelector('[data-item="${first}"]').click()`)
  await until(() => firstMovie.executeJavaScript('document.hidden'), 'hiding the visited movie')
  const lastMovie = await queue(3)
  await pause(550)
  const again = await state(secondMovie)
  const late = await state(lastMovie)
  const visited = await firstMovie.executeJavaScript('({paused:film.paused,time:film.currentTime})')
  await secondMovie.executeJavaScript('film.autoplay=false')
  await lastMovie.executeJavaScript('film.remove()')
  await open(secondMovie, 2)
  await pause(220)
  const canceled = await state(secondMovie)
  await open(lastMovie, 3)
  await pause(220)
  const removed = await lastMovie.executeJavaScript('window.starts')
  console.log(
    'ARC-VISIBILITY ' +
      JSON.stringify({ before, pending, after, again, late, visited, canceled, removed }),
  )
}
