import { test, expect, mod } from './browser'
import { applicationAction } from './nativeMenu'

test('the built-in pages share a monochrome toolbar mark with a stable title in both appearances', async ({
  desktop: d,
}, info) => {
  await d.skip()
  for (const title of ['Settings', 'History', 'Bookmarks', 'Extensions']) {
    await d.open('arc://' + title.toLowerCase())
    const web = d.page.locator('.page-frame.visible .web-settings')
    await expect(web).toBeVisible()
    // The runner's available screen may be narrower than the breakpoint.
    await web.evaluate((el) => {
      el.style.width = '1140px'
      el.style.flexShrink = '0'
    })
    await expect(web).toHaveAttribute('data-compact', 'false')
    const brand = web.locator('.ws-header .ws-brand')
    const label = brand.getByRole('heading', { name: title, exact: true })
    const mark = brand.locator('svg')
    const box = (await web.boundingBox())!
    for (const appearance of ['light', 'dark']) {
      await applicationAction(d, appearance)
      await expect(web).toHaveAttribute('data-dark', String(appearance === 'dark'))
      await expect(mark).toHaveCSS(
        'stroke',
        appearance === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)',
      )
      await expect(mark).toHaveCSS('fill', 'none')
      expect(await mark.boundingBox()).toMatchObject({
        x: box.x + 21,
        y: box.y + 16,
        width: 24,
        height: 24,
      })
      expect((await label.boundingBox())?.x).toBe(box.x + 67)
      if (process.env.ARC_DETAIL_SAMPLES)
        await d.page.screenshot({
          path: info.outputPath(title.toLowerCase() + '-' + appearance + '-brand.png'),
          clip: { x: box.x, y: box.y, width: 210, height: 56 },
        })
    }
  }
})

test('the compact Settings drawer owns keyboard focus, slides both ways and yields to Find', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.open('arc://settings/security')
  const web = p.locator('.web-settings')
  await expect(web).toHaveAttribute('data-compact', 'true')
  const menu = web.getByRole('button', { name: 'Main menu' })
  const panel = web.locator('.ws-drawer')
  const heading = panel.getByRole('heading', { name: 'Settings' })
  const box = (await web.boundingBox())!
  expect(await menu.boundingBox()).toMatchObject({ width: 32, height: 32, x: box.x + 18, y: box.y + 12 })
  expect((await web.locator('.ws-header h1').boundingBox())?.x).toBe(box.x + 56)
  await web.evaluate((root) => {
    const events: string[] = []
    root.addEventListener('transitionrun', (event) => {
      const target = event.target as HTMLElement
      if (!target.classList.contains('ws-drawer') && !target.classList.contains('ws-backdrop')) return
      const style = getComputedStyle(target)
      events.push(
        [
          target.className,
          target.inert ? 'close' : 'open',
          style.transitionProperty,
          style.transitionDuration,
          style.transitionTimingFunction,
        ].join(' '),
      )
      root.dataset.animations = JSON.stringify(events)
    })
  })
  await menu.click()
  await expect(heading).toBeFocused()
  await expect
    .poll(() => panel.boundingBox())
    .toMatchObject({ x: box.x, y: box.y, width: 256, height: box.height })
  expect(await panel.locator('.ws-mark').boundingBox()).toMatchObject({
    x: box.x + 24,
    y: box.y + 16,
    width: 24,
    height: 24,
  })
  await expect(heading).toHaveCSS('font-size', '16px')
  expect((await heading.boundingBox())?.x).toBe(box.x + 64)
  await expect(web.locator('.ws-backdrop')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.5)')
  await expect(web.locator('.ws-body')).toHaveAttribute('inert', '')
  await expect(web.locator('.ws-header')).toHaveAttribute('inert', '')
  const buttons = panel.getByRole('button')
  await p.keyboard.press('Tab')
  await expect(buttons.first()).toBeFocused()
  await p.keyboard.press('Shift+Tab')
  await expect(buttons.last()).toBeFocused()
  await p.keyboard.press('Tab')
  await expect(buttons.first()).toBeFocused()
  await d.snap(info.outputPath('settings-drawer.png'))
  await p.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(web.locator('.ws-body')).toBeFocused()
  await expect(web).toHaveAttribute('data-route', 'security')
  expect(JSON.parse((await web.getAttribute('data-animations'))!).sort()).toEqual([
    'ws-backdrop close opacity 0.2s ease',
    'ws-backdrop open opacity 0.2s ease',
    'ws-drawer close transform 0.2s ease',
    'ws-drawer open transform 0.2s ease',
  ])
  await menu.click()
  await expect(heading).toBeFocused()
  await p.keyboard.press(mod + '+f')
  await expect(web.getByRole('textbox', { name: 'Search settings' })).toBeFocused()
  await expect(panel).toHaveCount(0)
  await expect(web.getByRole('textbox', { name: 'Search settings' })).toBeFocused()
  await p.keyboard.press('Escape')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await menu.click()
  await expect(heading).toBeFocused()
  await expect(panel).toHaveCSS('transition-duration', '0s')
  await p.mouse.click(box.x + 310, box.y + 259)
  await expect(panel).toHaveCount(0)
  await expect(web.locator('.ws-body')).toBeFocused()
})

