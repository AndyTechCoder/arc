import { test, expect, mod, primary } from './browser'

test('search scopes, completion ranges, Escape restoration, calculator, action order', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const reduced = await p.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  if (!reduced) await p.keyboard.press('Escape')
  await expect(p.locator('.intro.settled')).toBeVisible()
  await d.skip()
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.pressSequentially('twit')
  await expect(field).toHaveValue('twitch.tv')
  await expect
    .poll(() => field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
    .toEqual([4, 9])
  await expect(p.locator('.site-hint')).toHaveText('Search XTab')
  await field.press('Tab')
  await expect(field).toHaveValue('')
  await expect(field).toHaveAttribute('placeholder', 'Search…')
  await field.press('Backspace')
  await expect(field).toHaveValue('twit')
  await field.fill('gm')
  await expect(p.locator('.site-hint')).toHaveCount(0)
  await field.fill('git')
  await field.press('Space')
  await expect(p.locator('.scope,.site-hint')).toHaveCount(0)
  await field.press('Backspace')
  await field.press('Tab')
  await field.fill('test repo')
  const row = p.locator('.result.selected')
  await expect(row).toHaveCSS('background-color', 'rgb(116, 63, 199)')
  expect(await field.evaluate((el) => getComputedStyle(el, '::selection').backgroundColor)).toBe(
    'rgb(116, 63, 199)',
  )
  await expect(p.locator('.scope')).toHaveText('GitHub')
  await expect(p.locator('.result')).toHaveCount(1)
  await d.snap(info.outputPath('search-github.png'))
  await field.press('Escape')
  await expect(field).toHaveValue('')
  await field.press('Tab')
  await expect(p.locator('.scope')).toHaveText('Actions')
  // Getting Started is a pin. Closing it leaves its sidebar entry in place.
  await expect(row).toContainText('Close Tab')
  await field.fill('spl')
  await expect(row).toContainText('Add Split View')
  await expect(p.locator('.result-main strong').first()).toHaveText('Add Split View')
  expect((await p.locator('.result-main strong').allTextContents()).slice(1, 5)).toEqual([
    'Add Top Split',
    'Add Left Split',
    'Add Right Split',
    'Add Bottom Split',
  ])
  await d.snap(info.outputPath('search-actions.png'))
  await field.press('Escape')
  await expect(field).toHaveValue('')
  for (const [expression, value] of [
    ['200 − 10%', '180'],
    ['12% of 32', '3.84'],
    ['sqrt(16) × 3', '12'],
  ]) {
    await field.fill(expression)
    await expect(row.locator('strong')).toHaveText(value)
    await expect(row).toContainText('Copy')
  }
  await field.fill('4*(22+3)/2')
  await expect(row).toContainText('50')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect.poll(() => p.evaluate(() => window.arc.request('clipboard', {}))).toEqual('50')
})

test('background Return duplicates a Switch to Tab while keeping the same tab and editor', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('T', [primary])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const front = (await d.snapshot()).spaces[0].activeId
  await d.guestKey('T', [primary])
  const field = p.locator('.command input')
  await field.fill('Hotel de Russ')
  const rows = p.locator('.command .result')
  await expect(rows.first()).toHaveClass(/selected/)
  await expect(rows.nth(1)).toContainText('Switch to Tab')
  await d.snap(info.outputPath('title-phrase.png'))
  await field.fill('Russie')
  await expect(p.locator('.result.selected')).toContainText('Switch to Tab')
  for (const count of [3, 4]) {
    await field.press(mod + '+Enter')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('Russie')
    await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(count)
    const data = await d.snapshot()
    const { activeId, today } = data.spaces[0]
    expect(activeId).toBe(front)
    expect(data.items[today[0]]).toMatchObject({ kind: 'tab', pages: [{ url: d.url }] })
    expect(data.items[today[0]]).not.toHaveProperty('unread')
    await expect(p.locator('.tab-unread')).toHaveCount(0)
    await expect(p.locator('.side-row.current')).toContainText('New Tab')
    await expect(p.locator('.page-frame.active webview')).toBeVisible()
    await expect(p.getByText('New Tab Created')).toHaveCount(0)
  }
  await d.snap(info.outputPath('search-background.png'))
  await field.press('Escape')
  await expect(p.locator('.side-row.current')).toContainText('Italian Gardens')
  await d.guestKey('L', [primary])
  const developer = p.locator('.page-frame.active.visible .dev-toolbar')
  const overlay = p.locator('.command')
  const rect = (await developer.boundingBox())!
  expect(await overlay.boundingBox()).toMatchObject({ x: rect.x, y: rect.y, width: rect.width })
  await expect(overlay.locator('.bar-info')).toHaveCount(0)
  await field.fill(d.url + 'postcard')
  await field.press(mod + '+Enter')
  await expect(field).toBeFocused()
  expect((await d.snapshot()).spaces[0].activeId).toBe(front)
  await d.snap(info.outputPath('search-developer.png'))
  await field.press('Escape')
})

