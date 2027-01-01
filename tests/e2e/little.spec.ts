import { test, expect, primary, mod, type Desktop } from './browser'
import { buildFixture, expectTitleZoom, launchWithTitleZoom, titleBarHits } from './macFixture'
import { applicationAction, pick } from './nativeMenu'
import { addStudioProfile } from './studio'

async function launch(d: Desktop) {
  await d.skip()
  const main = d.page
  const opened = d.app.waitForEvent('window')
  await main.evaluate(
    (url) => window.arc.request('openWindow', { mode: 'little', url }),
    d.url + 'next?item=one',
  )
  d.page = await opened
  await d.ready('A postcard from Rome')
  return main
}

test('Little Arc strip, host, address selection, shortcuts and searchable Space picker', async ({
  desktop: d,
}, info) => {
  const main = await launch(d)
  const p = d.page
  await applicationAction(d, 'light')
  await expect(p.locator('.app')).not.toHaveClass(/dark/)
  const width = await p.evaluate(() => innerWidth)
  const height = await p.evaluate(() => innerHeight)
  expect(await p.locator('.little-toolbar').boundingBox()).toEqual({ x: 0, y: 0, width, height: 46 })
  const pill = p.locator('.little-address')
  await expect(pill).toHaveText('127.0.0.1')
  await expect(pill).toHaveCSS('border-radius', '5px')
  await expect(p.locator('.open-in')).toHaveCSS('border-radius', '4.5px')
  await expect(p.locator('.open-in')).toHaveCSS('background-color', 'rgb(253, 253, 255)')
  expect(await pill.boundingBox()).toMatchObject({ x: 83, y: 8, height: 30 })
  expect(await p.locator('.little-insecure').boundingBox()).toMatchObject({
    x: 87,
    y: 12,
    width: 22,
    height: 22,
  })
  const open = await p.locator('.open-in').boundingBox()
  expect(open).toMatchObject({ height: 30, y: 8 })
  expect(open!.x + open!.width).toBeCloseTo(width - 7, 1)
  expect(await p.locator('.page-frame.active').boundingBox()).toMatchObject({
    y: 46,
    x: 0,
    width,
    height: height - 46,
  })
  await p.mouse.move(4, 90)
  await d.snap(info.outputPath('little-light.png'))
  await p.getByLabel('Edit URL').click()
  const field = p.locator('.command input')
  await expect(field).toHaveValue(d.url + 'next?item=one')
  expect(
    await field.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!)),
  ).toBe(d.url + 'next?item=one')
  const pos = await p.locator('.command-position').boundingBox()
  expect(pos!.width).toBe(500)
  expect(pos!.y).toBeCloseTo(height / 3, 1)
  await p.keyboard.press('Escape')
  await d.guestKey('T', [primary])
  await expect(field).toHaveValue(d.url + 'next?item=one')
  await p.keyboard.press('Escape')
  await applicationAction(d, 'dark')
  await expect(p.locator('.app')).toHaveClass(/dark/)
  await expect(p.locator('.open-in')).toHaveCSS('background-color', 'rgb(5, 6, 37)')
  await d.snap(info.outputPath('little-dark.png'))
  await p.getByLabel('Choose Space').click()
  const menu = p.locator('.open-in-menu')
  const search = menu.getByLabel('Search Spaces')
  await expect(search).toBeFocused()
  expect(await menu.boundingBox()).toEqual({ x: width - 248, y: 4, width: 244, height: 138 })
  const first = menu.locator('.little-space-tile').first()
  expect(await first.boundingBox()).toEqual({ x: width - 238, y: 60, width: 26, height: 26 })
  await d.snap(info.outputPath('little-spaces-dark.png'))
  await search.fill('absent')
  await expect(menu.getByRole('status')).toHaveText('No results')
  expect((await menu.boundingBox())?.height).toBe(110)
  await search.fill('OR')
  await expect(menu.locator('.highlight')).toContainText('Work')
  expect((await menu.boundingBox())?.height).toBe(92)
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await applicationAction(d, 'light')
  await d.guestKey('O', [primary, 'shift'])
  await expect(search).toBeFocused()
  await expect(menu.locator('.highlight')).toContainText('Personal')
  await search.press('ArrowDown')
  await expect(menu.locator('.highlight')).toContainText('Work')
  await d.snap(info.outputPath('little-spaces-light.png'))
  const closed = p.waitForEvent('close')
  await search.press('Enter').catch((error) => {
    if (!p.isClosed()) throw error
  })
  await closed
  d.page = main
  await d.ready('A postcard from Rome')
  await expect(main.locator('.space-name')).toHaveText('Work')
})

