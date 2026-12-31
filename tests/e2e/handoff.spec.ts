import { test, expect, primary, type Desktop } from './browser'
import type { Page } from 'playwright'
import { applicationAction, focusNativeWindow as focus, pick } from './nativeMenu'
import { windowPixel } from './windowCapture'

async function title(page: Page) {
  return page
    .locator('.page-frame.active.visible webview')
    .evaluateAll((nodes) => (nodes[0] as Electron.WebviewTag | undefined)?.getTitle() ?? '')
    .catch(() => '')
}
test('two regular windows follow one tab through navigation, back and foreground changes', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const a = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('location.assign("/postcard")')
  await d.ready('A postcard from Rome')
  await d.guest(
    "new Promise(done=>{document.addEventListener('scrollend',()=>done(true),{once:true});scrollTo(0,701)})",
  )
  const before = await a.locator('.page-frame.active webview').elementHandle()
  const firstID = await before.evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  await d.guest('globalThis.liveTab={id:"stays live"};true')
  const start = await d.snapshot()
  const id = start.spaces[0].activeId!
  const tab = start.items[id]
  expect(tab.kind).toBe('tab')
  if (tab.kind !== 'tab') return
  await expect
    .poll(() =>
      a.evaluate(
        async (id) => !!(await window.arc.request('previews', { ids: [id] }))[id],
        tab.activePage,
      ),
    )
    .toBe(true)
  const second = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const b = await second
  await expect(b.locator('.command')).toBeVisible()
  await focus(d, b)
  await b.keyboard.press('Escape')
  // Match viewport width so the test isolates tab transfer from Chromium's
  // scroll anchoring of the page's percentage-based top margin.
  const frame = await d.app.browserWindow(b)
  await frame.evaluate((w) => w.setContentSize(1024, 640))
  await expect.poll(() => b.evaluate(() => innerWidth)).toBe(1024)
  await frame.dispose()
  await b.locator('.side-row.tab').filter({ hasText: 'A postcard from Rome' }).click()
  await expect.poll(() => title(b)).toBe('A postcard from Rome')
  const copy = a.locator('.page-frame.visible.inactive-page')
  const still = copy.locator('.elsewhere img')
  await expect(still).toBeVisible()
  await expect(copy).toHaveCSS('opacity', '0.6')
  await expect(still).toHaveCSS('filter', 'none')
  await expect(still).toHaveCSS('object-fit', 'contain')
  await expect(copy.locator('.dev-toolbar input')).toHaveValue(new URL(d.url).host)
  await expect(copy.locator('.dev-toolbar')).toHaveAttribute('inert', '')
  await expect(copy.locator('.dev-toolbar .ext-menu')).toHaveCount(0)
  await expect
    .poll(() => still.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(630)
  await expect(a.locator('webview')).toHaveCount(0)
  await expect(a.locator('.side-row.current')).toContainText('A postcard from Rome')
  await d.snap(info.outputPath('shared-tab.png'))
  const active = b.locator('.page-frame.active.visible webview')
  await expect
    .poll(() => active.evaluate((el: Electron.WebviewTag) => el.executeJavaScript('scrollY')))
    .toBe(701)
  if (process.env.ARC_NATIVE_PAGES !== '0') {
    expect(await active.evaluate((el: Electron.WebviewTag) => el.getWebContentsId())).toBe(firstID)
    expect(
      await active.evaluate((el: Electron.WebviewTag) => el.executeJavaScript('globalThis.liveTab?.id')),
    ).toBe('stays live')
  }
  if (process.env.ARC_NATIVE_PAGES !== '0') {
    // The old element retains its identifier and command token. Neither
    // that handle nor the old window's general tab API may follow the move.
    expect(
      await before.evaluate((view: Electron.WebviewTag) =>
        view.executeJavaScript('globalThis.liveTab.id="changed by old host"'),
      ),
    ).toBeUndefined()
    expect(
      await active.evaluate((view: Electron.WebviewTag) =>
        view.executeJavaScript('globalThis.liveTab.id'),
      ),
    ).toBe('stays live')
    expect(
      await a.evaluate(
        (id) =>
          window.arc.request('guest', { op: 'history', id }).then(
            () => true,
            () => false,
          ),
        firstID,
      ),
    ).toBe(false)
  }
  await before.dispose()
  await expect(b.getByRole('button', { name: 'Back', exact: true }).first()).toBeEnabled()
  await b.getByRole('button', { name: 'Back', exact: true }).first().click()
  await expect.poll(() => title(b)).toEqual('Hotel de Russie')
  await expect(a.locator('.side-row.current')).toContainText('Hotel de Russie')
  await focus(d, a)
  await d.ready('Hotel de Russie')
  await expect(b.locator('.elsewhere')).toHaveCount(1)
  await expect(b.locator('webview')).toHaveCount(0)
  const forward = a.getByRole('button', { name: 'Forward', exact: true }).first()
  await expect(forward).toBeEnabled()
  await forward.click()
  await d.ready('A postcard from Rome')
  await focus(d, b)
  await expect.poll(() => title(b)).toBe('A postcard from Rome')
  const after = await d.snapshot()
  expect(after.spaces[0].today).toEqual([id])
  expect(after.archive).toHaveLength(0)
  await expect
    .poll(() =>
      d.app.evaluate(
        ({ webContents }) =>
          webContents.getAllWebContents().filter((w) => w.getURL().startsWith('http://127.0.0.1'))
            .length,
      ),
    )
    .toBe(1)
})

