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

test('a Peek that uses Escape gets one key, then the user can confirm or let the pill return to its circle', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const p = d.page
  const card = p.locator('.page-frame.visible.peek')
  await d.guest(`window.kept=0;window.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();window.kept++}
  },true);true`)
  // Keep the one-second confirmation visible while the native window
  // image is read back. The Mac compositor can take longer than the pill.
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 10000)
  await d.guestKey('Escape')
  const pill = p.getByRole('button', { name: 'Confirm Close Peek' })
  await expect(pill).toBeVisible()
  await expect(pill).toHaveCSS('background-color', 'rgb(245, 55, 20)')
  expect(await d.guest('window.kept')).toBe(1)
  await d.snap(info.outputPath('peek-confirm.png'))
  const box = (await pill.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(1024)
  await p.clock.runFor(999)
  await expect(pill).toBeVisible()
  await p.clock.runFor(1)
  await expect(p.getByLabel('Close Peek', { exact: true })).toBeVisible()
  await d.guestKey('Escape')
  await expect(pill).toBeVisible()
  expect(await d.guest('window.kept')).toBe(2)
  await d.guestKey('Escape')
  await p.clock.resume()
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
})

test('a Peek with a microphone ignores repeated backdrop clicks until close is confirmed', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const p = d.page
  const card = p.locator('.page-frame.visible.peek')
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  await d.guest('navigator.mediaDevices.getUserMedia({audio:true}).then(s=>window.live=s);true')
  await p
    .locator('.permission')
    .getByText('Allow', { exact: true })
    .click({ modifiers: ['Alt'] })
  await expect.poll(() => d.guest('!!window.live?.active')).toBe(true)
  const shade = p.locator('.peek-backdrop')
  const outside = () => shade.click({ position: { x: 30, y: 200 } })
  await outside()
  const confirm = p.getByRole('button', { name: 'Hang up', exact: true })
  await expect(confirm).toBeVisible()
  await outside()
  await expect(card).toBeVisible()
  await d.snap(info.outputPath('peek-call.png'))
  await confirm.click()
  await expect(card).toHaveCount(0)
  await d.ready('Hotel de Russie')
})
