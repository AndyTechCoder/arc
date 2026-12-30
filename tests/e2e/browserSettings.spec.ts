import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod, type Desktop } from './browser'
import { createWorkspace } from '../../src/shared/workspace'
import { dnsProviders } from '../../src/shared/dns'

async function resize(d: Desktop, width: number) {
  const win = await d.app.browserWindow(d.page)
  const gap = await d.page.locator('.web-settings').evaluate((el) => innerWidth - el.clientWidth)
  await win.evaluate((w, size) => w.setContentSize(size, 700), width + gap)
  await win.dispose()
  await expect.poll(() => d.page.locator('.web-settings').evaluate((el) => el.clientWidth)).toBe(width)
}

test('More Settings opens an addressable browser tab with compact navigation, search and history', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const wait = d.app.waitForEvent('window')
  await p.keyboard.press(mod + '+Comma')
  const prefs = await wait
  await prefs.getByRole('tab', { name: 'Advanced' }).click()
  await prefs.getByRole('button', { name: 'More Settings…' }).click()
  const web = p.locator('.web-settings')
  await expect(web).toHaveAttribute('data-route', '')
  await expect(p.locator('.side-row.current')).toContainText('Settings')
  await expect(web.locator('webview')).toHaveCount(0)
  await web.getByRole('button', { name: 'Main menu' }).click()
  await web.getByRole('navigation').getByRole('button', { name: 'Privacy and security' }).click()
  await expect(web).toHaveAttribute('data-route', 'privacy')
  await web.getByRole('button', { name: 'Security', exact: true }).click()
  await expect(web).toHaveAttribute('data-route', 'security')
  await d.snap(info.outputPath('settings-compact.png'))
  await p.getByRole('button', { name: 'Back', exact: true }).first().click()
  await expect(web).toHaveAttribute('data-route', 'privacy')
  await p.getByRole('button', { name: 'Forward', exact: true }).first().click()
  await expect(web).toHaveAttribute('data-route', 'security')
  await web.getByRole('button', { name: 'Back to Privacy and security' }).click()
  await expect(web).toHaveAttribute('data-route', 'privacy')
  await p.keyboard.press(mod + '+f')
  const input = web.getByRole('textbox', { name: 'Search settings' })
  await expect(input).toBeFocused()
  await input.fill('memory')
  await web.getByRole('button', { name: 'Performance' }).click()
  await expect(web).toHaveAttribute('data-route', 'performance')
  await expect(p.getByRole('button', { name: 'Forward', exact: true }).first()).toBeDisabled()
  // The hosted Mac displays 1024 points including the Sidebar. Exercise
  // the wide and compact breakpoints in the real card on that screen too.
  await p.keyboard.press(mod + '+s')
  await expect.poll(() => web.evaluate((el) => el.clientWidth)).toBe(1004)
  await resize(d, 980)
  await expect(web.getByRole('button', { name: 'Main menu' })).toBeVisible()
  await resize(d, 981)
  await expect(web.getByRole('navigation')).toBeVisible()
  await resize(d, 1004)
  await web.getByRole('navigation').getByRole('button', { name: 'Privacy and security' }).click()
  expect(await web.locator('.ws-header').boundingBox()).toMatchObject({ height: 56 })
  expect(await web.locator('.ws-nav').boundingBox()).toMatchObject({ width: 266 })
  expect(await web.locator('.ws-card').first().boundingBox()).toMatchObject({ width: 680 })
  await d.snap(info.outputPath('settings-privacy.png'))
  await p.keyboard.press(mod + '+t')
  await d.enter('chrome://settings/security')
  await expect(web).toHaveAttribute('data-route', 'security')
  expect(
    Object.values((await d.snapshot()).items).filter(
      (t) => t.kind === 'tab' && t.pages.some((i) => i.url.startsWith('arc://settings')),
    ),
  ).toHaveLength(1)
  await d.snap(info.outputPath('settings-security.png'))
})

