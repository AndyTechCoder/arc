import { test, expect, primary, mod } from './browser'

test('Back and Forward menus only list pages in their direction and jump to the chosen history index', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guest('location.assign("/elsewhere")')
  await d.ready('Around Rome')
  await d.guest('location.assign("/next")')
  await d.ready('Italian Gardens')
  const p = d.page
  const back = p.getByRole('button', { name: 'Back', exact: true }).first()
  const forwards = p.getByRole('button', { name: 'Forward', exact: true }).first()
  const box = (await back.boundingBox())!
  await back.click({ button: 'right' })
  const menu = p.getByRole('menu', { name: 'Back history' })
  const rows = menu.getByRole('menuitem')
  await expect(rows).toHaveText(['Around Rome', 'Italian Gardens', 'Hotel de Russie'])
  await d.snap(info.outputPath('history-back.png'))
  const rect = (await menu.boundingBox())!
  expect(rect).toMatchObject({ width: 220, height: 136 })
  expect(rect.x + 110).toBeCloseTo(box.x + box.width / 2, 1)
  expect(rect.y - 6).toBeCloseTo(box.y + box.height + 10, 1)
  const first = (await rows.first().boundingBox())!
  expect(first).toMatchObject({ width: 204, height: 40 })
  const label = (await rows.first().locator('span').boundingBox())!
  expect(label.x - rect.x).toBeCloseTo(40, 1)
  expect((await rows.first().locator('i').boundingBox())?.width).toBe(14)
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('ArrowDown')
  await expect(rows.nth(1)).toHaveClass(/chosen/)
  await p.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  await expect(forwards).toBeEnabled()
  await d.ready('Italian Gardens')
  await forwards.click({ button: 'right' })
  const forward = p.getByRole('menu', { name: 'Forward history' })
  await expect(forward.getByRole('menuitem')).toHaveText(['Around Rome', 'Italian Gardens'])
  await forward.getByRole('menuitem', { name: 'Around Rome' }).click()
  await d.ready('Around Rome')
  await expect(forwards).toBeEnabled()
  await forwards.click()
  await d.ready('Italian Gardens')
  await expect(forwards).toBeDisabled()
})

test('holding a toolbar arrow leaves history closed and a secondary click opens it', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.locator('.dev-toolbar').getByRole('button', { name: 'Site Settings' }).click()
  await p.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await d.guestKey('D', [primary, 'shift'])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const back = p.locator('.normal-toolbar').getByRole('button', { name: 'Back', exact: true })
  await expect(back).toBeEnabled()
  await back.hover()
  const menu = p.getByRole('menu', { name: 'Back history' })
  await p.mouse.down()
  // Arc 1.178.2 keeps a held arrow armed. A secondary click opens the
  // list. Moving away before release neither navigates nor opens a menu.
  await p.waitForTimeout(1000)
  await expect(menu).toHaveCount(0)
  await d.ready('Italian Gardens')
  await p.mouse.move(640, 380)
  await p.mouse.up()
  await expect(menu).toHaveCount(0)
  await d.ready('Italian Gardens')
  await back.click({ button: 'right' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem')).toHaveText(['Hotel de Russie'])
  await d.ready('Italian Gardens')
  await d.snap(info.outputPath('toolbar-history.png'))
  expect(await menu.boundingBox()).toMatchObject({ width: 220, height: 56 })
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await d.ready('Italian Gardens')
  await back.click({ modifiers: process.platform === 'darwin' ? ['Control'] : [] })
  await d.ready('Hotel de Russie')
  await expect(menu).toHaveCount(0)
})

test('a history item jumps to its settings subpage, while modifier-click opens it separately', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings')
  const p = d.page
  const web = p.locator('.web-settings')
  await expect(web).toHaveAttribute('data-compact', 'true')
  await web.locator('main').getByRole('button', { name: 'Privacy and security', exact: true }).click()
  await web.getByRole('button', { name: 'Security', exact: true }).click()
  const back = p.getByRole('button', { name: 'Back', exact: true }).first()
  await back.click({ button: 'right' })
  await p.getByRole('menuitem', { name: 'Settings', exact: true }).click()
  await expect(web).toHaveAttribute('data-route', '')
  const prior = (await d.snapshot()).spaces[0].today
  await p
    .getByRole('button', { name: 'Forward', exact: true })
    .first()
    .click({ modifiers: [mod] })
  await expect(web).toHaveAttribute('data-route', 'privacy')
  const after = await d.snapshot()
  expect(after.spaces[0].today).toHaveLength(prior.length + 1)
  expect(after.items[prior[0]]).toMatchObject({ kind: 'tab', pages: [{ url: 'arc://settings' }] })
})

