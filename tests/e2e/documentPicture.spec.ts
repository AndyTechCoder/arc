import { openSiteCard, secureSite, serveSites } from './siteOrigin'
import { test, expect, type Desktop } from './browser'
import { buildFixture } from './macFixture'
import { exitVia } from './pictureExit'
import { applicationAction, focusNativeWindow, pick } from './nativeMenu'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

const panel = (d: Desktop) => d.app.windows().find((p) => p.url().includes('/document-picture.html?'))

async function begin(d: Desktop, secure = false) {
  await d.skip()
  await d.open(secure ? await serveSites(d) : d.url)
  await d.ready('Hotel de Russie')
  return (await d.snapshot()).spaces[0].activeId
}
async function floating(d: Desktop, address = d.url) {
  await expect.poll(() => !!panel(d)).toBe(true)
  const control = panel(d)!
  await expect(control.locator('#host')).toHaveText(new URL(address).host)
  await expect(control.getByLabel('Close Picture in Picture')).toBeVisible()
  return control
}

test('a slow native pinch scales the floating document and keeps the header at 32 points', async ({
  desktop: d,
}) => {
  test.skip(process.platform !== 'darwin', 'AppKit magnify events')
  await begin(d)
  const open = (width: number, height: number) =>
    d.guest(
      `documentPictureInPicture.requestWindow({width:${width},height:${height}}).then(w=>{window.floating=w;return true})`,
    )
  expect(await open(400, 240)).toBe(true)
  const header = await floating(d)
  const win = await d.app.browserWindow(header)
  await expect.poll(() => win.evaluate((w) => w.getContentSize())).toEqual([400, 272])
  const content = () => d.guest('[floating.innerWidth,floating.innerHeight]')
  await expect.poll(content).toEqual([400, 240])
  const path = buildFixture(d)
  expect(
    await win.evaluate((w, path) => {
      const fixture = process.getBuiltinModule('node:module')!.createRequire(path)(path)
      const id = Number(w.getMediaSourceId().split(':')[1])
      w.center()
      return fixture.documentPinch(id)
    }, path),
  ).toBe(true)
  await expect.poll(() => win.evaluate((w) => w.getContentSize())).toEqual([410, 278])
  await expect.poll(content).toEqual([410, 246])
  await win.dispose()
  await exitVia(header, 'Close Picture in Picture')
  await expect.poll(() => !!panel(d)).toBe(false)
  expect(await open(300, 190)).toBe(true)
  const next = await floating(d)
  await expect.poll(content).toEqual([410, 246])
  await exitVia(next, 'Close Picture in Picture')
})

test('a floating document keeps the actual call controls, page events and original tab', async ({
  desktop: d,
}, info) => {
  const parent = await begin(d)
  expect(
    await d.guest(`(async()=>{
   const pip=documentPictureInPicture
   pip.addEventListener('enter',e=>window.entered=e.window===pip.window)
   const w=window.floating=await pip.requestWindow({width:375,height:270})
   w.document.body.innerHTML='<button>Open Chat</button>'
   w.document.querySelector('button').onclick=()=>window.chatOpened=true
   w.addEventListener('pagehide',()=>window.hiddenCount=(window.hiddenCount??0)+1)
   return [w===pip.window,w.closed,window.entered,w.opener===window,typeof w.require,typeof w.arc]
 })()`),
  ).toEqual([true, false, true, true, 'undefined', 'undefined'])
  const header = await floating(d)
  const win = await d.app.browserWindow(header)
  await expect
    .poll(() => win.evaluate((w) => [w.isAlwaysOnTop(), w.getContentSize()]))
    .toEqual([true, [375, 302]])
  await expect.poll(() => d.guest('[floating.innerWidth,floating.innerHeight]')).toEqual([375, 270])
  await header.screenshot({
    path: info.outputPath('document-header.png'),
    clip: { x: 0, y: 0, width: 375, height: 32 },
  })
  await win.dispose()
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  expect(
    await d.guest(
      "floating.document.querySelector('button').click(); window.chatOpened",
      '.page-frame.sleep webview',
    ),
  ).toBe(true)
  await exitVia(header, 'Back to Tab')
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].activeId).toBe(parent)
  await expect(d.page.locator('.today .tab')).toHaveCount(2)
  await expect
    .poll(() => d.guest('[floating.closed,documentPictureInPicture.window===null,window.hiddenCount]'))
    .toEqual([true, true, 1])
})