test('Secure DNS uses the OS default, rejects bad templates and keeps the device setting out of the Sidebar', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings/security')
  const web = d.page.locator('.web-settings')
  const toggle = web.getByRole('switch', { name: 'Use secure DNS' })
  const select = web.getByLabel('DNS service provider', { exact: true })
  await expect(toggle).toBeChecked()
  await expect(select).toHaveValue('automatic')
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await d.restart()
  await expect(d.page.getByRole('switch', { name: 'Use secure DNS' })).not.toBeChecked()
  // Exercise secure mode without sending any fixture traffic to public resolvers.
  await d.app.evaluate(({ app }) => {
    const log: unknown[] = []
    Object.assign(app, { resolverCalls: log })
    app.configureHostResolver = (options) => {
      log.push(options)
    }
  })
  const p = d.page
  await p.getByRole('switch', { name: 'Use secure DNS' }).click()
  const picker = p.getByLabel('DNS service provider', { exact: true })
  await picker.selectOption(dnsProviders[1].endpoint)
  await expect(picker).toHaveValue(dnsProviders[1].endpoint)
  await picker.selectOption('custom')
  const custom = p.getByLabel('Custom DNS provider')
  const save = p.locator('.ws-dns .ws-button')
  await custom.fill('http://example.test/dns')
  await save.click()
  await expect(p.locator('.ws-dns [role=alert]')).toContainText('HTTPS')
  const endpoint = 'https://example.test/private-template{?dns}'
  await custom.fill(endpoint)
  await save.click()
  await expect
    .poll(() => p.evaluate(() => window.arc.request('secureDNS', undefined)))
    .toEqual({ mode: 'secure', endpoint })
  expect(JSON.stringify(await d.snapshot())).not.toContain('private-template')
  await picker.selectOption('automatic')
  await expect(picker).toHaveValue('automatic')
  const calls = await d.app.evaluate(
    ({ app }) => (app as unknown as { resolverCalls: unknown[] }).resolverCalls,
  )
  expect(calls).toEqual([
    { secureDnsMode: 'automatic', secureDnsServers: [] },
    {
      secureDnsMode: 'secure',
      secureDnsServers: [dnsProviders[1].endpoint],
      enableBuiltInResolver: true,
    },
    { secureDnsMode: 'secure', secureDnsServers: [endpoint], enableBuiltInResolver: true },
    { secureDnsMode: 'automatic', secureDnsServers: [] },
  ])
})

test('site search and download preferences work across a restart', async ({ desktop: d }) => {
  await d.skip()
  await d.open('chrome://settings/searchEngines')
  const web = d.page.locator('.web-settings')
  await expect(web.getByRole('radio', { name: 'Tab', exact: true })).toBeChecked()
  await web.getByRole('radio', { name: 'Space or Tab' }).check()
  await web.getByRole('button', { name: 'Add', exact: true }).click()
  const form = web.locator('.ws-editor')
  await form.getByLabel('Name', { exact: true }).fill('Garden tours')
  await form.getByLabel('Shortcut', { exact: true }).fill('tour')
  await form.getByLabel(/URL with/).fill('file:///not-a-web-address')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(form.getByRole('alert')).toContainText('%s')
  await form.getByLabel(/URL with/).fill(d.url + '?q=%s')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(web.getByRole('button', { name: 'Edit Garden tours (tour)' })).toBeVisible()
  await d.open('arc://settings/downloads')
  const toggle = web.getByRole('switch', { name: /Ask where/ })
  const before = await toggle.isChecked()
  await toggle.click()
  await d.restart()
  await expect(d.page.getByRole('switch', { name: /Ask where/ })).toBeChecked({ checked: !before })
  await d.page.keyboard.press(mod + '+t')
  const bar = d.page.locator('input[role=combobox]')
  await bar.fill('tour')
  const hint = d.page.locator('.site-hint')
  await expect(hint).toContainText('Garden tours')
  await expect(hint.locator('kbd')).toHaveText(['Tab', 'Space'])
  await bar.press('Space')
  await expect(bar).toHaveValue('')
  await expect(d.page.locator('.scope')).toContainText('Garden tours')
  await bar.press('Backspace')
  await expect(bar).toHaveValue('tour')
  await bar.press('Tab')
  await bar.fill('rome today')
  await bar.press('Enter')
  await d.ready('A postcard from Rome')
  await expect.poll(() => d.guest('location.search')).toBe('?q=rome%20today')
})

test('a Profile default closes a pending prompt and an explicit site exception takes precedence', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page,
    origin = new URL(d.url).origin
  await d.guest('void Notification.requestPermission().then(v=>window.answer=v)')
  await expect(p.locator('.permission')).toContainText('send notifications')
  await d.open('arc://settings/content/notifications')
  const web = p.locator('.web-settings')
  await web.getByRole('radio', { name: 'Don’t allow sites to send notifications' }).check()
  expect((await d.snapshot()).profiles[0].blockedPermissions).toContain('notifications')
  await expect.poll(() => d.guest('window.answer', 'webview')).toBe('denied')
  await web.getByRole('button', { name: 'Add allowed site' }).click()
  const form = web.locator('form')
  await form.getByLabel('Site').fill(origin)
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(web.getByLabel('Permission for ' + origin)).toHaveValue('allow')
  await d.snap(info.outputPath('settings-permissions.png'))
  await p.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).first().click()
  await expect.poll(() => d.guest('Notification.requestPermission()')).toBe('granted')
  await expect(p.locator('.permission')).toHaveCount(0)
  await d.open('arc://settings/content/notifications')
  await web.getByLabel('Remove ' + origin).click()
  await expect(web.getByLabel('Permission for ' + origin)).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
})

