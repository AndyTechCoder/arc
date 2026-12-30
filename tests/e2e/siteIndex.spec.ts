import { test, expect } from './browser'
import { siteSettingsEntry } from '../../src/shared/browserSettings'

const url = 'arc://settings/content'

test('Site settings groups controls and returns to the selected row in each open section', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(url)
  const web = d.page.locator('.web-settings:visible')
  const button = (name: string) => web.getByRole('button', { name, exact: true })
  const extra = button('Additional permissions')
  const content = button('Additional content settings')
  const list = web.locator('.ws-site-index')
  const position = () => web.locator('main').evaluate((el) => el.scrollTop)
  const folded = list.locator('.ws-site-fold')
  await expect(extra).toHaveAttribute('aria-expanded', 'false')
  await expect(content).toHaveAttribute('aria-expanded', 'false')
  await expect(folded.first()).toHaveAttribute('inert', '')
  await expect(list.locator('h3')).toHaveText(['Recent activity', 'Permissions', 'Content'])
  await expect(list).toContainText('No recently changed permissions')
  await expect(button('JavaScript')).toContainText('Sites can use JavaScript')
  await button('Embedded content').click()
  await expect(web).toHaveAttribute('data-route', 'content/storageAccess')
  await expect(web).toContainText('Arc Rebuilt can’t grant access to an individual embedded site')
  await button('Third-party cookies').click()
  await button('Back to Embedded content').click()
  await button('Back to Site settings').click()
  await expect(button('Embedded content')).toBeFocused()
  await extra.press('Enter')
  await expect(extra).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(() => folded.first().evaluate((el) => el.clientHeight)).toBeGreaterThan(900)
  await extra.press('Tab')
  await expect(button('Background sync')).toBeFocused()
  await content.click()
  await expect(content).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(() => folded.last().evaluate((el) => el.clientHeight)).toBeGreaterThan(280)
  const here = button('Keyboard override')
  await here.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const from = await position()
  expect(from).toBeGreaterThan(0)
  await here.click()
  await expect(web).toHaveAttribute('data-route', 'content/keyboardLock')
  await button('Back to Site settings').click()
  await expect(here).toBeFocused()
  await expect(extra).toHaveAttribute('aria-expanded', 'true')
  await expect(content).toHaveAttribute('aria-expanded', 'true')
  await expect.poll(position).toBe(from)
  await d.snap(info.outputPath('site-settings-expanded.png'))
  await extra.click()
  await expect.poll(() => folded.first().evaluate((el) => el.clientHeight)).toBe(0)
  await extra.press('Tab')
  await expect(button('Third-party cookies')).toBeFocused()
  await button('Third-party cookies').press('Enter')
  await expect(web).toHaveAttribute('data-route', 'cookies')
  await button('Back to Site settings').click()
  await expect(button('Third-party cookies')).toBeFocused()
  await expect(content).toHaveAttribute('aria-expanded', 'true')
})

test('Recent activity lists current site decisions, opens the exact origin and forgets a reset after restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const origin = new URL(d.url).origin
  const another = 'https://example.test'
  const web = d.page.locator('.web-settings:visible')
  const site = (name: string) => web.locator('.ws-site-entry').getByText(name, { exact: true })
  const entries = web.locator('.ws-site-entry')
  const details = web.locator('.ws-site-details')
  const select = (name: string, grant: string) =>
    details.getByLabel(name, { exact: true }).selectOption(grant)
  await d.open(siteSettingsEntry(another).url)
  await select('Camera', 'allow')
  await select('Notifications', 'deny')
  await d.open(siteSettingsEntry(origin).url)
  await select('Microphone', 'deny')
  await d.open(url)
  await expect(entries).toHaveCount(2)
  await expect(entries.first()).toHaveAccessibleName(new URL(origin).host)
  await expect(entries.first()).toContainText('Blocked microphone')
  await expect(entries.last()).toContainText('Allowed camera. Blocked notifications.')
  await d.snap(info.outputPath('site-settings-recent.png'))
  await site(new URL(origin).hostname).click()
  await expect(web.locator('.ws-toprow h2')).toHaveAttribute('title', origin)
  await expect(details.getByLabel('Microphone')).toHaveValue('deny')
  await select('Microphone', 'default')
  await web.getByRole('button', { name: 'Back to Site settings' }).click()
  await expect(entries).toHaveCount(1)
  await expect(entries.first()).toHaveAccessibleName('example.test')
  const prefs = (await d.snapshot()).profiles[0].sites
  expect(prefs[origin]?.permissionChanges).toBeUndefined()
  expect(prefs[another]?.permissionChanges).toEqual({
    'media:video': expect.any(Number),
    notifications: expect.any(Number),
  })
  await d.restart()
  await d.open(url)
  await expect(d.page.locator('.web-settings:visible .ws-site-entry')).toHaveCount(1)
  await expect(d.page.locator('.web-settings:visible .ws-site-entry')).toHaveAccessibleName(
    'example.test',
  )
})

test('Site settings matches the Chromium title, empty state and list columns at 1266 points', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open(url)
  const web = p.locator('.web-settings:visible')
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await p.context().newCDPSession(p)
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: 1266 + gap[0],
    height: 840 + gap[1],
    deviceScaleFactor: await p.evaluate(() => devicePixelRatio),
    mobile: false,
  })
  try {
    await expect.poll(() => web.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([1266, 840])
    await web.evaluate(async (el) => {
      await el.ownerDocument.fonts.ready
    })
    await web.screenshot({ path: info.outputPath('site-settings-index.png'), animations: 'disabled' })
    const values = await web.evaluate((el) => {
      const ref = el.getBoundingClientRect()
      const card = el.querySelector('.ws-subpage')!.getBoundingClientRect()
      const bounds = (selector: string) =>
        Array.from(el.querySelectorAll(selector)).map((node) => {
          const r = node.getBoundingClientRect()
          return [r.x - card.x, r.y - ref.y, r.width, r.height].map((v) => Math.round(v))
        })
      return {
        title: bounds('.ws-toprow h2'),
        headings: bounds('.ws-site-index h3'),
        empty: bounds('.ws-site-empty'),
        more: bounds('.ws-site-more'),
        list: bounds('.ws-site-index > .ws-row'),
        camera: bounds('[aria-label="Camera"] .ws-name'),
        logo: bounds('[aria-label="Camera"] .ws-icon'),
      }
    })
    expect(values).toEqual({
      title: [[52, 74, 568, 20]],
      headings: [
        [0, 128, 680, 48],
        [0, 272, 680, 48],
        [0, 693, 680, 48],
      ],
      empty: [[0, 176, 680, 48]],
      more: [
        [0, 644, 680, 49],
        [0, 1000, 680, 49],
      ],
      list: [
        [0, 176, 680, 48],
        [0, 224, 680, 48],
        [0, 320, 680, 64],
        [0, 384, 680, 65],
        [0, 449, 680, 65],
        [0, 514, 680, 65],
        [0, 579, 680, 65],
        [0, 644, 680, 49],
        [0, 741, 680, 64],
        [0, 805, 680, 65],
        [0, 870, 680, 65],
        [0, 935, 680, 65],
        [0, 1000, 680, 49],
        [0, 1049, 680, 65],
      ],
      camera: [[60, 397, 556, 40]],
      logo: [[20, 407, 20, 20]],
    })
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})
