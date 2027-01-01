import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { originalBoostEdits } from '../../src/shared/boost'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect } from './browser'
import { pick } from './nativeMenu'

test('a saved Boost opens its own live Peek and editor over the filtered Library without taking over a tab', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open(d.url + '?private-path')
  await d.ready('A postcard from Rome')
  await d.guest("document.querySelector('input').value = 'original draft'")
  const editor = p.getByRole('dialog', { name: 'Boost Editor' })
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const tile = editor.locator('.boost-fonts button').first()
  await tile.click()
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  await editor.getByLabel('Done', { exact: true }).click()
  const before = await d.snapshot()
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.locator('.library-rail').getByRole('button', { name: 'Boosts' }).click()
  const query = p.locator('.library-tools input')
  await query.fill('my boo')
  const row = p.locator('.boost-row .row-info')
  await row.click()
  const preview = p.locator('.page-frame.visible.peek')
  await expect(preview).toBeVisible()
  await expect(editor).toBeVisible()
  await d.ready('Hotel de Russie')
  expect(await d.guest('location.href')).toBe(new URL('/', d.url).href)
  await expect(p.locator('.library-boosts')).toHaveAttribute('inert', '')
  await expect(query).toHaveValue('my boo')
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  await expect(p.getByLabel('Open in Split View')).toHaveCount(0)
  await d.snap(info.outputPath('library-boost-peek.png'))
  const rect = (await editor.boundingBox())!
  const expand = p.getByLabel('Expand Peek', { exact: true })
  const tool = (await expand.boundingBox())!
  expect(tool.y + tool.height).toBeLessThan(rect.y)
  await expand.click({ trial: true })
  await p.getByLabel('Close Peek', { exact: true }).click({ trial: true })
  const code = (await editor.getByRole('button', { name: 'Code', exact: true }).boundingBox())!
  expect(code.y + code.height).toBeLessThan(rect.y + rect.height)
  await editor.getByLabel('Advanced color controls').click()
  const advanced = editor.locator('.advanced-colors')
  await expect(advanced).toBeInViewport({ ratio: 1 })
  await d.snap(info.outputPath('library-boost-colors.png'))
  await editor.getByLabel('Advanced color controls').click()
  await expect(advanced).toBeHidden()
  expect((await preview.boundingBox())!.width).toBeCloseTo((await p.evaluate(() => innerWidth)) * 0.8, 1)
  await tile.click()
  await expect(tile).toHaveAttribute('aria-pressed', 'false')
  await editor.getByLabel('Done', { exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect(preview).toBeVisible()
  await p.getByLabel('Close Peek', { exact: true }).click()
  await expect(preview).toHaveCount(0)
  await expect(query).toHaveValue('my boo')
  await expect(row).toBeVisible()
  const after = await d.snapshot()
  expect(after.boosts[0].font).toBe('')
  expect(after.spaces[0].today).toEqual(before.spaces[0].today)
  expect(after.spaces[0].activeId).toBe(before.spaces[0].activeId)
  expect(after.archive).toEqual(before.archive)
  await expect.poll(() => d.guest("document.querySelector('input').value")).toBe('original draft')
  await row.click()
  await expect(editor).toBeVisible()
  await expect(preview).toBeVisible()
  await p.getByLabel('Close Peek', { exact: true }).click()
  await expect(editor).toHaveCount(0)
  await expect(query).toHaveValue('my boo')
  await expect(row).toBeVisible()
})

test('a long collection of Boosts keeps the rename field, switches and search results in place', async ({
  desktop: d,
}) => {
  const count = 2400
  const data = createWorkspace()
  data.onboarded = true
  data.boosts = Array.from({ length: count }, (_, i) => ({
    ...originalBoostEdits(),
    profileId: data.profiles[0].id,
    id: 'sky-' + i,
    host: 'sky-' + i + '.example',
    name: (i % 2 ? 'Evening' : 'Morning') + ' ' + i,
    enabled: false,
  }))
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  const rail = p.locator('.library-rail').getByRole('button', { name: 'Boosts' })
  await rail.click({ trial: true })
  const start = Date.now()
  await rail.click()
  const rows = p.locator('.boost-row')
  const first = rows.first().locator('.row-info')
  await expect(first).toContainText('Morning 0')
  const scroll = p.locator('.library-scroll')
  const opened = Date.now() - start
  const mounted = await rows.count()
  console.log('Library Boosts', { mounted, opened })
  expect(await scroll.evaluate((el) => el.scrollHeight)).toBe(count * 56 + 10)
  await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight))
  const last = p.getByRole('button', { name: /Evening 2399/ })
  await expect(last).toBeInViewport()
  await pick(d, last, ['Rename…'])
  const name = p.getByRole('textbox', { name: 'Boost name' })
  await expect(name).toBeFocused()
  expect(await name.evaluate((el) => !!el.closest('button'))).toBe(false)
  await name.fill('Moonlight')
  await scroll.evaluate((el) => (el.scrollTop = 0))
  await expect(first).toBeInViewport()
  await expect(name).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(name).toHaveCount(0)
  await expect(last).toBeFocused()
  await expect(first).toBeInViewport()
  await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(last).toBeInViewport()
  await pick(d, last, ['Rename…'])
  await name.fill('Twilight')
  await name.press('Enter')
  await expect(p.locator('.boost-row').getByRole('button', { name: /Twilight/ })).toBeFocused()
  await expect(p.getByRole('dialog', { name: 'Boost Editor' })).toHaveCount(0)
  const check = p.getByRole('switch', { name: 'Enable Twilight' })
  await expect(check).toBeInViewport()
  await check.click()
  await expect(check).toBeChecked()
  const search = p.locator('.library-tools input')
  await pick(d, p.getByRole('button', { name: /Twilight/ }), ['Rename…'])
  await expect(name).toBeFocused()
  await search.click()
  await expect(search).toBeFocused()
  await search.fill('morning')
  await expect(first).toContainText('Morning 0')
  await expect(first).toBeInViewport()
  await expect(p.locator('.boost-list [aria-posinset="1"]')).toHaveAttribute(
    'aria-setsize',
    String(count / 2),
  )
  await search.fill('twilight')
  await first.hover()
  await expect(check).toBeChecked()
  expect(mounted).toBeLessThan(60)
})