test('All sites displays only domain counts and requires confirmation before deleting data', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.cookie="private=placeholder";document.cookie="two=2"')
  const p = d.page
  await d.open('arc://settings/content/all')
  const list = await p.evaluate(async () =>
    window.arc.request(
      'siteCounts',
      (await window.arc.request('bootstrap', undefined)).data.profiles[0].id,
    ),
  )
  expect(list).toEqual([{ domain: '127.0.0.1', count: 2 }])
  const web = p.locator('.web-settings')
  await expect(web).toContainText('2 cookies')
  await web.getByRole('button', { name: 'https://127.0.0.1' }).click()
  await web.getByRole('button', { name: 'Delete data' }).click()
  await web.getByRole('button', { name: 'Cancel' }).click()
  expect(await d.guest('document.cookie', 'webview')).toContain('private=placeholder')
  await web.getByRole('button', { name: 'Delete data' }).click()
  await web.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(() => d.guest('document.cookie', 'webview')).toBe('')
  await expect(web).toContainText('No saved sites')
})

test('Incognito cannot read or change device DNS or language downloads and can open regular Settings', async ({
  desktop: d,
}) => {
  await d.skip()
  const win = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Shift+n')
  const incog = await win
  const bar = incog.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill('arc://settings/security')
  await bar.press('Enter')
  const web = incog.locator('.web-settings')
  await expect(web).toContainText('regular window')
  await expect(web.getByRole('switch')).toHaveCount(0)
  expect(
    await incog.evaluate(async () => {
      const profileId = (await window.arc.request('bootstrap', undefined)).data.profiles[0].id
      const attempts = await Promise.allSettled([
        window.arc.request('secureDNS', undefined),
        window.arc.request('secureDNS', { mode: 'off' }),
        window.arc.request('translationStorage', {}),
        window.arc.request('translationStorage', { clear: true }),
        window.arc.request('resetProfileSettings', { profileId, siteData: true }),
      ])
      return attempts.map((v) => v.status)
    }),
  ).toEqual(['rejected', 'rejected', 'rejected', 'rejected', 'rejected'])
  await web.getByRole('button', { name: 'Open Settings' }).click()
  await expect(d.page.locator('.web-settings')).toHaveAttribute('data-route', '')
  expect(await d.page.evaluate(() => window.arc.request('secureDNS', undefined))).toEqual({
    mode: 'automatic',
  })
})

test('Languages shows the device cache and removes only completed language packs', async ({
  desktop: d,
}) => {
  await d.skip()
  const directory = join(d.profile, 'Translation Models')
  await mkdir(directory, { recursive: true })
  const name = 'a'.repeat(64)
  await writeFile(join(directory, name), Buffer.alloc(1_000_001))
  await writeFile(join(directory, name + '.in-progress'), 'pending')
  await mkdir(join(directory, 'b'.repeat(64)))
  await d.open('arc://settings/languages')
  const settings = d.page.locator('.web-settings')
  await expect(settings.getByText('2 MB on this device')).toBeVisible()
  await settings.getByRole('button', { name: 'Remove downloads' }).click()
  await expect(settings.getByText('Downloaded language packs')).toHaveCount(0)
  expect((await readdir(directory)).sort()).toEqual([name + '.in-progress', 'b'.repeat(64)])
})

test('Customize profile edits the current name and avatar and returns to the profile section', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open('arc://settings')
  const settings = d.page.locator('.web-settings:visible')
  await settings.getByRole('button', { name: 'Default', exact: true }).click()
  await expect(settings).toHaveAttribute('data-route', 'manageProfile')
  const name = settings.getByLabel('Profile name')
  await name.fill('  ')
  await name.press('Enter')
  await expect(name).toHaveValue('Default')
  await name.fill('Discard me')
  await name.press('Escape')
  await expect(name).toHaveValue('Default')
  await name.fill('  New York  ')
  const avatar = settings.getByRole('radio', { name: '🐙' })
  await avatar.check()
  await expect(avatar).toBeChecked()
  await expect(name).toHaveValue('New York')
  await d.snap(info.outputPath('customize-profile.png'))
  await settings.getByRole('button', { name: 'Back to You and Google' }).click()
  await expect(settings).toHaveAttribute('data-route', '')
  await expect(settings.getByRole('button', { name: 'New York', exact: true })).toBeVisible()
  await d.restart()
  expect((await d.snapshot()).profiles[0]).toMatchObject({ name: 'New York', icon: '🐙' })
})

test('Payment and address settings open the corresponding isolated manager only on request', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('chrome://settings/autofill')
  const web = d.page.locator('.web-settings:visible')
  for (const [label, route, button, add] of [
    ['Payment methods', 'payments', 'Manage payment methods', 'Add payment method'],
    ['Addresses and more', 'addresses', 'Manage addresses', 'Add address'],
  ]) {
    await web.getByRole('button', { name: label, exact: true }).click()
    await expect(web).toHaveAttribute('data-route', route)
    await web.getByRole('switch').click()
    await expect(web.getByRole('switch')).not.toBeChecked()
    const opened = d.app.waitForEvent('window')
    await web.getByRole('button', { name: button }).click()
    const manager = await opened
    await expect(manager.getByRole('button', { name: add })).toBeVisible()
    await manager.close()
    await d.waitForWindowFocus(d.page)
    await web.getByRole('button', { name: 'Back to Autofill and passwords' }).click()
    await expect(web).toHaveAttribute('data-route', 'autofill')
  }
  expect((await d.snapshot()).profiles[0].disabledFill).toEqual(['cards', 'addresses'])
})

