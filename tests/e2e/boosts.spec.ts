import { writeFile } from 'node:fs/promises'
import { test, expect, mod, type Desktop } from './browser'
import { windowPixel } from './windowCapture'
import { sampleBoostLabels } from './boostLabels'

// Average 112 repetitions of the same 4 pt pattern. The backing store
// may have one or two pixels per point. A screen-sized capture includes
// the panel's offset, while the 2x diagnostic contains only the panel.
async function checkWheelGrid(d: Desktop, file: string, whole = false) {
  const result = await d.app.evaluate(
    ({ nativeImage }, { file, whole }) => {
      const image = nativeImage.createFromPath(file)
      const { width } = image.getSize()
      const pixels = image.toBitmap()
      const scale = width / (whole ? 1024 : 183)
      const x0 = (whole ? 831 : 0) + 40
      const y0 = (whole ? 42 : 0) + 80
      const pitch = scale * 4
      const tile = Array(pitch * pitch).fill(0) as number[]
      for (let y = 0; y < 32 * scale; y++) {
        for (let x = 0; x < 56 * scale; x++) {
          const i = 4 * (width * (y0 * scale + y) + x0 * scale + x)
          tile[(y % pitch) * pitch + (x % pitch)] += pixels[i + 1] / 112
        }
      }
      const paper = Math.max(...tile)
      let sum = 0,
        sx = 0,
        sy = 0
      tile.forEach((value, i) => {
        const weight = Math.max(0, paper - value - 0.8)
        sum += weight
        sx += weight * ((i % pitch) + 0.5)
        sy += weight * (Math.floor(i / pitch) + 0.5)
      })
      // Eight-point squares span complete dot cells, away from the handles.
      const level = (left: number, top: number) => {
        let gray = 0
        for (let y = 0; y < 8 * scale; y++)
          for (let x = 0; x < 8 * scale; x++) {
            const i =
              width * ((top + (whole ? 42 : 0)) * scale + y) + (left + (whole ? 831 : 0)) * scale + x
            gray += pixels[4 * i + 1]
          }
        return gray / (8 * scale) ** 2
      }
      // "My Boost" in the header, excluding both controls and the disclosure symbol.
      let area = 0,
        tx = 0,
        ty = 0
      for (let y = 8 * scale; y < 34 * scale; y++)
        for (let x = 45 * scale; x < 116 * scale; x++) {
          const i = width * ((whole ? 42 * scale : 0) + y) + (whole ? 831 * scale : 0) + x
          const a = (245 - pixels[4 * i + 1]) / 216
          area += a
          tx += (x + 0.5) * a
          ty += (y + 0.5) * a
        }
      return {
        title: { x: tx / area / scale, y: ty / area / scale, area: area / scale ** 2 },
        x: sx / sum / scale,
        y: sy / sum / scale,
        ink: sum / scale ** 2,
        paper: [level(38, 118), level(78, 118), level(40, 168), level(142, 168), level(120, 80)],
      }
    },
    { file, whole },
  )
  expect(Math.abs(result.x - 1.72)).toBeLessThan(0.3)
  expect(Math.abs(result.y - 1.67)).toBeLessThan(0.3)
  expect(Math.abs(result.ink / 25.65 - 1)).toBeLessThan(0.27)
  if (process.platform === 'darwin') {
    expect(Math.abs(result.title.x - 79.46)).toBeLessThan(0.85)
    expect(Math.abs(result.title.y - 21.18)).toBeLessThan(0.75)
    expect(Math.abs(result.title.area / 201.31 - 1)).toBeLessThan(0.09)
  }
  const reference = [249.87, 244.25, 251.52, 248.45, 245.65]
  result.paper.forEach((v, i) => expect(Math.abs(v - reference[i])).toBeLessThan(1.7))
}

