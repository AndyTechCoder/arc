import { test, expect, type Desktop } from './browser'
import { openSiteCard, secureSite, serveSites } from './siteOrigin'
import { siteSettingsEntry } from '../../src/shared/browserSettings'

const origin = new URL(secureSite).origin
const entry = siteSettingsEntry(origin)

async function openSiteDetails(d: Desktop) {
  await openSiteCard(d)
  const card = d.page.locator('.site-card:not(.site-departure)')
  await card.locator('.site-preferences h3').hover()
  const more = card.getByRole('button', { name: 'All Site Settings' })
  await expect(more).toHaveCSS('opacity', '1')
  await more.click()
  await expect(d.page.locator('.peek .ws-site-details')).toBeVisible()
}

test('site details uses the Chromium select column and storage controls on a 1266 point page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open(entry.url)
  const web = p.locator('.web-settings:visible')
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await p.context().newCDPSession(p)
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: 1266 + gap[0],
    height: 840 + gap[1],
    deviceScaleFactor: await p.evaluate(() => window.devicePixelRatio),
    mobile: false,
  })
  try {
    await expect(web.getByRole('status')).toHaveText('No measured usage')
    await web.evaluate(async (el) => {
      await el.ownerDocument.fonts.ready
    })
    await web.screenshot({ path: info.outputPath('site-controls.png'), animations: 'disabled' })
    const layout = await web.evaluate((el) => {
      const local = el.getBoundingClientRect()
      const card = el.querySelector('.ws-subpage')!.getBoundingClientRect()
      const pos = (node: Element) => {
        const r = node.getBoundingClientRect()
        return [r.left - card.left, r.top - local.top, r.width, r.height].map(Math.round)
      }
      const choices = [...el.querySelectorAll('.ws-site-details select')]
      return {
        usage: pos(el.querySelector('.site-usage')!),
        reset: pos(el.querySelector('.site-grants button')!),
        first: choices.slice(0, 12).map((c) => [c.getAttribute('aria-label'), ...pos(c)]),
        icon: pos(choices[0].parentElement!.querySelector('svg')!),
        label: pos(choices[0].parentElement!.querySelector('.ws-name')!),
      }
    })
    expect(layout.usage).toEqual([20, 148, 640, 48])
    expect(layout.reset.slice(1, 2)).toEqual([220])
    expect(layout.reset[3]).toBe(36)
    expect(layout.icon).toEqual([60, 270, 20, 20])
    expect(layout.label[0]).toBe(96)
    expect(layout.first).toEqual(
      [
        'Location',
        'Camera',
        'Microphone',
        'Motion sensors',
        'Notifications',
        'JavaScript',
        'Images',
        'Pop-ups and redirects',
        'Ads and trackers',
        'Background sync',
        'Sound',
        'Automatic downloads',
      ].map((text, index) => [
        text,
        460,
        262 + 48 * index + (index > 8 ? 16 : index === 8 ? 8 : 0),
        200,
        36,
      ]),
    )
    await expect(web.getByLabel('Sound', { exact: true }).locator('option')).toHaveText([
      'Automatic (default)',
      'Allow',
      'Mute',
    ])
    await expect(web.getByLabel('USB devices', { exact: true }).locator('option')).toHaveText([
      'Ask (default)',
      'Block',
      'Ask',
    ])
    const reset = web.getByRole('button', { name: 'Reset permissions' })
    await reset.click()
    const dialog = web.getByRole('dialog')
    await expect(dialog).toContainText('hotel.example')
    expect(await dialog.boundingBox()).toMatchObject({ width: 512, height: 141 })
    await web.screenshot({ path: info.outputPath('site-controls-reset.png'), animations: 'disabled' })
    await p.keyboard.press('Escape')
    await expect(reset).toBeFocused()
    const remove = web.getByRole('button', { name: 'Delete data' })
    await p.keyboard.press('Shift+Tab')
    await expect(remove).toBeFocused()
    await expect(remove).toHaveCSS('opacity', '1')
    await p.keyboard.press('Enter')
    await expect(dialog).toContainText('hotel.example')
    await expect(dialog.getByRole('listitem')).toHaveCount(3)
    expect(await dialog.boundingBox()).toMatchObject({ width: 512, height: 227 })
    await web.screenshot({ path: info.outputPath('site-controls-delete.png'), animations: 'disabled' })
    await dialog.getByText('Cancel').click()
    await expect(remove).toBeFocused()
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})

