import { test, expect, type Desktop } from './browser'
import { captureNative } from './windowCapture'
import { boostFrame, boostPosition } from '../../src/shared/boostPanel'

test.use({ boostWindow: true })

async function setup(d: Desktop) {
  await d.skip()
  const p = d.page
  const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const owner = await d.app.browserWindow(p)
  await owner.evaluate(
    (win, work) => win.setBounds({ x: work.x + 12, y: work.y + 35, width: 800, height: 564 }),
    area,
  )
  await d.open()
  await d.ready('Hotel de Russie')
  const host = await owner.evaluate((w) => w.getContentBounds())
  await owner.dispose()
  const open = async () => {
    await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
    const opening = d.app.waitForEvent('window')
    await p.getByRole('button', { name: 'New Boost' }).click()
    return opening
  }
  const panel = await open()
  const editor = panel.getByRole('dialog', { name: 'Boost Editor' })
  await expect(editor).toBeVisible()
  const handle = await d.app.browserWindow(panel)
  const bounds = () => handle.evaluate((w) => w.getContentBounds())
  const expected = boostFrame(area, boostPosition(host), 'palette')!
  await expect.poll(bounds).toEqual(expected.frame)
  await expect
    .poll(() => editor.evaluate((el) => Math.round(el.getBoundingClientRect().width)))
    .toBe(183)
  return { panel, editor, handle, bounds, host, area, expected }
}

import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'

test('Advanced popover under actual AppKit menu and neutral labels at both scales', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const { panel, editor, handle } = await setup(d)
  const fixture = join(d.profile, 'advanced_menu.node')
  execFileSync('xcrun', [
    'clang',
    '-fobjc-arc',
    '-DNAPI_VERSION=8',
    '-I',
    createRequire(import.meta.url)('node-api-headers').include_dir,
    '-bundle',
    '-undefined',
    'dynamic_lookup',
    '-framework',
    'AppKit',
    'scripts/advanced-menu.m',
    '-o',
    fixture,
  ])
  const menu = (on: boolean) =>
    d.app.evaluate(
      (_e, { fixture, on }) => {
        const req = process.getBuiltinModule('node:module')!.createRequire(fixture)
        return req(fixture).watch(on) as string
      },
      { fixture, on },
    )
  try {
    await editor.getByLabel('Advanced color controls').click()
    const fly = editor.locator('.advanced-colors')
    await expect.poll(() => fly.boundingBox()).toEqual({ x: 13, y: 271, width: 224, height: 206 })
    await captureNative(handle, info.outputPath('neutral-native.png'), true)
    await menu(true)
    await editor.locator('.boost-title').click()
    await expect.poll(() => menu(false)).not.toBe('')
    console.log('TRACKED ADVANCED', await menu(false))
    await expect(fly).toBeVisible()
    await expect(editor.locator('.boost-title')).toHaveAttribute('aria-expanded', 'false')
    await expect(panel.locator('body')).toHaveClass(/boost-material/)
    const session = await panel.context().newCDPSession(panel)
    try {
      for (const chart of [false, true])
        for (const scale of [1, 2]) {
          await session.send('Emulation.setDeviceMetricsOverride', {
            width: chart ? 900 : 250,
            height: chart ? 1440 : 588,
            mobile: false,
            deviceScaleFactor: scale,
          })
          await panel.waitForFunction((s) => devicePixelRatio === s, scale)
          if (chart && scale === 1)
            await panel.evaluate(() => {
              const table = document.createElement('div')
              table.style.cssText =
                'pointer-events:none;position:fixed;inset:0;display:grid;grid-template-columns:repeat(6,150px);grid-auto-rows:20px;align-content:start;z-index:8000'
              const sample = document.querySelector<HTMLElement>('.advanced-colors label')!
              const css = getComputedStyle(sample)
              for (const label of ['Contrast', 'Brightness', 'Original Saturation'])
                for (let weight = 430; weight <= 580; weight += 10)
                  for (const stroke of [0, 0.075, 0.15])
                    for (const tracking of [-0.08, 0, 0.08]) {
                      const cell = document.createElement('div')
                      cell.style.cssText =
                        'background:#f0f0f2;height:20px;padding:2px 0 0 10px;overflow:hidden;white-space:nowrap;line-height:15px;'
                      cell.style.color = css.color
                      cell.style.fontFamily = css.fontFamily
                      cell.style.fontSize = css.fontSize
                      cell.style.letterSpacing = tracking + 'px'
                      cell.style.fontWeight = String(weight)
                      cell.style.webkitTextStrokeWidth = stroke + 'px'
                      cell.textContent = label
                      table.append(cell)
                    }
              document.querySelector('.app')!.append(table)
            })
          await panel.evaluate(
            () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          )
          const { data } = await session.send('Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
          })
          await writeFile(
            info.outputPath((chart ? 'neutral-labels' : 'neutral-controls') + '-' + scale + 'x.png'),
            Buffer.from(data, 'base64'),
          )
        }
    } finally {
      await session.send('Emulation.clearDeviceMetricsOverride')
      await session.detach()
    }
  } finally {
    await handle.dispose()
  }
})