test('the sidebar field anchors a compact search and the suggestions notice can be dismissed', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const address = p.locator('.sidebar .address')
  const frame = (await address.boundingBox())!
  await address.locator('.address-body').click()
  const bar = p.locator('.command')
  await expect(bar).toBeVisible()
  await expect.poll(() => bar.boundingBox()).toMatchObject({ x: frame.x, y: frame.y, width: 350 })
  await bar.locator('input').fill('')
  await d.snap(info.outputPath('search-compact.png'))
  await p.keyboard.press('Escape')
  await p.keyboard.press(mod + '+l')
  await expect(bar).toBeVisible()
  expect(await bar.boundingBox()).toMatchObject({ width: 766 })
  await p.keyboard.press('Escape')
  await p.keyboard.press(mod + '+t')
  const infoButton = p.getByRole('button', { name: 'About Search Suggestions' })
  await infoButton.click()
  await expect(infoButton).toHaveCount(0)
  await expect(bar.getByText('Search engine suggestions are off.')).toBeVisible()
  expect(await bar.boundingBox()).toMatchObject({ height: 328 })
  expect(await bar.locator('.suggestions-notice').boundingBox()).toMatchObject({ height: 60 })
  await d.snap(info.outputPath('search-notice.png'))
  await bar.getByRole('button', { name: 'Dismiss' }).click()
  await expect(bar.locator('.suggestions-notice')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await p.keyboard.press(mod + '+t')
  await expect(bar).toBeVisible()
  await expect(infoButton).toHaveCount(0)
  expect((await d.snapshot()).settings.suggestionsNoticeDismissed).toBe(true)
})
test('folder commands reveal and pin, Move follows the current page, and Add Left Split inserts before it', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const start = (await d.snapshot()).spaces[0].activeId!
  async function command(query: string, title: string) {
    await d.guestKey('T', [primary])
    await p.locator('.command input').fill(query)
    await p.locator('.result').filter({ hasText: title }).first().click()
    await expect(p.locator('.command')).toHaveCount(0)
  }
  await command('pin to arc basics', 'Pin to Personal / Arc Basics')
  await expect(p.locator('.folder')).toHaveAttribute('aria-expanded', 'true')
  const pinned = await d.snapshot()
  const folder = pinned.items[pinned.spaces[0].pinned[1]]
  expect(folder.kind === 'folder' && folder.children.at(-1)).toBe(start)
  await d.guestKey('D', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toContain(start)
  await command('move', 'Move to Today in')
  await expect.poll(async () => (await d.snapshot()).spaces[1].activeId).toBe(start)
  expect((await d.snapshot()).spaces[0].activeId).toBeNull()
  await d.ready('Hotel de Russie')
  await d.guestKey('T', [primary])
  await p.locator('.command input').fill('add left split')
  await p.locator('.result').filter({ hasText: 'Add Left Split' }).first().click()
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const split = (await d.snapshot()).items[start]
  expect(split).toMatchObject({
    kind: 'tab',
    axis: 'horizontal',
    pages: [{ url: d.url + 'next' }, { url: d.url }],
  })
})