test('a site may hide Back, resize and close its own document, and forget its placement on request', async ({
  desktop: d,
}) => {
  await begin(d)
  const show = async (options: Record<string, unknown>) => {
    await d.guest(
      `documentPictureInPicture.requestWindow(${JSON.stringify(options)}).then(w=>{window.p=w;return true})`,
    )
    return floating(d)
  }
  const header = await show({ disallowReturnToOpener: true })
  await expect(header.getByLabel('Back to Tab')).toBeHidden()
  const handle = await d.app.browserWindow(header)
  await handle.evaluate((w) => w.setContentSize(420, 310, false))
  await expect.poll(() => d.guest('[p.innerWidth,p.innerHeight]')).toEqual([420, 278])
  await handle.dispose()
  await d.guest('p.close()')
  await expect.poll(() => header.isClosed()).toBe(true)
  const again = await show({ width: 360, height: 210 })
  await expect.poll(() => d.guest('[p.innerWidth,p.innerHeight]')).toEqual([420, 278])
  await exitVia(again, 'Close Picture in Picture')
  await expect.poll(() => d.guest('p.closed')).toBe(true)
  const reset = await show({ width: 360, height: 210, preferInitialWindowPlacement: true })
  await expect.poll(() => d.guest('[p.innerWidth,p.innerHeight]')).toEqual([360, 210])
  await d.guest("location.assign('/next')")
  await d.ready('Italian Gardens')
  await expect.poll(() => reset.isClosed()).toBe(true)
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
})

test('floating document requests check activation, dimensions and the popup decision', async ({
  desktop: d,
}) => {
  await begin(d)
  const request = "documentPictureInPicture.requestWindow().then(w=>'opened',err=>err.name)"
  const view = d.page.locator('.page-frame.active webview').first()
  const quiet = () =>
    view.evaluate((el, js) => (el as Electron.WebviewTag).executeJavaScript(js, false), request)
  await expect
    .poll(() =>
      view.evaluate((el) =>
        (el as Electron.WebviewTag).executeJavaScript('navigator.userActivation.isActive', false),
      ),
    )
    .toBe(false)
  expect(await quiet()).toBe('NotAllowedError')
  for (const options of ['{width:300}', '{height:20,width:-100}', '{height:20,width:NaN}'])
    expect(await d.guest(`documentPictureInPicture.requestWindow(${options}).catch(e=>e.name)`)).toBe(
      'RangeError',
    )
  const p = d.page
  await p.getByLabel('Site Settings', { exact: true }).click()
  await p.locator('.site-card .site-preferences h3').hover()
  await p.getByLabel('All Site Settings', { exact: true }).click()
  const details = p.locator('.peek .ws-site-details')
  await details.getByLabel('Pop-ups and redirects', { exact: true }).selectOption('deny')
  await p.getByRole('button', { name: 'Close Peek' }).click()
  await expect(details).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest(request)).toBe('NotAllowedError')
  expect(panel(d)).toBeUndefined()
  await expect(p.locator('.today .tab')).toHaveCount(1)
})

async function installCall(d: Desktop, secure = false) {
  await begin(d, secure)
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  await d.guest(`
    window.events=[]
    navigator.mediaSession.setActionHandler('enterpictureinpicture', async details=>{
      events.push([details.action,details.enterPictureInPictureReason])
      try {
        const w=window.room=await documentPictureInPicture.requestWindow({width:398,height:285})
        w.document.body.innerHTML='<button>Show messages</button>'
        w.document.querySelector('button').onclick=()=>window.showMessages=true
        w.onpagehide=()=>window.returned=(window.returned??0)+1
      } catch(e){window.callError=String(e)}
    });true`)
}
async function capture(d: Desktop) {
  await d.guest(`
    navigator.mediaDevices.getUserMedia({audio:true,video:true}).then(stream=>{
      window.stream=stream
    },e=>window.callError=e.name);true`)
  await d.page
    .locator('.permission')
    .getByText('Allow', { exact: true })
    .click({ modifiers: ['Alt'] })
  await expect(d.page.locator('.side-row.tab .recording-dot')).toBeVisible()
}
const away = (d: Desktop) =>
  d.page.getByRole('button', { name: 'Getting Started', exact: true }).first().click()
const back = (d: Desktop) =>
  d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
