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
  const monitor = async (hold = false) =>
    d.page.evaluate((hold) => {
      const times: number[] = []
      Reflect.set(window, 'folderDurations', times)
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, timing) {
        const a = animate.call(this, frames, timing)
        if (this.classList.contains('folder-contents'))
          times.push(Number(a.effect?.getTiming().duration))
        if (hold && this.matches('.folder-contents:not(.open),.leaving-pin')) {
          a.pause()
          a.currentTime = 50
        }
        return a
      }
    }, hold)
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

test('Close This Folder closes hidden pins and the retained row together, preserving the folded tree', async ({
  desktop: d,
}, info) => {
  const { trip, inner, hotel, gardens, home, monitor, durations } = await nested(d)
  const p = d.page
  const close = trip.getByRole('button', { name: 'Close This Folder', exact: true })
  await trip.hover()
  await expect(close).toHaveCount(0)
  await trip.click()
  await inner.click()
  await hotel.click()
  await d.ready('Hotel de Russie')
  await gardens.click()
  await d.ready('Italian Gardens')
  const a = (await hotel.getAttribute('data-item'))!
  const b = (await gardens.getAttribute('data-item'))!
  const before = await d.snapshot()
  await trip.hover()
  await expect(close).toHaveCount(0)
  await trip.click()
  await expect(hotel).toHaveCount(0)
  await expect(gardens).toBeVisible()
  await expect(close).toBeVisible()
  await close.hover()
  await expect(p.getByRole('tooltip')).toHaveText('Close This Folder')
  await expect(p.getByRole('dialog', { name: 'Preview Folder' })).toHaveCount(0)
  const box = (await close.boundingBox())!
  const row = (await trip.boundingBox())!
  expect(box).toMatchObject({ width: 24, height: 24, y: row.y + 6 })
  await d.snap(info.outputPath('folder-close.png'))
  await monitor(true)
  await close.click()
  await expect(trip.locator('.folder-dots')).toHaveCount(0)
  await expect(trip).toHaveAttribute('aria-expanded', 'false')
  await expect(gardens).toHaveCount(0)
  await expect(hotel).toHaveCount(0)
  await expect(home).toHaveClass(/current/)
  await expect.poll(durations).toContain(250)
  // At 50 ms the following row has travelled 36% of its 41 pt step.
  // Only an inert fill and favicon are still sliding behind the folder.
  const leaving = p.locator('.leaving-pin')
  await expect(leaving).toHaveAttribute('aria-hidden', 'true')
  await expect(leaving.locator('.row-icon')).toHaveCount(1)
  await expect(leaving).toHaveText('')
  const remaining = await trip.evaluate((el) => {
    const rows = el.nextElementSibling!
    const h = rows.getBoundingClientRect().height
    for (const a of rows.getAnimations({ subtree: true })) a.finish()
    return h
  })
  expect(remaining).toBeCloseTo(26.24, 1)
  await expect(leaving).toHaveCount(0)
  const after = await d.snapshot()
  expect(after.archive).toEqual(before.archive)
  expect(after.spaces[0].pinned).toEqual(before.spaces[0].pinned)
  for (const id of [a, b]) expect(after.items[id]).toMatchObject({ kind: 'tab', sleeping: true })
  await trip.hover()
  await expect(close).toHaveCount(0)
  await trip.click()
  await expect(inner).toHaveAttribute('aria-expanded', 'true')
  await expect(hotel).toBeVisible()
  await expect(gardens).toBeVisible()
  await gardens.click()
  await d.ready('Italian Gardens')
})

test('a hidden draft can cancel Close This Folder before any pin sleeps', async ({ desktop: d }) => {
  const { trip, inner, hotel, gardens } = await nested(d)
  await d.page.emulateMedia({ reducedMotion: 'reduce' })
  await trip.click()
  await inner.click()
  await hotel.click()
  await d.ready('Hotel de Russie')
  await d.guestClick('input')
  await d.guest(
    "document.querySelector('input').value='Keep this draft'; window.onbeforeunload=()=> 'stay';true",
  )
  const a = (await hotel.getAttribute('data-item'))!
  const b = (await gardens.getAttribute('data-item'))!
  await gardens.click()
  await d.ready('Italian Gardens')
  await trip.click()
  await expect(hotel).toHaveCount(0)
  const original = await d.app.evaluateHandle(({ dialog }) => dialog.showMessageBoxSync)
  try {
    await d.app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = function keepFolderDraft() {
        Reflect.set(dialog, 'keptFolderDraft', true)
        return 0
      }
    })
    await trip.hover()
    await trip.getByLabel('Close This Folder').click()
    await expect
      .poll(() => d.app.evaluate(({ dialog }) => Reflect.get(dialog, 'keptFolderDraft')))
      .toBe(true)
    await expect(gardens).toHaveClass(/current/)
    await expect(trip).toHaveAttribute('aria-expanded', 'false')
    await expect(trip.locator('.folder-dots')).toHaveCount(1)
    const stay = await d.snapshot()
    expect(stay.items[a]).not.toMatchObject({ sleeping: true })
    expect(stay.items[b]).not.toMatchObject({ sleeping: true })
    expect(stay.archive).toHaveLength(0)
    // Dismiss the retained list, expand and switch back to the original page.
    await d.page.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
    await trip.click()
    await trip.click()
    await hotel.click()
    await d.ready('Hotel de Russie')
    expect(await d.guest("document.querySelector('input').value")).toBe('Keep this draft')
  } finally {
    await d.guest('window.onbeforeunload=null;true').catch(() => {})
    await d.app.evaluate(({ dialog }, restore) => {
      dialog.showMessageBoxSync = restore
    }, original)
    await original.dispose()
  }
})