test('Reset settings is reachable from search in a narrow pane and starts with a safe cancel', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings')
  const web = p.locator('.web-settings')
  await resize(d, 390)
  await p.keyboard.press(mod + '+f')
  await web.getByRole('textbox', { name: 'Search settings' }).fill('restore defaults')
  await web.getByRole('button', { name: 'Restore settings to their original defaults' }).click()
  const dialog = web.getByRole('dialog', { name: 'Reset settings?' })
  await expect(dialog).toContainText('No extensions are enabled in this Profile.')
  await expect(dialog.getByRole('checkbox', { name: /Disable extensions/ })).toBeDisabled()
  await expect(dialog.getByRole('checkbox', { name: /Delete cookies/ })).not.toBeChecked()
  const cancel = dialog.getByRole('button', { name: 'Cancel' })
  await expect(cancel).toBeFocused()
  await expect.poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await d.snap(info.outputPath('reset-compact.png'))
  await p.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(web).toHaveAttribute('data-route', 'reset')
})

test('Profile colors reproduce the Chromium palette, keep custom hues and leave Space colors intact', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const original = await d.snapshot()
  await d.open('arc://settings/manageProfile')
  const settings = d.page.locator('.web-settings:visible')
  await resize(d, process.platform === 'darwin' ? 1004 : 1092)
  const group = settings.getByRole('radiogroup', { name: 'Pick a theme color' })
  const button = (name: string) => group.getByRole('radio', { name, exact: true })
  const portrait = settings.locator('.ws-profile-art svg:not(.lucide)')
  await expect(group.getByRole('radio')).toHaveCount(16)
  await expect(button('Default color')).toBeChecked()
  await expect(settings.getByRole('radio', { name: 'Default avatar' })).toBeChecked()
  await expect(portrait.locator('circle')).toHaveAttribute('fill', '#d3e3fd')
  const layout = await settings.evaluate((root) => {
    const origin = root.querySelector('.ws-subpage')!.getBoundingClientRect()
    return [
      '.ws-profile-name input',
      '.ws-profile-swatches label',
      '.ws-profile-swatches label:nth-child(7)',
      '.ws-profile-art label',
    ].map((selector) => {
      const { x, y, width, height } = root.querySelector(selector)!.getBoundingClientRect()
      return [x - origin.x, y - origin.y, width, height]
    })
  })
  for (const [index, bounds] of [
    [60, 114.765625, 288, 36],
    [60, 222.53125, 81, 81],
    [60, 319.53125, 81, 81],
    [64, 583.296875, 72, 72],
  ].entries())
    for (const [j, value] of bounds.entries())
      expect(Math.abs(layout[index][j] - value), JSON.stringify(layout)).toBeLessThan(0.1)
  await d.snap(info.outputPath('profile-theme-default.png'))
  await button('Rose').check()
  await expect(portrait.locator('path')).toHaveAttribute('fill', '#d90022')
  await button('Rose').press('ArrowRight')
  await expect(button('Pink')).toBeChecked()
  await expect(portrait.locator('path')).toHaveAttribute('fill', '#9a3744')
  await button('Custom color').click()
  const dialog = settings.getByRole('dialog', { name: 'Color picker' })
  const slider = dialog.getByRole('slider')
  await expect(slider).toBeFocused()
  await expect(slider).toHaveValue('0')
  await slider.press('ArrowRight')
  await expect(slider).toHaveValue('1')
  await d.snap(info.outputPath('profile-theme-hue.png'))
  await slider.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(button('Custom color')).toBeChecked()
  await expect(button('Custom color')).toBeFocused()
  await button('Cool grey').check()
  await button('Custom color').click()
  await expect(slider).toHaveValue('1')
  for (const angle of [30, 120, 300]) {
    await slider.fill(String(angle))
    await expect(slider).toHaveValue(String(angle))
    await slider.press('ArrowRight')
    await expect(slider).toHaveValue(String(angle + 1))
  }
  await slider.press('End')
  await expect(slider).toHaveValue('359')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const after = await d.snapshot()
  expect(after.profiles[0].profileColor).toEqual({ seed: 0xff0004, variant: 1 })
  expect(after.spaces.map((s) => s.theme)).toEqual(original.spaces.map((s) => s.theme))
  const restored = d.page.locator('.web-settings:visible')
  const custom = restored.getByRole('radio', { name: 'Custom color', exact: true })
  await expect(custom).toBeChecked()
  await custom.click()
  const picked = restored.getByRole('dialog', { name: 'Color picker' }).getByRole('slider')
  await expect(picked).toHaveValue('359')
  await picked.press('Escape')
  await restored.getByRole('radio', { name: 'Default color', exact: true }).check()
  await expect(restored.locator('.ws-profile-art svg:not(.lucide) circle')).toHaveAttribute(
    'fill',
    '#d3e3fd',
  )
})