test('a long Space list scrolls in place, one Space needs no picker, and hover shows the shortcut', async ({
  desktop: d,
}) => {
  const main = await launch(d)
  const p = d.page
  const expander = p.getByLabel('Choose Space')
  await p.getByLabel('Copy URL').hover()
  const tip = p.getByRole('tooltip')
  await expect(tip).toContainText('Copy URL')
  const rect = (await tip.boundingBox())!
  expect(rect).toMatchObject({ y: 46, height: 28 })
  const copy = (await p.getByLabel('Copy URL').boundingBox())!
  expect(Math.abs(rect.x + rect.width / 2 - copy.x - copy.width / 2)).toBeLessThan(1)
  await expect(tip.locator('kbd')).toHaveCount(3)
  await p.mouse.move(6, 90)
  await expect(tip).toHaveCount(0)
  const spaces = (count: number) =>
    main.evaluate(async (count) => {
      const { revision, data } = await window.arc.request('bootstrap', undefined)
      const list = [data.spaces[0]]
      for (let i = 1; i < count; i++) {
        list.push({ ...data.spaces[1], id: crypto.randomUUID(), name: 'Studio ' + i })
      }
      return window.arc.commit(revision, [{ op: 'replace', path: ['spaces'], value: list }])
    }, count)
  expect(await spaces(10)).toBeNull()
  await expander.click()
  const matches = p.locator('.space-matches')
  expect((await matches.boundingBox())!.height).toBe(350)
  const field = p.getByLabel('Search Spaces')
  for (let i = 0; i < 9; i++) await field.press('ArrowDown')
  await expect(matches.locator('.highlight')).toContainText('Studio 9')
  await expect(matches.locator('.highlight')).toBeInViewport({ ratio: 0.95 })
  await p.keyboard.press('Escape')
  expect(await spaces(1)).toBeNull()
  await expect(expander).toHaveCount(0)
  await d.guestKey('O', [primary, 'shift'])
  await expect(p.locator('.open-in-menu,.command')).toHaveCount(0)
  await expect(p.locator('.open-in')).toHaveText('Open in Personal')
})

type ProfileDialogs = typeof globalThis & { profileAnswers: Electron.MessageBoxOptions[] }
const answers = (d: Desktop) => d.app.evaluate(() => (globalThis as ProfileDialogs).profileAnswers)
async function external(d: Desktop, url: string) {
  const next = d.app.waitForEvent('window')
  await d.app.evaluate(({ app }, url) => app.emit('open-url', { preventDefault() {} }, url), url)
  d.page = await next
  await expect(d.page.locator('.little-toolbar')).toBeVisible()
}
async function closeLittle(d: Desktop) {
  const c = d.page.waitForEvent('close')
  const w = await d.app.browserWindow(d.page)
  await w.evaluate((win) => win.close())
  await c
  await w.dispose()
}

test('a Profile pick in Little Arc remembers the incoming host across redirects and relaunch', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const main = d.page
  await external(d, d.url + 'little-redirect')
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.little-location')).toHaveText('localhost')
  await d.guest('document.cookie="name=one"; document.querySelector("input").value="just here"')
  const indicator = d.page.locator('.little-profile')
  await expect(indicator).toHaveText('Default')
  await d.app.evaluate(({ dialog }) => {
    const log: Electron.MessageBoxOptions[] = []
    ;(globalThis as ProfileDialogs).profileAnswers = log
    dialog.showMessageBox = async (...args: unknown[]) => {
      log.push(args.at(-1) as Electron.MessageBoxOptions)
      return { response: log.length === 1 ? 1 : 0, checkboxChecked: true }
    }
  })
  const change = () => pick(d, indicator, ['Studio'], false, 'left')
  await change()
  await expect.poll(() => answers(d)).toHaveLength(1)
  expect((await answers(d))[0]).toMatchObject({
    checkboxLabel: 'Don’t ask again',
    detail: 'Each Profile has different browser data, so this webpage might look a little different.',
  })
  await expect(indicator).toHaveText('Default')
  expect(await d.guest('document.cookie')).toBe('name=one')
  await change()
  await expect(indicator).toHaveText('Studio')
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.open-in')).toHaveText('Open in Work')
  expect(await d.guest('[document.cookie,document.querySelector("input").value]')).toEqual([
    '',
    'Testing',
  ])
  await d.guest('document.cookie="name=two; max-age=600"')
  await d.snap(info.outputPath('little-studio.png'))
  await closeLittle(d)
  d.page = main
  await d.restart()
  const restarted = d.page
  await external(d, d.url + 'little-redirect')
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.little-profile')).toHaveText('Studio')
  await expect(d.page.locator('.open-in')).toHaveText('Open in Work')
  expect(await d.guest('document.cookie')).toBe('name=two')
  await closeLittle(d)
  d.page = restarted
  await external(d, d.url.replace('127.0.0.1', 'localhost') + 'next')
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.little-profile')).toHaveText('Default')
  await expect(d.page.locator('.open-in')).toHaveText('Open in Personal')
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
  await pick(d, d.page.locator('.little-profile'), ['Studio'], false, 'left')
  await expect(d.page.locator('.little-profile')).toHaveText('Studio')
  await d.ready('Italian Gardens')
  expect(await d.guest('document.cookie')).toBe('name=two')
})