test('Boost wheel, fonts, Zap, CSS, and per-site enablement survive restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(()=>{
    const swatch=document.createElement("span")
    swatch.id='swatch'
    swatch.style.cssText='padding:5px;background:white;color:black'
    swatch.textContent='Local colors'
    document.body.append(swatch)
    for(const tag of ["i","span"]) {
      const symbol=document.createElement(tag)
      symbol.className=tag==="i"?"glyph":"material-symbols-outlined"
      symbol.style.fontFamily="LocalTestIcon"
      symbol.textContent="x"
      document.body.append(symbol)
    }
    const photo=new Image(15,15)
    photo.src='data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15"><rect width="15" height="15" fill="red"/></svg>'
    document.body.append(photo)
  })()`)
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.getByRole('dialog', { name: 'Boost Editor' })
  await expect(panel).toBeVisible()
  await d.snap(info.outputPath('boost.png'))
  expect(await panel.boundingBox()).toMatchObject({ width: 183, height: 588, x: 831 })
  await checkWheelGrid(d, info.outputPath('boost.png'), true)
  const glyphs = await panel.evaluate((editor) =>
    [...editor.querySelectorAll('.boost-wide')].map((button) => {
      const shape = button.lastElementChild!.getBoundingClientRect()
      return shape.x + shape.width / 2 - editor.getBoundingClientRect().x
    }),
  )
  expect(Math.abs(glyphs[0] - 145.8)).toBeLessThan(0.6)
  expect(Math.abs(glyphs[1] - 144.2)).toBeLessThan(0.6)
  const fonts = panel.locator('.boost-fonts button')
  expect(
    await fonts.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))),
  ).toEqual([
    'System',
    'Helvetica Neue',
    'Avenir',
    'Futura',
    'DIN Alternate',
    'Arial Rounded MT Bold',
    'PT Mono',
    'Courier',
    'Times New Roman',
    'Charter',
    'Baskerville',
    'Hoefler Text',
    'Palatino',
    'Chalkboard',
    'SignPainter',
    'Snell Roundhand',
    'Papyrus',
    'Apple Chancery',
    'Luminari',
    'Wingdings',
  ])
  if (process.platform === 'darwin') {
    await expect(panel.locator('[data-system-symbol]')).toHaveCount(8)
  }
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    const session = await p.context().newCDPSession(p)
    try {
      if (process.env.ARC_DETAIL_SAMPLES === '1') await sampleBoostLabels(p, session, info, 1)
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: 1024,
        height: 640,
        mobile: false,
        deviceScaleFactor: 2,
      })
      await p.waitForFunction(() => devicePixelRatio === 2)
      // A clipped CDP capture can transiently size the viewport to the
      // 183 pt panel and move its right inset from 10 to the 6 pt minimum.
      // Measure the real composition, then crop the resulting pixels.
      const { data } = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
      })
      const crop = await d.app.evaluate(({ nativeImage }, data) => {
        const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64'))
        return image.crop({ x: 1662, y: 84, width: 366, height: 1176 }).toPNG().toString('base64')
      }, data)
      const image = Buffer.from(crop, 'base64')
      expect(await panel.boundingBox()).toMatchObject({ x: 831, y: 42 })
      await writeFile(info.outputPath('boost-2x.png'), image)
      await checkWheelGrid(d, info.outputPath('boost-2x.png'))
      if (process.env.ARC_DETAIL_SAMPLES === '1') await sampleBoostLabels(p, session, info, 2)
      expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([366, 1176])
    } finally {
      await session.send('Emulation.clearDeviceMetricsOverride')
      await session.detach()
    }
  }
  const wheel = panel.locator('.boost-wheel')
  await wheel.click({ position: { x: 73, y: 20 } })
  await expect
    .poll(() => d.guest('getComputedStyle(document.getElementById("swatch")).backgroundColor'))
    .not.toBe('rgb(255, 255, 255)')
  expect(await d.guest('getComputedStyle(document.querySelector("img")).filter')).toBe('none')
  expect(await d.guest('getComputedStyle(document.documentElement).filter')).toBe('none')
  await panel.getByLabel('Advanced color controls').click()
  await d.snap(info.outputPath('boost-advanced.png'))
  await panel.getByLabel('Advanced color controls').click()
  const fontOfBody = () => d.guest<string>('getComputedStyle(document.body).fontFamily')
  const original = await fontOfBody()
  expect(original).toContain('Georgia')
  const mono = panel.getByRole('button', { name: 'PT Mono', exact: true })
  await mono.click()
  await expect.poll(fontOfBody).toMatch(/^"PT Mono"/)
  await expect(mono).toHaveAttribute('aria-pressed', 'true')
  expect(
    await d.guest(
      'Array.from(document.querySelectorAll(".glyph,.material-symbols-outlined"), el => getComputedStyle(el).fontFamily)',
    ),
  ).toEqual(['LocalTestIcon', 'LocalTestIcon'])
  await mono.click()
  await expect.poll(fontOfBody).toBe(original)
  await expect(mono).toHaveAttribute('aria-pressed', 'false')
  await panel.getByRole('button', { name: 'Avenir', exact: true }).click()
  await expect.poll(fontOfBody).toMatch(/^Avenir/)
  const originalHeight = (await p.locator('webview').boundingBox())!.height
  await panel.getByRole('button', { name: 'Zap', exact: true }).click()
  const shelf = p.locator('.zap-shelf')
  const veil = p.locator('.zap-veil')
  await expect(shelf).toContainText('Click elements on the page to Zap them')
  expect((await shelf.boundingBox())!.height).toBe(58)
  expect((await p.locator('webview').boundingBox())!.height).toBe(originalHeight - 58)
  const loc = await d.guest<{ x: number; y: number }>(
    'document.querySelector("h1").getBoundingClientRect().toJSON()',
  )
  const view = (await p.locator('webview').boundingBox())!
  await p.mouse.move(view.x + loc.x + 60, view.y + loc.y + 18)
  await expect(veil.locator('i')).toBeVisible()
  await d.snap(info.outputPath('zap-before.png'))
  await p.mouse.down()
  await p.mouse.up()
  const prompt = p.getByRole('dialog', { name: 'Zap elements' })
  await expect(prompt).toContainText('Zap all related elements')
  expect(await d.guest('getComputedStyle(document.querySelector("h1")).display')).toBe('block')
  await d.snap(info.outputPath('zap-confirm.png'))
  await prompt.getByRole('button', { name: 'Zap this' }).click()
  await expect.poll(() => d.guest('getComputedStyle(document.querySelector("h1")).display')).toBe('none')
  await expect(shelf).toContainText('Click to unzap')
  await expect(panel.locator('.boost-hidden-count')).toHaveText('1')
  const restore = shelf.getByRole('button', { name: /Restore/ })
  await restore.hover()
  await expect(shelf).toContainText('Restoreh1')
  await expect(veil).toHaveClass(/restoring/)
  await d.snap(info.outputPath('zap-restore.png'))
  await restore.click()
  await expect
    .poll(() => d.guest('getComputedStyle(document.querySelector("h1")).display'))
    .toBe('block')
  await shelf.getByRole('button', { name: 'Done' }).click()
  await expect(shelf).toHaveCount(0)
  expect((await p.locator('webview').boundingBox())!.height).toBe(originalHeight)
  await panel.getByRole('button', { name: 'Code', exact: true }).click()
  const css = panel.getByLabel('Boost CSS')
  await css.fill('header { letter-spacing: 8px !important; }')
  await expect
    .poll(() => d.guest('getComputedStyle(document.querySelector("header")).letterSpacing'))
    .toBe('8px')
  await panel.getByRole('tab', { name: 'JS', exact: true }).click()
  await panel.getByLabel('Boost JavaScript').fill('document.body.dataset.note="ok"')
  await panel.getByRole('button', { name: 'Save Script…' }).click()
  await expect(panel.getByText(/Only run code/)).toBeVisible()
  expect(await d.guest('document.body.dataset.note')).toBe(undefined)
  await panel.getByRole('button', { name: 'Save and Run' }).click()
  await expect.poll(() => d.guest('document.body.dataset.note')).toBe('ok')
  await panel.getByRole('button', { name: 'Back' }).click()
  await panel.getByLabel('Done').click()
  const filled = p.locator('.sidebar .site-trigger svg.boosted-site')
  await expect(filled).toBeAttached()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.mouse.move(75, 151)
  const sparks = filled.locator('.boost-glint')
  await expect(sparks).toHaveCount(3)
  await expect
    .poll(() =>
      sparks.evaluateAll((els) =>
        els.map((el) => {
          const timing = el.getAnimations()[0]?.effect?.getTiming()
          return [Math.round(Number(timing?.duration)), timing?.delay]
        }),
      ),
    )
    .toEqual([
      [4060, 210],
      [4060, 380],
      [4060, 550],
    ])
  await sparks.evaluateAll((els) =>
    els.forEach((el) => {
      const animation = el.getAnimations()[0]
      animation.pause()
      animation.currentTime = 742
    }),
  )
  await d.snap(info.outputPath('site-sparks.png'))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect(sparks.first()).toHaveCSS('animation-name', 'none')
  await expect(sparks.first()).toHaveCSS('opacity', '0')
  await expect(filled).toHaveCSS('opacity', '0.895')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('switch', { name: 'My Boost' }).click()
  await expect.poll(fontOfBody).toBe(original)
  await expect(filled).toHaveCount(0)
  await expect
    .poll(() => d.guest('getComputedStyle(document.querySelector("header")).letterSpacing'))
    .toBe('3px')
  await p.getByRole('switch', { name: 'My Boost' }).click()
  await expect(filled).toBeAttached()
  await p.getByRole('button', { name: 'New Boost' }).click()
  expect((await d.snapshot()).boosts.length).toBe(1)
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect
    .poll(() => d.guest('getComputedStyle(document.querySelector("header")).letterSpacing'))
    .toBe('8px')
  await expect.poll(() => d.guest('document.body.dataset.note')).toBe('ok')
  await expect.poll(fontOfBody).toMatch(/^Avenir/)
})

test('Zap inspects without following a link, steps through related groups, and restores the group in one undo', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(()=>{
    window.clicks=[]
    document.addEventListener('pointerdown',()=>clicks.push('down'),true)
    document.addEventListener('click',e=>{clicks.push('clicked');e.preventDefault()},true)
    const links=document.querySelectorAll('a')
    links[0].className=links[1].className='story'
    links[0].style.width='415px'
    links[0].style.color='white'
    links[0].style.backgroundColor='#242424'
    document.body.style.minHeight='1800px'
  })()`)
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.locator('.boost-editor')
  await panel.getByRole('button', { name: 'Zap' }).click()
  const inspect = p.locator('.zap-veil')
  const screen = (await inspect.boundingBox())!
  const target = await d.guest<{ x: number; y: number; width: number; height: number }>(
    'document.querySelector("#link").getBoundingClientRect().toJSON()',
  )
  const click = () => p.mouse.click(screen.x + target.x + 35, screen.y + target.y + 10)
  const prompt = p.locator('.zap-prompt')
  const choices = prompt.getByRole('button', { name: 'Zap all related elements' })
  await click()
  await expect(prompt.locator('footer')).toHaveText('1#link')
  const rect = (await prompt.boundingBox())!
  expect(rect.width).toBe(426)
  expect(rect.x).toBeCloseTo(screen.x + target.x - 6, 1)
  expect(rect.y).toBeCloseTo(screen.y + target.y + target.height + 12, 1)
  expect((await choices.boundingBox())!.height).toBe(39)
  // The Mac compositor can present the new shelf before Chromium dispatches
  // resize. A late viewport update must reposition the selection, not clear it.
  const shift = (offset: number) =>
    d.guest(`
    document.querySelector('#link').style.transform = 'translateY(${offset}px)'
    window.dispatchEvent(new Event('resize'))
  `)
  await shift(16)
  await expect.poll(async () => (await prompt.boundingBox())?.y).toBeCloseTo(rect.y + 16, 1)
  await shift(0)
  await expect.poll(async () => (await prompt.boundingBox())?.y).toBeCloseTo(rect.y, 1)
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await expect(prompt).toHaveCount(0)
  await expect(inspect).toBeVisible()
  expect((await d.snapshot()).boosts[0].hidden).toEqual([])
  await click()
  await choices.hover()
  await expect(prompt.locator('footer')).toHaveText('2.story')
  await expect(inspect.locator('i')).toHaveCount(2)
  // On a separate native surface a yellow rectangle can cover the
  // element completely even though the computed blend mode is correct.
  // Arc multiplies a 36/36/36 link background into 35/29/10.
  await expect
    .poll(async () => {
      const rgb = await windowPixel(d, screen.x + target.x + 345, screen.y + target.y + 9)
      return Math.max(...[35, 29, 10].map((v, i) => Math.abs(v - rgb[i])))
    })
    .toBeLessThan(7)
  await d.snap(info.outputPath('zap-group-two.png'))
  await choices.hover({ position: { x: 196, y: 17 } })
  await expect(prompt.locator('footer')).toHaveText('3a')
  await expect(inspect.locator('i')).toHaveCount(3)
  expect(Math.abs((await choices.locator('i').boundingBox())!.width - 196)).toBeLessThan(1.1)
  await d.snap(info.outputPath('zap-group-three.png'))
  await p.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)
  await expect(inspect).toBeVisible()
  await click()
  await choices.focus()
  await choices.press('End')
  await expect(inspect.locator('i')).toHaveCount(3)
  await choices.press('ArrowLeft')
  await expect(inspect.locator('i')).toHaveCount(2)
  await choices.press('Enter')
  const visible = () => d.guest('Array.from(document.links,a=>!!a.getClientRects().length)')
  await expect.poll(visible).toEqual([false, false, true])
  expect(await d.guest('clicks')).toEqual([])
  await expect.poll(async () => (await d.snapshot()).boosts[0].hidden).toEqual(['.story'])
  await panel.getByLabel('Undo').click()
  await expect.poll(visible).toEqual([true, true, true])
  await click()
  await choices.click()
  await expect.poll(visible).toEqual([false, false, true])
  await p.locator('.zap-shelf').getByLabel('Restore .story').click()
  await expect.poll(visible).toEqual([true, true, true])
  await p.mouse.move(screen.x + target.x + 35, screen.y + target.y + 10)
  await p.mouse.wheel(0, 90)
  await expect.poll(() => d.guest('scrollY')).toBeGreaterThan(0)
  await p.keyboard.press('Escape')
  await expect(inspect).toHaveCount(0)
  await expect(panel).toBeVisible()
  expect(await d.guest('clicks')).toEqual([])
})

