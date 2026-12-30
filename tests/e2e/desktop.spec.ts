import { pick } from './nativeMenu'
import { test, expect, mod, primary } from './browser'

test('first launch, keyboard navigation, pinning and native split shortcuts', async ({
  desktop: d,
}, info) => {
  const { page: p } = d
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(952, 696))
  await d.snap(info.outputPath('intro.png'))
  const title = p.getByRole('heading', { name: 'A browser for you.' })
  const arrow = p.getByLabel('Continue', { exact: true })
  expect(await title.boundingBox()).toMatchObject({ width: 545, height: 60 })
  expect(await arrow.boundingBox()).toMatchObject({ width: 68, height: 40 })
  const measured = await p.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  expect(await arrow.boundingBox()).toMatchObject({
    x: (measured.width - 68) / 2,
    y: measured.height / 2 + 25,
  })
  await arrow.click()
  await win.evaluate((w) => w.setContentSize(1024, 640))
  await win.dispose()
  await p.getByText('Start Browsing').click()
  await p.mouse.move(705, 333)
  await expect(p.locator('.favorite')).toHaveCount(2)
  await d.snap(info.outputPath('welcome.png'))
  const address = p.locator('.sidebar .address')
  expect(await address.boundingBox()).toMatchObject({ x: 8, y: 46, width: 212, height: 36 })
  await p.keyboard.press(mod + '+t')
  const bar = p.getByRole('dialog', { name: 'Command Bar' })
  await expect(bar).toBeVisible()
  await d.snap(info.outputPath('command-bar.png'))
  expect(await bar.boundingBox()).toMatchObject({ width: 766, height: 328, x: 129, y: 151.5 })
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  expect(await d.guest('[typeof require,typeof process,typeof window.arc]')).toEqual([
    'undefined',
    'undefined',
    'undefined',
  ])
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.length).toBe(3)
  await d.guestKey('L', [primary])
  const location = p.locator('.command').getByRole('combobox', { name: 'Developer URL' })
  await expect(location).toHaveValue(d.url)
  await expect(location).toBeFocused()
  await location.press('Escape')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  const widths = async () =>
    p.locator('.page-frame.visible webview').evaluateAll((views) =>
      Promise.all(
        views.map(async (el) => {
          const view = el as Electron.WebviewTag
          return [view.clientWidth, await view.executeJavaScript('innerWidth')]
        }),
      ),
    )
  await expect.poll(widths).toEqual([
    [388, 388],
    [386, 386],
  ])
  await p
    .locator('.page-frame.visible webview')
    .evaluateAll((views) =>
      Promise.all(
        views.map((el) =>
          (el as Electron.WebviewTag).executeJavaScript(
            'window.peakWidth=innerWidth;addEventListener("resize",()=>window.peakWidth=Math.max(innerWidth,window.peakWidth))',
          ),
        ),
      ),
    )
  await d.snap(info.outputPath('split.png'))
  expect(await d.guest('window.peakWidth')).toBe(386)
  const boxes = await p
    .locator('.page-frame.visible')
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))
  expect(boxes[0]).toMatchObject({ x: 228, y: 10, width: 388, height: 620 })
  expect(boxes[1]).toMatchObject({ x: 626, y: 10, width: 388, height: 620 })
  await d.restart()
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(2)
  await d.ready('Italian Gardens')
  await d.guestKey('-', ['control', 'shift'])
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(1)
  await d.ready('Hotel de Russie')
})

test('Space creation, Profile isolation, icon search and theme editing', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('localStorage.setItem("profile-test","personal")')
  await p.getByRole('button', { name: 'Create', exact: true }).click()
  await p.getByRole('menuitem', { name: 'New Space' }).click()
  await p.getByLabel('Space name', { exact: true }).fill('Research')
  await p.getByLabel('Choose a Space icon').click()
  await p.getByLabel('Search emoji').fill('cactus')
  await p.getByLabel('Search emoji').press('Enter')
  await p.getByRole('button', { name: 'Choose a Theme' }).click()
  await p.getByRole('button', { name: 'Preset 7' }).click()
  await p.keyboard.press('Escape')
  await expect(p.getByRole('dialog', { name: 'Edit Theme' })).toHaveCount(0)
  await p.locator('#new-space-profile').selectOption('new')
  await p.getByLabel('New profile name').fill('Study')
  await d.snap(info.outputPath('new-space.png'))
  const nameField = (await p.locator('.draft-name').boundingBox())!
  expect(nameField.y).toBe(231)
  expect(nameField.x + nameField.width / 2).toBeCloseTo(114, 1)
  expect(await p.locator('.draft-form').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await p.getByRole('button', { name: 'Create Space' }).click()
  await expect(p.locator('.space-name')).toHaveText('Research')
  expect((await d.snapshot()).profiles).toHaveLength(2)
  expect((await d.snapshot()).spaces[2].icon).toBe('🌵')
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await d.snap(info.outputPath('theme.png'))
  await p.getByLabel('Add color').click()
  await p.getByRole('button', { name: 'Dark', exact: true }).click()
  await p.keyboard.press('Escape')
  await expect(p.getByRole('dialog', { name: 'Edit Theme' })).toHaveCount(0)
  await expect(p.locator('.app')).toHaveClass(/dark/)
  await d.open()
  await d.ready('Hotel de Russie')
  expect(await d.guest('localStorage.getItem("profile-test")')).toBeNull()
  await p.getByLabel('Switch to Personal').click()
  await expect(p.locator('.space-name')).toHaveText('Personal')
  await d.ready('Hotel de Russie')
  expect(await d.guest('localStorage.getItem("profile-test")')).toBe('personal')
  await d.restart()
  const snapshot = await d.snapshot()
  expect(snapshot.spaces[2].theme.colors).toHaveLength(2)
  expect(snapshot.settings.appearance).toBe('dark')
  expect(snapshot.spaces[2].profileId).toBe(snapshot.profiles[1].id)
})

test('copied links and background tabs use interactive notifications in the content corner', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.guestKey('C', [primary, 'shift'])
  const note = p.locator('.toast')
  await expect(note).toHaveText('Copied Current URL')
  await expect(note.getByRole('button', { name: 'Share' })).toBeVisible()
  expect(await p.evaluate(() => window.arc.request('clipboard', {}))).toBe(d.url)
  await d.snap(info.outputPath('copy-link.png'))
  const bounds = await note.boundingBox()
  expect(bounds).toMatchObject({ height: 47, y: 58 })
  expect(bounds!.width + bounds!.x).toBe(1005)
  await d.guestKey('S', [primary])
  await expect
    .poll(() => p.locator('.page-frame.active webview').evaluate((el) => el.clientWidth))
    .toBeGreaterThan(950)
  await d.guestClick('#link', [primary])
  await expect(note).toHaveText('New Tab Created')
  expect(await d.guest('document.title')).toBe('Hotel de Russie')
  await note.getByRole('button', { name: 'New Tab Created' }).click()
  await d.ready('Italian Gardens')
  await expect(note).toHaveText('New Tab Created')
  await expect(note).toHaveCount(0)
})
