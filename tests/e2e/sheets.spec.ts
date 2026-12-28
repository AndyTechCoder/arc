import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { test, expect, mod, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'

async function warn(d: Desktop) {
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await wait
  await settings.getByRole('tab', { name: 'General' }).click()
  await settings.getByRole('switch', { name: 'Warn before quitting' }).click()
  await expect.poll(async () => (await d.snapshot()).settings.warnBeforeQuit).toBe(true)
  await settings.close()
  await d.page.bringToFront()
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.focus())
  await win.dispose()
}

async function warnOff(d: Desktop) {
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'replace', path: ['settings', 'warnBeforeQuit'], value: false }])
  })
}

const quit = (d: Desktop) => d.app.evaluate(({ app }) => app.quit())

// Failed assertions must not leave a warning waiting on the test harness.
test.afterEach(async ({ desktop: d }, info) => {
  if (info.status === info.expectedStatus || !d.running) return
  await d.app
    .evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    .catch(() => {})
  await d.page.keyboard.press('Escape').catch(() => {})
  await warnOff(d).catch(() => {})
})

test.describe('A new workspace', () => {
  test.use({ firstLaunchDefaults: true })
  test('Quit asks by default and keeps only an empty Space’s floating sidebar under the sheet', async ({
    desktop: d,
  }, info) => {
    expect((await d.snapshot()).onboarded).toBe(false)
    // The setup screen has no browsing windows to protect. Exercise the
    // same stop-and-relaunch path as the mounted and installed Mac images.
    await d.restart()
    await d.skip()
    expect((await d.snapshot()).settings.warnBeforeQuit).toBe(true)
    const p = d.page
    const root = p.locator('.app')
    const sidebar = p.locator('.sidebar')
    const card = p.getByRole('dialog', { name: 'Quit Arc?' })
    await p.getByLabel('Switch to Work', { exact: true }).click()
    await p.mouse.move(681, 415)
    await p.keyboard.press(mod + '+s')
    await expect(root).toHaveClass(/hold-sidebar/)
    await quit(d)
    await expect(card).toBeVisible()
    await expect.poll(() => sidebar.boundingBox()).toMatchObject({ x: 5.5, y: 5.5 })
    await d.snap(info.outputPath('quit-empty-space.png'))
    await p.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
    await p.getByLabel('Switch to Personal', { exact: true }).click()
    await expect(root).not.toHaveClass(/hold-sidebar/)
    await expect(root).toHaveClass(/edge/)
    await quit(d)
    await expect(card).toBeVisible()
    await expect(sidebar).toBeHidden()
    await p.mouse.move(2, 220)
    await p.mouse.move(0, 225)
    await d.snap(info.outputPath('quit-page.png'))
    await expect(sidebar).toBeHidden()
    const closed = d.app.waitForEvent('close')
    await card
      .getByRole('button', { name: 'Quit, and don’t ask again' })
      .click()
      .catch((e) => {
        if (!String(e).includes('closed')) throw e
      })
    await closed
    await d.launch()
    expect((await d.snapshot()).settings.warnBeforeQuit).toBe(false)
  })
})

test('Quit travels 32 points, Cancel reverses it and Reduce Motion keeps the sheet still', async ({
  desktop: d,
}) => {
  await d.skip()
  await warn(d)
  const p = d.page
  const card = p.getByRole('dialog', { name: 'Quit Arc?' })
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(() => {
    document.addEventListener('transitionrun', (e) => {
      const dialog = e.target
      if (
        !(dialog instanceof HTMLDialogElement) ||
        e.propertyName !== 'transform' ||
        !dialog.classList.contains('quit')
      )
        return
      const slide = dialog
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'transform')!
      const time = slide.currentTime
      const timing = slide.effect!.getComputedTiming()
      const positions = [0, 125, 250].map((ms) => {
        slide.currentTime = ms
        return Math.round(dialog.getBoundingClientRect().top)
      })
      slide.currentTime = time
      document.body.dataset[dialog.classList.contains('closing') ? 'cancelled' : 'shown'] =
        JSON.stringify([timing.duration, ...positions])
    })
  })
  await quit(d)
  await expect(p.locator('body')).toHaveAttribute('data-shown', '[250,164,180,196]')
  await expect(card).toHaveCSS('transform', 'none')
  await p.keyboard.press('Escape')
  await expect(p.locator('body')).toHaveAttribute('data-cancelled', '[250,196,180,164]')
  await expect(card).toHaveCount(0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await quit(d)
  await expect(card).toBeVisible()
  expect(await card.evaluate((el) => el.getAnimations().length)).toBe(0)
  await card.getByRole('button', { name: 'Cancel' }).click()
  await expect(card).toHaveCount(0)
  await warnOff(d)
})

