import { test, expect, mod } from './browser'

test('Site Search dips on Tab and Backspace and sends a short splash of the site color above the bar', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.skip()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(p.locator('.app')).toHaveClass(/dark/)
  // An empty Space is one compositor surface. Reading the top-level
  // window with an active native guest can lag the paused frame at 2×.
  await p.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
  await expect(p.locator('.space-name').first()).toHaveText('Work')
  await expect(p.locator('.empty-page')).toBeVisible()
  await expect(p.locator('.theme-transition')).toHaveCount(0)
  await p.keyboard.press(mod + '+t')
  const bar = p.getByRole('dialog', { name: 'Command Bar' })
  const field = bar.locator('input')
  await p.mouse.move(973, 93)
  await field.fill('youtube')
  await expect(bar.locator('.site-hint')).toContainText('YouTube')
  const freeze = async (key: string) => {
    await p.locator('.command-position').evaluate((el, scoping) => {
      const observer = new MutationObserver(() => {
        if (!!el.querySelector('.scope') !== scoping) return
        observer.disconnect()
        for (const a of el.getAnimations({ subtree: true })) {
          a.pause()
          a.currentTime = 0
        }
      })
      observer.observe(el, { subtree: true, childList: true })
    }, key === 'Tab')
    await field.press(key)
  }
  await freeze('Tab')
  await expect(bar.locator('.scope')).toHaveText('YouTube')
  const sample = async (ms: number, capture = false) => {
    const reading = await p.locator('.command-position').evaluate((el, t) => {
      const anims = el.getAnimations({ subtree: true })
      for (const anim of anims) anim.currentTime = t
      const r = el.querySelector('.command')!.getBoundingClientRect()
      const haze = el.querySelector('.site-haze')
      return {
        width: r.width,
        x: r.x,
        opacity: haze ? getComputedStyle(haze).opacity : undefined,
        filter: haze ? getComputedStyle(haze).filter : undefined,
      }
    }, ms)
    if (capture) {
      await p.screenshot({
        path: info.outputPath('scope-' + ms + '.png'),
        animations: 'allow',
        scale: 'device',
      })
    }
    return reading
  }
  expect((await sample(0, true)).width).toBe(766)
  const halfway = await sample(50)
  expect(halfway.width).toBeCloseTo(763.05, 1)
  const dip = await sample(100)
  expect(dip.width).toBeCloseTo(756.93, 1)
  expect(dip.x + dip.width / 2).toBeCloseTo(512, 1)
  expect((await sample(150)).width).toBeCloseTo(halfway.width, 1)
  await sample(170, true)
  expect((await sample(200)).width).toBe(766)
  const outside = await sample(450, true)
  expect(Number(outside.opacity)).toBeCloseTo(0.46, 2)
  expect(outside.filter).toMatch(/^blur\(81\./)
  expect((await sample(1200, true)).opacity).toBe('0')

  // Measure the rendered tint while the splash is visible under the bar
  // and as it spreads into the area from 60 to 140 pt above the field.
  const [start, hold, peak, end] = await d.app.evaluate(
    ({ nativeImage }, files) =>
      files.map((file) => {
        const shot = nativeImage.createFromPath(file)
        const { width } = shot.getSize()
        const pixels = shot.toBitmap()
        const scale = width / 1024
        const value = (x: number, y: number, c: number) =>
          pixels[4 * (Math.floor(y * scale) * width + Math.floor(x * scale)) + c]
        let red = 0,
          count = 0
        for (let x = 420; x < 680; x += 5)
          for (let y = 11; y < 91; y++) {
            red += value(x, y, 2) - value(x, y, 1)
            count++
          }
        return { red: red / count, center: value(540, 184, 2) }
      }),
    [0, 170, 450, 1200].map((ms) => info.outputPath('scope-' + ms + '.png')),
  )
  for (const frame of [start, hold]) {
    expect(frame.center).toBeGreaterThan(39)
    expect(frame.center).toBeLessThan(57)
  }
  expect(peak.red - end.red).toBeGreaterThan(5)
  expect(peak.red - end.red).toBeLessThan(17)
  expect(peak.center).toBeLessThan(hold.center)
  expect(end.center).toBeLessThan(peak.center)
  await freeze('Backspace')
  await expect(bar.locator('.scope')).toHaveCount(0)
  await expect(field).toHaveValue('youtube')
  const back = await sample(100)
  expect(back.width).toBeCloseTo(dip.width, 1)
  expect(back.filter).toBeUndefined()
  expect((await sample(200)).width).toBe(766)
  // Tab on an empty field uses the same motion, with the current
  // Space color in place of a site's icon color.
  await field.fill('')
  await freeze('Tab')
  const haze = p.locator('.site-haze')
  await expect(bar.locator('.scope')).toHaveText('Actions')
  const focus = await bar
    .locator('.result.selected')
    .evaluate((el) => getComputedStyle(el).backgroundColor)
  await expect(haze).toHaveCSS('background-color', focus)
  expect((await sample(0)).opacity).toBe('1')
  expect((await sample(100)).width).toBeCloseTo(dip.width, 1)
  await sample(170)
  await d.snap(info.outputPath('actions-tint.png'))
  expect((await sample(1200)).opacity).toBe('0')
  await field.press('Backspace')
  await expect(haze).toHaveCount(0)
  await field.fill('youtube')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await field.press('Tab')
  await expect(bar.locator('.scope')).toHaveText('YouTube')
  await expect(haze).toHaveCSS('animation-name', 'none')
  expect(await bar.evaluate((el) => el.getAnimations().length)).toBe(0)
})