test('Little Arc remembers the latest resize, survives a full-screen round trip and forgets position', async ({
  desktop: d,
}) => {
  const main = await launch(d)
  const first = d.page
  const original = await d.app.browserWindow(first)
  const expectPanel = async () => {
    const w = await d.app.browserWindow(d.page)
    try {
      await expect
        .poll(() =>
          w.evaluate((win) => [win.isFocused(), win.isAlwaysOnTop(), win.isVisibleOnAllWorkspaces()]),
        )
        .toEqual([true, false, false])
      if (process.platform === 'darwin')
        expect(await w.evaluate((win) => win.isFullScreenable())).toBe(false)
    } finally {
      await w.dispose()
    }
  }
  await expectPanel()
  await original.evaluate((win) => win.setBounds({ x: 50, y: 66, width: 612, height: 433 }))
  await expect.poll(() => first.evaluate(() => [innerWidth, innerHeight])).toEqual([612, 433])
  await external(d, d.url + 'next')
  await d.ready('Italian Gardens')
  await expectPanel()
  const second = d.page
  await expect.poll(() => second.evaluate(() => [innerWidth, innerHeight])).toEqual([612, 433])
  const other = await d.app.browserWindow(second)
  await other.evaluate((win) => win.setBounds({ x: 45, y: 86, width: 655, height: 494 }))
  await expect.poll(() => second.evaluate(() => [innerWidth, innerHeight])).toEqual([655, 494])
  await d.guest('window.kept=true')
  await d.setWindowFullScreen(true)
  await d.setWindowFullScreen(false)
  await expect.poll(() => second.evaluate(() => [innerWidth, innerHeight])).toEqual([655, 494])
  expect(await d.guest('window.kept')).toBe(true)
  await expectPanel()
  await other.dispose()
  await closeLittle(d)
  d.page = first
  await original.dispose()
  await closeLittle(d)
  d.page = main
  await d.restart()
  const work = await d.app.evaluate(
    ({ screen }) => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,
  )
  await external(d, d.url)
  await d.ready('Hotel de Russie')
  await expectPanel()
  const last = await d.app.browserWindow(d.page)
  const result = await last.evaluate((win) => win.getBounds())
  expect([result.width, result.height]).toEqual([655, 494])
  expect(Math.abs(result.x + result.width / 2 - work.x - work.width / 2)).toBeLessThanOrEqual(1)
  expect(Math.abs(result.y + result.height / 2 - work.y - work.height / 2)).toBeLessThanOrEqual(1)
  await last.dispose()
})