const hidden = (d: Desktop, js: string) => d.guest(js, '.page-frame.sleep webview')

test('an active call can show its interactive document on tab switch and take it back on return', async ({
  desktop: d,
}) => {
  await installCall(d)
  await away(d)
  expect(await hidden(d, 'window.events')).toEqual([])
  await back(d)
  await capture(d)
  await away(d)
  try {
    await floating(d)
  } catch (e) {
    console.log('Call status', await hidden(d, '[window.events,window.callError,!!window.stream]'))
    throw e
  }
  const first = panel(d)!
  expect(await hidden(d, 'window.events')).toEqual([['enterpictureinpicture', 'contentoccluded']])
  expect(await hidden(d, "room.document.querySelector('button').click();window.showMessages")).toBe(true)
  await back(d)
  await expect.poll(() => first.isClosed()).toBe(true)
  await expect
    .poll(() => d.guest('[window.returned,documentPictureInPicture.window]'))
    .toEqual([1, null])
  await away(d)
  const again = await floating(d)
  await hidden(d, 'stream.getTracks().forEach(t=>t.stop())')
  await expect.poll(() => again.isClosed()).toBe(true)
  await back(d)
  await expect(d.page.locator('.recording-dot')).toHaveCount(0)
  await away(d)
  expect(await hidden(d, 'events.length')).toBe(2)
  expect(panel(d)).toBeUndefined()
})

test('an automatic call respects the site switch and does not close a manual panel on return', async ({
  desktop: d,
}) => {
  await installCall(d, true)
  await capture(d)
  const p = d.page
  await openSiteCard(d)
  const setting = p.locator('.site-card').getByRole('switch', { name: 'Automatic Picture-In-Picture' })
  await setting.click()
  await expect(setting).toHaveAttribute('aria-checked', 'false')
  await p.keyboard.press('Escape')
  await away(d)
  await expect(p.locator('.mini-player')).toBeVisible()
  expect(await hidden(d, 'window.events')).toEqual([])
  expect(panel(d)).toBeUndefined()
  await back(d)
  await d.guest('documentPictureInPicture.requestWindow().then(()=>true)')
  const header = await floating(d, secureSite)
  await away(d)
  await back(d)
  await d.ready('Hotel de Russie')
  await expect(header.getByLabel('Back to Tab')).toBeVisible()
  expect(await d.guest('events.length')).toBe(0)
  await exitVia(header, 'Close Picture in Picture')
  await d.guest('stream.getTracks().forEach(t=>t.stop())')
})

test('the close shortcut in the floating call closes that window without archiving its tab', async ({
  desktop: d,
}) => {
  const first = await begin(d)
  await d.guest('documentPictureInPicture.requestWindow().then(w=>{window.panel=w;return true})')
  const header = await floating(d)
  const handle = await d.app.browserWindow(header)
  await handle.evaluate((w) => {
    w.focus()
    w.webContents.focus()
    const modifiers: Array<'meta' | 'control'> = process.platform === 'darwin' ? ['meta'] : ['control']
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers })
  })
  await handle.dispose()
  await expect.poll(() => header.isClosed()).toBe(true)
  await expect.poll(() => d.guest('panel.closed')).toBe(true)
  expect((await d.snapshot()).spaces[0].activeId).toBe(first)
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
})

