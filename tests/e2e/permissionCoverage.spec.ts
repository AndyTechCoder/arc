import { test, expect, type Desktop } from './browser'
import { siteSettingsEntry } from '../../src/shared/browserSettings'

const watchKeyboard = (d: Desktop) =>
  d.guest(`window.lockResult = '';
  void navigator.keyboard.lock(['KeyW', 'Escape']).then(()=>window.lockResult='locked', ()=>window.lockResult='denied')`)
const result = (d: Desktop) => d.guest('window.lockResult')

test('keyboard lock asks the foreground site and Escape still exits full screen when the site handles it', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const origin = new URL(d.url).origin
  const prompt = d.page.locator('.permission')
  await watchKeyboard(d)
  await expect(prompt).toContainText(
    'Allow ' + new URL(origin).host + ' to override your keyboard input?',
    { timeout: 4000 },
  )
  await prompt.getByText('Not Now', { exact: true }).click()
  await expect.poll(() => result(d)).toBe('denied')
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await watchKeyboard(d)
  await expect(prompt).toBeVisible()
  await d.snap(info.outputPath('permission-keyboard.png'))
  await prompt.getByText('Allow', { exact: true }).click()
  await expect.poll(() => result(d)).toBe('locked')
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toEqual({ keyboardLock: 'allow' })
  await d.guest(`
    document.querySelector('h1').onclick=()=>document.documentElement.requestFullscreen()
    window.addEventListener('keydown',e=>{if(e.key==='Escape') e.preventDefault()})
    true`)
  await d.guestClick('h1')
  const player = d.page.locator('.panes.media-fullscreen')
  await expect(player).toBeVisible()
  await expect.poll(() => d.guest('!!document.fullscreenElement && document.hasFocus()')).toBe(true)
  await d.guestKey('Escape')
  await expect.poll(() => d.guest('!!document.fullscreenElement')).toBe(false)
  await expect(player).toHaveCount(0)
  await expect(prompt).toHaveCount(0)
})

test('keyboard lock has its own Profile default and exception, independent of mouse lock', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const origin = new URL(d.url).origin
  const web = d.page.locator('.web-settings')
  await d.open('arc://settings/content/keyboardLock')
  await expect(
    web.getByRole('radio', { name: 'Sites can ask to override your keyboard input' }),
  ).toBeChecked()
  await web.getByRole('radio', { name: "Don't allow sites to override your keyboard input" }).check()
  await d.open()
  await d.ready('Hotel de Russie')
  await watchKeyboard(d)
  await expect.poll(() => result(d)).toBe('denied')
  await expect(d.page.locator('.permission')).toHaveCount(0)
  await d.open(siteSettingsEntry(origin).url)
  const detail = web.locator('.ws-site-details')
  await expect(detail.getByLabel('Mouse lock')).toHaveValue('default')
  await detail.getByLabel('Keyboard override').selectOption('allow')
  await d.open('arc://settings/content/keyboardLock')
  await expect(web.getByLabel('Permission for ' + origin)).toHaveAccessibleDescription(/^Allowed to /)
  await d.snap(info.outputPath('settings-keyboard-lock.png'))
  const filter = web.getByRole('searchbox', { name: 'Filter sites on page' })
  await filter.fill('another.example')
  await expect(web.getByLabel('Permission for ' + origin)).toHaveCount(0)
  await filter.press('Escape')
  await expect(filter).toHaveValue('')
  await expect(web.getByLabel('Permission for ' + origin)).toHaveAccessibleDescription(/^Allowed to /)
  await d.open()
  await d.ready('Hotel de Russie')
  await watchKeyboard(d)
  await expect.poll(() => result(d)).toBe('locked')
  await d.guest('navigator.keyboard.unlock()')
  expect((await d.snapshot()).profiles[0].blockedPermissions).toEqual(['keyboardLock'])
})

