import { test, expect, primary, type Desktop } from './browser'

const row = (d: Desktop, title: string) =>
  d.page.locator('.side-row.tab').filter({ hasText: title }).first()
const close = (d: Desktop) => d.guestKey('W', [primary])
async function visit(d: Desktop, title: string) {
  await row(d, title).click()
  await d.ready(title)
}

test('closing Today remembers one selection, then goes up a row, down at the top and finally to nothing', async ({
  desktop: d,
}) => {
  await d.skip()
  // V, Z, X, Y from the top. Revisit X and Z after Y. A recency list would
  // bring Y back on the second close, but the row above X is now V.
  const [v, z, x, y] = ['Hotel de Russie', 'Italian Gardens', 'Filter test', 'Color sample']
  for (const path of ['palette', 'filters', 'next', '']) await d.open(d.url + path)
  await d.ready(v)
  for (const title of [z, x, y, x, z]) await visit(d, title)
  for (const title of [x, v, y]) {
    await close(d)
    await expect(d.page.locator('.side-row.current')).toContainText(title)
    await d.ready(title)
  }
  await close(d)
  await expect(d.page.locator('.side-row.current')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].activeId).toBeNull()
})

test('a pin can receive a close but never searches past a closed tab to another loaded pin', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await close(d)
  await d.ready('Hotel de Russie')
  await close(d)
  await expect(d.page.locator('.side-row.current')).toHaveCount(0)
  await expect(row(d, 'Hotel de Russie')).toBeVisible()
  await expect(d.page.locator('webview')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].activeId).toBeNull()
})

test('closing a linked Today tab prefers its opener, and an opener its first remaining link', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'filters')
  await d.ready('Filter test')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', [primary])
  await expect(row(d, 'Italian Gardens')).toBeVisible()
  await d.guest("document.querySelector('#link').href='/palette'")
  await d.guestClick('#link', [primary])
  await expect(row(d, 'Color sample')).toBeVisible()
  await expect(d.page.locator('.tab-unread')).toHaveCount(2)
  await visit(d, 'Filter test')
  await visit(d, 'Italian Gardens')
  await expect(d.page.locator('.tab-unread')).toHaveCount(1)
  await close(d)
  await expect(d.page.locator('.side-row.current')).toContainText('Hotel de Russie')
  await d.ready('Hotel de Russie')
  await visit(d, 'Filter test')
  await visit(d, 'Hotel de Russie')
  await close(d)
  await expect(d.page.locator('.side-row.current')).toContainText('Color sample')
  const after = await d.snapshot()
  expect(after.items[after.spaces[0].activeId!]).not.toHaveProperty('unread')
  await expect(d.page.locator('.tab-unread')).toHaveCount(0)
})

test('switching Spaces breaks a previous selection and never hands a close across the boundary', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'palette')
  await d.ready('Color sample')
  const to = async (space: string) => {
    await d.page.getByRole('button', { name: 'Switch to ' + space, exact: true }).click()
    await expect(d.page.locator('.space-sliding')).toHaveCount(0)
  }
  await to('Work')
  for (const path of ['filters', 'next', '']) await d.open(d.url + path)
  await d.ready('Hotel de Russie')
  await visit(d, 'Filter test')
  await visit(d, 'Italian Gardens')
  await to('Personal')
  await d.ready('Color sample')
  await to('Work')
  await d.ready('Italian Gardens')
  await close(d)
  await d.ready('Hotel de Russie')
  await to('Personal')
  await d.ready('Color sample')
})

test('closing a single pane preserves the tab shown before the split', async ({ desktop: d }) => {
  await d.skip()
  for (const path of ['filters', 'next', '']) await d.open(d.url + path)
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'palette')
  await d.ready('Color sample')
  await visit(d, 'Filter test')
  await d.page.locator('.side-row.split-tab').first().click()
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(2)
  await close(d)
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(1)
  await close(d)
  await d.ready('Filter test')
})

test('an unseen background link survives restart and trades its mark for Archive in place on hover', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', [primary])
  const child = () => row(d, 'Italian Gardens')
  await expect(child().locator('.tab-unread')).toBeVisible()
  const data = await d.snapshot()
  const [parent, id] = data.spaces[0].today
  expect(data.items[id]).toMatchObject({ unread: true, referrerId: parent })
  await d.restart()
  await d.ready('Hotel de Russie')
  await d.page.mouse.move(720, 310)
  const el = child(),
    dot = el.locator('.tab-unread')
  await expect(dot).toBeVisible()
  await expect(el).toHaveAttribute('aria-description', 'Unread tab')
  await d.snap(info.outputPath('unread-link.png'))
  const mark = await dot.evaluate((n) => {
    const r = n.getBoundingClientRect(),
      box = n.parentElement!.getBoundingClientRect(),
      ink = getComputedStyle(n, '::after')
    return {
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      dx: box.right - r.x - r.width / 2,
      dy: r.y + r.height / 2 - box.y,
      size: ink.width,
      opacity: ink.opacity,
    }
  })
  expect(mark).toMatchObject({ width: 24, height: 24, dx: 18, dy: 18, size: '6px', opacity: '0.55' })
  const label = await el.locator('.row-title').boundingBox()
  await el.hover()
  await expect(dot).toBeHidden()
  await expect(el.locator('.row-close')).toBeVisible()
  expect(await el.locator('.row-close').boundingBox()).toMatchObject({
    x: mark.x,
    y: mark.y,
    width: 24,
    height: 24,
  })
  expect(await el.locator('.row-title').boundingBox()).toEqual(label)
  await d.page.mouse.move(720, 310)
  await expect(dot).toBeVisible()
  await visit(d, 'Italian Gardens')
  await visit(d, 'Hotel de Russie')
  await expect(dot).toHaveCount(0)
  expect((await d.snapshot()).items[id]).not.toHaveProperty('unread')
})
