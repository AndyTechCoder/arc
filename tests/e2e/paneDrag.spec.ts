import { test, expect, mod, type Desktop } from './browser'
import { tabById } from '../../src/shared/workspace'

const command = (d: Desktop, id: string) =>
  d.page.evaluate((id) => window.arc.request('command', { id }), id)
async function split(d: Desktop, vertical = false) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await command(d, 'devMode')
  await expect(d.page.locator('.page-frame.active .page-toolbar')).toHaveCount(0)
  await d.guest("document.querySelector('input').value='notes in Rome'")
  await command(d, vertical ? 'splitBottom' : 'splitRight')
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest("window.scratch='ponds'")
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
}
async function tab(d: Desktop) {
  const data = await d.snapshot()
  return tabById(data, data.spaces[0].activeId)!
}
async function drag(d: Desktop, from: string, to: string) {
  const p = d.page
  const bar = p.locator('.page-frame[data-page="' + from + '"] .page-toolbar')
  // A cancelled drag settles the card back into place before another press.
  await bar.evaluate(async (el) => {
    await new Promise(requestAnimationFrame)
    await Promise.allSettled(
      el
        .closest('.page-frame')!
        .getAnimations()
        .map((a) => a.finished),
    )
  })
  const rect = (await bar.boundingBox())!
  const dest = (await p.locator('.page-frame[data-page="' + to + '"]').boundingBox())!
  await p.mouse.move(rect.x + rect.width / 2, rect.y + 2)
  await p.mouse.down()
  await p.mouse.move(rect.x + rect.width / 2 + 12, rect.y + 2)
  await expect(p.locator('.pane-gap')).toBeVisible()
  await p.mouse.move(dest.x + dest.width / 2, dest.y + dest.height * 0.32, { steps: 10 })
}

test('dragging a split toolbar reorders the actual guest with its size, draft and named undo', async ({
  desktop: d,
}, info) => {
  await split(d)
  const p = d.page
  const divider = (await p.locator('.split-divider').boundingBox())!
  await p.mouse.move(divider.x + 5, divider.y + 200)
  await p.mouse.down()
  await p.mouse.move(divider.x + 79, divider.y + 200, { steps: 4 })
  await p.mouse.up()
  const before = await tab(d)
  const [left, right] = before.pages
  expect(before.weights[0]).toBeGreaterThan(0.52)
  await drag(d, left.id, right.id)
  await expect
    .poll(async () => (await p.locator('.pane-gap').boundingBox())!.x)
    .toBeGreaterThan(divider.x - 110)
  expect((await tab(d)).pages.map((p) => p.id)).toEqual([left.id, right.id])
  await d.snap(info.outputPath('pane-drag.png'))
  await p.mouse.up()
  await expect(p.locator('.pane-gap')).toHaveCount(0)
  await expect.poll(async () => (await tab(d)).pages.map((p) => p.id)).toEqual([right.id, left.id])
  expect((await tab(d)).weights).toEqual([...before.weights].reverse())
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('notes in Rome')
  expect(await d.guest('window.scratch', '.page-frame[data-page="' + right.id + '"] webview')).toBe(
    'ponds',
  )
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await tab(d)).pages.map((p) => p.id)).toEqual([left.id, right.id])
  expect((await tab(d)).weights).toEqual(before.weights)
  await p.keyboard.press(mod + '+Shift+z')
  await expect.poll(async () => (await tab(d)).pages.map((p) => p.id)).toEqual([right.id, left.id])
  expect(await d.guest("document.querySelector('input').value")).toBe('notes in Rome')
  await expect(p.locator('.command')).toHaveCount(0)
})

test('vertical drag cancels on Escape or an outside release and agrees with Move Down', async ({
  desktop: d,
}) => {
  await split(d, true)
  const p = d.page
  const before = await tab(d)
  const [top, bottom] = before.pages
  const order = async () => (await tab(d)).pages.map((p) => p.id)
  await drag(d, bottom.id, top.id)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect(p.locator('.pane-gap')).toHaveCount(0)
  expect(await order()).toEqual([top.id, bottom.id])
  await drag(d, bottom.id, top.id)
  await p.mouse.move(72, 239)
  await p.mouse.up()
  await expect(p.locator('.pane-gap')).toHaveCount(0)
  expect(await order()).toEqual([top.id, bottom.id])
  await drag(d, bottom.id, top.id)
  await p.mouse.up()
  await expect.poll(order).toEqual([bottom.id, top.id])
  await d.ready('Italian Gardens')
  expect(await d.guest('window.scratch')).toBe('ponds')
  await command(d, 'nextPane')
  await expect.poll(order).toEqual([top.id, bottom.id])
  await expect(p.locator('.command')).toHaveCount(0)
  await p.locator('.page-frame.active .toolbar-url').click()
  await expect(p.locator('.command input')).toBeFocused()
})

test('split resizing previews locally, cancels and commits one undoable edit with keyboard alternatives', async ({
  desktop: d,
}) => {
  await split(d)
  const p = d.page
  const divider = p.getByRole('separator', { name: 'Resize Split View' })
  const edge = async () => (await divider.boundingBox())!.x
  const weights = async () => (await tab(d)).weights
  const before = await weights()
  const initial = await edge()
  async function pull() {
    await p.mouse.move(initial + 5, 200)
    await p.mouse.down()
    await p.mouse.move(initial + 84, 200, { steps: 10 })
    await expect.poll(edge).toBe(initial + 79)
    expect(await weights()).toEqual(before)
  }
  await pull()
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await expect.poll(edge).toBe(initial)
  expect(await weights()).toEqual(before)
  await pull()
  await p.mouse.up()
  await expect.poll(weights).not.toEqual(before)
  await p.keyboard.press(mod + '+z')
  await expect.poll(edge).toBe(initial)
  expect(await weights()).toEqual(before)
  await divider.press('ArrowRight')
  await expect.poll(edge).toBe(initial + 8)
  await divider.press('Shift+ArrowLeft')
  await expect.poll(edge).toBe(initial - 32)
  await divider.press('Home')
  await expect.poll(edge).toBe(228 + 220)
  await divider.press('Enter')
  await expect.poll(edge).toBe(initial)
  await expect(divider).toHaveAttribute('aria-valuenow', '50')
  expect(await d.guest('window.scratch')).toBe('ponds')
})