test('a shared tab stays sharp at 60 percent over its Space and the first click only brings it back', async ({
  desktop: d,
}, info) => {
  test.skip(
    process.env.ARC_NATIVE_PAGES === '0',
    'This checks a running document moved between windows.',
  )
  await d.skip()
  const a = d.page
  const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const width = Math.max(590, Math.min(760, Math.floor(area.width / 2) - 5))
  const height = Math.min(610, area.height - 25)
  const left = await d.app.browserWindow(a)
  await left.evaluate((win, rect) => win.setBounds(rect), { x: area.x, y: area.y, width, height })
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await a.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await a.getByRole('switch', { name: 'Developer Mode' }).click()
  await a.keyboard.press('Escape')
  await d.guestKey('D', [primary, 'shift'])
  const url = a.locator('.normal-toolbar .toolbar-url')
  await pick(d, url, ['Show Full URL'])
  await expect(url).toContainText('/postcard')
  await d.guest(`const target=document.createElement('a')
    document.documentElement.style.overflow='hidden'
    target.id='stripe'
    target.href='/next'
    target.style='position:fixed;inset:0;display:block;margin:0;background:linear-gradient(to right,#000 50%,#fff 50%)'
    document.body.append(target)
    true`)
  const pending = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const b = await pending
  await expect(b.locator('.command')).toBeVisible()
  const right = await d.app.browserWindow(b)
  await right.evaluate((win, rect) => win.setBounds(rect), {
    x: area.x + area.width - width,
    y: area.y,
    width,
    height: height - 78,
  })
  await focus(d, b)
  await b.keyboard.press('Escape')
  await expect(b.locator('.command')).toHaveCount(0)
  await expect(b.locator('.app')).not.toHaveClass(/inactive/)
  await expect.poll(() => b.evaluate(() => innerWidth)).toBe(width)
  await b.locator('.side-row.tab').filter({ hasText: 'A postcard from Rome' }).click()
  await expect.poll(() => title(b)).toBe('A postcard from Rome')
  const still = a.locator('.elsewhere img')
  await expect(still).toHaveAttribute('src', /^data:image\/png/)
  await expect(url).toHaveText(new URL(d.url).host)
  const bounds = (await still.boundingBox())!
  const x = Math.floor(bounds.x + bounds.width / 2)
  const y = Math.floor(bounds.y + bounds.height / 2)
  await d.snap(info.outputPath('shared-still.png'))
  const dark = await windowPixel(d, x - 8, y)
  const light = await windowPixel(d, x + 8, y)
  const contrast = light.map((v, i) => v - dark[i])
  for (const delta of contrast) expect(Math.abs(delta - 153)).toBeLessThanOrEqual(4)
  // Focus the window and deliver its first press to chrome in the same event
  // turn. The link underneath is only live after the document has returned.
  await d.app.evaluate(({ app }) => app.focus({ steal: true }))
  await left.evaluate(
    (win, { x, y }) => {
      win.show()
      win.focus()
      for (const type of ['mouseDown', 'mouseUp'] as const)
        win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 })
    },
    { x, y },
  )
  await expect
    .poll(async () => ({
      focused: await left.evaluate((w) => w.isFocused()),
      selected: await title(a),
      inactive: await b.locator('webview').count(),
      away: await a.locator('.inactive-page').count(),
    }))
    .toEqual({ focused: true, selected: 'A postcard from Rome', inactive: 0, away: 0 })
  await d.ready('A postcard from Rome')
  await expect(url).toContainText('/postcard')
  await expect(a.locator('.elsewhere')).toHaveCount(0)
  await d.guestClick('#stripe')
  await d.ready('Italian Gardens')
  await left.dispose()
  await right.dispose()
})