test('Space takes an inline site shortcut without swallowing ordinary spaces or replacements', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/searchEngines')
  await p.getByRole('radio', { name: 'Space or Tab' }).check()
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('a')
  await field.press('Space')
  await expect(field).toHaveValue('a ')
  await field.fill('')
  await field.pressSequentially('youtube')
  await expect(field).toHaveValue('youtube.com')
  const hint = p.locator('.site-hint')
  await expect(hint).toHaveText('Search YouTubeTaborSpace')
  expect(await hint.locator('kbd').first().boundingBox()).toMatchObject({ width: 31, height: 23 })
  expect(await hint.locator('kbd').last().boundingBox()).toMatchObject({ width: 47, height: 23 })
  const gap = await hint.evaluate((el) => {
    const [tab, or, space] = [...el.children].map((k) => k.getBoundingClientRect())
    return [or.x - tab.right, space.x - or.right]
  })
  expect(gap).toEqual([8, 8])
  await d.snap(info.outputPath('site-space-tab.png'))
  await field.press('Space')
  await expect(p.locator('.scope')).toContainText('YouTube')
  await field.press('Backspace')
  await expect(field).toHaveValue('youtube')
  await field.fill('youtube.com')
  await field.press('Home')
  await field.press('Space')
  await expect(field).toHaveValue(' youtube.com')
  await expect(p.locator('.scope')).toHaveCount(0)
})

test('pressing New Tab twice returns to the same selection in the live editor', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const before = (await d.snapshot()).spaces[0]
  await d.guestClick('input')
  await d.guest(
    "document.activeElement.value='send a postcard';document.activeElement.setSelectionRange(7,15);true",
  )
  const p = d.page
  const field = p.locator('.command input')
  for (const query of ['', 'unsent search']) {
    await d.guestKey('T', [primary])
    await expect(field).toBeFocused()
    if (query) await field.fill(query)
    await field.press(mod + '+t')
    await expect(field).toHaveCount(0)
    await expect
      .poll(() =>
        d.guest(`document.hasFocus() && [
      document.activeElement.value,document.activeElement.selectionStart,document.activeElement.selectionEnd
    ]`),
      )
      .toEqual(['send a postcard', 7, 15])
  }
  expect((await d.snapshot()).spaces[0]).toMatchObject({
    activeId: before.activeId,
    today: before.today,
  })
})

test('a click during the floating sidebar entrance keeps the compact Command Bar on the moving field', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.mouse.move(800, 450)
  await p.evaluate(() => window.arc.request('command', { id: 'sidebar' }))
  await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
  const side = p.locator('.sidebar')
  await expect(side).toHaveCSS('visibility', 'hidden')
  await side.evaluate((el) => {
    const start = (event: Event) => {
      if (event.target !== el || (event as TransitionEvent).propertyName !== 'transform') return
      // Switching from the docked frame to the floating inset can move
      // the hidden sidebar half a point. Only freeze the actual reveal.
      if (!el.closest('.app.edge')) return
      const motion = el
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'transform')
      if (!motion) return
      el.removeEventListener('transitionrun', start)
      motion.pause()
      motion.currentTime = 85
    }
    el.addEventListener('transitionrun', start)
  })
  await d.guestKey('Space', ['control'])
  await expect
    .poll(() => side.evaluate((el) => el.getAnimations().some((a) => a.playState === 'paused')))
    .toBe(true)
  const address = side.locator('.address')
  const start = (await address.boundingBox())!
  expect(start.x).toBeLessThan(9)
  expect(start.x + start.width).toBeGreaterThan(45)
  await p.mouse.click(29, start.y + 16)
  const bar = p.locator('.command')
  await expect(bar.locator('input')).toBeFocused()
  for (const time of [130, 170]) {
    await side.evaluate((el, t) => {
      const slide = el
        .getAnimations()
        .find((a) => a instanceof CSSTransition && a.transitionProperty === 'transform')!
      slide.currentTime = t
    }, time)
    const step = (await address.boundingBox())!
    await expect.poll(async () => (await bar.boundingBox())?.x).toBeCloseTo(Math.max(0, step.x), 1)
  }
  await side.evaluate((el) => el.getAnimations().forEach((m) => m.finish()))
  const end = (await address.boundingBox())!
  expect(end.x).toBeGreaterThan(start.x + 1)
  await expect.poll(() => bar.boundingBox()).toMatchObject({ x: end.x, y: end.y, width: 350 })
  await p.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
})

