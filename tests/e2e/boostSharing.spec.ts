import { test, expect } from './browser'
import { readBoost } from '../../src/shared/boostShare'

test('Share Boost signs and crops a voluntary screenshot, then installs one independent, persistent copy', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await p.evaluate(() => window.arc.request('command', { id: 'boost' }))
  await expect(p.locator('.boost-editor')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(p.locator('.boost-editor')).toHaveCount(0)
  await p.locator('.side-row.new-tab').first().click()
  await d.enter('Share Boost')
  const share = p.getByRole('dialog', { name: 'Share Boost' })
  await expect(share).toBeVisible()
  await expect(share.locator('canvas')).toHaveCount(0)
  await share.getByLabel('Boost name').fill('Evening Edition')
  await share.getByLabel('Creator name').fill('Alex')
  const pen = share.getByLabel('Draw a signature')
  const r = (await pen.boundingBox())!
  await p.mouse.move(r.x + 30, r.y + 27)
  await p.mouse.down()
  await p.mouse.move(r.x + 60, r.y + 8, { steps: 10 })
  await p.mouse.move(r.x + 110, r.y + 36, { steps: 12 })
  await p.mouse.move(r.x + 190, r.y + 13, { steps: 14 })
  await p.mouse.up()
  await expect(pen.locator('path')).toHaveCount(1)
  await share.getByRole('switch', { name: 'Include Screenshot' }).click()
  const preview = share.locator('canvas')
  await expect(preview).toBeVisible()
  await share.getByLabel('Zoom in', { exact: true }).click()
  await preview.press('ArrowDown')
  const image = await preview.evaluate((e) => (e as HTMLCanvasElement).toDataURL())
  await d.snap(info.outputPath('share-boost.png'))
  await share.getByRole('button', { name: 'Copy Link' }).click()
  await p.getByRole('button', { name: 'Done', exact: true }).click()
  const link = await p.evaluate(() => window.arc.request('clipboard', {}))
  const card = readBoost(link)!
  expect(card.design.name).toBe('Evening Edition')
  expect(card.signature).toHaveLength(1)
  expect(card.preview).toHaveLength(192 * 108 * 2)
  await d.open(link)
  const inbox = p.locator('.boost-inbox')
  await expect(inbox).toContainText('Evening Edition')
  await expect(inbox).toContainText('Alex')
  await expect(inbox).toContainText(new URL(d.url).hostname)
  expect(await inbox.locator('canvas').evaluate((e) => (e as HTMLCanvasElement).toDataURL())).toBe(image)
  await d.snap(info.outputPath('shared-boost.png'))
  expect((await d.snapshot()).boosts).toHaveLength(1)
  await inbox.getByRole('button', { name: 'Add Boost' }).click()
  await expect(inbox).toContainText('Boost installed!')
  const designs = async () => (await d.snapshot()).boosts.map((b) => [b.name, b.enabled])
  const installed = [
    ['My Boost', false],
    ['Evening Edition', true],
  ]
  await expect.poll(designs).toEqual(installed)
  await d.restart()
  await expect.poll(designs).toEqual(installed)
  await d.open(link)
  await expect(d.page.locator('.page-frame.visible .boost-inbox')).toContainText('Boost installed!')
  expect((await d.snapshot()).boosts).toHaveLength(2)
})
