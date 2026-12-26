import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newProfile, newSpace, pageFor, tabFor } from '../../src/shared/workspace'
import { expect, test, primary, type Desktop } from './browser'
import { pick } from './nativeMenu'

async function archives(d: Desktop, routed = false) {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  const office = newProfile('Office')
  data.profiles.push(office)
  const home = data.spaces[0]
  if (routed)
    data.settings.routes = [
      { id: 'travel', match: 'contains', pattern: 'next', target: data.spaces[1].id },
    ]
  const privateSpace = newSpace('Studio', office.id)
  data.spaces.push(privateSpace)
  const reasons = ['closed', 'auto', 'little', 'closed'] as const
  data.archive = reasons.map((reason, i) => {
    const from = i === 3 ? privateSpace : home
    return {
      id: 'item-' + i,
      when: Date.now() - i * 60000,
      reason,
      profileId: from.profileId,
      from: { spaceId: from.id, zone: 'today' },
      tab: tabFor(pageFor(d.url + '?archive=' + i, ['Rome', 'Auto', 'Little', 'Separate'][i])),
    }
  })
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
}

test('Archive closure filters replace one another and clearing requires confirmation even when filtered', async ({
  desktop: d,
}, info) => {
  await archives(d)
  const p = d.page
  const by = (name: string) => p.getByRole('button', { name, exact: true })
  const manual = by('Manually Closed')
  const auto = by('Auto-Closed')
  const little = by('Little Arc')
  const rows = p.locator('.library-row')
  const clear = () => pick(d, by('Archived Tabs'), ['Clear Archive…'])
  const sheet = p.getByRole('dialog', { name: "Are you sure you'd like to Clear Archive?" })
  await by('Library').click()
  await expect(rows).toHaveCount(3)
  await by('Filter').click()
  await manual.click()
  await expect(rows).toHaveCount(2)
  await little.click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Little')
  await auto.click()
  await expect(manual).toHaveAttribute('aria-pressed', 'false')
  await expect(little).toHaveAttribute('aria-pressed', 'true')
  await expect(rows).toHaveCount(0)
  await expect(by('Learn more')).toBeVisible()
  expect((await p.getByText('Filter Archived Tabs').boundingBox())!.height).toBeLessThan(24)
  await d.snap(info.outputPath('archive-filter.png'))
  await manual.click()
  await expect(auto).toHaveAttribute('aria-pressed', 'false')
  await expect(rows).toContainText('Little')
  for (const key of ['Cancel', 'Escape', 'Enter']) {
    await clear()
    await expect(sheet).toContainText('This action is permanent.')
    await expect(sheet).toBeVisible()
    if (key === 'Cancel') {
      await expect.poll(async () => Math.round((await sheet.boundingBox())?.width ?? 0)).toBe(450)
      await d.snap(info.outputPath('archive-clear.png'))
      await sheet.getByRole('button', { name: 'Cancel' }).click()
    } else await p.keyboard.press(key)
    await expect(sheet).toHaveCount(0)
    await expect(manual).toHaveAttribute('aria-pressed', 'true')
    await expect(little).toHaveAttribute('aria-pressed', 'true')
    if (key !== 'Enter') {
      await expect(rows).toContainText('Little')
      expect((await d.snapshot()).archive).toHaveLength(4)
    }
  }
  await expect(rows).toHaveCount(0)
  await by('Reset Filters').click()
  await by('Done').click()
  await p.evaluate(() => window.arc.request('command', { id: 'undo' }))
  expect((await d.snapshot()).archive.map((t) => t.id)).toEqual(['item-3'])
  await expect(rows).toHaveCount(0)
  await by('Learn more').click()
  await expect(p.getByRole('dialog', { name: 'Archived Tabs' })).toContainText('arrow to restore')
  await by('Done').click()
  await expect(p.getByLabel('Search Archive')).toBeVisible()
})

test('Archive title opens a live preview and preserves the filtered Library until expanded into the original Space', async ({
  desktop: d,
}, info) => {
  test.setTimeout(75_000)
  await archives(d, true)
  const p = d.page
  const preview = p.locator('.page-frame.visible.peek')
  const rows = p.locator('.library-row')
  const search = p.getByLabel('Search Archive')
  const entries = async () => (await d.snapshot()).archive
  const before = await entries()
  await d.open(d.url + '?original')
  await d.ready('A postcard from Rome')
  await d.guest("window.originalMarker = 'kept'")
  await p.getByLabel('Library', { exact: true }).click()
  await search.fill('Rome')
  await expect(rows).toHaveCount(1)
  await rows.locator('.row-info').click()
  await expect(preview).toBeVisible()
  await d.ready('A postcard from Rome')
  await expect(preview.locator('.peek-toolbar')).toBeVisible()
  await expect(preview.getByLabel('Reload Options')).toHaveCount(0)
  await expect(p.getByLabel('Open in Split View', { exact: true })).toHaveCount(0)
  const width = await p.evaluate(() => innerWidth)
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeCloseTo(width * 0.8, 1)
  const rect = (await preview.boundingBox())!
  expect(rect.x).toBeCloseTo(width * 0.1, 1)
  expect(rect.y).toBe(12)
  await d.snap(info.outputPath('archive-preview.png'))
  expect(await d.guest('location.search')).toBe('?archive=0')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await p.mouse.click(48, 290, { button: 'right' })
  await expect(preview).toBeVisible()
  await p.mouse.click(48, 290)
  await expect(preview).toHaveCount(0)
  expect(await entries()).toEqual(before)
  await expect(search).toHaveValue('Rome')
  expect(await d.guest('window.originalMarker')).toBe('kept')
  await rows.locator('.row-info').click()
  await expect(preview).toBeVisible()
  await d.ready('A postcard from Rome')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guest("document.querySelector('input').value='field retained'")
  await d.guestKey('O', [primary])
  await expect(preview).toHaveCount(0)
  await expect(p.locator('.library')).toHaveCount(0)
  await d.ready('Italian Gardens')
  expect(await d.guest("document.querySelector('input').value")).toBe('field retained')
  const { spaces } = await d.snapshot()
  expect(spaces.map((s) => s.today.length)).toEqual([2, 0, 0])
  await d.guestKey('[', [primary])
  await d.ready('A postcard from Rome')
  expect(await d.guest('location.search')).toBe('?archive=0')
})

test('Reopen Closed Tab skips Little Arc entries and keeps them available in the Archive', async ({
  desktop: d,
}) => {
  await archives(d)
  const main = d.page
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guestKey('W', [primary])
  await expect
    .poll(async () => (await d.snapshot()).archive[0].tab.pages[0].url)
    .toBe(d.url + 'elsewhere')
  const created = d.app.waitForEvent('window')
  await main.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url + 'next')
  const little = await created
  d.page = little
  await d.ready('Italian Gardens')
  await d.guestKey('W', [primary])
  await expect.poll(() => little.isClosed()).toBe(true)
  d.page = main
  await d.waitForWindowFocus(main)
  await expect.poll(async () => (await d.snapshot()).archive[0].reason).toBe('little')
  await main.keyboard.press((primary === 'meta' ? 'Meta' : 'Control') + '+Shift+t')
  await d.ready('Around Rome')
  expect((await d.snapshot()).archive[0].tab.pages[0].url).toBe(d.url + 'next')
  await main.getByLabel('Library', { exact: true }).click()
  await expect(main.locator('.library-row').first()).toContainText('Italian Gardens')
})
