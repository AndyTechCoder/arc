import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newSpace } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { test, expect, mod } from './browser'

test('Command Bar shadow falls further below the card and fades across the white page', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'light'
  })
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(
    'document.documentElement.style.background="white";document.body.replaceChildren();document.body.style.background="white"',
  )
  await p.keyboard.press(mod + '+t')
  const panel = p.getByRole('dialog', { name: 'Command Bar' })
  await expect(panel).toBeVisible()
  await p.mouse.move(980, 90)
  const shot = info.outputPath('shadow-on-white.png')
  await d.snap(shot)
  const box = (await panel.boundingBox())!
  const profile = await d.app.evaluate(
    ({ nativeImage }, { shot, box }) => {
      const picture = nativeImage.createFromPath(shot)
      const { width } = picture.getSize()
      const scale = width / 1024
      const pixels = picture.toBitmap()
      const levels = (x: number, y: number, dx: number, dy: number) =>
        (dy === 1 ? [3, 12, 24, 48, 72, 96, 120] : [3, 12, 24, 48, 72, 96]).map((dist) => {
          let total = 0
          for (let v = -5; v <= 5; v++) {
            const i = Math.floor(scale * (x + dx * dist + dy * v))
            const j = Math.floor(scale * (y + dy * dist + dx * v))
            const at = (j * width + i) * 4
            total += pixels[at] + pixels[at + 1] + pixels[at + 2]
          }
          return Math.round(1000 * (1 - total / (255 * 33))) / 10
        })
      const { x, y, width: w, height: h } = box
      return [
        levels(x + w / 2, y, 0, -1),
        levels(x + w, y + h / 2, 1, 0),
        levels(x + w / 2, y + h, 0, 1),
      ]
    },
    { shot, box },
  )
  // Arc 1.175 on white. Model its 44 pt falloff at 3, 12, 24, 48, 72
  // and 96 pt, plus 120 pt where the window has space below the bar.
  const targets = [
    [11.1, 8.5, 5.6, 2.1, 0.6, 0.1],
    [19.4, 16.1, 12, 5.6, 2.1, 0.6],
    [28, 24.9, 20.5, 12, 5.6, 2.1, 0.6],
  ]
  for (const [edge, samples] of profile.entries())
    for (const [i, value] of samples.entries())
      expect(
        Math.abs(value - targets[edge][i]),
        'Shadow profile ' + JSON.stringify(profile),
      ).toBeLessThan(2.3)
})

test('a selected autocomplete suffix and manual selection use the same visible fill in a dark window', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(p.locator('.app')).toHaveClass(/dark/)
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command-input input')
  await field.pressSequentially('twit')
  await expect(field).toHaveValue('twitch.tv')
  const selected = () => field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])
  await expect.poll(selected).toEqual([4, 9])
  const fill = () => field.evaluate((el) => getComputedStyle(el, '::selection').backgroundColor)
  const initial = await fill()
  expect(initial).toBe('rgb(117, 119, 128)')
  await d.snap(info.outputPath('completion-dark.png'))
  await field.press(mod + '+a')
  await expect.poll(selected).toEqual([0, 9])
  expect(await fill()).toBe(initial)
  await d.snap(info.outputPath('selection-dark.png'))
})

test('black, graphite and gold Spaces use a separate selection color even over a light sidebar', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.animations = false
  const [black, grey] = data.spaces
  black.theme = { ...emptyTheme, colors: ['#000000'], accent: '#000000' }
  grey.theme = { ...emptyTheme, colors: ['#1c1c1c'], accent: '#1c1c1c' }
  const gold = newSpace('Gold', black.profileId, {
    ...emptyTheme,
    appearance: 'light',
    colors: ['#f8d558', '#a4f454'],
    accent: '#ac8212',
    palette: { shadedDark: '#6f5600', shaded: '#e9b300', midTone: '#e9b300', tintedLight: '#fcedbc' },
  })
  data.spaces.push(gold)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  for (const space of data.spaces) {
    if (space !== black) {
      await p.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
      await expect(p.locator('.space-name').first()).toHaveText(space.name)
    }
    await p.keyboard.press(mod + '+t')
    const field = p.locator('.command-input input')
    await field.pressSequentially('twit')
    await expect(field).toHaveValue('twitch.tv')
    const selected = await field.evaluate((el) => getComputedStyle(el, '::selection').backgroundColor)
    expect(selected).toBe(space === gold ? 'rgb(126, 119, 94)' : 'rgb(120, 120, 120)')
    const row = p.locator('.result.selected')
    await expect(row).toBeVisible()
    expect(await row.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(selected)
    await expect(field).toHaveCSS('color', 'rgb(230, 231, 233)')
    const shot = info.outputPath('selection-' + space.name + '.png')
    await d.snap(shot)
    // Check the composited suffix too. A transparent selection can yield
    // different colors over the sidebar and the live site underneath it.
    const box = (await field.boundingBox())!
    const matches = await d.app.evaluate(
      ({ nativeImage }, { shot, box, target }) => {
        const image = nativeImage.createFromPath(shot)
        const scale = image.getSize().width / 1024
        const area = image.crop({
          x: Math.round(box.x * scale),
          y: Math.round(box.y * scale),
          width: Math.round(140 * scale),
          height: Math.round(box.height * scale),
        })
        const pixels = area.toBitmap()
        let count = 0
        for (let i = 0; i < pixels.length; i += 4) {
          if (target.every((v, c) => Math.abs(pixels[i + 2 - c] - v) <= 4)) count++
        }
        return count / (scale * scale)
      },
      { shot, box, target: space === gold ? [125, 119, 97] : [119, 119, 119] },
    )
    expect(matches).toBeGreaterThan(320)
    await field.press('Escape')
    await expect(field).toHaveCount(0)
  }
})