test('the Tabs menu follows a Space symbol and Command-W leaves the page behind the picker in place', async ({
  desktop: d,
}) => {
  const main = await launch(d)
  const little = d.page
  const read = () =>
    d.app.evaluate(({ Menu }) => {
      const entry = Menu.getApplicationMenu()!.getMenuItemById('moveHere')!
      const image = entry.icon
      return {
        label: entry.label,
        visible: entry.visible,
        size: typeof image === 'object' && image ? image.getSize() : null,
        template: typeof image === 'object' && image ? image.isTemplateImage() : false,
      }
    })
  const activate = async (page: typeof main) => {
    const window = await d.app.browserWindow(page)
    await window.evaluate((w) => w.focus())
    await expect.poll(() => window.evaluate((w) => w.isFocused())).toBe(true)
    await window.dispose()
  }
  if (process.platform === 'darwin')
    await expect.poll(read).toEqual({
      label: 'Open in Personal',
      visible: true,
      size: { width: 16, height: 16 },
      template: false,
    })
  await activate(main)
  await expect.poll(read).toMatchObject({ visible: false, size: null })
  await main.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'replace', path: ['spaces', 1, 'icon'], value: 'symbol:linear' }])
  })
  await main.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
  await expect(main.locator('.space-name')).toHaveText('Work')
  await activate(little)
  await expect.poll(read).toEqual({
    label: 'Open in Work',
    visible: true,
    size: { width: 16, height: 16 },
    template: process.platform === 'darwin',
  })
  const mark = () =>
    d.app.evaluate(({ Menu }) => {
      const image = Menu.getApplicationMenu()!.getMenuItemById('moveHere')?.icon
      return typeof image === 'object' && image ? image.toDataURL() : undefined
    })
  const linear = await mark()
  expect(linear).toBeTruthy()
  await activate(main)
  // Commits are broadcast to peers. Use the other window to exercise
  // both a live renderer change and the menu rebuilt on activation.
  await little.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'replace', path: ['spaces', 1, 'icon'], value: 'symbol:sf:airplane.departure' },
    ])
  })
  const named = main.locator('.space-icon [data-mac-symbol="airplane.departure"]')
  await expect(named).toBeVisible()
  if (process.platform === 'darwin')
    await expect(named).toHaveCSS('mask-image', /data:image\/png;base64,/)
  await activate(little)
  await expect.poll(read).toEqual({
    label: 'Open in Work',
    visible: true,
    size: { width: 16, height: 16 },
    template: process.platform === 'darwin',
  })
  expect(await mark()).not.toEqual(linear)
  await d.guest('window.kept="hello"')
  await little.getByLabel('Choose Space').click()
  await expect(little.getByLabel('Search Spaces')).toBeFocused()
  await applicationAction(d, 'close')
  await expect(little.locator('.open-in-menu')).toHaveCount(0)
  await d.ready('A postcard from Rome')
  expect(await d.guest('window.kept')).toBe('hello')
  await closeLittle(d)
  d.page = main
  await activate(main)
  await expect.poll(read).toMatchObject({ visible: false, size: null })
})

test('Option-Command-click leaves Today, pinned, Favorite and split selections in place in their Profile', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const main = d.page
  await main.keyboard.press(mod + '+Alt+ArrowRight')
  await expect(main.locator('.space-name')).toHaveText('Work')
  await d.open()
  await d.ready('Hotel de Russie')
  await main.evaluate(() => window.arc.request('command', { id: 'favorite' }))
  const favorite = main.locator('.favorite')
  await expect(favorite).toHaveCount(1)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await applicationAction(d, 'pin')
  const pinned = main.locator('.side-row.tab[aria-label="Italian Gardens"]')
  await expect(pinned).toHaveCount(1)
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.guest('document.cookie="profile=studio";document.querySelector("input").value="draft"')
  const today = main.locator('.today .side-row.tab.current')
  const snapshot = () =>
    main
      .locator('[data-item]')
      .evaluateAll((rows) =>
        rows.map((row) => [row.getAttribute('data-item'), row.classList.contains('current')]),
      )
  const open = async (row: typeof today, title: string) => {
    const before = await snapshot()
    const opened = d.app.waitForEvent('window')
    await row.click({ modifiers: [mod, 'Alt'] })
    d.page = await opened
    await d.ready(title)
    await expect(d.page.locator('.little-profile')).toHaveText('Studio')
    await expect(d.page.locator('.open-in')).toHaveText('Open in Work')
    expect(await d.guest('document.cookie')).toBe('profile=studio')
    expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
    await closeLittle(d)
    d.page = main
    await main.bringToFront()
    expect(await snapshot()).toEqual(before)
    await expect(main.locator('.side-row.multi')).toHaveCount(0)
  }
  await open(pinned, 'Italian Gardens')
  await open(favorite, 'Hotel de Russie')
  await open(today, 'A postcard from Rome')
  expect(await d.guest('document.querySelector("input").value')).toBe('draft')
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  const panes = main.locator('.side-row.split-tab .pane-chip')
  await expect(panes).toHaveCount(2)
  await open(panes.first(), 'A postcard from Rome')
  await expect(panes.last()).toHaveClass(/active/)
})