test('a long Back list keeps wheel movement over the menu at both ends', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.locator('.dev-toolbar').getByRole('button', { name: 'Site Settings' }).click()
  await p.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await d.guestKey('D', [primary, 'shift'])
  const host = await d.app.browserWindow(p)
  try {
    await host.evaluate((win) => win.setContentSize(1008, 406))
  } finally {
    await host.dispose()
  }
  await d.guest(`(()=>{
    document.body.style.height='5000px'
    for(let i=1;i<=16;i++) history.pushState({i}, '', '#step-'+i)
    scrollTo(0, 800)
  })()`)
  const back = p.locator('.normal-toolbar').getByRole('button', { name: 'Back', exact: true })
  await expect(back).toBeEnabled()
  await expect.poll(() => d.guest('scrollY')).toBe(800)
  await back.click({ button: 'right' })
  const menu = p.getByRole('menu', { name: 'Back history' })
  const list = menu.locator('.history-options')
  await expect(menu.getByRole('menuitem')).toHaveCount(12)
  const rect = (await list.boundingBox())!
  const x = rect.x + rect.width - 18
  const y = rect.y + Math.round(rect.height / 2)
  const viewport = (await p.locator('.page-frame.visible webview').boundingBox())!
  expect(x).toBeGreaterThan(viewport.x)
  expect(y).toBeGreaterThan(viewport.y)
  await p.mouse.move(x, y)
  const max = await list.evaluate((el) => el.scrollHeight - el.clientHeight)
  expect(max).toBeGreaterThan(0)
  for (const direction of [1, -1]) {
    for (let i = 0; i < 3; i++) await p.mouse.wheel(0, 800 * direction)
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(direction === 1 ? max : 0)
    await expect(menu.locator('.chosen')).toHaveCount(1)
    await d.snap(info.outputPath(direction === 1 ? 'back-oldest.png' : 'back-newest.png'))
    await expect(menu).toBeVisible()
    expect(await d.guest('[scrollY,location.hash]')).toEqual([800, '#step-16'])
  }
  await p.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  expect(await d.guest('[scrollY,location.hash]')).toEqual([800, '#step-16'])
})