test('History, Bookmarks and Extensions restore the compact menu button on cancellation', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  for (const title of ['History', 'Bookmarks', 'Extensions']) {
    await d.open('arc://' + title.toLowerCase())
    const web = p.locator('.page-frame.visible .web-settings')
    await web.evaluate((el) => {
      el.style.width = '560px'
    })
    await expect(web).toHaveAttribute('data-compact', 'true')
    const menu = web.getByRole('button', { name: 'Main menu' })
    const panel = web.getByRole('dialog', { name: title + ' menu' })
    await menu.click()
    await expect(panel.getByRole('heading', { name: title })).toBeFocused()
    await expect(panel).toHaveCSS('width', '256px')
    await expect(panel.getByRole('heading', { name: title })).toHaveCSS('font-size', '16px')
    expect((await panel.locator('.ws-drawer-title').boundingBox())?.height).toBe(57)
    await p.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(menu).toBeFocused()
  }
})

test('the built-in toolbar waits for a pause in typing and Return submits immediately', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/security')
  const web = p.locator('.web-settings')
  const panel = web.locator('main')
  await expect(web).toHaveAttribute('data-route', 'security')
  await p.keyboard.press(mod + '+f')
  const field = web.locator('input[aria-label="Search settings"]')
  const clear = web.getByRole('button', { name: 'Clear search' })
  await expect(field).toBeFocused()
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 3000)
  for (const [i, term] of ['m', 'me', 'mem', 'memo', 'memory'].entries()) {
    await field.fill(term)
    await expect(clear).toBeVisible()
    await p.clock.fastForward([499, 399, 299, 199, 199][i])
    expect(await panel.textContent()).not.toContain('Search results')
    await p.clock.fastForward(1)
    await expect(panel).toContainText('Search results')
    await field.clear()
    await p.clock.fastForward(1)
    await expect(panel).not.toContainText('Search results')
  }
  await field.fill('memory')
  await p.clock.fastForward(175)
  await field.fill('  secure   dns')
  await p.clock.fastForward(25)
  expect(await panel.textContent()).not.toContain('Search results')
  await field.press('Enter')
  await expect(panel).toContainText('Search results')
  await expect(field).toHaveValue('  secure   dns')
  await field.press('Escape')
  await p.clock.fastForward(600)
  await p.clock.resume()
  await expect(field).toHaveValue('')
  await expect(field).not.toBeFocused()
  await expect(panel).not.toContainText('Search results')
})

test('marked text and candidate keys stay in the Settings field until the IME commits', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/security')
  const web = p.locator('.web-settings')
  await expect(web).toHaveAttribute('data-route', 'security')
  await p.keyboard.press(mod + '+f')
  const field = web.locator('input[aria-label="Search settings"]')
  await expect(field).toBeFocused()
  const cdp = await p.context().newCDPSession(p)
  try {
    await cdp.send('Input.imeSetComposition', { text: 'あい', selectionStart: 2, selectionEnd: 2 })
    await expect(field).toHaveValue('あい')
    await p.waitForTimeout(550)
    await expect(web).toHaveAttribute('data-route', 'security')
    for (const key of ['Enter', 'Escape'])
      await field.dispatchEvent('keydown', { key, isComposing: true, bubbles: true, cancelable: true })
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('あい')
    await cdp.send('Input.insertText', { text: 'memory' })
    await expect(field).toHaveValue('memory')
    await expect(web.locator('main')).toContainText('Search results')
    await field.press('Escape')
    await expect(field).toHaveValue('')
  } finally {
    await cdp.detach()
  }
})

