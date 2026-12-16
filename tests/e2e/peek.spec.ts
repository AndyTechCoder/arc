import { test, expect, primary } from './browser'

test('Peek returns to its owner without reloading and expands into the same live page', async ({
  desktop: d,
}, info) => {
  const { page: p } = d
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  const peek = p.locator('.page-frame.visible.peek')
  await expect(peek).toBeVisible()
  await d.ready('Italian Gardens')
  await expect(peek.locator('.toolbar-url')).toContainText('/next')
  await d.snap(info.outputPath('peek.png'))
  const box = (await peek.boundingBox())!
  expect(box.y).toBe(12)
  expect(box.height).toBe(616)
  expect(box.width).toBeCloseTo((1024 - 228) * 0.8, 1)
  expect(box.x).toBeCloseTo(228 + (1024 - 228) * 0.1, 1)
  expect(await peek.locator('.peek-toolbar').boundingBox()).toMatchObject({ height: 32 })
  const close = (await p.getByLabel('Close Peek').boundingBox())!
  expect(close.width).toBe(34)
  expect(close.height).toBe(33)
  expect(close.x - box.x - box.width).toBeCloseTo(13, 1)
  expect(close.y - box.y).toBe(7)
  await d.guest("document.querySelector('input').value='writing';window.scrollPageId='kept'")
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await expect(peek).toHaveCount(0)
  await expect(p.locator('.side-row .peek-badge')).toHaveCount(1)
  await p.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await expect(peek).toBeVisible()
  expect(await d.guest("document.querySelector('input').value")).toBe('writing')
  await d.guestKey('O', [primary])
  await expect(peek).toHaveCount(0)
  await d.ready('Italian Gardens')
  expect(await d.guest('window.scrollPageId')).toBe('kept')
  await expect(p.locator('.peek-badge')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today.length).toBe(3)
})

test('a pinned target blank link peeks, dismisses to the archive, and restores', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.length).toBe(3)
  await d.guestClick('#new')
  const card = d.page.locator('.page-frame.visible.peek')
  await expect(card).toBeVisible()
  await d.ready('Around Rome')
  await d.guestKey('Escape')
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
  const archive = (await d.snapshot()).archive
  expect(archive[0].reason).toBe('peek')
  await d.guestKey('T', [primary, 'shift'])
  await expect(card).toBeVisible()
  await d.ready('Around Rome')
  await d.page.getByLabel('Open in Split View', { exact: true }).click()
  await expect(card).toHaveCount(0)
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
  expect((await d.snapshot()).archive).toHaveLength(0)
})