test('a document slides straight in, restores its regular position and keeps private drags out of the library', async ({
  desktop: d,
}) => {
  await begin(d)
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
  const saved = () => {
    const row = db.prepare("SELECT value FROM prefs WHERE key='LastDocumentPIPPosition'").get()
    return row && JSON.parse(String(row.value))
  }
  const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const place = async (y: number) => {
    await d.guest('documentPictureInPicture.requestWindow({width:400,height:240}).then(()=>true)')
    const header = await floating(d)
    const handle = await d.app.browserWindow(header)
    try {
      await expect.poll(() => handle.evaluate((w) => w.isVisible())).toBe(true)
      // Supply the native drag boundary and move a real window. A programmatic
      // move on its own must not be interpreted as a user dragging the title.
      await handle.evaluate(
        (win, point) => {
          win.setPosition(point.x + 190, point.y)
        },
        { x: area.x, y: area.y + y },
      )
      await expect
        .poll(() => handle.evaluate((w) => w.getPosition()))
        .toEqual([area.x + 190, area.y + y])
      await handle.evaluate(
        (win, pos) => {
          win.emit('will-move', {} as Electron.Event, { ...win.getBounds(), ...pos })
          win.setPosition(pos.x, pos.y)
          win.emit('moved')
        },
        { x: area.x - 200, y: area.y + y },
      )
      await expect.poll(() => handle.evaluate((w) => w.getPosition())).toEqual([area.x + 10, area.y + y])
    } finally {
      await handle.dispose()
    }
    await exitVia(header, 'Close Picture in Picture')
  }
  try {
    await place(153)
    await expect.poll(saved).toMatchObject({ x: 10, y: 153 })
    const remembered = saved()
    expect(Object.keys(remembered).sort()).toEqual(['display', 'x', 'y'])
    const main = d.page
    const next = d.app.waitForEvent('window')
    await main.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
    d.page = await next
    await d.enter(d.url)
    await d.ready('Hotel de Russie')
    await place(216)
    expect(saved()).toEqual(remembered)
    d.page = main
    await d.page.bringToFront()
    await d.open(d.url + 'next')
    await d.ready('Italian Gardens')
    await d.guest('documentPictureInPicture.requestWindow({width:362,height:205}).then(()=>true)')
    const header = await floating(d)
    const handle = await d.app.browserWindow(header)
    await expect
      .poll(() => handle.evaluate((w) => w.getBounds()))
      .toEqual({ x: area.x + 10, y: area.y + 153, width: 362, height: 237 })
    await handle.dispose()
    await exitVia(header, 'Close Picture in Picture')
  } finally {
    db.close()
  }
})

test('the Meet header follows the floating chat toggle and leaves the conversation with the site', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, id) => {
    session.fromPartition('persist:arc-' + id).protocol.handle(
      'https',
      () =>
        new Response('<title>Call controls</title><p>Local call fixture</p>', {
          headers: { 'Content-Type': 'text/html' },
        }),
    )
  }, profile)
  const open = async (host: string) => {
    await d.open('https://' + host + '/abc-defg-hij')
    await d.ready('Call controls')
    await d.guest(`(async()=>{
      const call=window.call=await documentPictureInPicture.requestWindow({width:375,height:270})
      call.document.body.innerHTML='<button hidden aria-label="Show chat">Hidden</button>'+
        '<form><button aria-label="Chat">Send</button></form>'+
        '<button aria-label="Chat with everyone" id="toggle" aria-pressed="false">Messages</button>'+
        '<section role="log" hidden>Stays in the site</section>'
      const control=call.document.getElementById('toggle')
      const log=call.document.querySelector('section')
      control.onclick=()=>{
        log.hidden=!log.hidden
        control.setAttribute('aria-pressed',String(!log.hidden))
      }
      return true
    })()`)
    await expect.poll(() => !!panel(d)).toBe(true)
    const header = panel(d)!
    await expect(header.locator('#host')).toHaveText(host)
    return header
  }
  const header = await open('meet.google.com')
  const show = header.getByRole('button', { name: 'Show in-call messages' })
  const hide = header.getByRole('button', { name: 'Hide in-call messages' })
  await expect(show).toHaveAttribute('aria-pressed', 'false')
  await expect(header.locator('body')).toHaveCSS('background-color', 'rgb(33, 33, 35)')
  await show.click()
  await expect(hide).toHaveAttribute('aria-pressed', 'true')
  await expect(header.locator('body')).not.toContainText('Stays in the site')
  expect(await d.guest(`call.document.querySelector('section').hidden`)).toBe(false)
  await header.screenshot({
    path: info.outputPath('meet-chat.png'),
    clip: { x: 0, y: 0, width: 375, height: 32 },
  })
  await hide.click()
  await expect(show).toBeVisible()
  expect(await d.guest(`call.document.querySelector('section').hidden`)).toBe(true)
  await d.guest(`call.document.getElementById('toggle').click();true`)
  await expect(hide).toBeVisible()
  await d.guest(`call.document.getElementById('toggle').disabled=true;true`)
  await expect(header.locator('#chat')).toBeHidden()
  await exitVia(header, 'Back to Tab')
  const other = await open('meet.google.com.example.org')
  await expect(other.locator('#chat')).toBeHidden()
  await exitVia(other, 'Close Picture in Picture')
})