test('automatic full screen is opt-in for one secure site and never needed for a regular click', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const origin = new URL(d.url).origin
  const p = d.page
  const web = p.locator('.web-settings')
  const active = p.locator('.page-frame.active webview').first()
  // The usual guest() helper simulates a click. This request must have
  // no transient user activation, including during readiness checks.
  const read = (js: string) =>
    active.evaluate((node, s) => (node as Electron.WebviewTag).executeJavaScript(s, false), js)
  const open = async () => {
    await d.open()
    await expect
      .poll(() =>
        read('document.title==="Hotel de Russie" && !navigator.userActivation.isActive').catch(
          () => false,
        ),
      )
      .toBe(true)
  }
  const access = () =>
    read('navigator.permissions.query({name:"fullscreen",allowWithoutGesture:true}).then(p=>p.state)')
  const ask = () => read('document.documentElement.requestFullscreen().then(()=>true,()=>false)')
  await open()
  expect(await access()).toBe('denied')
  expect(await ask()).toBe(false)
  const player = p.locator('.panes.media-fullscreen')

  await d.open(siteSettingsEntry(origin).url)
  const choice = web.getByLabel('Automatic full screen', { exact: true })
  await expect(choice).toHaveValue('default')
  await choice.selectOption('allow')
  await d.open('arc://settings/content/automaticFullScreen')
  await expect(web.getByRole('radio')).toHaveCount(0)
  await expect(web.getByLabel('Permission for ' + origin)).toHaveAccessibleDescription(/^Allowed to /)
  await d.snap(info.outputPath('settings-auto-fullscreen.png'))
  await open()
  await expect.poll(access).toBe('granted')
  expect(await ask()).toBe(true)
  await expect(player).toBeVisible()
  await expect.poll(() => read('!!document.fullscreenElement && document.hasFocus()')).toBe(true)
  await d.guestKey('Escape')
  await expect(player).toHaveCount(0)
  await expect.poll(() => read('!!document.fullscreenElement')).toBe(false)
  // Chromium requires another gesture for five seconds after Escape,
  // even when an automatic full screen exception is present.
  expect(await ask()).toBe(false)
  await d.open('arc://settings/content/automaticFullScreen')
  await web.getByRole('button', { name: 'Remove ' + origin, exact: true }).click()
  await expect(web.getByLabel('Permission for ' + origin)).toHaveCount(0)
  await open()
  expect(await access()).toBe('denied')
  expect(await ask()).toBe(false)
  await read(
    'document.querySelector("h1").onclick=()=>document.documentElement.requestFullscreen();true',
  )
  await d.guestClick('h1')
  await expect(player).toBeVisible()
  await expect.poll(() => read('!!document.fullscreenElement && document.hasFocus()')).toBe(true)
  await d.guestKey('Escape')
  await expect(player).toHaveCount(0)
  await expect.poll(() => read('!!document.fullscreenElement')).toBe(false)
})

test('site exception controls keep their WebUI columns and row spacing at 1266 points', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/content/keyboardLock')
  const web = p.locator('.web-settings:visible')
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await p.context().newCDPSession(p)
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: 1266 + gap[0],
    height: 712 + gap[1],
    deviceScaleFactor: await p.evaluate(() => window.devicePixelRatio),
    mobile: false,
  })
  try {
    await expect.poll(() => web.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([1266, 712])
    for (const route of ['keyboardLock', 'automaticFullScreen', 'camera', 'images']) {
      if (route !== 'keyboardLock') await d.open('arc://settings/content/' + route)
      await expect(web).toHaveAttribute('data-route', 'content/' + route)
      await web.evaluate(async (el) => {
        await el.ownerDocument.fonts.ready
      })
      const metrics = await web.evaluate((el) => {
        const local = el.getBoundingClientRect()
        const card = el.querySelector('.ws-subpage')!.getBoundingClientRect()
        const position = (selector: string) =>
          Array.from(el.querySelectorAll('.ws-subpage ' + selector)).map((row) => {
            const { x, y, width, height } = row.getBoundingClientRect()
            return [x - card.x, y - local.y, width, height].map((v) => Math.round(v))
          })
        return {
          card: Math.round(card.width),
          description: position('> .ws-explanation:first-of-type'),
          title: position('.ws-toprow h2'),
          input: position('.ws-toprow input'),
          radio: position('.ws-radios label'),
          icons: position('.ws-radios label svg'),
          warnings: position('.ws-radios label .ws-detail'),
          headings: position('.ws-site-list > .ws-row:first-child'),
          empty: position('.ws-site-list > .ws-explanation'),
          button: position('.ws-site-list > .ws-row .ws-button'),
        }
      })

      await web.screenshot({ path: info.outputPath(route + '-rules.png'), animations: 'disabled' })
      // Chromium reserves an extra 20 points per wrapped description line,
      // which can vary with the installed system font.
      const defaults = route !== 'automaticFullScreen'
      const warning = route === 'camera' || route === 'images'
      const add = route === 'keyboardLock' || route === 'images'
      const wrap = metrics.description[0][3] - 32
      expect(wrap).toBeGreaterThanOrEqual(0)
      expect(wrap % 20).toBe(0)
      const divider = route === 'images' ? 0 : 1
      const list = (defaults ? 359 + divider : 200) + wrap + (warning ? 16 : 0)
      expect(metrics.warnings).toHaveLength(warning ? 1 : 0)
      expect(metrics).toMatchObject({
        card: 680,
        title: [[52, 74, 408, 20]],
        input: [[500, 70, 160, 24]],
        radio: defaults
          ? [
              [20, 210 + wrap, 640, 48 + divider],
              [20, 258 + divider + wrap, 640, warning ? 65 : 49],
            ]
          : [],
        icons: defaults
          ? [
              [56, 224 + divider + wrap, 20, 20],
              [56, (warning ? 281 : 273) + divider + wrap, 20, 20],
            ]
          : [],
        headings: [
          [0, list, 680, 64],
          [0, list + 112, 680, 64],
        ],
        empty: [
          [0, list + 64, 680, 48],
          [0, list + 176, 680, 48],
        ],
        button: add
          ? [
              [593, list + 20, 67, 36],
              [593, list + 132, 67, 36],
            ]
          : [],
      })
    }
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})

