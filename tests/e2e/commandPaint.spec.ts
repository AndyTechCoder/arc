import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newSpace, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { test, expect, mod, primary } from './browser'
import { nativeCaptureAvailable, windowPixel } from './windowCapture'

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
  // A tiny colored marker outside the sampled paths identifies the
  // page's own frame. Its renderer can present later than the controls.
  await d.guest(`(() => {
    document.documentElement.style.background = 'white'
    document.body.style.background = 'white'
    const marker = document.createElement('span')
    marker.style.cssText = 'position:fixed;right:6px;bottom:6px;width:4px;height:4px;background:#00c858'
    document.body.replaceChildren(marker)
  })()`)
  await d.guestKey('T', [primary])
  const panel = p.getByRole('dialog', { name: 'Command Bar' })
  await expect(panel).toBeVisible()
  await p.mouse.move(980, 90)
  const owner = await d.app.browserWindow(p)
  for (const [w, h] of [
    [1024, 640],
    [824, 550],
    [948, 598],
    [764, 576],
  ]) {
    if (w !== 1024) await owner.evaluate((win, size) => win.setSize(size.w, size.h), { w, h })
    await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([w, h])
    const shot = info.outputPath(w === 1024 ? 'shadow-on-white.png' : 'shadow-at-' + w + '.png')
    await expect
      .poll(() => panel.boundingBox())
      .toMatchObject({
        x: Math.max(22, (w - 766) / 2),
        y: h / 2 - 168.5,
        width: Math.min(766, w - 44),
      })
    const box = (await panel.boundingBox())!
    const row = (await panel.locator('.result.selected').boundingBox())!
    // A localhost toolbar can occupy the first 40 pt inside the card.
    // Its blue strip cannot be used to measure a shadow over white.
    const page = (await p.locator('.page-frame.active webview').boundingBox())!
    let profile: number[][] = []
    await expect
      .poll(async () => {
        await d.snap(shot)
        profile = await d.app.evaluate(
          ({ nativeImage }, { shot, box, viewport, page, row }) => {
            const picture = nativeImage.createFromPath(shot)
            const { width } = picture.getSize()
            const scale = width / viewport.w
            const pixels = picture.toBitmap()
            // The window server may still have the old, clipped frame even
            // after Chromium reports the new layout. Inspect the selected
            // row's two edges to identify the first resized frame. Measure
            // the shadow on that same frame, without polling its values.
            const marker =
              4 *
              (Math.floor((page.y + page.height - 8) * scale) * width +
                Math.floor((page.x + page.width - 8) * scale))
            if (!(pixels[marker + 1] - pixels[marker + 2] > 80)) return []
            const green = (y: number) =>
              pixels[4 * (Math.floor(y * scale) * width + Math.floor(width / 2)) + 1]
            if (
              green(row.y - 2) - green(row.y + 2) < 25 ||
              green(row.y + row.height + 2) - green(row.y + row.height - 2) < 25
            )
              return []
            const levels = (x: number, y: number, dx: number, dy: number) =>
              (dy === 1 ? [3, 12, 24, 48, 72, 96, 120] : [3, 12, 24, 48, 72, 96])
                .filter(
                  (dist) =>
                    x + dx * dist < page.x + page.width - 2 &&
                    y + dy * dist > page.y + 2 &&
                    y + dy * dist < page.y + page.height - 2,
                )
                .map((dist) => {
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
          { shot, box, viewport: { w }, page, row },
        )
        return profile.length
      })
      .toBe(3)
    // Arc 1.175 on white. Model its 44 pt falloff at 3, 12, 24, 48, 72
    // and 96 pt, plus 120 pt where the window has space below the bar.
    const targets = [
      [11.1, 8.5, 5.6, 2.1, 0.6, 0.1],
      [19.4, 16.1, 12, 5.6, 2.1, 0.6],
      [28, 24.9, 20.5, 12, 5.6, 2.1, 0.6],
    ]
    if (w === 1024) expect(profile.map((edge) => edge.length)).toEqual([6, 6, 7])
    for (const [edge, samples] of profile.entries()) {
      expect(samples.length).toBeGreaterThan(0)
      for (const [i, value] of samples.entries())
        expect(
          Math.abs(value - targets[edge][i]),
          'Shadow profile at ' + w + ' × ' + h + ' ' + JSON.stringify(profile),
        ).toBeLessThan(2.3)
    }
  }
  await owner.dispose()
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
  // The stepped Lilac palette's light tone at half intensity gives
  // (117.514, 119.766, 127.584), rounded once after blending.
  expect(initial).toBe('rgb(118, 120, 128)')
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
    await expect
      .poll(() =>
        field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]),
      )
      .toEqual([4, 9])
    // A Mac window capture can still show the first keystroke after
    // Chromium reports the full selection. Wait for the composed suffix,
    // keeping the same pixel count and color tolerance in every Space.
    await expect
      .poll(async () => {
        await d.snap(shot)
        const box = (await field.boundingBox())!
        return d.app.evaluate(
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
      })
      .toBeGreaterThan(320)
    await field.press('Escape')
    await expect(field).toHaveCount(0)
  }
})