test('a zoomed Zap survives reload and Code copies a selector without opening its link', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const initialWidth = await d.guest<number>('innerWidth')
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.locator('.site-card').getByRole('button', { name: 'Insecure', exact: true }).click()
  await p.locator('.site-card').getByLabel('Zoom In').click()
  await p.getByLabel('Back to Site Controls').click()
  await expect.poll(() => d.guest<number>('innerWidth')).toBeLessThan(initialWidth)
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.locator('.boost-editor')
  await panel.getByLabel('Zap', { exact: true }).click()
  const veil = p.locator('.zap-veil')
  const inspect = async () => {
    const box = (await veil.boundingBox())!
    await expect.poll(() => d.guest<number>('Math.round(innerHeight * 1.1)')).toBeCloseTo(box.height, -1)
    const anchor = await d.guest<{ x: number; y: number; w: number; h: number }>(`(()=>{
      const {x,y,width,height}=document.querySelector('#link').getBoundingClientRect()
      return {x:x/innerWidth,y:y/innerHeight,w:width/innerWidth,h:height/innerHeight}
    })()`)
    await p.mouse.move(box.x + box.width * anchor.x + 20, box.y + box.height * (anchor.y + anchor.h / 2))
    await expect(veil.locator('i')).toBeVisible()
    const mark = (await veil.locator('i').boundingBox())!
    expect(mark.x).toBeCloseTo(box.x + box.width * anchor.x - 4, 1)
    expect(mark.height).toBeCloseTo(box.height * anchor.h + 8, 1)
    await p.mouse.down()
    await p.mouse.up()
  }
  await inspect()
  await p.getByRole('button', { name: 'Zap this', exact: true }).click()
  const hidden = () => d.guest('getComputedStyle(document.querySelector("#link")).display')
  await expect.poll(hidden).toBe('none')
  const clock = () => d.guest<number>('performance.timeOrigin')
  const old = await clock()
  await p.locator('webview').evaluate((el) => (el as Electron.WebviewTag).reload())
  await expect.poll(async () => clock().catch(() => 0)).toBeGreaterThan(old)
  await d.ready('Hotel de Russie')
  await expect.poll(hidden).toBe('none')
  await p.locator('.zap-shelf').getByLabel('Restore #link').click()
  await expect.poll(hidden).toBe('block')
  await p.locator('.zap-done').click()
  await panel.getByRole('button', { name: 'Code', exact: true }).click()
  await panel.getByLabel('Show / Hide Selector Picker').click()
  await expect(p.locator('.zap-shelf')).toHaveCount(0)
  await inspect()
  await expect(panel.locator('.selector-prompt code')).toHaveText('#link')
  await d.snap(info.outputPath('boost-selector.png'))
  await panel.getByRole('button', { name: 'Copy selector for related' }).click()
  await expect.poll(() => p.evaluate(() => window.arc.request('clipboard', {}))).toBe('a')
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).boosts[0].hidden).toEqual([])
})

