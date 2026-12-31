import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect, type Desktop } from './browser'
import { searchAction } from './searchActions'

async function openPicker(d: Desktop) {
  await d.skip()
  await d.open('arc://settings/search')
  const web = d.page.locator('.web-settings:visible')
  const trigger = web.getByRole('button', { name: 'Change', exact: true })
  const picker = web.getByRole('dialog', { name: 'Search engine', exact: true })
  const apply = picker.getByRole('button', { name: 'Set as default' })
  const radio = (name: string) => picker.getByRole('radio', { name, exact: true })
  const row = web.locator('.ws-current-engine')
  await expect(row).toContainText('Google')
  return { web, trigger, picker, radio, row, apply }
}

test('the search engine picker keeps keyboard focus, previews locally and applies only on confirmation', async ({
  desktop: d,
}, info) => {
  const { web, trigger, picker, radio, row, apply } = await openPicker(d)
  const p = d.page
  const gap = await web.evaluate((el) => [innerWidth - el.clientWidth, innerHeight - el.clientHeight])
  const session = await p.context().newCDPSession(p)
  const size = (width: number, height: number) =>
    session.send('Emulation.setDeviceMetricsOverride', {
      width: width + gap[0],
      height: height + gap[1],
      deviceScaleFactor: 1,
      mobile: false,
    })
  const google = radio('Google'),
    duck = radio('DuckDuckGo')
  const engine = async () => (await d.snapshot()).profiles[0].engine
  try {
    await size(1266, 840)
    await expect(web).toHaveAttribute('data-compact', 'false')
    await web.evaluate(async (el) => {
      await el.ownerDocument.fonts.ready
    })
    await web.screenshot({ path: info.outputPath('search-choice.png'), animations: 'disabled' })
    await trigger.click()
    const heading = picker.getByRole('heading', { name: 'Search engine' })
    await expect(heading).toBeFocused()
    await expect(google).toBeChecked()
    const box = (await picker.boundingBox())!
    const surface = (await web.boundingBox())!
    const input = (await google.boundingBox())!
    const group = (await picker.getByRole('radiogroup').boundingBox())!
    expect([box.width, box.height]).toEqual([512, 538])
    expect([box.x - surface.x, box.y - surface.y]).toEqual([377, 151])
    expect([group.x - box.x, group.y - box.y, group.height]).toEqual([16, 94, 384])
    expect((await picker.locator('.ws-picker-scroll').boundingBox())!.height).toBe(360)
    expect([input.width, input.height, input.x - box.x, input.y - box.y]).toEqual([20, 20, 460, 108])
    expect((await duck.boundingBox())!.y - input.y).toBe(48)
    await web.screenshot({ path: info.outputPath('search-choice-open.png'), animations: 'disabled' })
    await heading.press('Tab')
    await expect(google).toBeFocused()
    await google.press('ArrowDown')
    await expect(duck).toBeFocused()
    await expect(duck).toBeChecked()
    expect(await engine()).toBe('Google')
    await duck.press('Shift+Tab')
    await expect(apply).toBeFocused()
    await apply.press('Tab')
    await expect(duck).toBeFocused()
    await duck.press('End')
    await expect(radio('Yahoo!')).toBeChecked()
    await radio('Yahoo!').press('Home')
    await expect(google).toBeChecked()
    await google.press('ArrowDown')
    await duck.press('Escape')
    await expect(picker).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await trigger.press('Enter')
    await expect(google).toBeChecked()
    await size(360, 382)
    await expect(web).toHaveAttribute('data-compact', 'true')
    await expect.poll(() => picker.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await radio('Yahoo!').check()
    await expect(apply).toBeInViewport({ ratio: 1 })
    await expect(radio('Yahoo!')).toBeInViewport({ ratio: 1 })
    await web.screenshot({ path: info.outputPath('search-choice-narrow.png'), animations: 'disabled' })
    await apply.click()
    await expect.poll(engine).toBe('Yahoo')
    await expect(row).toContainText('Yahoo!')
    await expect(trigger).toBeFocused()
    await trigger.click()
    await expect(radio('Yahoo!')).toBeChecked()
    await expect(radio('Yahoo!')).toBeInViewport({ ratio: 1 })
    await picker.getByRole('button', { name: 'Cancel' }).click()
    await expect(trigger).toBeFocused()
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
  await d.restart()
  await expect(d.page.locator('.ws-current-engine')).toContainText('Yahoo!')
})

test('the picker shows custom destinations and preserves the exact template after cancel', async ({
  desktop: d,
}) => {
  const { web, trigger, picker, row } = await openPicker(d)
  await web.getByRole('button', { name: 'Manage search engines and site search' }).click()
  const profile = (await d.snapshot()).profiles[0]
  const site = profile.searches.find((s) => s.keyword === 'youtube.com')!
  await searchAction(
    web.getByRole('button', { name: 'More actions for YouTube (youtube.com)' }),
    'Make default',
  )
  await expect.poll(async () => (await d.snapshot()).profiles[0].defaultSearchId).toBe(site.id)
  await d.open('arc://settings/search')
  await expect(row).toContainText('https://www.youtube.com')
  await trigger.click()
  const custom = picker.getByRole('radio', { name: 'YouTube (https://www.youtube.com)' })
  await expect(custom).toBeChecked()
  await expect(custom).toBeInViewport({ ratio: 1 })
  await picker.getByRole('radio', { name: 'Google' }).check()
  await picker.getByRole('button', { name: 'Cancel' }).click()
  await expect(trigger).toBeFocused()
  const after = (await d.snapshot()).profiles[0]
  expect(after.defaultSearchId).toBe(site.id)
  expect(after.searches.find((s) => s.id === site.id)).toEqual(site)
})

test('three search providers fit the compact dialog in dark appearance, including a renamed provider', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  const first = data.profiles[0]
  first.name = 'Research'
  first.engineAliases = {
    Google: { name: 'Mountain', keyword: 'mtn' },
    DuckDuckGo: null,
    Brave: null,
    Ecosia: null,
    Kagi: null,
    Perplexity: null,
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open('arc://settings/search')
  const web = d.page.locator('.web-settings:visible')
  await expect(web).toHaveAttribute('data-dark', 'true')
  await web.getByRole('button', { name: 'Change', exact: true }).click()
  const picker = web.getByRole('dialog', { name: 'Search engine', exact: true })
  await expect(picker.getByRole('radio')).toHaveCount(3)
  await expect(picker.getByRole('radio', { name: 'Mountain' })).toBeChecked()
  await expect(picker).toContainText('Research')
  const group = picker.getByRole('radiogroup')
  expect((await group.boundingBox())!.height).toBe(144)
  expect((await picker.boundingBox())!.height).toBe(322)
  await web.screenshot({ path: info.outputPath('search-choice-dark.png'), animations: 'disabled' })
  await picker.getByRole('radio', { name: 'Bing' }).check()
  await picker.getByRole('button', { name: 'Set as default' }).click()
  await expect.poll(async () => (await d.snapshot()).profiles[0].engine).toBe('Bing')
  expect((await d.snapshot()).profiles[0].engineAliases).toEqual(first.engineAliases)
})