test('GitHub Site Search remembers exact keyword visits, orders all prefixes above the literal and accepts just a selected suffix', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const profile = (await d.snapshot()).profiles[0]
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'light'
  })
  await p.evaluate(async (profileId) => {
    for (const word of ['swi', 'swi', 'swi', 'swift']) {
      await window.arc.request('visit', {
        profileId,
        page: {
          title: 'Repository search results · GitHub',
          url: 'https://github.com/search?q=' + word,
        },
        count: true,
        transition: 'keyword',
      })
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
    await window.arc.request('visit', {
      profileId,
      page: { title: 'Other page', url: 'https://github.com/search?q=second' },
      count: true,
      transition: 'link',
    })
  }, profile.id)
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  const rows = p.locator('.command .result')
  const selection = () => field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])
  await field.fill('git')
  await field.press('Tab')
  await expect(rows).toHaveText(['Repository search results · GitHub'])
  await expect(field).toHaveValue('')
  // Both edges must come from the same frame during the 200 ms dip.
  await expect
    .poll(() =>
      p
        .locator('.command')
        .evaluate(
          (el) =>
            el.querySelector('.scope')!.getBoundingClientRect().left - el.getBoundingClientRect().left,
        ),
    )
    .toBeCloseTo(54, 1)
  await expect(p.locator('.command .command-leading svg')).toBeVisible()
  await field.press('s')
  await expect(rows).toHaveText(['swi', 'swift', 's'])
  await expect(field).toHaveValue('swi')
  await expect.poll(selection).toEqual([1, 3])
  await d.snap(info.outputPath('github-complete-s.png'))
  await field.press('w')
  await expect(rows).toHaveText(['swift', 'swi', 'sw'])
  await expect(field).toHaveValue('swift')
  await expect.poll(selection).toEqual([2, 5])
  await d.snap(info.outputPath('github-complete-sw.png'))
  await field.press('i')
  await expect(rows).toHaveText(['swi', 'swift'])
  await expect(field).toHaveValue('swi')
  await expect.poll(selection).toEqual([3, 3])
  await field.press('f')
  await expect(field).toHaveValue('swift')
  await expect.poll(selection).toEqual([4, 5])
  await field.press('Backspace')
  await expect(field).toHaveValue('swif')
  await expect(rows).toHaveText(['swif', 'swift'])
  await field.press('ArrowDown')
  await expect(field).toHaveValue('swift')
  await field.press('ArrowRight')
  await expect(rows).toHaveText(['swift'])
  await expect.poll(selection).toEqual([5, 5])
  await field.fill('')
  await field.press('s')
  await expect(field).toHaveValue('swi')
  await p.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profile.id,
  )
  await expect(field).toHaveValue('s')
  await expect(rows).toHaveText(['s'])
})

test('a single click on empty space dismisses New Tab and a double click opens it again', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.getByLabel('Switch to Work', { exact: true }).click()
  const empty = p.locator('.empty-page')
  await expect(empty).toBeVisible()
  await expect(p.locator('.theme-transition')).toHaveCount(0)
  await p.keyboard.press(mod + '+t')
  const field = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await field.fill('unfinished search')
  await expect(p.locator('.new-tab.current')).toBeVisible()
  await p.mouse.click(1006, 688)
  await expect(field).toHaveCount(0)
  await expect(p.locator('.new-tab.current')).toHaveCount(0)
  await expect(empty).toBeVisible()
  await p.mouse.dblclick(694, 412)
  await expect(field).toBeFocused()
  await field.press('Escape')
  await expect(empty).toBeVisible()
  expect((await d.snapshot()).spaces[1].today).toEqual([])
})