test('The dark Profile picker fits compact windows and its custom dialog follows the pane during resize', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.profiles[0].profileColor = { seed: 0x8cabe4, variant: 2 }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open('arc://settings/manageProfile')
  const settings = d.page.locator('.web-settings:visible')
  await expect(settings).toHaveAttribute('data-dark', 'true')
  await expect(settings.getByRole('radio', { name: 'Cool grey' })).toBeChecked()
  const portrait = settings.locator('.ws-profile-art svg:not(.lucide)')
  await expect(portrait.locator('circle')).toHaveAttribute('fill', '#1c2027')
  await expect(portrait.locator('path')).toHaveAttribute('fill', '#c4c6d0')
  await resize(d, 390)
  const main = settings.locator('main')
  await expect.poll(() => main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  const custom = settings.getByRole('radio', { name: 'Custom color' })
  await custom.click()
  const dialog = settings.getByRole('dialog', { name: 'Color picker' })
  const fits = () =>
    settings.evaluate((el) => {
      const outer = el.getBoundingClientRect(),
        box = el.querySelector('[role=dialog]')?.getBoundingClientRect()
      return (
        box &&
        box.left >= outer.left &&
        box.right <= outer.right &&
        box.top >= outer.top &&
        box.bottom <= outer.bottom
      )
    })
  await expect(dialog).toBeVisible()
  await expect.poll(fits).toBe(true)
  await d.snap(info.outputPath('profile-theme-dark.png'))
  await resize(d, 710)
  await expect.poll(fits).toBe(true)
  await settings.locator('.ws-shade').click({ position: { x: 4, y: 4 } })
  await expect(dialog).toHaveCount(0)
  await expect(settings.getByRole('radio', { name: 'Cool grey' })).toBeChecked()
  await expect(custom).toBeFocused()
})

test('Appearance lets Tab skip ordinary links without disabling buttons, authored tab stops or typing', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const visit = async () => {
    await d.guest(`document.body.innerHTML='<input id="before"><a href="#end" id="link">Link</a><button id="button">Action</button><a href="#end" tabindex="0" id="explicit">Intentional</a><input id="after"><div id="component"></div><iframe></iframe>'
      document.querySelector('#component').attachShadow({mode:'open'}).innerHTML='<a href="#end" id="shadow">Inside</a><button id="shadow-button">Action</button>'
      const sub = document.querySelector('iframe').contentDocument
      sub.body.innerHTML='<a href="#link" id="sub-link">Nested</a><input id="sub-field">'
      window.keySeen=0
      document.addEventListener('keydown',e=>{ if(e.key==='Tab') window.keySeen++ })
      document.querySelector('#before').focus()
      true`)
  }
  const key = async (target: string, shift = false) => {
    await d.guestKey('Tab', shift ? ['shift'] : [])
    await expect
      .poll(() =>
        d.guest(
          `(() => {let el=document.activeElement;while (el.shadowRoot?.activeElement||el.contentDocument?.activeElement) el=el.shadowRoot?.activeElement||el.contentDocument?.activeElement;return el.id})()`,
        ),
      )
      .toBe(target)
  }
  await visit()
  await key('link')
  await d.open('arc://settings/appearance')
  const setting = p.getByRole('switch', { name: /Pressing Tab/ })
  await expect(setting).toBeChecked()
  await setting.click()
  await expect(setting).not.toBeChecked()
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("#before").focus();true')
  await key('button')
  await key('before', true)
  await key('button')
  await key('explicit')
  await key('after')
  await key('shadow-button')
  await key('sub-field')
  await key('shadow-button', true)
  expect(await d.guest('window.keySeen')).toBe(8)
  await expect
    .poll(() =>
      d.guest(
        `[...document.adoptedStyleSheets, ...document.querySelector('iframe').contentDocument.adoptedStyleSheets].filter(s=>[...s.cssRules].some(r=>r.cssText.includes("interactivity: inert"))).length`,
      ),
    )
    .toBe(0)
  expect(await d.guest(`document.querySelector('#link').hasAttribute('tabindex')`)).toBe(false)
  await d.guest(`document.querySelector('#before').focus()
    const block=e=>{if(e.key==='Tab'){e.preventDefault();document.querySelector('#link').focus()}}
    document.addEventListener('keydown',block,{once:true});true`)
  await key('link')
  await d.guestClick('#before')
  await expect.poll(() => d.guest('document.activeElement.id')).toBe('before')
  await d.app.evaluate(({ webContents }) => webContents.getFocusedWebContents()!.insertText('a'))
  await expect.poll(() => d.guest('document.querySelector("#before").value')).toBe('a')
  await d.guestClick('#link')
  await expect.poll(() => d.guest('location.hash')).toBe('#end')
  await d.restart()
  expect((await d.snapshot()).profiles[0].tabsToLinks).toBe(false)
})

