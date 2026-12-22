import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, primary, type Desktop } from './browser'
import { windowPixel } from './windowCapture'
import { optInMax } from './max'

const original = 'rome_travel_guide.txt'
const renamed = 'Rome Travel Guide.txt'
async function start(d: Desktop) {
  await d.skip()
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await optInMax(d, 'Tidy Downloads')
  await d.open()
  await d.ready('Hotel de Russie')
}
async function save(d: Desktop) {
  await d.guest('const a=document.querySelector("#file"); a.href="/download-tidy"; a.click()')
  const bin = d.page.locator('.download-bin:visible')
  // On Macs a download can stay at 100% while Chromium finalizes the
  // file. Observe the first bin frame even after a long transfer.
  await d.page.waitForFunction(
    (name) =>
      Array.from(document.querySelectorAll<HTMLElement>('.download-bin')).some(
        (el) => el.dataset.file === name && el.checkVisibility(),
      ),
    original,
    { timeout: 25_000 },
  )
  return bin
}

test('Tidy Downloads preserves a collision, lands over the bin and restores the name and Library entry', async ({
  desktop: d,
}, info) => {
  await start(d)
  const p = d.page
  const handle = p.getByRole('separator', { name: 'Resize Sidebar' })
  const grip = (await handle.boundingBox())!
  const x = grip.x + grip.width / 2
  const width = Number(await handle.getAttribute('aria-valuenow'))
  await p.mouse.move(x, 180)
  await p.mouse.down()
  await p.mouse.move(x + 347 - width, 180, { steps: 8 })
  await p.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuenow', '347')
  await writeFile(join(d.profile, renamed), 'other')
  const bin = await save(d)
  const name = 'Rome Travel Guide (1).txt'
  const card = p.getByRole('group', { name: 'Download renamed' })
  await expect(card).toBeVisible()
  const duration = await card.evaluate(async (el) => {
    const a = el.getAnimations()[0]
    await a.finished
    return a.effect?.getTiming().duration
  })
  expect(duration).toBe(550)
  await expect(card.locator('.old-name')).toHaveText(original)
  await expect(card.locator('strong')).toHaveText(name)
  await expect(bin).toHaveAttribute('data-file', name)
  const bounds = (await card.boundingBox())!
  expect(bounds).toMatchObject({ x: 8, width: 331, height: 74 })
  const point = (await bin.boundingBox())!
  expect(point.y - bounds.y - bounds.height).toBeCloseTo(1, 1)
  const tail = (await card.locator('.rename-tail').boundingBox())!
  expect(tail.x + tail.width / 2).toBeCloseTo(point.x + point.width / 2, 1)
  await card.locator('.rename-sparks').evaluate((el) => {
    for (const a of el.getAnimations({ subtree: true })) {
      a.pause()
      a.currentTime = 775
    }
  })
  await d.snap(info.outputPath('tidy-download.png'))
  const read = (file: string) => readFile(join(d.profile, file), 'utf8')
  expect(await read(renamed)).toBe('other')
  expect(await read(name)).toBe('Travel guide')
  await expect(read(original)).rejects.toMatchObject({ code: 'ENOENT' })
  await card.getByRole('button', { name: 'Revert to original name' }).click()
  await expect(p.getByText('Download name reverted!')).toBeVisible()
  await expect(bin).toHaveAttribute('data-file', original)
  const [row] = await p.evaluate(
    async () => (await window.arc.request('bootstrap', undefined)).downloads,
  )
  expect(row.name).toBe(original)
  expect(await read(original)).toBe('Travel guide')
  await expect(read(name)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await read(renamed)).toBe('other')
})

test('a hidden sidebar gets the same reversible card and a reclaimed name is never overwritten', async ({
  desktop: d,
}) => {
  await start(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.guestKey('S', [primary])
  await expect(p.locator('.app.sidebar-hidden')).toBeVisible()
  const bin = await save(d)
  const card = p.getByRole('group', { name: 'Download renamed' })
  await expect(card).toBeVisible()
  await expect(bin).toHaveAttribute('data-file', renamed)
  const b = (await bin.boundingBox())!
  const c = (await card.boundingBox())!
  expect(b.y - c.y - c.height).toBeCloseTo(1, 1)
  await writeFile(join(d.profile, original), 'a new download')
  await card.getByRole('button', { name: 'Revert to original name' }).click()
  await expect(p.getByText(/Couldn’t restore the original name/)).toBeVisible()
  expect(await readFile(join(d.profile, original), 'utf8')).toBe('a new download')
  expect(await readFile(join(d.profile, renamed), 'utf8')).toBe('Travel guide')
  await expect(bin).toHaveAttribute('data-file', renamed)
})

test('Little Arc anchors Tidy Downloads to its floating file and reverts the change in the shared Library', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await optInMax(d, 'Tidy Downloads')
  const main = d.page
  const opened = d.app.waitForEvent('window')
  await main.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url)
  const p = (d.page = await opened)
  await d.ready('Hotel de Russie')
  const bin = await save(d)
  const card = p.getByRole('group', { name: 'Download renamed' })
  await expect(card).toBeVisible()
  await expect(bin).toHaveAttribute('data-file', renamed)
  await expect(main.getByRole('group', { name: 'Download renamed' })).toHaveCount(0)
  await expect(card.locator('.old-name')).toHaveText(original)
  await expect(card.locator('strong')).toHaveText(renamed)
  // A DOM box can be actionable to Playwright while a native web view is
  // covering it. Inspect the painted margin, away from the words and tail.
  await card.locator('.rename-sparks').evaluate((el) => {
    for (const a of el.getAnimations({ subtree: true })) {
      a.pause()
      a.currentTime = 775
    }
  })
  await d.snap(info.outputPath('little-tidy.png'))
  const bounds = (await card.boundingBox())!
  const point = (await bin.boundingBox())!
  const tail = (await card.locator('.rename-tail').boundingBox())!
  expect(point.y - bounds.y - bounds.height).toBeCloseTo(1, 1)
  expect(tail.x + tail.width / 2).toBeCloseTo(point.x + point.width / 2, 1)
  const expected = await card
    .locator('.rename-message')
    .evaluate((el) => getComputedStyle(el).backgroundColor.match(/\d+/g)!.map(Number))
  await expect
    .poll(async () => {
      const pixel = await windowPixel(d, Math.round(bounds.x + 7), Math.round(bounds.y + 31))
      return Math.max(...pixel.map((n, i) => Math.abs(n - expected[i])))
    })
    .toBeLessThan(9)
  const record = () =>
    main.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads[0]?.name)
  expect(await record()).toBe(renamed)
  await card.getByRole('button', { name: 'Revert to original name' }).click()
  await expect(bin).toHaveAttribute('data-file', original)
  await expect(p.getByText('Download name reverted!')).toBeVisible()
  expect(await record()).toBe(original)
  expect(await readFile(join(d.profile, original), 'utf8')).toBe('Travel guide')
  await expect(readFile(join(d.profile, renamed))).rejects.toMatchObject({ code: 'ENOENT' })
  d.page = main
})
