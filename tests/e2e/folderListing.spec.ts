import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newFolder, openTab } from '../../src/shared/workspace'
import { pick } from './nativeMenu'
import { test, expect, mod, type Desktop } from './browser'

async function nested(d: Desktop) {
  const data = createWorkspace()
  const space = data.spaces[0],
    spaceId = space.id
  data.onboarded = true
  data.settings.devLocalhost = false
  const trip = newFolder('Italy'),
    inner = newFolder('Addresses')
  trip.open = inner.open = false
  trip.children.push(inner.id)
  data.items[trip.id] = trip
  data.items[inner.id] = inner
  space.pinned.push(trip.id)
  const pinned = { spaceId, zone: 'pinned' as const, folderId: inner.id }
  const page = openTab(data, d.url, pinned, 'Hotel de Russie', false)
  const other = openTab(data, d.url + 'next', pinned, 'Italian Gardens', false)
  page.sleeping = true
  other.sleeping = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const row = (id: string) => d.page.locator('.side-row[data-item="' + id + '"]')
  const monitor = async () =>
    d.page.evaluate(() => {
      const times: number[] = []
      Reflect.set(window, 'folderDurations', times)
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, timing) {
        const a = animate.call(this, frames, timing)
        if (this.classList.contains('folder-contents'))
          times.push(Number(a.effect?.getTiming().duration))
        return a
      }
    })
  const durations = () => d.page.evaluate(() => Reflect.get(window, 'folderDurations') as number[])
  return {
    trip: row(trip.id),
    inner: row(inner.id),
    hotel: row(page.id),
    gardens: row(other.id),
    home: row(space.pinned[0]),
    monitor,
    durations,
  }
}

test('Switch to Tab shows three dots on the first folded ancestor and remembers the extra row after a restart', async ({
  desktop: d,
}, info) => {
  const { trip, inner, hotel, home, gardens, monitor, durations } = await nested(d)
  const p = d.page
  await monitor()
  await p.keyboard.press(mod + '+t')
  const input = p.locator('.command input')
  await input.fill('Hotel de Russ')
  await expect(p.locator('.command .result').nth(1)).toContainText('Switch to Tab')
  await input.press('ArrowDown')
  await expect(p.locator('.result.selected')).toContainText('Switch to Tab')
  await p.keyboard.press('Enter')
  await d.ready('Hotel de Russie')
  await expect(trip).toHaveAttribute('aria-expanded', 'false')
  await expect(inner).toHaveCount(0)
  await expect(gardens).toHaveCount(0)
  await expect(hotel).toHaveClass(/current/)
  await expect(trip.locator('.folder-dots circle')).toHaveCount(3)
  await expect.poll(durations).toContain(150)
  await d.snap(info.outputPath('folder-kept.png'))
  const a = (await trip.boundingBox())!,
    b = (await hotel.boundingBox())!
  expect(b.x - a.x).toBe(16)
  expect(b.y - a.y).toBe(41)
  await trip.click()
  await expect(trip).toHaveAttribute('aria-expanded', 'false')
  await home.click()
  await expect(hotel).toBeVisible()
  await d.restart()
  const folder = d.page.getByRole('button', { name: 'Italy', exact: true })
  await expect(folder.locator('.folder-dots circle')).toHaveCount(3)
  await expect(d.page.locator('.side-row.current')).toHaveText(/Getting Started/)
  const kept = d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })
  await expect(kept).toBeVisible()
  await folder.click()
  await expect(kept).toHaveCount(0)
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await expect(folder.locator('.folder-dots')).toHaveCount(0)
  await folder.click()
  await expect(d.page.locator('.side-row.folder').filter({ hasText: 'Addresses' })).toBeVisible()
})

test('folding a branch keeps only its active page and reduced motion adds no slide', async ({
  desktop: d,
}) => {
  const { trip, inner, hotel, gardens, home, monitor, durations } = await nested(d)
  await d.page.emulateMedia({ reducedMotion: 'reduce' })
  await monitor()
  await trip.click()
  await inner.click()
  await hotel.click()
  await d.ready('Hotel de Russie')
  await gardens.click()
  await d.ready('Italian Gardens')
  await trip.click()
  await expect(trip.locator('.folder-dots')).toHaveCount(1)
  await expect(hotel).toHaveCount(0)
  await expect(inner).toHaveCount(0)
  await expect(gardens).toBeVisible()
  await home.click()
  await expect(gardens).toBeVisible()
  await trip.click()
  await expect(gardens).toHaveCount(0)
  expect(await durations()).toEqual([])
})

test('Paste as New Tab opens only the first copied link in the chosen nested folder and undoes the batch together', async ({
  desktop: d,
}) => {
  const { trip, inner, home } = await nested(d)
  const p = d.page
  const clipboard = (text: string) =>
    p.evaluate((text) => window.arc.request('clipboard', { text }), text)
  await trip.click()
  const id = (await inner.getAttribute('data-item'))!
  const children = async () => {
    const { items } = await d.snapshot()
    const folder = items[id]
    return folder.kind === 'folder'
      ? folder.children.map((key) => {
          const item = items[key]
          return item.kind === 'tab' ? item.pages[0].url : ''
        })
      : []
  }
  const before = await children()
  await clipboard(d.url + 'elsewhere\nsome other clipboard text')
  await pick(d, inner, ['Paste as New Tab'])
  await expect(p.locator('.toast')).toContainText('Copy a web address')
  expect(await children()).toEqual(before)
  await expect(inner).toHaveAttribute('aria-expanded', 'false')
  const links = [d.url + 'elsewhere', d.url + 'spare']
  await clipboard(links.join('\n'))
  await pick(d, inner, ['Paste as New Tab'])
  await d.ready('Around Rome')
  await expect(inner).toHaveAttribute('aria-expanded', 'true')
  await expect(p.locator('.side-row.tab.current')).toContainText('Around Rome')
  expect(await children()).toEqual([...before, ...links])
  expect(
    await d.app.evaluate(
      ({ webContents }, url) => webContents.getAllWebContents().some((w) => w.getURL() === url),
      links[1],
    ),
  ).toBe(false)
  await home.click()
  await p.keyboard.press(mod + '+z')
  await expect.poll(children).toEqual(before)
  await p.keyboard.press(mod + '+Shift+z')
  await expect.poll(children).toEqual([...before, ...links])
})