test('the compact address bar holds the floating sidebar until a click on the page', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const root = p.locator('.app')
  const field = p.locator('.sidebar .address-body')
  const bar = p.locator('.command-layer.compact .command')
  await d.guest("window.formDraft='running'")
  await p.mouse.move(850, 502)
  await p.evaluate(() => window.arc.request('command', { id: 'sidebar' }))
  await expect(p.locator('.sidebar')).toHaveCSS('visibility', 'hidden')
  await p.mouse.move(3, 224)
  await expect(root).toContainClass('edge')
  await field.click()
  await expect(bar.locator('input')).toBeFocused()
  await bar.locator('input').fill('unsent.localhost')
  await p.mouse.move(850, 502)
  await expect(root).toContainClass('edge')
  await expect(bar).toBeVisible()
  expect(await p.evaluate(() => !!document.elementFromPoint(98, 542)?.closest('.sidebar'))).toBe(true)
  await p.mouse.click(98, 542)
  await expect(bar).toHaveCount(0)
  await expect(root).toContainClass('edge')
  await field.click()
  await expect(bar.locator('input')).toBeFocused()
  await p.mouse.move(850, 502)
  await expect(root).toContainClass('edge')
  await p.mouse.down()
  await p.mouse.up()
  await expect(bar).toHaveCount(0)
  await expect(root).not.toContainClass('edge')
  await expect(p.locator('.sidebar')).toHaveCSS('visibility', 'hidden')
  expect(await d.guest('window.formDraft')).toBe('running')
})

test('a late native page press dismisses the Command Bar without activating the underlying page', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const shell = d.page
  const id = await shell
    .locator('.page-frame.active.visible webview')
    .evaluate((tag: Electron.WebviewTag) => tag.getWebContentsId())
  await d.guest(
    "window.hits=[];for(const name of ['pointerdown','pointerup','click'])document.addEventListener(name,()=>hits.push(name),true);true",
  )
  // Deliver an event to the old compositor target, even on a fast machine
  // where the page has already been covered by the shell.
  const press = async (...types: ('mouseDown' | 'mouseUp')[]) => {
    await d.app.evaluate(
      ({ webContents }, { id, types }) => {
        const guest = webContents.fromId(id)!
        for (const type of types) {
          guest.sendInputEvent({ type, button: 'left', clickCount: 1, x: 80, y: 380 })
        }
      },
      { id, types },
    )
    return d.guest('new Promise(done=>requestAnimationFrame(()=>done(hits.slice())))')
  }
  const input = shell.locator('.command input')
  for (const key of ['T', 'L']) {
    await d.guestKey(key, [primary])
    await expect(input, key + ' opens the Command Bar').toBeFocused()
    const first = key === 'T' ? await press('mouseDown', 'mouseUp') : await press('mouseDown')
    expect(first).toEqual([])
    await expect(input).toHaveCount(0)
    await expect(shell.locator('.app')).not.toHaveClass(/shield-pages/)
    if (key === 'L') expect(await press('mouseUp')).toEqual([])
  }
  await expect.poll(() => d.guest('hits')).toEqual([])
  expect(await press('mouseDown', 'mouseUp')).toEqual(['pointerdown', 'pointerup', 'click'])
})