test('the document menu unpins only this window and changes automatic entry only for the owner site', async ({
  desktop: d,
}) => {
  await begin(d)
  const open = async () => {
    await d.guest('documentPictureInPicture.requestWindow().then(()=>true)')
    return floating(d)
  }
  const header = await open()
  const win = await d.app.browserWindow(header)
  const pinned = () => win.evaluate((w) => w.isAlwaysOnTop())
  await expect.poll(pinned).toBe(true)
  const back = header.getByLabel('Back to Tab')
  await pick(d, back, ['Keep Window on Top'])
  await expect.poll(pinned).toBe(false)
  const origin = new URL(d.url).origin
  const auto = async () => (await d.snapshot()).profiles[0].sites[origin]?.pictureInPicture
  await pick(d, back, ['Open automatically'])
  await expect.poll(auto).toBe(false)
  await expect(back).toBeVisible()
  await exitVia(header, 'Back to Tab')
  await win.dispose()
  const p = d.page
  await p.getByLabel('Site Settings', { exact: true }).click()
  const setting = p.locator('.site-card').getByRole('switch', { name: 'Automatic Picture-In-Picture' })
  await expect(setting).toHaveAttribute('aria-checked', 'false')
  await p.keyboard.press('Escape')
  const second = await open()
  const secondWindow = await d.app.browserWindow(second)
  await expect.poll(() => secondWindow.evaluate((w) => w.isAlwaysOnTop())).toBe(true)
  await pick(d, second.getByLabel('Back to Tab'), ['Open automatically'])
  await expect.poll(auto).toBe(true)
  await exitVia(second, 'Back to Tab')
  await secondWindow.dispose()
})

test('Turn Off for Today pauses automatic entry for this site and Site Control can resume it', async ({
  desktop: d,
}) => {
  await installCall(d, true)
  await capture(d)
  const p = d.page
  const origin = new URL(secureSite).origin
  const pref = async () => (await d.snapshot()).profiles[0].sites[origin]
  await d.guest('documentPictureInPicture.requestWindow().then(()=>true)')
  const header = await floating(d, secureSite)
  const before = Date.now()
  await pick(d, header.getByLabel('Back to Tab'), ['Turn Off for Today'])
  await expect.poll(async () => (await pref())?.picturePausedUntil).toBeGreaterThan(before)
  const until = (await pref()).picturePausedUntil!
  expect([new Date(before).setHours(24, 0, 0, 0), new Date().setHours(24, 0, 0, 0)]).toContain(until)
  expect((await pref()).pictureInPicture).not.toBe(false)
  await exitVia(header, 'Back to Tab')
  await away(d)
  await expect(p.locator('.mini-player')).toBeVisible()
  expect(await hidden(d, 'window.events')).toEqual([])
  expect(panel(d)).toBeUndefined()
  await back(d)
  await openSiteCard(d)
  const card = p.locator('.site-card')
  const setting = card.getByRole('switch', { name: 'Automatic Picture-In-Picture' })
  await expect(card).toContainText('Off for Today')
  await expect(setting).toHaveAttribute('aria-checked', 'false')
  await setting.click()
  await expect(setting).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await pref()).picturePausedUntil).toBeUndefined()
  await p.keyboard.press('Escape')
  await away(d)
  const again = await floating(d, secureSite)
  await back(d)
  await expect.poll(() => again.isClosed()).toBe(true)
  await d.guest('stream.getTracks().forEach(t=>t.stop())')
})

test('Back to Tab on a floating document remembers a shared Favorite’s Space', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const [home, work] = (await d.snapshot()).spaces
  const space = p.locator('.space-name').first()
  await applicationAction(d, 'space:2')
  await expect(space).toHaveText(work.name)
  await d.open()
  await d.ready('Hotel de Russie')
  await p.evaluate(() => window.arc.request('command', { id: 'favorite' }))
  await expect(p.locator('.favorite.current')).toHaveCount(1)
  await d.guest('documentPictureInPicture.requestWindow().then(()=>true)')
  const header = await floating(d)
  await focusNativeWindow(d, p)
  await applicationAction(d, 'space:1')
  await expect(space).toHaveText(home.name)
  await expect(p.locator('.favorite.current')).toHaveCount(0)
  await exitVia(header, 'Back to Tab')
  await d.ready('Hotel de Russie')
  await expect(space).toHaveText(work.name)
  await expect(p.locator('.favorite.current')).toHaveCount(1)
  expect((await d.snapshot()).spaces[0].activeId).toBe(home.activeId)
})