test('Boost grows from the middle right, Code widens left and Back takes the shorter route', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const main = await d.app.browserWindow(p)
  const height = await d.app.evaluate(({ screen }) =>
    Math.max(640, Math.min(860, screen.getPrimaryDisplay().workArea.height - 16)),
  )
  const top = Math.min(215, height - 598)
  await main.evaluate((win, h) => win.setContentSize(1024, h), height)
  await main.dispose()
  await expect.poll(() => p.evaluate(() => innerHeight)).toBe(height)
  await d.open()
  await d.ready('Hotel de Russie')
  await p.evaluate(() => {
    function freeze(e: Event) {
      const el = e.target as HTMLElement
      if (!el.matches('.boost-editor')) return
      for (const anim of el.getAnimations()) {
        if (
          (anim instanceof CSSAnimation && anim.animationName === 'boost-show') ||
          (anim instanceof CSSTransition && anim.transitionProperty === 'width')
        ) {
          anim.pause()
          anim.currentTime = 0
          anim.id = 'measure-boost'
        }
      }
    }
    document.addEventListener('animationstart', freeze, true)
    document.addEventListener('transitionrun', freeze, true)
  })
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.locator('.boost-editor')
  async function sample(duration: number, time: number) {
    const durationNow = () =>
      panel.evaluate((el) =>
        Number(
          el
            .getAnimations()
            .find((a) => a.id === 'measure-boost')
            ?.effect?.getTiming().duration,
        ),
      )
    await expect.poll(durationNow).toBe(duration)
    return panel.evaluate((el, time) => {
      const anim = el.getAnimations().find((a) => a.id === 'measure-boost')!
      anim.currentTime = time
      const rect = el.getBoundingClientRect()
      return {
        right: rect.right,
        width: rect.width,
        mid: rect.top + rect.height / 2,
        height: rect.height,
        alpha: Number(getComputedStyle(el).opacity),
      }
    }, time)
  }
  async function finish() {
    await panel.evaluate((el) => {
      const anim = el.getAnimations().find((a) => a.id === 'measure-boost')!
      anim.finish()
      anim.id = ''
    })
  }
  const start = await sample(280, 0)
  expect(start.alpha).toBe(1)
  expect(start.right).toBeCloseTo(1014, 1)
  expect(start.mid).toBeCloseTo(top + 294, 1)
  expect(start.width).toBeCloseTo(183 * 0.85, 1)
  const open = await sample(280, 140)
  expect(open.mid).toBeCloseTo(top + 294, 1)
  expect(open.height).toBeCloseTo(588 * 0.9625, 1)
  await d.snap(info.outputPath('boost-opening.png'))
  await finish()
  await expect.poll(() => panel.boundingBox()).toMatchObject({ x: 831, y: top, width: 183, height: 588 })
  await panel.getByLabel('Advanced color controls').click()
  await d.snap(info.outputPath('boost-popover-arrow.png'))
  const pop = panel.locator('.advanced-colors')
  const offset = await pop.evaluate((el) => parseFloat(getComputedStyle(el, '::before').left))
  const fly = (await pop.boundingBox())!
  expect(fly.x + offset).toBeCloseTo(831 + 91.5, 1)
  expect(fly.width).toBe(224)
  await p.keyboard.press('Escape')
  await expect(pop).toHaveCount(0)
  await panel.getByRole('button', { name: 'Code', exact: true }).click()
  const code = await sample(350, 175)
  expect(code.right).toBeCloseTo(1014, 1)
  expect(code.width).toBeCloseTo(183 + 297 * 0.75, 1)
  await finish()
  await expect(panel.getByLabel('Boost CSS')).toBeFocused()
  expect(await panel.boundingBox()).toMatchObject({ x: 534, width: 480 })
  await panel.getByRole('button', { name: 'Back' }).click()
  const back = await sample(130, 65)
  expect(back.width).toBeCloseTo(480 - 297 * 0.75, 1)
  expect(back.right).toBeCloseTo(1014, 1)
  await finish()
  await panel.getByLabel('Done').click()
  await expect(panel).toHaveCount(0)
})

