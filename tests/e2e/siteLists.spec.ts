import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect } from './browser'

test('Zoom levels and PDF choices match the site layout and preserve keyboard focus on removal', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const p = data.profiles[0]
  p.sites['https://rooms.example.org'] = { zoom: 1.25, permissions: { images: 'deny' } }
  p.sites['https://a.test'] = { zoom: 1 / 1.2 }
  p.sites['https://b.test'] = { zoom: 1.44 }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open('arc://settings/content/zoomLevels')
  const page = d.page
  const web = page.locator('.web-settings:visible')
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: 1266 + gap[0],
    height: 840 + gap[1],
    deviceScaleFactor: await page.evaluate(() => window.devicePixelRatio),
    mobile: false,
  })
  try {
    const rows = web.locator('.ws-zoom-levels .ws-row')
    await expect(rows).toHaveCount(3)
    await expect(web.locator('.ws-zoom-value')).toHaveText(['83%', '144%', '125%'])
    await web.screenshot({ path: info.outputPath('site-zoom.png'), animations: 'disabled' })
    const geometry = async (selector: string) =>
      web.evaluate((el, selector) => {
        const rect = el.getBoundingClientRect()
        const card = el.querySelector('.ws-subpage')!.getBoundingClientRect()
        return [...el.querySelectorAll(selector)].map((n) => {
          const r = n.getBoundingClientRect()
          return [r.left - card.left, r.top - rect.top, r.width, r.height].map(Math.round)
        })
      }, selector)
    expect(await geometry('.ws-subpage')).toEqual([[0, 56, 680, 784]])
    expect(await geometry('.ws-zoom-levels button')).toEqual(
      [156, 205, 254].map((y) => [628, y, 32, 32]),
    )
    expect((await geometry('.ws-zoom-levels .ws-name'))[0][0]).toBe(92)
    const buttons = rows.getByRole('button')
    await buttons.first().focus()
    await page.keyboard.press('Enter')
    await expect(buttons.first()).toHaveAccessibleName('Remove zoom level for b.test')
    await expect(buttons.first()).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(buttons).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(web.getByRole('status')).toHaveText('No sites have been zoomed in or out')
    await expect(web.locator('.ws-up')).toBeFocused()
    expect((await d.snapshot()).profiles[0].sites['https://rooms.example.org']).toEqual({
      permissions: { images: 'deny' },
    })
    await web.screenshot({ path: info.outputPath('site-zoom-empty.png'), animations: 'disabled' })
    await d.open('arc://settings/content/pdfDocuments')
    await expect(web.getByRole('radio', { name: 'Open PDFs in Arc' })).toBeChecked()
    await web.screenshot({ path: info.outputPath('site-pdf.png'), animations: 'disabled' })
    expect(await geometry('.ws-radios .ws-row svg')).toEqual([
      [56, 214, 20, 20],
      [56, 263, 20, 20],
    ])
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})

test('Protocol handlers use the page menu, group email and web calendar providers, and keep disabled choices visible', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const p = data.profiles[0]
  const origin = (host: string) => 'https://' + host + '.test'
  const save = (host: string, state: 'default' | 'allowed' | 'blocked', scheme = 'mailto') => {
    const url = origin(host) + '/?q=%s'
    p.sites[origin(host)] = {
      handlers: [state === 'blocked' ? { state, scheme } : { state, scheme, url }],
    }
  }
  save('mail', 'allowed')
  save('postcard', 'default')
  save('event', 'default', 'webcal')
  save('spam', 'blocked')
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open('arc://settings/handlers')
  const page = d.page
  const web = page.locator('.web-settings:visible')
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await page.context().newCDPSession(page)
  const scale = await page.evaluate(() => window.devicePixelRatio)
  const resize = (w: number) =>
    session.send('Emulation.setDeviceMetricsOverride', {
      width: w + gap[0],
      height: 840 + gap[1],
      deviceScaleFactor: scale,
      mobile: false,
    })
  try {
    await resize(1266)
    const groups = web.locator('.ws-handler-group')
    await expect(groups.locator('h3')).toHaveText([
      'email',
      'web calendar',
      'Not allowed to handle protocols',
    ])
    const hosts = groups.first().locator('bdi')
    await expect(hosts).toHaveText(['postcard.test', 'mail.test'])
    const button = (host: string) =>
      web.getByRole('button', { name: 'More actions for ' + host + '.test', exact: true })
    const actions = web.getByRole('menu')
    const assign = actions.getByRole('menuitem', { name: 'Set as default' })
    const remove = actions.getByRole('menuitem', { name: 'Remove' })
    await button('mail').click()
    await expect(assign).toBeFocused()
    await expect(actions).toHaveCSS('width', '128px')
    await expect(actions).toHaveCSS('height', '88px')
    // At 13 px the Mac font can put "default" on a second line while
    // the menu itself still measures exactly 128 × 88.
    expect(
      await assign.evaluate((button) => {
        const range = document.createRange()
        range.selectNodeContents(button)
        return (
          range.getClientRects().length === 1 &&
          range.getBoundingClientRect().right <= button.getBoundingClientRect().right - 10
        )
      }),
    ).toBe(true)
    await web.screenshot({ path: info.outputPath('site-protocol.png'), animations: 'disabled' })
    const layout = await web.evaluate((el) => {
      const top = el.getBoundingClientRect().top,
        left = el.querySelector('.ws-subpage')!.getBoundingClientRect().left
      const geometry = (selector: string) =>
        [...el.querySelectorAll(selector)].map((n) => {
          const r = n.getBoundingClientRect()
          return [r.left - left, r.top - top, r.width, r.height].map(Math.round)
        })
      return { buttons: geometry('.ws-handler-group button'), menu: geometry('.ws-rule-menu') }
    })
    expect(layout.buttons).toEqual([379, 432, 534, 640].map((y) => [628, y, 32, 32]))
    expect(layout.menu).toEqual([[532, 432, 128, 88]])
    await page.keyboard.press('ArrowDown')
    await expect(remove).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(button('mail')).toBeFocused()
    await button('mail').click()
    await assign.click()
    await expect(hosts).toHaveText(['mail.test', 'postcard.test'])
    await button('mail').click()
    await expect(assign).toBeDisabled()
    await expect(remove).toBeFocused()
    await page.keyboard.press('Escape')
    await web.getByRole('radio', { name: "Don't allow sites to handle protocols" }).check()
    await button('postcard').click()
    await expect(assign).toBeDisabled()
    await expect(remove).toBeEnabled()
    await page.keyboard.press('Escape')
    await resize(360)
    await button('postcard').click()
    await expect(actions).toBeInViewport({ ratio: 1 })
    await remove.click()
    await expect(hosts).toHaveText(['mail.test'])
    await expect(web.getByRole('button', { name: 'Remove spam.test for mailto' })).toBeVisible()
    await web.screenshot({ path: info.outputPath('site-protocol-narrow.png'), animations: 'disabled' })
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})