test('Chromium hands off an edited text field without putting it into the saved workspace', async ({
  desktop: d,
}) => {
  await d.skip()
  const a = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const id = await a
    .locator('.page-frame.active webview')
    .evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  await d.guest('document.querySelector("input").select()')
  await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.insertText('draft for Rome'), id)
  await expect.poll(() => d.guest('document.querySelector("input").value')).toBe('draft for Rome')
  const second = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const b = await second
  await expect(b.locator('.command')).toBeVisible()
  await focus(d, b)
  await b.keyboard.press('Escape')
  await expect(b.locator('.command')).toHaveCount(0)
  await expect(b.locator('.app')).not.toHaveClass(/inactive/)
  await b.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await expect.poll(() => title(b)).toBe('Hotel de Russie')
  const field = () =>
    b
      .locator('.page-frame.active webview')
      .evaluate((el: Electron.WebviewTag) =>
        el.executeJavaScript('document.querySelector("input").value'),
      )
  await expect.poll(field).toBe('draft for Rome')
  expect(JSON.stringify(await d.snapshot())).not.toContain('draft for Rome')
  await d.restart()
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  const shells = d.app.windows().filter((w) => w.url().startsWith('file:'))
  expect(shells).toHaveLength(2)
  const background = shells.find((w) => w !== d.page)!
  await expect(background.locator('.elsewhere')).toHaveCount(1)
  await expect(background.locator('webview')).toHaveCount(0)
  await focus(d, background)
  await expect.poll(() => title(background)).toBe('Hotel de Russie')
  await expect(d.page.locator('webview')).toHaveCount(0)
})

test('two windows remember different panes of one live split as focus moves between them', async ({
  desktop: d,
}) => {
  await d.skip()
  const a = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await a.evaluate(() => window.arc.request('command', { id: 'devMode' }))
  await expect(a.locator('.side-row.current .developer-outline')).toHaveCount(0)
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url.replace('127.0.0.1', 'localhost') + 'next')
  await d.ready('Italian Gardens')
  const chips = '.side-row.current .pane-chip.active'
  const pane = '.page-frame.active.visible'
  const right = (await a.locator(pane).getAttribute('data-page'))!
  await expect(a.locator(chips)).toHaveAttribute('data-page', right)
  const second = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const b = await second
  await expect(b.locator('.command')).toBeVisible()
  await focus(d, b)
  await b.keyboard.press('Escape')
  await expect(b.locator('.command')).toHaveCount(0)
  const leftChip = b.locator('.side-row.split-tab .pane-chip').first()
  const left = (await leftChip.getAttribute('data-page'))!
  expect(left).not.toBe(right)
  await leftChip.click()
  for (const [front, back, expected, other, label] of [
    [b, a, left, right, 'Hotel de Russie'],
    [a, b, right, left, 'Italian Gardens'],
    [b, a, left, right, 'Hotel de Russie'],
  ] as const) {
    await focus(d, front)
    await expect.poll(() => title(front)).toBe(label)
    await expect(back.locator('.page-frame.visible.inactive-page')).toHaveCount(2)
    await expect(front.locator(chips)).toHaveAttribute('data-page', expected)
    await expect(back.locator(pane)).toHaveAttribute('data-page', other)
    await expect(back.locator(chips)).toHaveAttribute('data-page', other)
    for (const [shell, page] of [
      [front, expected],
      [back, other],
    ] as const) {
      const row = shell.locator('.side-row.current')
      await expect(row.locator('.developer-outline')).toHaveCount(page === right ? 1 : 0)
      await expect(row).toHaveAttribute('data-row-page', page)
      await expect(row.locator('.pane-chip[aria-pressed=true]')).toHaveAttribute('data-page', page)
      await expect(row.locator('.pane-chip[aria-pressed=true]')).toHaveAccessibleName(
        page === right ? 'Italian Gardens' : 'Hotel de Russie',
      )
    }
  }
})