test('Chromium settings pages match Arc at 1266 points with the same header and section offsets', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.warnBeforeQuit = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await d.open('arc://settings/appearance')
  const web = p.locator('.web-settings:visible')
  await expect(web).toHaveAttribute('data-dark', 'true')
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await p.context().newCDPSession(p)
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: 1266 + gap[0],
    height: 712 + gap[1],
    deviceScaleFactor: 1,
    mobile: false,
  })
  try {
    await expect.poll(() => web.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([1266, 712])
    for (const route of ['appearance', 'downloads', 'help']) {
      if (route !== 'appearance') await d.open('arc://settings/' + route)
      await expect(web).toHaveAttribute('data-route', route)
      await web.locator('.ws-brand').click()
      await web.evaluate(() => document.fonts.ready.then(() => true))
      await p.mouse.move(70, 80)
      // The Mac comparison crop starts one point above the web view.
      // Keep that strip in the sample. Measure the live controls from the
      // top of the document, including the 56-point toolbar.
      const bounds = (await web.boundingBox())!
      await p.screenshot({
        path: info.outputPath('settings-' + route + '-dark.png'),
        clip: { ...bounds, y: bounds.y - 1 },
        animations: 'disabled',
      })
      const icons = await web.evaluate((el) => {
        const area = el.getBoundingClientRect()
        return [
          '.ws-brand .ws-mark',
          '.ws-search button svg',
          '.ws-nav button svg:first-child',
          '.ws-nav button svg:not(:first-child)',
          '.ws-primary button.ws-row > svg:last-child',
        ].flatMap((selector) => {
          const icon = el.querySelector(selector)
          if (!icon) return []
          const { x, y, width, height } = icon.getBoundingClientRect()
          return [[x - area.x, y - area.y, width, height].map(Math.round)]
        })
      })
      expect(icons).toEqual([
        [21, 16, 24, 24],
        [358, 18, 20, 20],
        [24, 74, 20, 20],
        [152, 628, 20, 20],
        ...(route === 'appearance'
          ? [[998, 188, 16, 16]]
          : route === 'help'
            ? [[996, 265, 20, 20]]
            : []),
      ])
      // Rounding would hide a 5/64-point shift in the label positions.
      // Keep Chromium’s 96% calculation through layout.
      const geometry = await web.evaluate((el) => {
        const area = el.getBoundingClientRect()
        const heading = el.querySelector<HTMLElement>('.ws-group h2')!
        const left = (selector: string) => el.querySelector(selector)!.getBoundingClientRect().x - area.x
        return [
          left('.ws-search'),
          left('.ws-group .ws-card'),
          parseFloat(getComputedStyle(heading).fontSize),
        ]
      })
      expect(geometry).toEqual([347 + 37 / 64, 353 + 37 / 64, 14.04])
      if (route==='downloads'){
        test.setTimeout(128_000)
        const widths=['5.14em','82px','81.5px','81.625px','81.75px','81.875px','82.125px','82.25px','82.375px','82.5px']
        for(const [i,width] of widths.entries()){
          const style=await p.addStyleTag({content:'.web-settings[data-route] .ws-primary .ws-button{min-width:'+width+';}'})
          console.log('DL_DIM',i,width,await web.locator('.ws-primary .ws-button').evaluate((el)=>{
            const r=document.createRange()
            r.selectNodeContents(el)
            return [el.getBoundingClientRect().width, r.getBoundingClientRect().x, r.getBoundingClientRect().width].join(' ')
          }))
          await p.screenshot({clip:{...bounds,y:bounds.y-1},path:info.outputPath('settings-weights-'+i+'.png'),animations:'disabled'})
          await style.evaluate(el=>el.remove())
        }
      }
      const actual = await web.evaluate((el) => {
        const area = el.getBoundingClientRect()
        return [
          '.ws-search',
          '.ws-nav [aria-current]',
          '.ws-group h2',
          '.ws-group .ws-card',
          '.ws-group .ws-row',
          '.ws-attribution',
          '.ws-primary select',
          '.ws-primary .ws-button',
          '.ws-primary .ws-switch',
        ].flatMap((selector) =>
          [...el.querySelectorAll(selector)].map((node) => {
            const { x, y, width, height } = node.getBoundingClientRect()
            return [x - area.x, y - area.y, width, height].map(Math.round)
          }),
        )
      })
      if (route === 'appearance') {
        const warning = web.getByRole('switch', { name: /Show warning before quitting/ })
        await expect(warning).toBeChecked()
        await warning.press('Space')
        await expect.poll(async () => (await d.snapshot()).settings.warnBeforeQuit).toBe(false)
      }
      const expected =
        route === 'appearance'
          ? [
              [1, 265, 263, 40],
              [354, 86, 680, 20],
              [354, 122, 680, 294],
              [354, 124, 680, 48],
              [354, 172, 680, 48],
              [354, 220, 680, 49],
              [354, 269, 680, 49],
              [354, 318, 680, 49],
              [354, 367, 680, 49],
              [814, 130, 200, 36],
              [814, 227, 200, 36],
              [988, 286, 26, 16],
              [988, 335, 26, 16],
              [988, 384, 26, 16],
            ]
          : route === 'downloads'
            ? [
                [1, 442, 263, 40],
                [354, 86, 680, 20],
                [354, 122, 680, 113],
                [354, 122, 680, 64],
                [354, 186, 680, 49],
                [932, 136, 82, 36],
                [988, 203, 26, 16],
              ]
            : [
                [1, 659, 263, 40],
                [354, 86, 680, 20],
                [354, 122, 680, 177],
                [354, 122, 680, 64],
                [354, 186, 680, 65],
                [354, 251, 680, 48],
                [354, 344, 680, 108],
              ]
      // Convert the measured screenshot coordinates to document coordinates.
      expect(actual, route).toEqual(
        [[348, 11, 692, 36], ...expected].map(([x, y, w, h]) => [x, y - 1, w, h]),
      )
    }
    // The same pages can occupy a single narrow Split View pane.
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 336 + gap[0],
      height: 712 + gap[1],
      deviceScaleFactor: 1,
      mobile: false,
    })
    await expect.poll(() => web.evaluate((el) => el.clientWidth)).toBe(336)
    for (const route of ['help', 'downloads', 'appearance']) {
      if (route !== 'help') await d.open('arc://settings/' + route)
      await expect(web).toHaveAttribute('data-route', route)
      await expect(web).toHaveAttribute('data-compact', 'true')
      await expect(web.locator('.ws-extra')).toHaveCSS('opacity', '1')
      const overflow = await web
        .locator('.ws-primary,.ws-primary .ws-card,.ws-primary .ws-row,.ws-attribution')
        .evaluateAll((nodes) =>
          nodes.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.className),
        )
      expect(overflow, route).toEqual([])
    }
    await web.screenshot({ path: info.outputPath('settings-narrow-dark.png'), animations: 'disabled' })
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})