test('holding sidebar arrows moves only the ink and wash, and navigation occurs once on release', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guest("location.assign('/elsewhere')")
  await d.ready('Around Rome')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const head = p.locator('.window-header')
  const back = head.getByRole('button', { name: 'Back', exact: true })
  const forward = head.getByRole('button', { name: 'Forward', exact: true })
  const reload = head.locator('.refresh-button')
  const toggle = head.locator('.sidebar-button')
  for (const [label, button, distance] of [
    ['back', back, -2.8],
    ['forward', forward, 2.8],
    ['reload', reload, 0],
    ['toggle', toggle, 0],
  ] as const) {
    await expect(button).toBeEnabled()
    await button.hover()
    const original = (await button.boundingBox())!
    const glyph = button.locator('.nav-glyph').first()
    await expect(glyph).toHaveCSS('opacity', '0.6')
    const measure = () =>
      button.evaluate((el) => {
        const field = getComputedStyle(el, '::before')
        const mark = el.querySelector('.nav-glyph')!
        const icon = getComputedStyle(mark)
        const badge = el.querySelector('.reload-glyph')
        return {
          opacity: Number(icon.opacity),
          surface: Number(field.scale),
          duration: field.transitionDuration,
          shift: parseFloat(icon.translate) || 0,
          turn: badge ? parseFloat(getComputedStyle(badge).rotate) : 0,
          scale: parseFloat(icon.scale) || 1,
        }
      })
    await p.mouse.down()
    try {
      await expect.poll(async () => (await measure()).opacity).toBeCloseTo(0.92, 3)
      await expect.poll(async () => (await measure()).surface).toBeCloseTo(0.9375, 4)
      await expect.poll(async () => (await measure()).shift).toBeCloseTo(distance, 2)
      if (label === 'reload') await expect.poll(async () => (await measure()).turn).toBeCloseTo(90, 2)
      await expect.poll(async () => (await measure()).scale).toBeCloseTo(0.95, 3)
      expect((await measure()).duration).toContain('0.15s')
      expect(await button.boundingBox()).toEqual(original)
      if (label === 'back') {
        await p.waitForTimeout(1000)
        await d.ready('Around Rome')
        await expect(p.getByRole('menu', { name: 'Back history' })).toHaveCount(0)
      }
      await d.snap(info.outputPath('sidebar-held-' + label + '.png'))
      if (label !== 'back') {
        await p.mouse.move(702, 300)
        await expect.poll(async () => (await measure()).opacity).toBeCloseTo(0.6, 3)
        await expect.poll(async () => (await measure()).surface).toBe(1)
      }
    } finally {
      await p.mouse.up()
    }
    await d.ready('Italian Gardens')
    await expect(forward).toBeEnabled()
    expect(await button.boundingBox()).toEqual(original)
  }
  await forward.click()
  await d.ready('Around Rome')
  await expect(forward).toBeDisabled()
  await expect(forward.locator('.nav-glyph')).toHaveCSS('opacity', '0.25')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await back.hover()
  await p.mouse.down()
  try {
    await expect(back.locator('.nav-glyph')).toHaveCSS('translate', '-2.8px')
    expect(
      await back.evaluate(
        (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length,
      ),
    ).toBe(0)
    await p.mouse.move(604, 320)
  } finally {
    await p.mouse.up()
  }
})

for (const stateOnly of [true, false]) {
  const way = stateOnly ? 'a child’s history.pushState' : 'a link inside a frame'
  test('Back and Forward follow ' + way + ' without replacing the main page', async ({ desktop: d }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const p = d.page
    const back = p.getByRole('button', { name: 'Back', exact: true }).first()
    const forward = p.getByRole('button', { name: 'Forward', exact: true }).first()
    await expect(back).toBeDisabled()
    await expect(forward).toBeDisabled()
    await d.guest(`new Promise(resolve=>{
      window.article=document.createElement('iframe')
      article.src='/child'
      article.onload=()=>resolve(true)
      document.body.append(article)
    })`)
    const path = () => d.guest('article.contentWindow.location.pathname')
    await expect(back).toBeDisabled()
    await d.guest(
      stateOnly
        ? "article.contentWindow.history.pushState({},'','/next');true"
        : "article.contentDocument.querySelector('#link').click();true",
    )
    await expect.poll(path).toBe('/next')
    await expect(back).toBeEnabled()
    await expect(forward).toBeDisabled()
    await back.click()
    await expect.poll(path).toBe('/child')
    await expect(back).toBeDisabled()
    await expect(forward).toBeEnabled()
    await forward.click()
    await expect.poll(path).toBe('/next')
    await expect(back).toBeEnabled()
    await expect(forward).toBeDisabled()
    await expect(p.locator('.side-row.tab.current')).toContainText('Hotel de Russie')
    expect(await d.guest('location.href')).toBe(d.url)
  })
}