test('both split panes follow rapid focus changes and a history clear discards the inactive preview', async ({
  desktop: d,
}) => {
  const a = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const data = await d.snapshot()
  const profileId = data.spaces[0].profileId
  const tab = data.items[data.spaces[0].activeId!]
  expect(tab.kind).toBe('tab')
  if (tab.kind !== 'tab') return
  const ids = tab.pages.map((p) => p.id)
  await expect
    .poll(() =>
      a.evaluate(
        async (ids) =>
          Object.keys(await window.arc.request('previews', { ids, refreshVisible: true })).length,
        ids,
      ),
    )
    .toBe(2)
  const second = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const b = await second
  await expect(b.locator('.command')).toBeVisible()
  await focus(d, b)
  await b.keyboard.press('Escape')
  // Opening the new window can paint the command field before its
  // responder is ready. Ensure the real sidebar can receive the click.
  await expect(b.locator('.command')).toHaveCount(0)
  await expect(b.locator('.app')).not.toHaveClass(/inactive/)
  await b.locator('.side-row.tab').filter({ hasText: 'Italian Gardens' }).click()
  await expect.poll(() => title(b)).toBe('Italian Gardens')
  await expect(a.locator('.elsewhere img')).toHaveCount(2)
  // Switch once as soon as the first returning pane is mounted, then
  // cycle the two windows within one handoff interval.
  await focus(d, a)
  await a.locator('.page-frame.visible webview').first().waitFor({ state: 'attached' })
  await focus(d, b)
  for (const win of [a, b, a, b]) await focus(d, win)
  await expect(a.locator('webview')).toHaveCount(0)
  await expect(b.locator('.page-frame.visible webview')).toHaveCount(2)
  await expect.poll(() => title(b)).toBe('Italian Gardens')
  await expect
    .poll(() =>
      b
        .locator('.page-frame.visible webview')
        .evaluateAll((nodes) => nodes.map((el) => (el as Electron.WebviewTag).getTitle())),
    )
    .toEqual(['Hotel de Russie', 'Italian Gardens'])
  await expect(a.locator('.elsewhere img')).toHaveCount(2)
  const frame = { pageId: ids[0], profileId, url: tab.pages[0].url }
  const read = (owner: Page, args: typeof frame) =>
    owner.evaluate(async (source) => !!(await window.arc.request('sharedTabFrame', source)), args)
  await expect.poll(() => read(a, frame)).toBe(true)
  expect(await read(b, frame)).toBe(false)
  expect(await read(a, { ...frame, url: d.url + 'unrelated' })).toBe(false)
  expect(await read(a, { ...frame, profileId: 'wrong' })).toBe(false)
  await b.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profileId,
  )
  await expect(a.locator('.elsewhere img')).toHaveCount(0)
  await expect(a.locator('.elsewhere')).toHaveCount(2)
  await expect.poll(() => title(b)).toBe('Italian Gardens')
})

test('regular windows pass the current recording, volume and speed while a relaunch starts clean', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'music')
  await d.ready('Night Train')
  const a = d.page
  await d.guest(`(async()=>{
    const track=document.querySelector('audio')
    await track.play()
    track.volume=.37
    track.playbackRate=1.25
    track.currentTime=17
    track.pause()
    return true
  })()`)
  await expect.poll(() => d.guest('track.currentTime')).toBeCloseTo(17, 1)
  const next = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const b = await next
  await expect(b.locator('.command')).toBeVisible()
  await focus(d, b)
  await b.keyboard.press('Escape')
  await expect(b.locator('.command')).toHaveCount(0)
  await expect(b.locator('.app')).not.toHaveClass(/inactive/)
  await b.locator('.side-row.tab').filter({ hasText: 'Night Train' }).click()
  await expect.poll(() => title(b)).toBe('Night Train')
  const read = (p: Page, js: string) =>
    p
      .locator('.page-frame.active.visible webview')
      .evaluate((el: Electron.WebviewTag, code) => el.executeJavaScript(code, false), js)
  await expect
    .poll(() => read(b, '[track.currentTime,track.volume,track.playbackRate,track.paused]'))
    .toEqual([17, 0.37, 1.25, true])
  await expect(a.locator('webview')).toHaveCount(0)
  // Start playback deliberately in the second window. The embedded
  // fallback loads a new document that has no prior user activation.
  await b
    .locator('.page-frame.active.visible webview')
    .evaluate((el: Electron.WebviewTag) => el.executeJavaScript('track.play().then(()=>true)', true))
  await expect.poll(() => read(b, 'track.currentTime')).toBeGreaterThan(17.1)
  await focus(d, a)
  await expect.poll(() => read(a, 'document.title')).toBe('Night Train')
  const resume = a.getByRole('button', { name: 'Resume', exact: true })
  if (process.env.ARC_NATIVE_PAGES === '0') {
    await expect(resume).toBeVisible()
    expect(await read(a, '[track.paused,navigator.userActivation.hasBeenActive]')).toEqual([true, false])
    await resume.click()
  } else await expect(resume).toHaveCount(0)
  await expect.poll(() => read(a, 'track.paused')).toBe(false)
  expect(await read(a, 'track.currentTime')).toBeGreaterThan(17)
  expect(await read(a, '[track.playbackRate,track.volume]')).toEqual([1.25, 0.37])
  await read(a, 'track.pause()')
  await expect(b.locator('webview')).toHaveCount(0)
  expect(JSON.stringify(await d.snapshot())).not.toContain('long.wav')
  await d.restart()
  await d.ready('Night Train')
  expect(await d.guest('[track.currentTime,track.volume,track.playbackRate,track.paused]')).toEqual([
    0,
    1,
    1,
    true,
  ])
})