test('settings search reaches additional options, Max and startup with working back navigation', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/appearance')
  const web = p.locator('.web-settings:visible')
  const button = (name: string) => web.getByRole('button', { name, exact: true })
  const search = web.getByRole('textbox', { name: 'Search settings' })
  // Uncover the rail on the Mac runner’s 1024-point display.
  await p.keyboard.press(mod + '+s')
  await expect(web.getByRole('navigation')).toBeVisible()
  await button('More Appearance settings').focus()
  await expect(button('More Appearance settings')).toHaveCSS('opacity', '1')
  await p.keyboard.press('Enter')
  await expect(web).toHaveAttribute('data-route', 'appearance/options')
  await expect(web.getByRole('combobox', { name: 'Mode' })).toBeVisible()
  await expect(button('Zoom levels')).toBeVisible()
  await expect(button('Back to Appearance')).toBeFocused()
  await p.keyboard.press('Enter')
  await expect(web).toHaveAttribute('data-route', 'appearance')
  await expect(web.getByRole('combobox', { name: 'Font size' })).toBeVisible()
  await search.fill('Save Captures')
  await button('More Downloads settings').click()
  await expect(web).toHaveAttribute('data-route', 'downloads/options')
  await expect(web.getByRole('switch', { name: 'Save Captures to Library' })).toBeVisible()
  await expect(button('Show in folder')).toBeVisible()
  await button('Back to Downloads').click()
  await expect(web).toHaveAttribute('data-route', 'downloads')
  await expect(button('Change')).toBeVisible()
  await search.fill('Tidy titles')
  await button('AI innovations').click()
  await expect(web).toHaveAttribute('data-route', 'ai')
  const titles = web.getByRole('switch', { name: 'Tidy Tab Titles' })
  const start = (await d.snapshot()).settings.tidyTitles
  await titles.click()
  await expect.poll(async () => (await d.snapshot()).settings.tidyTitles).toBe(!start)
  await titles.click()
  await expect.poll(async () => (await d.snapshot()).settings.tidyTitles).toBe(start)
  await button('You and Google').click()
  await button('On startup').click()
  await expect(web).toHaveAttribute('data-route', 'onStartup')
  await expect(web.getByRole('switch', { name: /restore windows from previous session/ })).toBeVisible()
  await button('Back to You and Google').click()
  await search.fill('updates')
  await button('More About settings').click()
  await expect(button('Check for updates')).toBeEnabled()
  await button('Back to About Arc').click()
  await expect(web.locator('.ws-version')).toContainText('Chromium')
  await expect(web.locator('.ws-attribution')).toContainText('independent')
  await button('open source software').click()
  await expect
    .poll(async () =>
      Object.values((await d.snapshot()).items).some(
        (t) => t.kind === 'tab' && t.pages.some((p) => p.url === 'arc://credits'),
      ),
    )
    .toBe(true)
})