test('Quit respects the app appearance, preserves Command Bar input and remembers suppression', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await warn(d)
  await applicationAction(d, 'light')
  const p = d.page
  await p.locator('.new-tab').first().click()
  const input = p.locator('.command input')
  await input.fill('Rome to Naples by train')
  await quit(d)
  const card = p.getByRole('dialog', { name: 'Quit Arc?' })
  await expect(card).toBeVisible()
  await expect(card).toHaveCSS('background-color', 'rgb(250, 251, 255)')
  await d.snap(info.outputPath('quit-light.png'))
  expect(await card.boundingBox()).toMatchObject({ width: 450, height: 248, x: 287, y: 196 })
  expect(await card.getByRole('button', { name: 'Quit', exact: true }).boundingBox()).toMatchObject({
    width: 85,
    height: 37,
  })
  await quit(d)
  await expect(card).toHaveCount(1)
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect(input).toHaveValue('Rome to Naples by train')
  await expect(input).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(input).toHaveCount(0)
  await applicationAction(d, 'dark')
  await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('dark')
  await p.locator('.new-tab').first().click()
  await input.fill('Rome to Naples by train')
  await quit(d)
  await expect(card).toHaveCSS('background-color', 'rgb(21, 28, 48)')
  await d.snap(info.outputPath('quit-dark.png'))
  expect(await card.boundingBox()).toMatchObject({ width: 450, height: 248, x: 287, y: 196 })
  expect(
    await card
      .locator('.sheet-actions button')
      .evaluateAll((nodes) => nodes.map((el) => [el.clientWidth, el.clientHeight])),
  ).toEqual([
    [175, 36],
    [109, 36],
    [85, 36],
  ])
  await card.getByRole('button', { name: 'Cancel' }).click()
  await expect(card).toHaveCount(0)
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('Rome to Naples by train')
  expect((await d.snapshot()).settings.warnBeforeQuit).toBe(true)
  await quit(d)
  const closed = d.app.waitForEvent('close')
  await card
    .getByRole('button', { name: 'Quit, and don’t ask again' })
    .click()
    .catch((e) => {
      if (!String(e).includes('closed')) throw e
    })
  await closed
  await d.launch()
  expect((await d.snapshot()).settings.warnBeforeQuit).toBe(false)
})

test('Return on the quit sheet still lets a document veto leaving', async ({ desktop: d }) => {
  await d.skip()
  await warn(d)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('input')
  await d.guest(
    "window.onbeforeunload=()=> 'Draft';document.querySelector('input').value='Unsent edit';true",
  )
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = (...args: unknown[]) => {
      Object.assign(dialog, { draftPrompt: (args.at(-1) as Electron.MessageBoxSyncOptions).message })
      return 0
    }
  })
  await quit(d)
  const card = d.page.getByRole('dialog', { name: 'Quit Arc?' })
  await expect(card.getByRole('button', { name: 'Quit', exact: true })).toBeEnabled()
  await d.page.keyboard.press('Enter')
  await expect(card).toHaveCount(0)
  await expect
    .poll(() => d.app.evaluate(({ dialog }) => Reflect.get(dialog, 'draftPrompt')))
    .toBe('Leave site?')
  expect(await d.guest("document.querySelector('input').value")).toBe('Unsent edit')
  await d.guest('window.onbeforeunload=null;true')
  await quit(d)
  await expect(card).toBeVisible()
  const closed = d.app.waitForEvent('close')
  await card
    .getByRole('button', { name: 'Quit, and don’t ask again' })
    .click()
    .catch((e) => {
      if (!String(e).includes('closed')) throw e
    })
  await closed
  await d.launch()
})