test('the site exception dialog validates in place, cycles focus and cancels without changing a rule', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/content/images')
  const web = p.locator('.web-settings:visible')
  const button = web.getByRole('button', { name: 'Add blocked site' })
  const dialog = web.getByRole('dialog', { name: 'Add a site' })
  await button.focus()
  await button.press('Enter')
  const input = dialog.getByLabel('Site', { exact: true })
  const add = dialog.getByRole('button', { name: 'Add', exact: true })
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  await expect(input).toBeFocused()
  await expect(input).toHaveAttribute('placeholder', '[*.]example.com')
  await expect(add).toBeDisabled()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  const metrics = () =>
    dialog.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      const area = el.closest('.web-settings')!.getBoundingClientRect()
      const bounds = (selector: string) => {
        const r = el.querySelector(selector)!.getBoundingClientRect()
        return [r.left - rect.left, r.top - rect.top, r.width, r.height].map(Math.round)
      }
      return {
        width: rect.width,
        height: rect.height,
        center: [
          rect.left + rect.width / 2 - area.left - area.width / 2,
          rect.top + rect.height / 2 - area.top - area.height / 2,
        ].map((n) => Math.abs(n)),
        field: bounds('input'),
        action: bounds('button[type="submit"]'),
      }
    })
  const box = await metrics()
  expect(box).toMatchObject({
    width: 512,
    height: 198,
    field: [20, 75, 472, 36],
    action: [429, 146, 67, 36],
  })
  expect(Math.max(...box.center)).toBeLessThan(1)
  await input.press('Shift+Tab')
  await expect(cancel).toBeFocused()
  await cancel.press('Tab')
  await expect(input).toBeFocused()
  await input.fill('https://')
  await expect(dialog.getByRole('alert')).toHaveText('Not a valid web address')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await expect(add).toBeDisabled()
  expect((await metrics()).height).toBe(203)
  await input.press('Enter')
  await expect(input).toBeVisible()
  await d.snap(info.outputPath('site-exception-invalid.png'))
  await input.fill('https://example.test')
  await expect(add).toBeEnabled()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await d.snap(info.outputPath('site-exception-dialog.png'))
  await input.press('Shift+Tab')
  await expect(add).toBeFocused()
  await add.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(button).toBeFocused()
  expect((await d.snapshot()).profiles[0].sites['https://example.test']).toBeUndefined()
  await button.click()
  await expect(input).toHaveValue('')
  await input.fill('https://[*.]example.test')
  await input.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].blockedSitePatterns)
    .toEqual({ 'https://[*.]example.test:*': ['images'] })
})

for (const setup of ['prefer websites', 'remove shortcut'] as const) {
  test(`physical Escape can always leave a full-screen document after changing Exit (${setup})`, async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.page.evaluate(async (prefer) => {
      const { revision } = await window.arc.request('bootstrap', undefined)
      window.arc.commit(revision, [
        prefer
          ? { op: 'replace', path: ['settings', 'priorities'], value: { escape: 'web' } }
          : { op: 'replace', path: ['settings', 'shortcuts'], value: { escape: '' } },
      ])
    }, setup === 'prefer websites')
    await expect
      .poll(async () => {
        const { shortcuts, priorities } = (await d.snapshot()).settings
        return priorities.escape ?? shortcuts.escape
      })
      .toBe(setup === 'prefer websites' ? 'web' : '')

    await d.open()
    await d.ready('Hotel de Russie')
    await d.guest(`
      document.querySelector('h1').onclick=()=>document.documentElement.requestFullscreen()
      window.addEventListener('keydown', e => { if (e.key==='Escape') e.preventDefault() })
      true`)
    await d.guestClick('h1')
    const player = d.page.locator('.panes.media-fullscreen')
    await expect(player).toBeVisible()
    await expect.poll(() => d.guest('!!document.fullscreenElement && document.hasFocus()')).toBe(true)
    await d.guestKey('Escape')
    await expect.poll(() => d.guest('!!document.fullscreenElement')).toBe(false)
    await expect(player).toHaveCount(0)
    await d.ready('Hotel de Russie')
  })
}
