import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

async function loadFixtures(d: Desktop, count: number) {
  const paths: string[] = []
  for (let n = 1; n <= count; n++) {
    const path = join(d.profile, 'local-' + n)
    await mkdir(path)
    paths.push(path)
    await writeFile(
      join(path, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'Atlas ' + n,
        version: '1.0.0',
        action: { default_popup: 'open.html' },
      }),
    )
    await writeFile(
      join(path, 'open.html'),
      '<style>body{margin:0;width:268px;height:184px}</style><h1>Map ' + n + '</h1>',
    )
  }
  await d.app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()!] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, paths)
  await d.page.evaluate(async (n) => {
    const { data } = await window.arc.request('bootstrap', undefined)
    for (let i = 0; i < n; i++)
      await window.arc.request('extensions', { profileId: data.profiles[0].id, op: 'add' })
  }, count)
}

test('sidebar pins move between the field, a balanced grid and a narrowing toolbar', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await loadFixtures(d, 4)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const field = p.locator('.sidebar .address')
  const pins = field.locator('.extension-pin')
  const grid = p.locator('.extension-grid')
  const actions = field.locator('.url-actions')
  await field.hover()
  await field.locator('.site-trigger').click()
  const card = p.locator('.site-card')
  const pin = async (n: number) => {
    const button = card.getByRole('button', { name: 'Pin Atlas ' + n })
    await card.getByRole('button', { name: 'Atlas ' + n, exact: true }).hover()
    await button.click()
    await expect(card.getByRole('button', { name: 'Unpin Atlas ' + n })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  }
  for (let n = 1; n <= 3; n++) await pin(n)
  await expect(pins).toHaveCount(3)
  expect(
    await actions.locator('.icon-btn').evaluateAll((items) =>
      items.map((item) => {
        const r = item.getBoundingClientRect()
        return [r.x, r.width, r.height]
      }),
    ),
  ).toEqual([74, 102, 130, 158, 186].map((x) => [x, 30, 30]))
  await pin(4)
  await expect(grid.locator('button')).toHaveCount(4)
  await card.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect(pins).toHaveCount(0)
  const last = grid.getByRole('button', { name: 'Atlas 4' })
  expect(await last.boundingBox()).toMatchObject({
    x: 173,
    width: 47,
    height: 28,
    y: (await field.boundingBox())!.y + 44,
  })
  await d.snap(info.outputPath('extension-grid.png'))
  const separator = p.getByRole('separator', { name: 'Resize Sidebar' })
  for (let i = 0; i < 3; i++) await separator.press('Shift+ArrowRight')
  await expect(pins).toHaveCount(4)
  await expect(grid).toHaveCount(0)
  await p.locator('.side-row.current').hover()
  await expect(actions).toHaveCSS('opacity', '1')
  await d.snap(info.outputPath('extension-pins.png'))
  await p.mouse.move(730, 636)
  await expect(actions).toHaveCSS('pointer-events', 'none')
  await expect(actions).toHaveCSS('opacity', '0')
  await field.hover()
  const pending = d.app.waitForEvent('window')
  await pins.nth(1).click()
  const popup = await pending
  await expect(popup.locator('h1')).toHaveText('Map 2')
  await popup.close()
  await p.evaluate(() => window.arc.request('command', { id: 'toolbar' }))
  await expect(grid).toHaveCount(0)
  const top = p.locator('.normal-toolbar .bar-pins .extension-pin')
  await expect(top).toHaveCount(4)
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(800, 640))
  await win.dispose()
  await expect(top).toHaveCount(2)
  await expect(top.first()).toHaveAccessibleName('Atlas 3')
  await expect(top.last()).toHaveAccessibleName('Atlas 4')
  await d.snap(info.outputPath('extension-toolbar.png'))
  await pick(d, top.last(), ['Unpin from Toolbar'])
  await expect(top.last()).toHaveAccessibleName('Atlas 3')
  await expect.poll(async () => (await d.snapshot()).profiles[0].pinnedExtensions?.length).toBe(3)
  const profile = (await d.snapshot()).profiles[0]
  await p.evaluate(
    ({ profileId, id }) => window.arc.request('extensions', { op: 'remove', id, profileId }),
    { profileId: profile.id, id: profile.pinnedExtensions![2] },
  )
  await expect.poll(async () => (await d.snapshot()).profiles[0].pinnedExtensions?.length).toBe(2)
  await expect(top.last()).toHaveAccessibleName('Atlas 2')
})