test('a different recording on the same URL never inherits a prior tab position', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'music')
  await d.ready('Night Train')
  await d.guest(`(async()=>{
    const track=document.querySelector('audio')
    track.src='/long.wav?different'
    await track.play()
    track.volume=.4;track.playbackRate=1.5;track.currentTime=24
    return true
  })()`)
  await expect.poll(() => d.guest('track.currentTime')).toBeGreaterThan(24)
  const next = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const b = await next
  await focus(d, b)
  await expect(b.locator('.command')).toBeVisible()
  await b.keyboard.press('Escape')
  await expect(b.locator('.command')).toHaveCount(0)
  await expect(b.locator('.app')).not.toHaveClass(/inactive/)
  await b.locator('.side-row.tab').filter({ hasText: 'Night Train' }).click()
  await expect.poll(() => title(b)).toBe('Night Train')
  const status = () =>
    b
      .locator('.page-frame.active.visible webview')
      .evaluate((el: Electron.WebviewTag) =>
        el.executeJavaScript(
          '[track.readyState,track.currentSrc,track.paused,track.currentTime,track.volume,track.playbackRate]',
          false,
        ),
      )
  if (process.env.ARC_NATIVE_PAGES !== '0') {
    // A live move never reloads the initial track. The changed source and
    // existing playback element must travel together.
    await expect(d.page.locator('webview')).toHaveCount(0)
    const [ready, src, paused, time, volume, speed] = await status()
    expect([ready, src, paused, volume, speed]).toEqual([
      4,
      d.url + 'long.wav?different',
      false,
      0.4,
      1.5,
    ])
    expect(time).toBeGreaterThan(24)
    return
  }
  await expect.poll(status).toEqual([4, d.url + 'long.wav?music', true, 0, 1, 1])
  await expect(d.page.locator('webview')).toHaveCount(0)
  expect(await status()).toEqual([4, d.url + 'long.wav?music', true, 0, 1, 1])
})

async function openWindow(d: Desktop, mode: 'browser' | 'little', spaceId: string) {
  const waiting = d.app.waitForEvent('window')
  await d.page.evaluate(
    ({ mode, spaceId, url }) => window.arc.request('openWindow', { mode, spaceId, url }),
    { mode, spaceId, url: mode === 'little' ? d.url : undefined },
  )
  const page = await waiting
  await expect(page.locator('.app')).toBeVisible()
  await focus(d, page)
  return page
}
const guestId = (page: Page) =>
  page.locator('.page-frame.active webview').evaluate((v: Electron.WebviewTag) => v.getWebContentsId())

