import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect, mod } from './browser'
import { captureNative } from './windowCapture'
import { themePanelFrame } from '../../src/shared/themePanel'

test('the Library brush opens beyond the owner, edits only its own card and keeps Undo inside the palette', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const owner = await d.app.browserWindow(p)
  await owner.evaluate(
    (w, area) => w.setBounds({ x: area.x + 16, y: area.y + 92, width: 800, height: 584 }),
    area,
  )
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const card = p.locator('.manager-card').nth(1)
  await card.locator('header').hover()
  const brush = card.getByRole('button', { name: /Edit theme for/ })
  await expect(brush).toBeVisible()
  const current = await d.snapshot()
  const host = await owner.evaluate((w) => w.getContentBounds())
  const box = (await card.boundingBox())!
  const button = (await brush.boundingBox())!
  const expected = themePanelFrame(
    area,
    host.x + box.x + box.width,
    box.width,
    host.y + Math.floor(button.y + button.height / 2),
  )!
  const opened = d.app.waitForEvent('window')
  await brush.click()
  const panel = await opened
  const editor = panel.getByRole('dialog', { name: 'Edit Theme' })
  await expect(editor).toBeVisible()
  const handle = await d.app.browserWindow(panel)
  try {
    const frame = await handle.evaluate((w) => w.getBounds())
    expect(frame).toMatchObject({ width: 382, height: 534 })
    expect(Math.abs(frame.x - expected.frame.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(frame.y - expected.frame.y)).toBeLessThanOrEqual(1)
    if (area.width >= 1110) expect(frame.x + frame.width).toBeGreaterThan(host.x + host.width)
    expect(await handle.evaluate((w) => !!w.getParentWindow())).toBe(true)
    expect(await panel.evaluate(() => typeof window.arc)).toBe('undefined')
    await expect(p.locator('.theme-editor')).toHaveCount(0)
    await expect(editor).toHaveCSS('transform', 'none')
    expect(await editor.boundingBox()).toMatchObject({ x: 14, y: 14, width: 355, height: 508 })
    if (process.platform === 'darwin') await expect(panel.locator('body')).toHaveClass(/native-material/)
    await d.snap(info.outputPath('space-palette.png'), panel)
    if (process.platform === 'darwin')
      await captureNative(handle, info.outputPath('space-palette-panel.png'), true)
    const style = () => card.evaluate((el) => el.getAttribute('style'))
    const themeBefore = await style()
    await editor.getByLabel('Next colors').click()
    await editor.getByLabel('Preset 3', { exact: true }).click()
    await expect.poll(style).not.toBe(themeBefore)
    const preview = await style()
    expect((await d.snapshot()).spaces[1].theme).toEqual(current.spaces[1].theme)
    await panel.keyboard.press(mod + '+z')
    await expect.poll(style).toBe(themeBefore)
    await panel.keyboard.press(mod + '+Shift+z')
    await expect.poll(style).toBe(preview)
    const surfaces = () =>
      p
        .locator('.manager-card')
        .evaluateAll((cards) =>
          cards.map((el) => getComputedStyle(el, '::before').backgroundImage.includes('texture-sand')),
        )
    expect(await surfaces()).toEqual([false, false])
    await editor.getByRole('button', { name: 'Cycle noise texture' }).click()
    await expect.poll(surfaces).toEqual([false, true])
    await panel.keyboard.press(mod + '+z')
    await expect.poll(surfaces).toEqual([false, false])
    await panel.keyboard.press('Escape')
    await expect.poll(() => panel.isClosed()).toBe(true)
    await expect
      .poll(async () => (await d.snapshot()).spaces[1].theme)
      .not.toEqual(current.spaces[1].theme)
    const after = await d.snapshot()
    expect(after.spaces[0].theme).toEqual(current.spaces[0].theme)
    expect(after.settings.themePresetPage).toBe(1)
    await expect(card).toBeVisible()
  } finally {
    await handle.dispose()
    await owner.dispose()
  }
})

test('a dark reduced-motion palette follows appearance, commits on click-away and releases on resize', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.animations = false
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Spaces', exact: true }).click()
  const card = p.locator('.manager-card').first()
  const before = (await d.snapshot()).spaces[0].theme
  async function edit() {
    await card.locator('header').hover()
    const brush = card.getByRole('button', { name: /Edit theme for/ })
    const opened = d.app.waitForEvent('window')
    await brush.click()
    const panel = await opened
    await expect(panel.locator('.theme-editor')).toBeVisible()
    return panel
  }
  const panel = await edit()
  const editor = panel.getByRole('dialog', { name: 'Edit Theme' })
  await expect(panel.locator('.palette-window')).toHaveClass(/dark/)
  expect(await editor.evaluate((el) => el.getAnimations().length)).toBe(0)
  await d.snap(info.outputPath('dark-palette.png'), panel)
  if (process.platform === 'darwin') {
    const handle = await d.app.browserWindow(panel)
    try {
      await captureNative(handle, info.outputPath('dark-palette-panel.png'), true)
    } finally {
      await handle.dispose()
    }
  }
  const light = editor.getByRole('button', { name: 'Light', exact: true })
  await light.hover({ position: { x: 4, y: 12 } })
  await expect(light).not.toHaveAttribute('title')
  const hint = editor.getByRole('tooltip')
  await expect(hint).toHaveText('Light Appearance')
  const control = (await light.boundingBox())!
  const bubble = (await hint.boundingBox())!
  expect(Math.abs(bubble.x + bubble.width / 2 - control.x - 4)).toBeLessThan(1.5)
  expect(Math.abs(bubble.y - control.y - 28)).toBeLessThan(1.5)
  expect(bubble.height).toBe(44)
  await d.snap(info.outputPath('appearance-hint.png'), panel)
  await light.click()
  await expect(hint).toHaveCount(0)
  await expect(panel.locator('.palette-window')).not.toHaveClass(/dark/)
  await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('light')
  await editor.getByRole('slider', { name: 'Grain' }).press('End')
  await editor.getByRole('button', { name: 'Cycle noise texture' }).click()
  await expect(editor.getByRole('button', { name: 'Cycle noise texture' })).toHaveAttribute(
    'data-texture',
    'sand',
  )
  expect((await d.snapshot()).spaces[0].theme).toEqual(before)
  await p.mouse.click(48, 164)
  await expect.poll(() => panel.isClosed()).toBe(true)
  await expect.poll(async () => (await d.snapshot()).spaces[0].theme.overlay).toBe('sand')
  await expect(p.locator('.dismiss-layer.theme-layer')).toHaveCount(0)
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await d.snapshot()).spaces[0].theme).toEqual(before)
  expect((await d.snapshot()).settings.appearance).toBe('light')
  const reopened = await edit()
  await expect(reopened.locator('.palette-window')).not.toHaveClass(/dark/)
  const owner = await d.app.browserWindow(p)
  try {
    await owner.evaluate((w) => {
      const [width, height] = w.getSize()
      w.setSize(width - 16, height)
    })
    await expect.poll(() => reopened.isClosed()).toBe(true)
    await expect(p.locator('.dismiss-layer.theme-layer,.theme-editor')).toHaveCount(0)
  } finally {
    await owner.dispose()
  }
})