test('a local store page shows the full permission list, delays Add and drops a stale install', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await applicationAction(d, 'dark')
  const profileId = (await d.snapshot()).profiles[0].id
  // Exercise the real store preload on a synthetic document. Nothing leaves
  // this test Profile and no extension is downloaded or installed.
  await d.app.evaluate(({ session }, profileId) => {
    const ses = session.fromPartition('persist:arc-' + profileId)
    ses.protocol.handle(
      'https',
      (req) =>
        new Response(
          '<!doctype html><title>Local Store</title><p>' + new URL(req.url).pathname + '</p>',
          { headers: { 'Content-Type': 'text/html' } },
        ),
    )
  }, profileId)
  await d.open('https://chromewebstore.google.com/detail/local')
  await d.ready('Local Store')
  await expect
    .poll(() => d.guest('typeof chrome.webstorePrivate?.beginInstallWithManifest3'))
    .toBe('function')
  const iconUrl = await d.page.evaluate(() => {
    const el = document.createElement('canvas')
    el.width = el.height = 128
    const c = el.getContext('2d')!
    c.fillStyle = '#33f43d'
    c.fillRect(16, 16, 96, 96)
    c.fillStyle = '#fff'
    for (const x of [29, 78]) c.fillRect(x, 31, 20, 20)
    c.fillStyle = '#101211'
    for (const x of [34, 82]) c.fillRect(x, 31, 14, 14)
    return el.toDataURL()
  })
  const attempt = (access = false) => {
    const manifest = JSON.stringify({
      name: 'Snake',
      manifest_version: 3,
      version: '1.0.0',
      ...(access
        ? {
            permissions: ['activeTab', 'storage'],
            optional_permissions: ['nativeMessaging'],
            host_permissions: Array.from({ length: 47 }, (_, i) => 'https://site-' + i + '.example/*'),
            content_scripts: [
              {
                matches: ['https://site-1.example/*', 'https://only-in-scripts.example/*'],
                js: ['mark.js'],
              },
            ],
          }
        : {}),
    })
    const details = { manifest, iconUrl, localizedName: 'Snake', id: 'a'.repeat(32) }
    return d.guest(
      "window.result='';void chrome.webstorePrivate.beginInstallWithManifest3(" +
        JSON.stringify(details) +
        ').then(v=>window.result=v);true',
    )
  }
  const card = d.page.getByRole('dialog', { name: 'Add the “Snake” extension to Arc?' })
  const add = card.getByRole('button', { name: 'Add Extension' })
  await attempt()
  await expect(add).toBeDisabled()
  await expect(card).toContainText('This extension requires no special permissions.')
  await expect(add).toBeEnabled()
  await d.snap(info.outputPath('install-extension.png'))
  expect(await card.boundingBox()).toMatchObject({ width: 450, height: 243 })
  expect(await add.boundingBox()).toMatchObject({ width: 146, height: 37 })
  await d.page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect.poll(() => d.guest('window.result')).toBe('user_cancelled')
  await attempt(true)
  const access = card.locator('li')
  await expect(access).toHaveCount(50)
  await expect(card).toContainText('Arc Rebuilt doesn’t support native messaging')
  await expect(access.last()).toHaveText('https://only-in-scripts.example/*')
  await expect(add).toBeEnabled()
  await d.snap(info.outputPath('install-permissions.png'))
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.setContentSize(582, 460))
  await win.dispose()
  await expect.poll(() => d.page.evaluate(() => innerHeight)).toBeLessThanOrEqual(480)
  await expect.poll(() => card.evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0)
  await expect(add).toBeInViewport({ ratio: 1 })
  await expect(
    card.getByText('Arc Rebuilt doesn’t support native messaging', { exact: false }),
  ).toBeInViewport({ ratio: 1 })
  await d.snap(info.outputPath('install-short.png'))
  await d.page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect.poll(() => d.guest('window.result')).toBe('user_cancelled')

  // An ID from a completed Switch can also be installed straight from
  // the store. Its site-access warning must fit beside the other notices.
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'))
  try {
    db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(
      'extension-site-limits-' + profileId,
      JSON.stringify(['a'.repeat(32)]),
    )
  } finally {
    db.close()
  }
  await attempt(true)
  const enable = card.getByRole('button', { name: 'Add and Turn On' })
  await expect(enable).toBeEnabled()
  await expect(card.getByText('without Arc’s site limits', { exact: false })).toBeInViewport({
    ratio: 1,
  })
  await expect(
    card.getByText('Arc Rebuilt doesn’t support native messaging', { exact: false }),
  ).toBeInViewport({ ratio: 1 })
  await expect(access).toHaveCount(50)
  await expect(enable).toBeInViewport({ ratio: 1 })
  const pad = await enable.evaluate(
    (button) =>
      button.getBoundingClientRect().right - button.querySelector('kbd')!.getBoundingClientRect().right,
  )
  expect(pad).toBeGreaterThanOrEqual(11)
  await expect.poll(() => card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
  await d.snap(info.outputPath('install-limited.png'))
  await d.guest("location.href='/detail/left';true")
  await expect(card).toHaveCount(0)
  await expect.poll(() => d.guest('location.pathname')).toBe('/detail/left')
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
      profileId,
    ),
  ).toEqual([])
})