test('Little Arc refreshes Open in only on focus and promotes the live document with its history', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const [personal] = (await d.snapshot()).spaces
  const little = await openWindow(d, 'little', personal.id)
  d.page = little
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const original = await guestId(little)
  await d.guestClick('input')
  await d.guest(`document.querySelector('input').value='Unsent note'
    window.littleArcMarker='live'
    true`)
  const button = little.locator('.open-in button').first()
  await expect(button).toHaveText('Open in Personal')
  await focus(d, main)
  await main.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
  await expect(main.locator('.space-name')).toHaveText('Work')
  await expect(button).toHaveText('Open in Personal')
  await focus(d, little)
  await expect(button).toHaveText('Open in Work')
  await d.guestKey('1', ['control'])
  await expect(button).toHaveText('Open in Work')
  await little.getByLabel('Choose Space').click()
  await expect(little.locator('.space-matches button').first()).toHaveAttribute('aria-current', 'true')
  await expect(little.locator('.space-matches button').first()).toHaveText(/Work/)
  await little.keyboard.press('Escape')
  await expect
    .poll(() =>
      d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('moveHere')?.label),
    )
    .toBe('Open in Work')
  const closed = little.waitForEvent('close')
  await applicationAction(d, 'moveHere')
  await closed
  d.page = main
  await d.ready('Italian Gardens')
  await expect(main.locator('.space-name')).toHaveText('Work')
  expect((await d.snapshot()).archive).toHaveLength(0)
  if (process.env.ARC_NATIVE_PAGES !== '0') {
    expect(await guestId(main)).toBe(original)
    expect(await d.guest('[window.littleArcMarker,document.querySelector("input").value]')).toEqual([
      'live',
      'Unsent note',
    ])
    await d.guest('history.back()')
    await d.ready('Hotel de Russie')
  }
})

test('an explicit Little Arc destination raises the last of two matching windows', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const [personal, work] = (await d.snapshot()).spaces
  const older = await openWindow(d, 'browser', work.id)
  const newer = await openWindow(d, 'browser', work.id)
  await expect(older.locator('.space-name')).toHaveText('Work')
  await expect(newer.locator('.space-name')).toHaveText('Work')
  await focus(d, main)
  const little = await openWindow(d, 'little', personal.id)
  d.page = little
  await d.ready('Hotel de Russie')
  await expect(little.locator('.open-in button').first()).toHaveText('Open in Personal')
  await little.getByLabel('Choose Space').click()
  const closed = little.waitForEvent('close')
  await little.locator('.open-in-menu button').filter({ hasText: 'Work' }).click()
  await closed
  d.page = newer
  await d.ready('Hotel de Russie')
  await expect(main.locator('.space-name')).toHaveText('Personal')
  await expect(older.locator('.side-row.current')).toHaveCount(0)
  const win = await d.app.browserWindow(newer)
  await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
  await win.dispose()
})

test('a Blank Window tear-off moves the selected split and a live background tab both ways', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Requires native page views')
  await d.skip()
  const main = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('window.marker="hotel"')
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  await d.guest('window.marker="garden"')
  const split = (await d.snapshot()).spaces[0].activeId!
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.guest('window.marker="postcard"')
  const [space] = (await d.snapshot()).spaces
  const documents = () =>
    d.page
      .locator('.page-frame webview')
      .evaluateAll(async (nodes) => {
        const all = await Promise.all(
          nodes.map(async (el) => {
            const view = el as Electron.WebviewTag
            return [view.getWebContentsId(), await view.executeJavaScript('window.marker')]
          }),
        )
        return all.sort((a, b) => a[0] - b[0])
      })
      .catch(() => [])
  const active = await documents()
  expect(active.map(([_, marker]) => marker).sort()).toEqual(['garden', 'hotel', 'postcard'])
  const next = d.app.waitForEvent('window')
  expect(
    await main.evaluate(
      ({ ids, active }) =>
        window.arc.request('transferTabs', { ids, active, point: { x: 410, y: 380 } }),
      { ids: space.today, active: split },
    ),
  ).toBe(true)
  const blank = await next
  d.page = blank
  await d.ready('Italian Gardens')
  await expect(blank.locator('.page-frame.visible.split')).toHaveCount(2)
  await expect.poll(documents).toEqual(active)
  await expect(main.locator('.page-frame webview')).toHaveCount(0)
  await blank.locator('.side-row.tab').filter({ hasText: 'A postcard from Rome' }).click()
  await d.ready('A postcard from Rome')
  const closed = blank.waitForEvent('close')
  await blank
    .evaluate(({ spaceId, active }) => window.arc.request('transferTabs', { spaceId, active }), {
      spaceId: space.id,
      active: space.activeId!,
    })
    .catch((error) => {
      if (!blank.isClosed()) throw error
    })
  await closed
  d.page = main
  await d.ready('A postcard from Rome')
  await expect.poll(documents).toEqual(active)
  const after = await d.snapshot()
  expect(after.spaces[0].today).toEqual(space.today)
  expect(after.archive).toHaveLength(0)
})
