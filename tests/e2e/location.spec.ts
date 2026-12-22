import { test, expect, primary } from './browser'

test('Return in the current address refreshes the same pinned pane without appending a history entry', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toHaveLength(0)
  const { activeId } = (await d.snapshot()).spaces[0]
  const before = await d.guest('[location.href, history.length]')
  await d.guest('window.beforeRefresh = true')
  await d.guestKey('L', [primary])
  const field = p.locator('.command [role="combobox"]')
  await expect(field).toHaveValue(d.url + 'next')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect
    .poll(() => d.guest('performance.getEntriesByType("navigation")[0]?.type').catch(() => ''))
    .toBe('reload')
  expect(await d.guest('[location.href, history.length]')).toEqual(before)
  expect(await d.guest('window.beforeRefresh === undefined')).toBe(true)
  expect((await d.snapshot()).spaces[0]).toMatchObject({ activeId, today: [] })
})
