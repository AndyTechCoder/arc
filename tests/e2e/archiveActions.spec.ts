import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newProfile, newSpace, pageFor, tabFor } from '../../src/shared/workspace'
import { expect, test, type Desktop } from './browser'
import { pick } from './nativeMenu'

async function archives(d: Desktop) {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  const office = newProfile('Office')
  data.profiles.push(office)
  const home = data.spaces[0]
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