test('Settings switches track a five-point drag and reversals without a second change on release', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings/appearance')
  const p = d.page
  const setting = p.getByRole('switch', { name: /Pressing Tab/ })
  const track = setting.locator('.ws-switch')
  await expect(setting).toBeChecked()
  const knob = () => track.evaluate((el) => getComputedStyle(el, '::after').width)
  await expect.poll(knob).toBe('12px')
  expect(
    await track.evaluate((el) => getComputedStyle(el, '::after').transitionDuration.split(', ')[0]),
  ).toBe('0.08s')
  const box = (await track.boundingBox())!
  const x = Math.floor(box.x + box.width / 2),
    y = Math.floor(box.y + box.height / 2)
  const move = (dx: number) => p.mouse.move(x + dx, y)
  await move(0)
  await p.mouse.down()
  await expect.poll(knob).toBe('14px')
  await move(-4)
  await expect(setting).toBeChecked()
  await move(-5)
  await expect(setting).not.toBeChecked()
  await expect.poll(knob).toBe('10px')
  await move(19)
  await expect(setting).toBeChecked()
  await move(-8)
  await expect(setting).not.toBeChecked()
  await p.mouse.up()
  await expect.poll(knob).toBe('8px')
  await expect(setting).not.toBeChecked()
  // An outward drag on an already-off switch is not a click.
  await move(0)
  await p.mouse.down()
  await move(-6)
  await p.mouse.up()
  await expect(setting).not.toBeChecked()
  await setting.press('Space')
  await expect(setting).toBeChecked()
  await p.keyboard.down('Enter')
  await expect(setting).not.toBeChecked()
  await p.keyboard.down('Enter')
  await p.keyboard.up('Enter')
  await expect(setting).not.toBeChecked()
  await setting.click()
  await expect(setting).toBeChecked()
})

test('About logo follows the 500 ms Chromium rotation and respects reduced motion', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings/help')
  const p = d.page
  const product = p.locator('.web-settings:visible .ws-product')
  const logo = product.getByRole('button', { name: 'Spin the Arc Rebuilt logo' })
  await expect(product).toHaveCSS('font-weight', '400')
  expect(await product.evaluate((el) => Math.round(parseFloat(getComputedStyle(el).fontSize)))).toBe(20)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const spin = await logo.evaluate((el) => {
    if (!(el instanceof HTMLButtonElement)) throw new Error('Logo button unavailable')
    el.click()
    el.click()
    return el.getAnimations().map((anim) => {
      const effect = anim.effect as KeyframeEffect
      const { duration, easing } = effect.getTiming()
      return { duration, easing, frames: effect.getKeyframes().map((f) => f.transform) }
    })
  })
  expect(spin).toEqual([
    { duration: 500, easing: 'cubic-bezier(1, 0, 0, 1)', frames: ['none', 'rotate(-10turn)'] },
  ])
  await expect.poll(() => logo.evaluate((el) => el.getAnimations().length)).toBe(0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await logo.press('Enter')
  expect(await logo.evaluate((el) => el.getAnimations().length)).toBe(0)
})

test('You and Google shares suggestion preferences with Search engine only in this Profile', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/people')
  const web = p.locator('.web-settings:visible')
  const main = web.locator('main')
  const row = (name: string) => main.getByRole('button', { name, exact: true })
  const toggle = (name: string) => main.getByRole('switch', { name, exact: true })
  const preview = main.locator('.ws-group').first()
  await expect(web).toHaveAttribute('data-route', '')
  await expect(preview.getByRole('heading')).toHaveText('You and Google')
  await expect(preview.getByRole('button')).toHaveText([
    'Default',
    'Google services',
    'Customize profile',
    'Import bookmarks and settings',
  ])
  await d.snap(info.outputPath('settings-people.png'))
  await row('Customize profile').click()
  await expect(main.getByLabel('Profile name')).toHaveValue('Default')
  await row('Back to You and Google').click()
  await row('Google services').click()
  await expect(web).toHaveAttribute('data-route', 'googleServices')
  const suggest = toggle('Improve search suggestions')
  await expect(suggest).toHaveAttribute('aria-checked', 'false')
  await expect(main).toContainText('off in Incognito')
  await suggest.click()
  await expect(suggest).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await d.snapshot()).profiles[0].suggest).toBe(true)
  expect((await d.snapshot()).settings.suggest).toBe(false)
  await d.snap(info.outputPath('settings-google-services.png'))
  await d.open('arc://settings/search')
  const engine = toggle('Include search engine suggestions')
  await expect(engine).toHaveAttribute('aria-checked', 'true')
  await engine.click()
  await expect(engine).toHaveAttribute('aria-checked', 'false')
  await p.keyboard.press(mod + '+f')
  await web.getByRole('textbox', { name: 'Search settings' }).fill('improve search suggestions')
  await row('Google services').click()
  await expect(suggest).toHaveAttribute('aria-checked', 'false')
  await d.restart()
  expect((await d.snapshot()).profiles[0].suggest).toBe(false)
})