test('site controls mirror the ad blocker and picture choices without resetting either with permissions', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await serveSites(d)
  await d.open(secureSite)
  await d.ready('Hotel de Russie')
  const card = p.locator('.site-card')
  const details = p.locator('.peek .ws-site-details')
  const preferences = async () => (await d.snapshot()).profiles[0].sites[origin]
  await openSiteDetails(d)
  const filter = details.getByLabel('Ads and trackers')
  const picture = details.getByLabel('Automatic picture-in-picture')
  await expect(filter).toHaveValue('default')
  await expect(picture).toHaveValue('default')
  await picture.selectOption('paused')
  await expect
    .poll(async () => (await preferences())?.picturePausedUntil ?? 0)
    .toBeGreaterThan(Date.now())
  await filter.selectOption('allow')
  await expect.poll(async () => (await preferences())?.blockAds).toBe(false)
  await details.getByLabel('Camera', { exact: true }).selectOption('deny')
  await details.getByRole('button', { name: 'Reset permissions' }).click()
  await p
    .getByRole('dialog', { name: 'Reset permissions' })
    .getByRole('button', { name: 'Reset', exact: true })
    .click()
  await expect(details.getByLabel('Camera', { exact: true })).toHaveValue('default')
  await expect(filter).toHaveValue('allow')
  await expect(picture).toHaveValue('paused')
  await details.getByRole('button', { name: 'Reload', exact: true }).click()
  await expect(details).toHaveCount(0)
  await d.ready('Hotel de Russie')
  await openSiteCard(d)
  const blocker = card.getByRole('switch', { name: 'Block Ads & Trackers' })
  const pip = card.getByRole('switch', { name: 'Automatic Picture-In-Picture' })
  await expect(blocker).not.toBeChecked()
  await expect(card).toContainText('Off for Today')
  await pip.click()
  await expect(pip).toBeChecked()
  await expect.poll(async () => (await preferences())?.picturePausedUntil).toBeUndefined()
  await blocker.click()
  await expect.poll(async () => (await preferences())?.blockAds).toBeUndefined()
  await p.keyboard.press('Escape')
  await d.ready('Hotel de Russie')
  await openSiteDetails(d)
  await expect(filter).toHaveValue('default')
  await expect(picture).toHaveValue('allowed')
  await picture.selectOption('default')
  await expect.poll(async () => (await preferences())?.pictureInPicture).toBeUndefined()
})

test('an empty usage count keeps local storage deletion available and cancel retains the draft', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await serveSites(d)
  await d.open(secureSite)
  await d.ready('Hotel de Russie')
  const marker = 'draft-visible-in-page-only'
  await d.guest("localStorage.setItem('test'," + JSON.stringify(marker) + ')')
  await openSiteDetails(d)
  const web = p.locator('.peek .web-settings')
  const usage = web.locator('.site-usage')
  await expect(usage.getByRole('status')).toHaveText('No measured usage')
  await expect(web).not.toContainText(marker)
  await usage.hover()
  const remove = usage.getByRole('button', { name: 'Delete data' })
  await expect(remove).toHaveCSS('opacity', '1')
  await remove.click()
  const dialog = web.getByRole('dialog', { name: 'Delete site data' })
  await expect(dialog).toContainText('local drafts')
  await dialog.getByText('Cancel').click()
  await expect(remove).toBeFocused()
  await p.getByRole('button', { name: 'Close Peek' }).click()
  await expect(web).toHaveCount(0)
  expect(await d.guest("localStorage.getItem('test')")).toBe(marker)
  await openSiteDetails(d)
  await usage.hover()
  await remove.click()
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await p.getByRole('button', { name: 'Close Peek' }).click()
  await expect(web).toHaveCount(0)
  await expect.poll(() => d.guest("localStorage.getItem('test')")).toBe(null)
})