test('Back supersedes a pending Settings search and the empty compact field folds on blur', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/?search=memory')
  const web = p.locator('.web-settings')
  await web.evaluate((el) => {
    el.style.width = '560px'
  })
  await expect(web).toHaveAttribute('data-compact', 'true')
  await web.getByRole('button', { name: 'Performance' }).click()
  await expect(web).toHaveAttribute('data-route', 'performance')
  const field = web.locator('input[aria-label="Search settings"]')
  await p.keyboard.press(mod + '+f')
  await expect(field).toBeFocused()
  await field.fill('m')
  await web.getByRole('button', { name: 'Clear search' }).click()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('')
  await field.blur()
  await expect(field).toBeHidden()
  await expect(web.getByRole('button', { name: 'Main menu' })).toBeVisible()
  await p.keyboard.press(mod + '+f')
  await expect(field).toBeFocused()
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 3000)
  await field.fill('dns')
  const nav = (name: string) => p.getByRole('button', { name, exact: true }).first()
  await nav('Back').press('Enter')
  await expect(field).toHaveValue('memory')
  await p.clock.fastForward(800)
  await p.clock.resume()
  await expect(field).toHaveValue('memory')
  await nav('Forward').click()
  await expect(web).toHaveAttribute('data-route', 'performance')
  await expect(field).toHaveValue('')
})

test('keyboard focus on Settings in a split redirects Find and leaves the other page untouched', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await p.evaluate(() => window.arc.request('command', { id: 'splitRight' }))
  await d.enter('arc://settings/security')
  const web = p.locator('.web-settings')
  const menu = web.getByRole('button', { name: 'Main menu' })
  await expect(menu).toBeVisible()
  const left = '.page-frame.split.visible webview'
  await d.guestClick('h1', [], left)
  await d.guest(
    "document.body.style.cssText+=';height:300vh;padding-top:144px';window.scrollTo(0,98);true",
    left,
  )
  await expect.poll(() => d.guest('scrollY', left)).toBe(98)
  await expect(p.locator('.page-frame.active webview')).toBeAttached()
  await menu.focus()
  await expect(menu).toBeFocused()
  await expect(p.locator('.page-frame.active .web-settings')).toBeVisible()
  await applicationAction(d, 'find')
  await expect(web.getByRole('textbox', { name: 'Search settings' })).toBeFocused()
  await expect(p.locator('.find')).toHaveCount(0)
  expect(await d.guest('scrollY', left)).toBe(98)
  await d.guestClick('h1', [], left)
  await expect(p.locator('.page-frame.active webview')).toBeAttached()
  await applicationAction(d, 'find')
  await expect(p.getByRole('textbox', { name: 'Find in page' })).toBeFocused()
})

test('Switch to next Split View moves typing out of the web page and into the chosen pane', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const command = (id: string) => p.evaluate((id) => window.arc.request('command', { id }), id)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('input').value='left';true")
  await command('splitRight')
  await d.enter('arc://settings')
  const right = p.locator('.page-frame.visible.split').filter({ has: p.locator('.web-settings') })
  await expect(right).toBeVisible()
  const left = '.page-frame.visible.split webview'
  // Native panes have separate WebContents focus. Embedded webviews
  // share their window's focus controller and follow DOM focus.
  const view = p.locator(left)
  const { guestId, native } = await view.evaluate((el) => ({
    guestId: (el as Electron.WebviewTag).getWebContentsId(),
    native: el.hasAttribute('data-native-page'),
  }))
  const guestFocused = () =>
    native
      ? d.app.evaluate(({ webContents }, id) => webContents.getFocusedWebContents()?.id === id, guestId)
      : view.evaluate((el) => document.activeElement === el)
  const type = (text: string) =>
    native
      ? d.app.evaluate(
          ({ webContents }, text) => webContents.getFocusedWebContents()!.insertText(text),
          text,
        )
      : p.keyboard.type(text)
  await command('focusPreviousPane')
  await expect.poll(guestFocused).toBe(true)
  await d.guest(
    "const input=document.querySelector('input'); input.focus(); input.setSelectionRange(1,3);true",
    left,
  )
  await command('focusNextPane')
  await expect(p.locator('.page-frame.active .web-settings')).toBeVisible()
  await expect.poll(guestFocused).toBe(false)
  await expect.poll(() => right.evaluate((e) => e.contains(document.activeElement))).toBe(true)
  await p.keyboard.press('Tab')
  await expect(right.getByRole('button', { name: 'Main menu' })).toBeFocused()
  await p.keyboard.press('Tab')
  await expect(right.getByRole('button', { name: 'Search settings' })).toBeFocused()
  await p.keyboard.press('Enter')
  const search = right.getByRole('textbox', { name: 'Search settings' })
  await expect(search).toBeFocused()
  await type('privacy')
  await expect(search).toHaveValue('privacy')
  expect(await d.guest("document.querySelector('input').value", left)).toBe('left')
  await command('focusPreviousPane')
  await expect.poll(guestFocused).toBe(true)
  await type('os')
  await expect.poll(() => d.guest("document.querySelector('input').value", left)).toBe('lost')
  await expect(search).toHaveValue('privacy')
})
