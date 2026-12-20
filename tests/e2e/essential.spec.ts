import { expect, test, mod, type Desktop } from './browser'

const mac = process.platform === 'darwin'
const guide = 'Essential Keyboard Shortcuts'
const show = async (d: Desktop) => {
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('command', { id: 'shortcuts' }))
  const panel = await opened
  await expect(panel.getByRole('heading', { name: guide })).toBeVisible()
  await expect(panel.locator('dd').first().locator('kbd')).toHaveCount(2)
  await panel.waitForFunction(() => !document.hidden)
  return panel
}

test('Essential Keyboard Shortcuts floats at the top right, follows edits and opens the Shortcuts pane', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const panel = await show(d)
  const frame = await d.app.browserWindow(panel)
  await expect.poll(() => frame.evaluate((w) => w.isVisible())).toBe(true)
  expect(
    await frame.evaluate((w) => [w.isAlwaysOnTop(), w.isResizable(), ...w.getContentSize()]),
  ).toEqual([true, false, 475, 462])
  const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const bounds = await frame.evaluate((w) => w.getBounds())
  expect(bounds.x).toBeCloseTo(area.x + area.width - 485, 0)
  expect(bounds.y).toBeCloseTo(area.y + 10, 0)
  expect(await panel.evaluate(() => typeof window.arc)).toBe('undefined')
  const rows = panel.locator('dl>div')
  await expect(rows).toHaveCount(5)
  const caps = panel.locator('dd')
  await expect(caps).toHaveText(
    mac
      ? ['⌘T', '⌃⇥', '⇧⌘C', '⌃⇧=', '⌥⌘N']
      : ['CtrlT', 'CtrlTab', 'CtrlShiftC', 'CtrlShift=', 'CtrlAltN'],
  )
  await expect(panel.locator('body')).toHaveCSS('background-color', 'rgb(22, 28, 47)')
  const top = panel.getByRole('button', { name: 'View All' })
  expect(await top.boundingBox()).toEqual({ x: 349, y: 37.5, width: 96, height: 28 })
  expect(await rows.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().top))).toEqual([
    68.5, 141.5, 214.5, 287.5, 360.5,
  ])
  expect(
    await panel
      .locator('dt small')
      .evaluateAll((nodes) => nodes.every((e) => e.scrollWidth <= e.clientWidth + 1)),
  ).toBe(true)
  expect(await panel.locator('kbd').first().boundingBox()).toMatchObject({
    width: mac ? 28 : 34,
    height: 29,
  })
  await panel.screenshot({ path: info.outputPath('essential.png') })
  await p.evaluate(() => window.arc.request('essentialShortcuts', undefined))
  expect(d.app.windows()).toHaveLength(2)
  await p.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'replace', path: ['settings', 'shortcuts'], value: { copy: 'Mod+K', little: '' } },
    ])
  })
  await expect(caps.nth(2)).toHaveText(mac ? '⌘K' : 'CtrlK')
  await expect(caps.last()).toHaveText('Unassigned')
  const settings = d.app.waitForEvent('window')
  const closed = panel.waitForEvent('close', { timeout: 6500 })
  await top.click()
  await closed
  await frame.dispose()
  const prefs = await settings
  await expect(prefs.getByRole('tab', { name: 'Shortcuts' })).toHaveAttribute('aria-selected', 'true')
  const reopened = d.app.waitForEvent('window')
  await prefs.getByRole('button', { name: 'Learn the Essential Shortcuts' }).click()
  const other = await reopened
  await expect(other.locator('dd').last()).toHaveText('Unassigned')
  await other.waitForFunction(() => !document.hidden)
  const close = other.waitForEvent('close', { timeout: 6500 })
  await other.keyboard.press('Escape').catch(() => {})
  await close
  await expect(prefs.getByRole('tab', { name: 'Shortcuts' })).toBeVisible()
})

test('closing the shortcut guide with the keyboard leaves the live page and its draft alone', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value="Still writing"')
  const panel = await show(d)
  const closed = panel.waitForEvent('close', { timeout: 6500 })
  await panel.keyboard.press(mod + '+w').catch(() => {})
  await closed
  await expect.poll(() => d.guest('document.querySelector("input").value')).toBe('Still writing')
  expect((await d.snapshot()).archive).toHaveLength(0)
})