test('Boost sliders activate the resting wheel and preserve the original saturation at 100', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(() => {
    const swatch = document.createElement('span')
    swatch.id = 'advanced-swatch'
    swatch.style.cssText = 'background:white;color:black'
    swatch.textContent='Black and white'
    document.body.append(swatch)
  })()`)
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.locator('.boost-editor')
  const paint = () =>
    d.guest(`(() => {
    const s = getComputedStyle(document.getElementById('advanced-swatch'))
    return [s.color,s.backgroundColor]
  })()`)
  const untouched = ['rgb(0, 0, 0)', 'rgb(255, 255, 255)']
  await expect.poll(paint).toEqual(untouched)
  await panel.getByLabel('Advanced color controls').click()
  const slider = (name: string) => panel.getByRole('slider', { name, exact: true })
  const [contrast, brightness, saturation] = ['Contrast', 'Brightness', 'Original Saturation'].map(
    slider,
  )
  for (const entry of [contrast, brightness, saturation]) {
    await expect(entry).toHaveValue('50')
    await expect(entry).toHaveAttribute('max', '100')
  }
  await contrast.press('End')
  await expect(panel.locator('.boost-wheel')).toHaveClass(/tinted/)
  await expect
    .poll(async () => (await d.snapshot()).boosts[0])
    .toMatchObject({ hue: 0, strength: 40 / 56, contrast: 200 })
  await expect.poll(paint).toEqual(untouched)
  await brightness.press('Home')
  await expect.poll(paint).toEqual(['rgb(0, 0, 0)', 'rgb(221, 187, 187)'])
  await saturation.press('End')
  await expect.poll(paint).toEqual(['rgb(0, 0, 0)', 'rgb(204, 204, 204)'])
  await p.keyboard.press('Escape')
  await panel.getByLabel('Undo').click()
  await expect.poll(paint).toEqual(['rgb(0, 0, 0)', 'rgb(221, 187, 187)'])
  await panel.getByLabel('Reset to original colors').click()
  await expect.poll(paint).toEqual(untouched)
})

test('Boost wheel orbits, gesture-level undo, redo and panel dragging stay local to the editor', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const site = p.locator('.dev-toolbar').getByLabel('Site Settings')
  const open = async () => {
    await site.click()
    await p.getByRole('button', { name: 'New Boost' }).click()
    await expect
      .poll(() => panel.boundingBox())
      .toMatchObject({ x: 831, y: 42, width: 183, height: 588 })
  }
  const panel = p.locator('.boost-editor')
  await open()
  const undo = panel.getByLabel('Undo')
  await expect(undo).toBeDisabled()
  const wheel = panel.locator('.boost-wheel')
  const light = wheel.getByLabel('Highlight color'),
    dark = wheel.getByLabel('Shadow color')
  const view = (await wheel.boundingBox())!
  const cx = view.x + view.width / 2,
    cy = view.y + view.height / 2
  const model = async () => (await d.snapshot()).boosts[0]
  const handle = async (node: typeof light) => {
    const box = (await node.boundingBox())!
    const x = box.x + box.width / 2 - cx,
      y = box.y + box.height / 2 - cy
    return { x, y, r: Math.hypot(x, y) }
  }
  const drag = async (node: typeof light, x: number, y: number) => {
    const from = await handle(node)
    await p.mouse.move(cx + from.x, cy + from.y)
    await p.mouse.down()
    await p.mouse.move(cx + x, cy + y, { steps: 10 })
    await p.mouse.up()
  }
  expect((await handle(light)).r).toBeCloseTo(40, 1)
  expect((await handle(dark)).r).toBeCloseTo(40, 1)
  await drag(light, 46, 45)
  await expect(wheel).toHaveClass(/tinted/)
  await expect(undo).toBeEnabled()
  const main = await handle(light)
  expect(main.r).toBeCloseTo(56, 1)
  expect((await handle(dark)).r).toBeCloseTo(56, 1)
  expect((await handle(dark)).x).toBeLessThan(2)
  const first = await model()
  expect(first.strength).toBe(1)
  await d.snap(info.outputPath('boost-handles.png'))
  await drag(dark, -62, 0)
  expect(await handle(light)).toEqual(main)
  expect((await handle(dark)).x).toBeCloseTo(-56, 1)
  await d.snap(info.outputPath('boost-shadows.png'))
  await p.keyboard.press(mod + '+z')
  await expect.poll(model).toEqual(first)
  await expect(undo).toBeEnabled()
  await p.keyboard.press(mod + '+z')
  await expect(wheel).not.toHaveClass(/tinted/)
  await expect(undo).toBeDisabled()
  await p.keyboard.press(mod + '+z')
  await expect(panel).toBeVisible()
  expect(await d.guest('document.title')).toBe('Hotel de Russie')
  await p.keyboard.press(mod + '+Shift+z')
  await expect.poll(model).toEqual(first)
  await panel.getByLabel('Reset to original colors').click()
  await expect(wheel).not.toHaveClass(/tinted/)
  await p.mouse.move(912, 614)
  await p.mouse.down()
  await p.mouse.move(480, 600, { steps: 6 })
  await p.mouse.up()
  expect(await panel.boundingBox()).toMatchObject({ x: 399, y: 28 })
  await panel.getByLabel('Done').click()
  await open()
  await expect(undo).toBeDisabled()
  expect((await d.snapshot()).boosts).toHaveLength(1)
})

test('Zap updates a stalled page after layout and releases the replacement when video catches up', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'This group exercises native movable pages')
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.body.style.backgroundColor='#19b74a'")
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.locator('.boost-editor')
  await panel.getByRole('button', { name: 'Zap' }).click()
  const inspect = p.locator('.zap-veil')
  await expect(inspect).toBeVisible()
  const screen = (await inspect.boundingBox())!
  const target = await d.guest<{ x: number; y: number }>(
    'document.querySelector("#link").getBoundingClientRect().toJSON()',
  )
  await p.mouse.click(screen.x + target.x + 25, screen.y + target.y + 8)
  const prompt = p.locator('.zap-prompt')
  await expect(prompt).toBeVisible()
  const bounds = (await prompt.boundingBox())!
  const video = p.locator('.page-frame.visible video.page-layer.painted')
  await expect(video).toBeVisible()
  const green = async () => {
    const [, g, b] = await windowPixel(d, screen.x + 20, screen.y + 70)
    return g - b
  }
  await expect.poll(green).toBeGreaterThan(70)
  // Simulate a live track that has stopped presenting without an ended
  // event. The selector still responds to layout messages from the page.
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    // One callback for the green frame is still in flight. Its arrival
    // after the layout message doesn't mean it contains the moved link.
    const queued = performance.now()
    const request = v.requestVideoFrameCallback
    v.requestVideoFrameCallback = function (callback) {
      this.requestVideoFrameCallback = request
      queueMicrotask(() => {
        this.dataset.delayedFrame = 'sent'
        callback(performance.now(), { presentationTime: queued } as VideoFrameCallbackMetadata)
      })
      return 0
    }
  })
  await d.guest(`document.body.style.backgroundColor='#3155ff'
    document.querySelector('#link').style.transform='translateY(16px)'
    window.dispatchEvent(new Event('resize'))`)
  await expect.poll(async () => (await prompt.boundingBox())?.y).toBeCloseTo(bounds.y + 16, 1)
  await expect(video).toHaveAttribute('data-delayed-frame', 'sent')
  await expect.poll(green).toBeLessThan(-110)
  await expect(p.locator('img.page-layer.still')).toHaveCount(1)
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await d.guest("document.body.style.backgroundColor='#19b74a'")
  await expect(p.locator('img.page-layer.still')).toHaveCount(0)
  await expect.poll(green).toBeGreaterThan(70)
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await expect(prompt).toHaveCount(0)
  // A transform can settle between two clicks without a scroll or a
  // window resize. The next selection must use the page it hit-tested.
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await d.guest(`document.body.style.backgroundColor='#3155ff'
    document.querySelector('#link').style.transform='none'`)
  await p.mouse.click(screen.x + target.x + 25, screen.y + target.y + 8)
  await expect(prompt).toBeVisible()
  await expect.poll(async () => (await prompt.boundingBox())?.y).toBeCloseTo(bounds.y, 1)
  await expect.poll(green).toBeLessThan(-110)
  await expect(p.locator('img.page-layer.still')).toHaveCount(1)
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await p.locator('.zap-shelf').getByRole('button', { name: 'Done' }).click()
  await expect(p.locator('.page-layer')).toHaveCount(0)
})

test('the in-window Code editor keeps property values and swatches in reach without dismissing the Boost', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.getByRole('dialog', { name: 'Boost Editor' })
  await panel.getByRole('button', { name: 'Code', exact: true }).click()
  await expect(panel.getByLabel('Boost CSS')).toBeFocused()
  await expect.poll(async () => (await panel.boundingBox())?.width).toBe(480)
  const box = (await panel.boundingBox())!
  await p.mouse.move(box.x + 111, box.y + 23)
  await p.mouse.down()
  await p.mouse.move(box.x - 130, box.y + 13, { steps: 5 })
  await p.mouse.up()
  await expect.poll(async () => (await panel.boundingBox())?.x).toBeLessThan(box.x - 220)
  await p.keyboard.type('header {')
  await p.keyboard.press('Enter')
  await p.keyboard.type('display: gri')
  const popup = panel.locator('.suggest-widget.visible')
  await expect(popup).toBeVisible()
  await expect(popup.locator('.monaco-list-row').first()).toContainText('grid')
  await d.snap(info.outputPath('boost-values.png'))
  await expect(popup).toBeInViewport({ ratio: 0.99 })
  await p.keyboard.press('Escape')
  await expect(popup).toHaveCount(0)
  // A late worker response must respect Escape and leave the caret intact.
  await p.waitForTimeout(300)
  await expect(popup).toHaveCount(0)
  await expect(panel.getByLabel('Boost CSS')).toBeFocused()
  await p.keyboard.type('d; position: abs')
  await expect(popup.locator('.monaco-list-row').first()).toContainText('absolute')
  await p.keyboard.press('Tab')
  await expect(popup).toHaveCount(0)
  await expect(panel.locator('.view-lines')).toContainText('absolute')
  await expect(panel).toBeVisible()
  await p.keyboard.press(mod + '+a')
  await p.keyboard.insertText('body header a { background-color: #3184cf; }')
  await panel.locator('.colorpicker-color-decoration').hover()
  const widget = panel.locator('.colorpicker-widget')
  await expect(widget).toBeVisible()
  await d.snap(info.outputPath('boost-inline-palette.png'))
  await expect(widget).toBeInViewport({ ratio: 0.99 })
  await p.keyboard.press('Escape')
  await expect(widget).not.toBeVisible()
  await expect(panel).toBeVisible()
})

test('a software page catches the last Zap frame even when its previous copy is busy', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0' || process.platform !== 'linux')
  await d.skip()
  const p = d.page
  const software = await d.app.evaluate(({ app }) =>
    app.getGPUFeatureStatus().gpu_compositing?.endsWith('_software'),
  )
  test.skip(!software, 'GPU rendering does not need the software color conversion.')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.body.style.backgroundColor='#19b74a'")
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  await p.locator('.boost-editor').getByRole('button', { name: 'Zap' }).click()
  const veil = p.locator('.zap-veil')
  await expect(veil).toBeVisible()
  const video = p.locator('.page-frame.visible video.page-layer.painted')
  const canvas = p.locator('.page-frame.visible canvas.page-layer.painted')
  await expect(video).toBeVisible()
  const color = () =>
    canvas.evaluate((el: HTMLCanvasElement) => {
      const [, g, b] = el.getContext('2d')!.getImageData(20, 70, 1, 1).data
      return g - b
    })
  await expect.poll(color).toBeGreaterThan(70)
  await video.evaluate((v: HTMLVideoElement) => {
    const original = VideoFrame.prototype.copyTo
    VideoFrame.prototype.copyTo = async function (...args) {
      VideoFrame.prototype.copyTo = original
      const result = await original.apply(this, args)
      await new Promise<void>((resolve) => {
        v.addEventListener('finish-copy', () => resolve(), { once: true })
        v.dataset.copy = 'held'
      })
      return result
    }
  })
  await d.guest("document.body.style.backgroundColor='#e43d24'")
  await expect(video).toHaveAttribute('data-copy', 'held')
  await d.guest("document.body.style.backgroundColor='#3155ff'")
  // Let the blue frame reach the video before releasing the held copy.
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => {
        const reader = document.createElement('canvas').getContext('2d')!
        reader.drawImage(v, 0, 0)
        const [, g, b] = reader.getImageData(20, 70, 1, 1).data
        return g - b
      }),
    )
    .toBeLessThan(-110)
  await video.evaluate(async (v: HTMLVideoElement) => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
    // No more frames. Pausing a MediaStream would also discard the
    // color metadata and switch to the uncorrected surface.
    v.requestVideoFrameCallback = () => 0
    v.dispatchEvent(new Event('finish-copy'))
  })
  await expect.poll(color).toBeLessThan(-110)
  const screen = (await veil.boundingBox())!
  await expect
    .poll(async () => {
      const [, g, b] = await windowPixel(d, screen.x + 20, screen.y + 70)
      return g - b
    })
    .toBeLessThan(-110)
  await p.locator('.zap-shelf').getByRole('button', { name: 'Done' }).click()
  await expect(canvas).toHaveCount(0)
})
