import { resizeSidebar } from './resizeSidebar'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect } from './browser'
import { createWorkspace, openTab } from '../../src/shared/workspace'

test('the sidebar fades only clipped addresses and reserves a separate HTTP warning beside the host', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.settings.devLocalhost = false
  data.onboarded = true
  const space = data.spaces[0]
  openTab(data, d.url, { spaceId: space.id, zone: 'today' })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await resizeSidebar(p, 186)
  const field = p.locator('.sidebar .address')
  const buttons = field.locator('.url-actions')
  const warning = field.locator('.address-warning')
  const label = field.locator('.address-body > span')
  const scroll = () => label.evaluate((el) => el.scrollLeft)
  const leave = async () => {
    await p.mouse.move(640, 350)
    await expect(buttons).toHaveCSS('position', 'absolute')
    await expect(buttons).toHaveCSS('opacity', '0')
  }
  const hover = async () => {
    await p.mouse.move(110, 44)
    await expect(buttons).toHaveCSS('opacity', '1')
  }
  await expect(warning).toHaveCount(0)
  await d.app.evaluate(({ session }, id) => {
    const net = session.fromPartition('persist:arc-' + id)
    for (const scheme of ['http', 'https']) {
      net.protocol.handle(
        scheme,
        (req) =>
          new Response('<!doctype html><title>' + new URL(req.url).hostname + '</title><h1>Mail</h1>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      )
    }
  }, space.profileId)
  const full = 'ee.' + 'e'.repeat(48) + '.test'
  await d.open('http://' + full + '/')
  await d.ready(full)
  await leave()
  await expect(warning).toBeVisible()
  await expect(label).toHaveText(full)
  const origin = (await field.boundingBox())!.x
  const lock = (await warning.boundingBox())!
  expect((await label.boundingBox())!.x - origin).toBe(34)
  expect(lock.x - origin + lock.width / 2).toBe(17)
  const mark = (await warning.locator(':scope > *').boundingBox())!
  expect(mark.x - origin + mark.width / 2).toBeCloseTo(17.5, 0)
  expect(mark.width).toBeGreaterThan(9)
  expect(mark.width).toBeLessThan(12)
  await expect(label).toHaveAttribute('data-fade', 'start')
  const offset = await scroll()
  expect(offset).toBeGreaterThan(120)
  await d.snap(info.outputPath('http-address.png'))
  await hover()
  await expect.poll(scroll).toBeGreaterThan(offset + 50)
  await warning.click()
  await expect(p.locator('.command,.site-card')).toHaveCount(0)
  await label.click()
  await expect(p.locator('.command-input input')).toHaveValue('http://' + full + '/')
  await p.keyboard.press('Escape')
  await expect(p.locator('.command')).toHaveCount(0)
  await d.open('https://theodinproject.test/')
  await d.ready('theodinproject.test')
  await leave()
  await expect(warning).toHaveCount(0)
  await expect(label).toHaveCSS('mask-image', 'none')
  expect(await scroll()).toBe(0)
  await hover()
  await expect(label).toHaveAttribute('data-fade', 'end')
  await expect(label).toHaveCSS('mask-image', /linear-gradient/)
  expect(await scroll()).toBe(0)
  await d.snap(info.outputPath('domain-hover.png'))
  await resizeSidebar(p, 268)
  await hover()
  await expect(label).toHaveCSS('mask-image', 'none')
  await resizeSidebar(p, 186)
  await hover()
  await expect(label).toHaveAttribute('data-fade', 'end')
  await leave()
  await expect(label).toHaveCSS('mask-image', 'none')
  await d.open('https://ab.test/')
  await d.ready('ab.test')
  await hover()
  await expect(label).toHaveText('ab.test')
  await expect(label).toHaveCSS('mask-image', 'none')
})