test('leaving Incognito for Little Arc confirms the transfer of just the selected address', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.cookie="regular=home"')
  const created = d.app.waitForEvent('window')
  await applicationAction(d, 'incognito')
  const privatePage = (d.page = await created)
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest('document.cookie="private=temporary";document.querySelector("input").value="unsent"')
  await d.app.evaluate(({ dialog }) => {
    const log: Electron.MessageBoxOptions[] = []
    ;(globalThis as ProfileDialogs).profileAnswers = log
    dialog.showMessageBox = async (...args: unknown[]) => {
      log.push(args.at(-1) as Electron.MessageBoxOptions)
      return { response: log.length === 1 ? 1 : 0, checkboxChecked: false }
    }
  })
  const select = () => privatePage.locator('.side-row.tab.current').click({ modifiers: [mod, 'Alt'] })
  await select()
  await expect.poll(() => answers(d)).toHaveLength(1)
  expect((await answers(d))[0]).toMatchObject({
    message: 'Open this page outside Incognito?',
    cancelId: 1,
    defaultId: 1,
  })
  expect(d.app.windows().filter((w) => w.url().startsWith('file:'))).toHaveLength(2)
  const opened = d.app.waitForEvent('window')
  await select()
  d.page = await opened
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.little-toolbar')).toBeVisible()
  expect(await d.guest('document.cookie')).toBe('regular=home')
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  await closeLittle(d)
  d.page = privatePage
  expect(await d.guest('document.cookie')).toBe('private=temporary')
  expect(await d.guest('document.querySelector("input").value')).toBe('unsent')
  d.page = main
})

test('View Source in Little Arc opens a regular tab in its own Space and leaves Little Arc open', async ({
  desktop: d,
}) => {
  const main = await launch(d)
  const little = d.page
  await d.guest('document.querySelector("input").value = "little"')
  await d.guestKey('U', [primary, 'alt'])
  d.page = main
  await expect(main.locator('.address-body')).toContainText('view-source:')
  const { spaces, items } = await d.snapshot()
  expect(items[spaces[0].activeId!]).toMatchObject({
    kind: 'tab',
    pages: [{ url: 'view-source:' + d.url + 'next?item=one' }],
  })
  await expect
    .poll(() => d.guest<string>('document.body.innerText').catch(() => ''))
    .toContain('<title>A postcard from Rome</title>')
  d.page = little
  await d.ready('A postcard from Rome')
  expect(await d.guest('document.querySelector("input").value')).toBe('little')
})

test('Little Arc keeps the top strip and spaces between its controls in the title bar', async ({
  desktop: d,
}) => {
  await launchWithTitleZoom(d)
  await launch(d)
  const p = d.page
  const bar = p.locator('.little-toolbar')
  await expect(bar).toHaveCSS('app-region', 'drag')
  await expect(bar.locator('.lights')).not.toHaveCSS('app-region', 'no-drag')
  const controls = bar.locator('.lights button')
  await expect(controls).toHaveCount(3)
  for (const control of await controls.all()) await expect(control).toHaveCSS('app-region', 'no-drag')
  const pill = (await bar.locator('.little-address').boundingBox())!
  const open = (await bar.locator('.open-in').boundingBox())!
  expect(pill.y).toBe(8)
  expect(open.y).toBe(8)
  if (process.platform !== 'darwin') return
  const path = buildFixture(d)
  const hits = titleBarHits(
    d,
    [
      [pill.x + 82, 5],
      [open.x + 14, 5],
      [pill.x + 82, 41],
      [open.x - 4, 23],
      [28, 23],
      [50, 23],
      [17, 23],
      [39, 23],
      [61, 23],
      [pill.x + 82, 23],
      [open.x + 14, 23],
    ],
    path,
  )
  await expect
    .poll(hits)
    .toEqual([true, true, true, true, true, true, false, false, false, false, false])
  await expectTitleZoom(d, path, pill.x + 82, 5)
  await expectTitleZoom(d, path, pill.x + 82, 41)
})

test('Little Arc closes its address editor on a second Location shortcut, keeping the document', async ({
  desktop: d,
}) => {
  await launch(d)
  const bar = d.page.locator('.command input')
  const url = (await d.guest('location.href')) as string
  await d.guest('window.sessionMark=25')
  await d.guestKey('L', [primary])
  await expect(bar).toHaveValue(url)
  await bar.fill('unused address')
  await bar.press(mod + '+l')
  await expect(bar).toHaveCount(0)
  await expect(d.page.locator('.little-address')).toBeVisible()
  await expect
    .poll(() => d.guest('document.hasFocus() && [location.href,window.sessionMark]'))
    .toEqual([url, 25])
})