test('Focus on a Space puts its name and symbol in one tile and keeps the typed search second', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.animations = false
  const [first, second] = data.spaces
  first.theme = {
    ...emptyTheme,
    colors: ['#671646', '#af5980'],
    accent: '#a03e83',
    palette: { shadedDark: '#aa327f', shaded: '#bc4c90', midTone: '#c167a4', tintedLight: '#ffd9e8' },
  }
  second.name = 'FINANCE'
  second.icon = 'symbol:heart'
  const third = newSpace('Finance and planning across ' + 'departments '.repeat(5), first.profileId)
  data.spaces.push(third)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await p.keyboard.press(mod + '+t')
  const field = p.getByRole('combobox')
  await field.pressSequentially('finan')
  await expect(field).toHaveValue('finan')
  const result = p.locator('.result.selected')
  await expect(result).toHaveText(/Focus on\s*FINANCE/)
  await expect(p.locator('.result').nth(1).locator('strong')).toHaveText('finan')
  await expect(result.locator('.result-trailing')).toHaveCount(0)
  await expect(result.locator('.target-glyph [data-symbol="heart"]')).toBeVisible()
  const boxes = await result.evaluate((el) => {
    const { x, y } = el.getBoundingClientRect()
    return [
      '.result-icon',
      '.target-row > strong',
      '.move-target',
      '.target-glyph',
      '.move-target strong',
    ].map((sel) => {
      const r = el.querySelector(sel)!.getBoundingClientRect()
      return { x: r.x - x, y: r.y - y, width: r.width, height: r.height }
    })
  })
  const [arrow, label, pill, icon, name] = boxes
  expect(arrow).toEqual({ x: 10, y: 11, width: 24, height: 24 })
  expect(label.x).toBe(42)
  expect(pill.y).toBe(11)
  expect(pill.height).toBe(24)
  expect(Math.abs(pill.x - 106.5)).toBeLessThan(5)
  expect(Math.abs(pill.width - 91)).toBeLessThan(6)
  expect(icon.x - pill.x).toBe(5.5)
  expect(name.x - icon.x).toBe(20)
  await d.snap(info.outputPath('focus-space.png'))
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    const session = await p.context().newCDPSession(p)
    try {
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: 1024,
        height: 640,
        mobile: false,
        deviceScaleFactor: 2,
      })
      await p.waitForFunction(() => devicePixelRatio === 2)
      if (process.platform === 'darwin') {
        const retina = await result.evaluate((row) => {
          const tile = row.querySelector('.move-target')!.getBoundingClientRect()
          return {
            offset: tile.x - row.getBoundingClientRect().x,
            width: tile.width,
            height: tile.height,
            top: tile.y - row.getBoundingClientRect().y,
          }
        })
        expect(Math.abs(retina.offset - 106.5)).toBeLessThan(2)
        expect(Math.abs(retina.width - 91)).toBeLessThan(3)
        expect(retina.height).toBe(24)
        expect(retina.top).toBe(11)
      }
      // Page.screenshot can reset emulated density to the host display's
      // scale. Capture the backing surface and check its physical size.
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 1024, height: 640, scale: 1 },
      })
      const bytes = Buffer.from(data, 'base64')
      await writeFile(info.outputPath('focus-space-2x.png'), bytes)
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([2048, 1280])
    } finally {
      await session.send('Emulation.clearDeviceMetricsOverride')
      await session.detach()
    }
  }
  await field.press('ArrowDown')
  await expect(result).toHaveText('finan')
  await field.press('ArrowUp')
  await expect(field).toHaveValue('Focus on FINANCE')
  await field.press('Enter')
  await expect(p.locator('.command')).toHaveCount(0)
  await expect(p.locator('.space-name').first()).toHaveText(second.name)
  await p.keyboard.press(mod + '+t')
  await field.fill('Finance and')
  await expect(result.locator('.target-glyph')).toHaveCount(0)
  await expect(result.locator('.move-target')).toContainText('Finance and')
  await result.click()
  await expect(p.locator('.space-name').first()).toContainText('Finance and')
})