test('clicking the New Tab row a second time cancels the Command Bar and restores the page selection', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const row = p.locator('.sidebar .side-row.new-tab')
  const field = p.locator('.command input')
  const before = (await d.snapshot()).spaces[0]
  await d.guestClick('input')
  await d.guest(
    "document.activeElement.value='send a postcard';document.activeElement.setSelectionRange(7,15);true",
  )
  for (const query of ['', 'unsent search']) {
    await row.locator('.new-tab-label').click()
    await expect(field).toBeFocused()
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    if (query) await field.fill(query)
    await row.locator('.row-icon').click()
    await expect(field).toHaveCount(0)
    await expect(row).toHaveAttribute('aria-pressed', 'false')
    await expect
      .poll(() =>
        d.guest(
          'document.hasFocus() && [document.activeElement.value,document.activeElement.selectionStart,document.activeElement.selectionEnd]',
        ),
      )
      .toEqual(['send a postcard', 7, 15])
  }
  expect((await d.snapshot()).spaces[0]).toMatchObject({
    today: before.today,
    activeId: before.activeId,
  })
})

test('the New Tab row switches from the address editor and can cancel on an empty Space', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const row = p.locator('.sidebar .side-row.new-tab')
  const field = p.locator('.command input')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('L', [primary])
  await expect(field).toHaveValue(d.url)
  await row.click()
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await expect(row).toHaveAttribute('aria-pressed', 'true')
  await row.click()
  await expect(field).toHaveCount(0)
  await p.getByLabel('Switch to Work', { exact: true }).click()
  const empty = p.locator('.empty-page')
  await expect(empty).toBeVisible()
  await expect(p.locator('.theme-transition')).toHaveCount(0)
  await row.dblclick()
  await expect(field).toHaveCount(0)
  await expect(row).toHaveAttribute('aria-pressed', 'false')
  await expect(empty).toBeVisible()
  expect((await d.snapshot()).spaces[1].today).toEqual([])
})

test('sliding off New Tab before release keeps the same search and highlighted text', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const row = p.locator('.sidebar .side-row.new-tab')
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('unfinished search')
  await field.evaluate((input: HTMLInputElement) => input.setSelectionRange(3, 10))
  const bounds = (await row.boundingBox())!
  const x = bounds.x + bounds.width / 2
  await p.mouse.move(x, bounds.y + bounds.height / 2)
  await p.mouse.down()
  try {
    await expect(field).toBeFocused()
    await p.mouse.move(x, bounds.y - 12, { steps: 5 })
  } finally {
    await p.mouse.up()
  }
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('unfinished search')
  expect(
    await field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]),
  ).toEqual([3, 10])
  await row.click()
  await expect(field).toHaveCount(0)
})

test('New Tab and the open tab exchange the selection fill in one frame', async ({ desktop: d }) => {
  await d.skip()
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const result = await p.evaluateHandle(async () => {
    const page = document.querySelector<HTMLElement>('.sidebar .side-row.tab.current')!
    const add = document.querySelector<HTMLElement>('.sidebar .side-row.new-tab')!
    const rows = [page, add]
    const paint = () =>
      rows.map((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).boxShadow])
    const frames: string[][][] = []
    await Promise.allSettled(rows.flatMap((el) => el.getAnimations().map((anim) => anim.finished)))
    const base = paint()
    const changed = new MutationObserver(() => {
      // Measuring here forces a style update before the next paint.
      frames.push(paint())
    })
    for (const row of rows) changed.observe(row, { attributes: true, attributeFilter: ['aria-pressed'] })
    return { measure: () => ({ base, frames }), stop: () => changed.disconnect() }
  })
  await p.keyboard.press(mod + '+t')
  await expect(p.locator('.new-tab.current')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(p.locator('.command input')).toHaveCount(0)
  const { base, frames } = await result.evaluate((h) => h.measure())
  await result.evaluate((h) => h.stop())
  await result.dispose()
  expect(base[0]).not.toEqual(base[1])
  expect(frames).toEqual([[base[1], base[0]], base])
})