test('the Command Bar softens a striped page while leaving the live content outside its bounds sharp', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(()=>{
    document.body.replaceChildren()
    document.body.style.background='transparent'
    document.documentElement.style.background='repeating-linear-gradient(90deg, black 0 8px,white 8px 16px)'
  })()`)
  await d.guestKey('T', [primary])
  const panel = p.getByRole('dialog', { name: 'Command Bar' })
  await expect(panel).toBeVisible()
  await p.mouse.move(980, 90)
  const shot = info.outputPath('striped.png')
  const box = (await panel.boundingBox())!
  // The guest and the shell have independent compositors. A 2× native
  // capture can still show the previous document even after the DOM and
  // animation checks settle. Require both the stripes and panel in a frame.
  const blur = async () => {
    await d.snap(shot)
    return d.app.evaluate(
      ({ nativeImage }, { shot, box }) => {
        const image = nativeImage.createFromPath(shot)
        const { width } = image.getSize()
        const scale = width / 1024,
          data = image.toBitmap()
        function sample(y: number) {
          const values: number[] = []
          for (let pt = 0; pt < 128; pt++) {
            const i = 4 * (Math.floor(y * scale) * width + Math.floor((box.x + 442 + pt) * scale))
            values.push(Math.round((data[i] + data[i + 1] + data[i + 2]) / 3))
          }
          return { min: Math.min(...values), max: Math.max(...values) }
        }
        return { inside: sample(box.y + 32), outside: sample(box.y - 52) }
      },
      { shot, box },
    )
  }
  // A manual per-view composite cannot apply the GPU's backdrop filter.
  // Check it in the window server and in the single-surface renderer.
  const nativePage = await p.locator('webview[data-native-page]').count()
  await expect
    .poll(async () => {
      const { inside, outside } = await blur()
      return {
        stripes: outside.max - outside.min > 190,
        darkPanel: inside.max < 100,
        smooth: (!nativeCaptureAvailable && !!nativePage) || inside.max - inside.min <= 3,
      }
    })
    .toEqual({ stripes: true, darkPanel: true, smooth: true })
  const balance = async () => {
    const [red, , blue] = await windowPixel(d, box.x + 500, box.y + 32)
    return red - blue
  }
  await d.guest("document.documentElement.style.background='#ff0000'")
  await expect.poll(balance).toBeGreaterThan(10)
  await d.guest("document.documentElement.style.background='#0000ff'")
  await expect.poll(balance).toBeLessThan(-10)
  await d.guest(
    "document.documentElement.style.background='linear-gradient(90deg, black 0 43%, white 43%)'",
  )
  const endpoints = async () => {
    const dark = await windowPixel(d, box.x + 320, box.y + 32)
    const light = await windowPixel(d, box.x + 620, box.y + 32)
    // The dark side of the Arc reference is 21–23. The same material
    // rises to 45–48 over white. Both must hold in the same live card.
    return Math.max(...dark.map((v) => Math.abs(v - 21)), ...light.map((v) => Math.abs(v - 46)))
  }
  await expect.poll(endpoints).toBeLessThanOrEqual(2)
  await d.snap(info.outputPath('dark-over-black-and-white.png'))
  await expect(panel.getByRole('combobox')).toBeFocused()
})

test('the Command Bar insertion point follows native character boundaries and yields to selections', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.keyboard.press(mod + '+t')
  const field = p.getByRole('combobox')
  const point = p.locator('.command-caret')
  await field.fill('finan')
  // A local address initially selects its suggested suffix. Dismiss
  // only that range before measuring the insertion point at character 5.
  await expect(field).toHaveValue('finance.yahoo.com')
  await expect(point).toBeHidden()
  await field.press('Backspace')
  await expect(field).toHaveValue('finan')
  await expect(point).toBeVisible()
  await expect(field).toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)')
  expect(await point.boundingBox()).toMatchObject({ width: 2, height: 21 })
  const atCaret = () =>
    field.evaluate((el: HTMLInputElement) => {
      const marker = el.parentElement!.querySelector('.command-caret')!.getBoundingClientRect()
      const hit = document.caretPositionFromPoint(marker.x + 0.5, marker.y + 10)
      return hit?.offsetNode === el ? hit.offset : -1
    })
  await expect.poll(atCaret).toBe(5)
  await d.snap(info.outputPath('command-caret.png'))
  // A single edit can dispatch input, scrolling and selection changes
  // before the next paint. Only the last insertion point will be visible.
  const reads = await field.evaluate(async (el: HTMLInputElement) => {
    const bounds = el.getBoundingClientRect
    let layouts = 0
    el.getBoundingClientRect = function () {
      layouts++
      return bounds.call(this)
    }
    try {
      for (const pos of [4, 2, 0, 1, 5]) {
        el.setSelectionRange(pos, pos)
        el.dispatchEvent(new Event('selectionchange'))
      }
      el.dispatchEvent(new Event('scroll'))
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      return layouts
    } finally {
      Reflect.deleteProperty(el, 'getBoundingClientRect')
    }
  })
  expect(reads).toBe(1)
  await expect.poll(atCaret).toBe(5)
  await field.press('ArrowLeft')
  await expect.poll(atCaret).toBe(4)
  await field.press('Shift+ArrowLeft')
  await expect(point).toBeHidden()
  await field.press('ArrowLeft')
  await expect.poll(atCaret).toBe(3)
  await field.press(mod + '+a')
  await expect(point).toBeHidden()
  const long = 'wide words '.repeat(24)
  await field.fill(long)
  await expect(field).toHaveValue(long)
  await expect.poll(atCaret).toBe(264)
  // A narrow final glyph leaves less than one point of tolerance
  // once the inner text control rounds its scroll offset.
  for (const suffix of ['\u2009', '\u202f', 'i', ' .']) {
    await field.fill(long + suffix)
    await expect.poll(atCaret).toBe(long.length + suffix.length)
  }
  await field.press(process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home')
  await expect.poll(atCaret).toBe(0)
  await p.emulateMedia({ forcedColors: 'active' })
  await expect(point).toBeHidden()
  await expect(field).not.toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)')
})

test('the dark Command Bar keeps its top edge, hairlines and first row as the window and results change', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const win = await d.app.browserWindow(p)
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await p.mouse.move(90, 445)
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await p.keyboard.press(mod + '+t')
  const bar = p.getByRole('dialog', { name: 'Command Bar' })
  await expect(p.locator('.command-layer')).toHaveClass(/bar-dark/)
  const row = bar.locator('.result.selected')
  // An odd width leaves half a point on one side at 1× and neither at 2×.
  const scale = await p.evaluate(() => devicePixelRatio)
  const x = scale < 1.5 ? 117 : 117.5
  for (const height of [520, 684]) {
    await win.evaluate((w, h) => w.setContentSize(1001, h), height)
    await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([1001, height])
    const y = height / 2 - 168.5
    await expect.poll(() => bar.boundingBox()).toEqual({ x, y, width: 766, height: 328 })
    expect(await row.boundingBox()).toEqual({ x: x + 10, y: y + 70, width: 746, height: 46 })
  }
  await win.dispose()

  // This Space has no active page. Capture the renderer directly to count
  // physical pixels without any scaling by the window server.
  if (scale === 1 || scale === 2) {
    const file = info.outputPath('dark-command-frame.png')
    await p.screenshot({ path: file, animations: 'disabled' })
    const lines = await d.app.evaluate(
      ({ nativeImage }, { file, x, scale }) => {
        const image = nativeImage.createFromPath(file)
        const width = image.getSize().width
        const data = image.toBitmap()
        const green = (a: number, b: number) => data[(width * b + a) * 4 + 1]
        const middle = Math.floor(width / 2)
        const top = Math.round(173.5 * scale)
        const left = x * scale
        const separator = top + 64 * scale - 1
        return {
          outside: [green(middle, top - 1), green(left, top + 40 * scale)],
          inside: [green(middle, top), green(left + 1, top + 40 * scale)],
          divider: [separator - 1, separator, separator + 1].map((y) => green(middle, y)),
        }
      },
      { file, x, scale },
    )
    for (const level of lines.outside) expect(level).toBeLessThan(9)
    for (const level of lines.inside) expect(level).toBeGreaterThan(65)
    const [above, line, below] = lines.divider
    expect(line - Math.max(above, below)).toBeGreaterThan(16)
  }
  const input = bar.locator('input')
  await input.fill('git')
  await input.press('Tab')
  await input.fill('test repo')
  await expect(bar.locator('.scope')).toHaveText('GitHub')
  await expect(bar.locator('.result')).toHaveCount(1)
  // The card dips and springs back as the site scope appears. Measure
  // its resting position once that animation has actually completed.
  await bar.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((a) => a.finished))
  })
  expect(await row.boundingBox()).toEqual({ x: x + 10, y: 243.5, width: 746, height: 46 })
  expect(await bar.boundingBox()).toMatchObject({ x, y: 173.5, width: 766 })
})

test('Retina New Tab lines up long and short tab titles without moving the switch arrows', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.devLocalhost = false
  const space = data.spaces[0]
  space.pinned = []
  data.items = {}
  const titles = [
    'Gmail: Secure, AI-Powered Email for Everyone | Google Workspace',
    'YouTube',
    'Gentle message to human - Claude',
    'GitHub · Change is constant. GitHub keeps you ahead. · GitHub · GitHub',
  ]
  for (const [i, title] of titles.entries()) {
    const item = openTab(
      data,
      'https://site' + i + '.example/',
      { spaceId: space.id, zone: 'favorites' },
      title,
      false,
    )
    item.name = title
    item.lastActive = Date.now() - 5000 * (i + 1)
  }
  openTab(data, d.url, { spaceId: space.id, zone: 'today' })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.evaluate(
    (profileId) =>
      window.arc.request('visit', {
        profileId,
        page: { url: 'https://youtube.com/c/thebrowsercompany', title: 'The Browser Company' },
        count: true,
        transition: 'typed',
      }),
    space.profileId,
  )
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const session = await p.context().newCDPSession(p)
  try {
    await session.send('Emulation.setDeviceMetricsOverride', {
      mobile: false,
      width: 1024,
      height: 690,
      deviceScaleFactor: 2,
    })
    await p.locator('.sidebar .side-row.new-tab').click()
    const bar = p.getByRole('dialog', { name: 'Command Bar' })
    const headings = bar.locator('.result-tab + .result-main strong')
    await expect(headings).toHaveText(titles)
    const infoButton = bar.getByRole('button', { name: 'About Search Suggestions' })
    await expect(infoButton).toHaveCSS('color', 'rgba(255, 255, 255, 0.5)')
    await expect(infoButton.locator('svg')).toHaveCSS('stroke-width', '2.25px')
    const levels = await bar.evaluate((el) => {
      const row = el.querySelector('.result:not(.selected):has(.result-tab)')!
      const color = (selector: string) => getComputedStyle(row.querySelector(selector)!).color
      return {
        label: color('.result-main strong'),
        action: color('.result-trailing'),
        arrow: color('.result-arrow'),
        background: getComputedStyle(row.querySelector('.result-arrow')!).backgroundColor,
        hint: getComputedStyle(el.querySelector('input')!, '::placeholder').color,
      }
    })
    expect(levels).toEqual({
      label: 'rgba(255, 255, 255, 0.8)',
      action: 'rgba(255, 255, 255, 0.33)',
      arrow: 'rgba(255, 255, 255, 0.66)',
      background: 'rgba(255, 255, 255, 0.05)',
      hint: 'rgba(255, 255, 255, 0.55)',
    })
    const field = bar.locator('input')
    await expect(field).toBeFocused()
    const history = bar
      .locator('.result-history + .result-main')
      .filter({ hasText: 'The Browser Company' })
    await expect(history).toHaveText('The Browser Company — youtube.com/c/thebrowsercompany')
    const glass = bar.locator('.command-leading')
    const card = (await bar.boundingBox())!
    const infoBox = (await infoButton.boundingBox())!
    expect([infoBox.x - card.x, infoBox.y - card.y, infoBox.width, infoBox.height]).toEqual([
      720, 20, 24, 24,
    ])
    const symbols = bar.locator('.result-arrow')
    await expect(symbols).toHaveCount(titles.length)
    const tiles = bar.locator('.result-icon.result-tab')
    await expect(tiles).toHaveCount(titles.length)
    for (let i = 0; i < titles.length; i++) {
      await expect(tiles.nth(i)).toHaveCSS('border-radius', '4px')
      await expect(symbols.nth(i)).toHaveCSS('border-radius', '4px')
      const mark = (await symbols.nth(i).locator('path').boundingBox())!
      // Center the shaft half a point below the tile's midpoint. Keeping
      // the same offset on unselected rows prevents a jump on ArrowDown.
      const mid = mark.y + mark.height / 2 - card.y
      expect(mid).toBeCloseTo(93.5 + 50 * i, 1)
      expect(mark.x + mark.width / 2 - card.x).toBeCloseTo(731, 1)
      const row = (await symbols.nth(i).boundingBox())!
      expect([row.x - card.x, row.y - card.y, row.width, row.height]).toEqual([719, 81 + 50 * i, 24, 24])
      expect((await headings.nth(i).boundingBox())!.x - card.x).toBe(52)
    }
    const detail = history.locator('.result-detail')
    expect((await history.locator('strong').boundingBox())!.x - card.x).toBe(52)
    if (process.platform === 'darwin') {
      await expect(bar.locator('.result-trailing').first()).toHaveCSS('font-weight', '490')
      // Measure the address independently of its brighter title. The 2×
      // recording's first and last ink lie at x = 392 and x = 866.
      await expect(detail).toHaveCSS('margin-left', '0.5px')
      await expect(detail).toHaveCSS('opacity', '0.39')
      const address = (await detail.boundingBox())!
      expect(Math.abs(address.x + address.width - card.x - 433.5)).toBeLessThan(2)
      const icon = glass.locator('[data-system-symbol="commandGlass"]')
      const box = (await icon.boundingBox())!
      expect([box.x - card.x, box.y - card.y, box.width, box.height]).toEqual([26, 25.5, 12, 12])
      const widths = await headings.evaluateAll((els) =>
        els.map((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          return range.getBoundingClientRect().width
        }),
      )
      // The reference uses 13 pt SF. Allow a small advance variation
      // between macOS releases without losing a character at the edge.
      for (const [i, width] of [411, 52, 217, 445].entries())
        expect(Math.abs(widths[i] - width)).toBeLessThan(3)
    }
    const shot = await session.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
    await writeFile(info.outputPath('retina-command-tabs.png'), Buffer.from(shot.data, 'base64'))
    await field.press('ArrowDown')
    await expect(bar.locator('.result.selected')).toContainText('YouTube')
    await expect(symbols.nth(1)).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(bar.locator('.result.selected .result-trailing')).toHaveCSS(
      'color',
      'rgb(255, 255, 255)',
    )
    await expect(bar.locator('.result .result-trailing').first()).toHaveCSS(
      'color',
      'rgba(255, 255, 255, 0.33)',
    )
    await field.press('Escape')
    await expect(bar).toHaveCount(0)
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
})
