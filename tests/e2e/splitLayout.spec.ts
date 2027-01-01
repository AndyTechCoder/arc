import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { combine, createWorkspace, newSpace, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { test, expect, primary, type Desktop } from './browser'

const command = (d: Desktop, id: string) =>
  d.page.evaluate((id) => window.arc.request('command', { id }), id)
const cards = (d: Desktop) =>
  d.page.locator('.page-frame.visible').evaluateAll((els) =>
    els
      .map((el) => el.getBoundingClientRect())
      .sort((a, b) => a.x - b.x || a.y - b.y)
      .map((r) => r.width),
  )
const menu = (d: Desktop) =>
  d.app.evaluate(({ Menu }) => {
    const app = Menu.getApplicationMenu()!
    const toolbar = app.getMenuItemById('toolbar')!
    return [toolbar.label, toolbar.enabled, app.getMenuItemById('expandPane')!.enabled]
  })
async function normal(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await command(d, 'devMode')
  await expect(d.page.locator('.page-frame.visible .page-toolbar')).toHaveCount(0)
}
async function resize(d: Desktop, width: number) {
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w, width) => w.setContentSize(width, 640), width)
  await win.dispose()
  await expect.poll(() => d.page.evaluate(() => innerWidth)).toBe(width)
}

test('an empty pane anchors the ordinary command bar and cancels without navigating', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  await d.guest('document.querySelector("input").value="keep this draft"')
  const pending = p.locator('.page-frame.pending')
  await d.guestKey('=', ['control', 'shift'])
  await expect(pending).toBeVisible()
  await expect(p.getByRole('combobox', { name: 'Search or Enter URL…', exact: true })).toBeFocused()
  await expect(p.locator('.page-frame.split .page-toolbar')).toHaveCount(2)
  expect(await pending.boundingBox()).toMatchObject({ x: 626, y: 10, width: 388, height: 620 })
  await expect.poll(async () => (await p.locator('.command-position').boundingBox())?.x).toBe(178)
  await expect(p.locator('.side-row.current')).toHaveText(/New Tab/)
  const placeholder = pending.locator('.pending-address')
  await expect(placeholder).toHaveText('Search or Enter URL…')
  const bounds = (await placeholder.boundingBox())!
  expect(bounds.x + bounds.width / 2).toBeCloseTo(810, 0)
  expect(bounds.y + bounds.height / 2).toBeCloseTo(26, 0)
  await expect(pending.locator('.nav-controls button:visible')).toHaveCount(2)
  await expect(pending.locator('.nav-controls button:visible:disabled')).toHaveCount(2)
  await expect(pending.locator('.close-split')).toBeVisible()
  await expect(p.locator('.page-frame.split.active')).toHaveCount(0)
  await expect(pending).not.toHaveCSS('box-shadow', 'none')
  await expect(p.locator('.command .result').first()).toContainText('Switch to Tab')
  await d.snap(info.outputPath('split-pending.png'))
  await p.keyboard.press('Escape')
  await expect(pending).toHaveCount(0)
  await expect.poll(() => cards(d)).toEqual([786])
  await expect(p.locator('.page-frame.visible .page-toolbar')).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('keep this draft')
  await command(d, 'splitLeft')
  await expect(pending).toBeVisible()
  expect(await pending.boundingBox()).toMatchObject({ x: 228, y: 10, width: 388, height: 620 })
  const left = (await placeholder.boundingBox())!
  expect(left.x + left.width / 2).toBeCloseTo(412, 0)
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  expect((await p.locator('.page-frame.active').boundingBox())?.x).toBe(228)
  await expect.poll(() => menu(d)).toEqual(['Show Toolbar', false, true])
  await d.guestKey('D', [primary, 'shift'])
  await d.guestKey('-', ['control', 'shift'])
  await d.ready('Hotel de Russie')
  await expect.poll(() => menu(d)).toEqual(['Show Toolbar', true, false])
  await expect(p.locator('.page-frame.visible .page-toolbar')).toHaveCount(0)
})

test('split bars reveal by hover, activate by click, and retain Back and Forward as room shrinks', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await p.mouse.move(34, 401)
  const a = p.locator('.page-frame.split').first()
  const b = p.locator('.page-frame.split').last()
  const focused = p.locator('.page-frame.split.active')
  await expect.poll(() => cards(d)).toEqual([388, 388])
  await expect(a.locator('.normal-toolbar')).toBeVisible()
  expect((await a.locator('.normal-toolbar').boundingBox())?.height).toBe(32)
  const extras = ['.refresh-button', '.site-trigger', '.bar-split', '.confirm-url']
  for (const sel of extras) {
    await expect(a.locator(sel)).toBeHidden()
    await expect(b.locator(sel)).toBeVisible()
  }
  await expect(a.getByLabel('Close Split View Pane')).toBeVisible()
  await a.locator('.normal-toolbar').hover()
  for (const sel of extras) await expect(a.locator(sel)).toBeVisible()
  await expect(b).toHaveClass(/active/)
  await d.snap(info.outputPath('split-hover.png'))
  await a.locator('.refresh-button').click()
  await expect(a).toHaveClass(/active/)
  await d.ready('Hotel de Russie')
  expect(await focused.evaluate((el) => getComputedStyle(el, '::after').boxShadow)).toContain('2px')
  await resize(d, 948)
  await expect.poll(() => cards(d)).toEqual([350, 350])
  await expect(focused.locator('.refresh-button')).toBeHidden()
  await expect(focused.locator('.site-trigger')).toBeVisible()
  await resize(d, 832)
  await expect.poll(() => cards(d)).toEqual([292, 292])
  await expect(focused.locator('.site-trigger')).toBeHidden()
  await expect(focused.locator('.confirm-url')).toBeHidden()
  await expect(focused.getByLabel('Split View Menu')).toBeVisible()
  for (const frame of [a, b]) {
    for (const name of ['Back', 'Forward', 'Edit URL', 'Close Split View Pane'])
      await expect(frame.getByRole('button', { name, exact: true })).toBeVisible()
    expect(
      await frame.locator('.normal-toolbar').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBe(0)
  }
  await d.snap(info.outputPath('split-narrow.png'))
})

test('expanding, focusing, moving and resizing a split preserves the page and follows the window', async ({
  desktop: d,
}, info) => {
  await normal(d)
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await command(d, 'expandPane')
  await expect.poll(() => cards(d)).toEqual([220, 556])
  await command(d, 'expandPane')
  await resize(d, 1200)
  await expect.poll(() => cards(d)).toEqual([220, 732])
  await d.snap(info.outputPath('split-expanded.png'))
  await d.guestKey('1', ['control', 'shift'])
  await d.ready('Hotel de Russie')
  await expect.poll(() => cards(d)).toEqual([220, 732])
  await command(d, 'expandPane')
  await expect.poll(() => cards(d)).toEqual([732, 220])
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect.poll(() => cards(d)).toEqual([556, 220])
  const p = d.page
  await p.locator('.page-frame.active .bar-split').click()
  await expect(p.getByRole('button', { name: 'Move Left' })).toBeDisabled()
  await p.getByRole('button', { name: 'Move Right' }).click()
  await expect.poll(() => cards(d)).toEqual([220, 556])
  await d.ready('Hotel de Russie')
  const divider = p.getByRole('separator', { name: 'Resize Split View' })
  const box = (await divider.boundingBox())!
  const x = box.x + 5,
    y = box.y + 160
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + 40, y, { steps: 5 })
  await p.mouse.up()
  await expect.poll(() => cards(d)).toEqual([260, 516])
  await divider.dblclick()
  await expect.poll(() => cards(d)).toEqual([388, 388])
  await d.guestKey('1', ['control', 'shift'])
  await d.ready('Italian Gardens')
})

test('a split made from a Favorite and a pinned tab keeps their sidebar homes and live drafts', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  const draft = (value: string) =>
    d.guest('document.querySelector("input").value=' + JSON.stringify(value))
  await command(d, 'favorite')
  const favorite = p.locator('.favorite').first()
  await expect(favorite).toBeVisible()
  await draft('first')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guestKey('D', [primary])
  await draft('second')
  const pin = p.locator('.pinned .side-row.tab').filter({ hasText: 'Italian Gardens' })
  await expect(pin).toBeVisible()
  await favorite.click()
  await d.ready('Hotel de Russie')
  await pin.click({ modifiers: ['Alt'] })
  await d.ready('Italian Gardens')
  const split = p.locator('.today .split-tab.current')
  await expect(split).toHaveCount(1)
  await expect(favorite).toBeVisible()
  await expect(pin).toBeVisible()
  expect(await d.guest('document.querySelector("input").value')).toBe('second')
  await d.guestKey('1', ['control', 'shift'])
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('first')
  await d.snap(info.outputPath('split-pin-copy.png'))
  await pin.click({ modifiers: ['Alt'] })
  await d.ready('Italian Gardens')
  await expect(split.locator('.pane-chip')).toHaveCount(3)
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  await favorite.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
  await p.locator('.today .split-tab .pane-chip').first().click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('first')
})

test('all four pane close buttons remain 24 pt at minimum sidebar width', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  for (const [index, selector] of ['#link', '#new', '#link'].entries()) {
    await d.guestClick(selector, ['alt'])
    await expect(p.locator('.page-frame.split.visible')).toHaveCount(index + 2)
    await d.ready(selector === '#new' ? 'Around Rome' : 'Italian Gardens')
  }
  const handle = p.getByRole('separator', { name: 'Resize Sidebar' })
  for (let i = 0; i < 7; i++) await handle.press('Shift+ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '164')
  const split = p.locator('.today .split-tab.current')
  await split.hover()
  const buttons = split.locator('.pane-archive')
  await expect(buttons).toHaveCount(4)
  await buttons.last().hover()
  await d.snap(info.outputPath('split-four-narrow.png'))
  const heading = (await p.locator('.empty-favorites strong').boundingBox())!
  const detail = (await p.locator('.favorite-hint').boundingBox())!
  expect(heading.y + heading.height).toBeLessThanOrEqual(detail.y)
  const card = (await p.locator('.empty-favorites').boundingBox())!
  expect(detail.y + detail.height).toBeLessThan(card.y + card.height)
  const targets = await buttons.evaluateAll((items) =>
    items.map((item) => {
      const { width, height, right, y, x } = item.getBoundingClientRect()
      const pane = item.parentElement!.getBoundingClientRect()
      return [
        width,
        height,
        pane.right - right,
        y - pane.y,
        document.elementFromPoint(x + 2, y + 12)?.closest('.pane-archive') === item,
      ]
    }),
  )
  expect(targets).toEqual(Array(4).fill([24, 24, 2, 2, true]))
  await buttons.last().click()
  await expect(p.locator('.page-frame.split.visible')).toHaveCount(3)
})

test('the split address editor follows the clicked or keyboard-selected pane and remains clamped as results change', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const panes = p.locator('.page-frame.visible.split')
  const editor = p.locator('.command-position')
  const field = editor.getByRole('combobox')
  const left = panes.first().locator('.toolbar-url')
  const right = panes.last().locator('.toolbar-url')
  async function check(url: string, x: number, y: number) {
    await expect(field).toHaveValue(url)
    await expect.poll(async () => (await editor.boundingBox())?.x).toBe(x)
    expect(await editor.boundingBox()).toMatchObject({ width: 766, y })
    if (url) {
      const first = editor.getByRole('option').first()
      const panes = first.locator('.current-titles bdi')
      await expect(first).toHaveAttribute('aria-selected', 'true')
      await expect(panes).toHaveText(['Hotel de Russie', 'Italian Gardens'])
      await expect(first.locator('.result-trailing, .result-arrow, .result-detail')).toHaveCount(0)
      await expect(editor.getByRole('option')).toHaveCount(5)
      const [a, b] = await panes.evaluateAll((items) => items.map((n) => n.getBoundingClientRect()))
      expect(b.x - a.right).toBeCloseTo(12, 0)
      await expect(editor.getByRole('option').nth(1)).toContainText('Getting Started')
      await expect(editor.getByRole('option').nth(4)).toContainText('Contact the Team')
    }
    await field.fill('new search')
    await expect(editor.locator('.current-titles')).toHaveCount(0)
    expect(await editor.boundingBox()).toMatchObject({ x, y })
    await field.press('Escape')
    await expect(editor).toHaveCount(0)
  }
  await left.click()
  await expect(field).toHaveValue(d.url)
  await d.snap(info.outputPath('address-left.png'))
  await check(d.url, 80, 151.5)
  await right.click()
  await check(d.url + 'next', 178, 151.5)
  await d.guestKey('L', [primary])
  await check(d.url + 'next', 178, 151.5)
  await left.press('Enter')
  await check(d.url, 80, 151.5)
  await command(d, 'flip')
  await expect.poll(() => cards(d)).toEqual([786, 786])
  await left.click()
  await check(d.url, 178, 80)
  await right.click()
  await expect(field).toHaveValue(d.url + 'next')
  await d.snap(info.outputPath('address-below.png'))
  await check(d.url + 'next', 178, 232)
  await d.guestKey('T', [primary])
  await check('', 129, 151.5)
})

test('double-click and Return on a three-pane divider redistribute only its neighbors', async ({
  desktop: d,
}) => {
  await normal(d)
  for (const path of ['next', 'elsewhere']) {
    await d.guestKey('=', ['control', 'shift'])
    await d.enter(d.url + path)
    await d.ready(path === 'next' ? 'Italian Gardens' : 'Around Rome')
  }
  const p = d.page
  const active = p.locator('.page-frame.visible.split.active')
  const id = await active.getAttribute('data-page')
  const dividers = p.getByRole('separator', { name: 'Resize Split View' })
  await expect(dividers).toHaveCount(2)
  await dividers.first().press('Home')
  await dividers.last().press('End')
  await expect.poll(() => cards(d)).toEqual([220, 326, 220])
  await dividers.first().dblclick()
  await expect.poll(() => cards(d)).toEqual([273, 273, 220])
  await expect(active).toHaveAttribute('data-page', id!)
  await dividers.last().press('Enter')
  const half = await p.evaluate(() => Math.round(246.5 * devicePixelRatio) / devicePixelRatio)
  await expect.poll(() => cards(d)).toEqual([273, half, 493 - half])
  await expect(active).toHaveAttribute('data-page', id!)
  await d.ready('Around Rome')
})

test('balancing an 84 pt split reflows both pages and lets a drag take over at the moving seam', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await resize(d, 856)
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const divider = p.getByRole('separator', { name: 'Resize Split View' })
  await divider.press('Home')
  await expect.poll(() => cards(d)).toEqual([220, 388])
  const active = p.locator('.page-frame.visible.split.active')
  const page = await active.getAttribute('data-page')
  const start = () =>
    divider.evaluate((node) => {
      node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      const motions = document.getAnimations().filter((a) => a.id === 'split-balance')
      for (const motion of motions) {
        motion.pause()
        motion.currentTime = 0
      }
      return motions.map((m) => m.effect!.getTiming().duration)
    })
  expect(await start()).toEqual([200, 200, 200])
  const frames = await divider.evaluate((node) => {
    const animations = document.getAnimations().filter((a) => a.id === 'split-balance')
    const panes = [...document.querySelectorAll('.page-frame.visible.split')]
    return [0, 1, 2, 3, 4, 5].map((index) => {
      for (const a of animations) a.currentTime = (index * 1000) / 30
      const [left, right] = panes.map((p) => p.getBoundingClientRect()).sort((a, b) => a.x - b.x)
      const seam = node.getBoundingClientRect()
      return [left.width - 220, left.right - seam.left, right.left - seam.right, right.right]
    })
  })
  for (const [i, [distance, a, b, end]] of frames.entries()) {
    expect(Math.abs(distance - [0, 26, 44, 60, 73, 81.5][i])).toBeLessThan(1)
    expect(Math.abs(a) + Math.abs(b)).toBeLessThan(0.1)
    // Chromium rounds the position and width independently to 1/64 CSS px.
    expect(Math.abs(end - 846)).toBeLessThanOrEqual(1 / 64)
  }
  await p.evaluate(() => {
    for (const a of document.getAnimations()) if (a.id === 'split-balance') a.currentTime = 100
  })
  // Check the two live documents too. On a busy compositor the strip
  // can paint one frame before a sibling WebContentsView receives its size.
  const checkPages = async () => {
    const views = p.locator('.page-frame.visible.split webview')
    const visible = await views.evaluateAll((els) => els.map((el) => [el.clientWidth, el.clientHeight]))
    await expect
      .poll(() =>
        views.evaluateAll((els) =>
          Promise.all(
            els.map((el) => (el as Electron.WebviewTag).executeJavaScript('[innerWidth, innerHeight]')),
          ),
        ),
      )
      .toEqual(visible)
    await expect(views.locator('video.page-layer')).toHaveCount(0)
  }
  await checkPages()
  await d.snap(info.outputPath('split-balance.png'))
  const rect = (await divider.boundingBox())!
  const x = Math.round(rect.x + 5)
  await p.mouse.move(x, 215)
  await p.mouse.down()
  await p.mouse.move(x - 18, 215)
  await p.mouse.up()
  const scale = await p.evaluate(() => devicePixelRatio)
  const leftWidth = Math.round((rect.x - 228) * scale) / scale - 18
  await expect.poll(() => cards(d)).toEqual([leftWidth, 608 - leftWidth])
  await checkPages()
  await expect(active).toHaveAttribute('data-page', page!)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  expect(await start()).toEqual([])
  await expect.poll(() => cards(d)).toEqual([304, 304])
  await command(d, 'flip')
  await expect(divider).toHaveAttribute('aria-orientation', 'horizontal')
  await divider.press('Home')
  const heights = () =>
    p.locator('.page-frame.visible.split').evaluateAll((els) =>
      els
        .map((el) => el.getBoundingClientRect())
        .sort((a, b) => a.y - b.y)
        .map((r) => r.height),
    )
  await expect.poll(heights).toEqual([210, 400])
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await start()).toEqual([200, 200, 200])
  await p.evaluate(() => {
    for (const a of document.getAnimations()) if (a.id === 'split-balance') a.currentTime = 100
  })
  const [upper, lower] = await heights()
  expect(upper).toBeCloseTo(278, 0)
  expect(lower).toBeCloseTo(332, 0)
  await checkPages()
  await p.evaluate(() => {
    for (const a of document.getAnimations()) if (a.id === 'split-balance') a.play()
  })
  await expect.poll(heights).toEqual([305, 305])
  await checkPages()
})

test('Developer Mode in Split View replaces only the matching site toolbar and edits that pane', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  const right = d.url.replace('127.0.0.1', 'localhost') + 'next#view=split'
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(right)
  await d.ready('Italian Gardens')
  const panes = p.locator('.page-frame.visible.split')
  const left = panes.first()
  const second = panes.last()
  const dev = second.locator('.dev-toolbar')
  const normalBar = left.locator('.normal-toolbar')
  const field = dev.getByRole('combobox', { name: 'Developer URL' })
  await expect(second).toHaveClass(/active/)
  await expect(panes.locator('.dev-toolbar')).toHaveCount(1)
  await expect(normalBar).toBeVisible()
  await expect(field).toHaveValue(right)
  await expect(second.locator('.refresh-button')).toHaveCount(0)
  expect((await normalBar.boundingBox())!.height).toBe(32)
  expect((await dev.boundingBox())!.height).toBe(40)
  await normalBar.hover()
  await expect(normalBar.locator('.refresh-button')).toBeVisible()
  await expect(second).toHaveClass(/active/)
  await d.snap(info.outputPath('split-two-toolbars.png'))

  await field.fill(right + '&tag=draft')
  const editor = p.locator('.developer .command input')
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue(right + '&tag=draft')
  const bounds = (await dev.boundingBox())!
  await expect.poll(async () => (await p.locator('.command-position').boundingBox())?.x).toBe(bounds.x)
  expect((await p.locator('.command-position').boundingBox())!.width).toBe(bounds.width)
  await d.snap(info.outputPath('split-developer-edit.png'))
  await p.mouse.click(bounds.x + 95, bounds.y + 380)
  await expect(editor).toHaveCount(0)
  await expect(field).toHaveValue(right + '&tag=draft')
  await normalBar.locator('.toolbar-url').click()
  await expect(left).toHaveClass(/active/)
  await expect(field).toHaveValue(right)
  await p.keyboard.press('Escape')
  await d.ready('Hotel de Russie')
  const toggle = () =>
    process.platform === 'darwin' ? d.guestKey('D', ['control']) : command(d, 'devMode')
  await toggle()
  await expect(panes.locator('.dev-toolbar')).toHaveCount(2)
  await expect(left.getByRole('combobox', { name: 'Developer URL' })).toHaveValue(d.url)
  await field.click()
  await expect(second).toHaveClass(/active/)
  await field.fill(d.url + '#edited=yes')
  await editor.press('Enter')
  await d.ready('Hotel de Russie')
  await expect(field).toHaveValue(d.url + '#edited=yes')
  await toggle()
  await expect(panes.locator('.dev-toolbar')).toHaveCount(0)
  await expect(panes.locator('.normal-toolbar')).toHaveCount(2)
  expect((await d.snapshot()).profiles[0].developerHosts?.['127.0.0.1']).toBe(false)
})

test('clicking the dimmed close control while choosing a third pane cancels only the picker', async ({
  desktop: d,
}) => {
  await normal(d)
  const p = d.page
  const picker = p.locator('.page-frame.pending')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const pages = p.locator('.page-frame.split.visible')
  await expect(pages).toHaveCount(2)
  const left = pages.first()
  const original = '.page-frame.split.visible webview'
  expect(await d.guest('document.title', original)).toBe('Hotel de Russie')
  await d.guest('document.querySelector("input").value="original draft"', original)
  await command(d, 'splitRight')
  await expect(picker).toBeVisible()
  const close = left.locator('.close-split')
  await expect(close).toBeDisabled()
  await expect(picker.locator('.close-split')).toBeEnabled()
  const rect = (await close.boundingBox())!
  await p.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await expect(picker).toHaveCount(0)
  await expect.poll(() => cards(d)).toEqual([388, 388])
  await expect(close).toBeEnabled()
  expect(await d.guest('document.title')).toBe('Italian Gardens')
  expect(await d.guest('document.querySelector("input").value', original)).toBe('original draft')
})

test('split rows distribute backing pixels and keep each close button inset while the sidebar resizes', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const split = p.locator('.today .split-tab.current')
  for (const [index, selector] of ['#link', '#new', '#link'].entries()) {
    await d.guestClick(selector, ['alt'])
    const count = index + 2
    await expect(p.locator('.page-frame.split.visible')).toHaveCount(count)
    await d.ready(selector === '#new' ? 'Around Rome' : 'Italian Gardens')
    await split.hover({ position: { x: 8, y: 12 } })
    await expect(split.locator('.pane-archive:visible')).toHaveCount(count)
    const result = await split.evaluate((row, count) => {
      const tabs = [...row.querySelectorAll<HTMLElement>('.pane-chip')]
      const bad: number[][] = [],
        inset: number[][] = []
      const aligned = (n: number) => Math.round(n * devicePixelRatio) / devicePixelRatio
      const previous = row.style.width
      try {
        // Vary only the lane so we can sample the entire resize range
        // without redrawing the live pages on every pixel.
        for (let width = 164; width <= 500; width++) {
          row.style.width = width - 16 + 'px'
          const { left, width: lane } = row.getBoundingClientRect()
          const slot = (lane - 4) / count
          for (const [i, tab] of tabs.entries()) {
            const rect = tab.getBoundingClientRect()
            const close = tab.querySelector('.pane-archive')!.getBoundingClientRect()
            const first = aligned(slot * i) + 4
            const last = aligned(slot * (i + 1))
            if (rect.left - left !== first || rect.right - left !== last)
              bad.push([width, i, rect.left - left, rect.right - left, first, last])
            if (
              rect.right - close.right !== 2 ||
              close.top - rect.top !== 2 ||
              close.width !== 24 ||
              close.height !== 24
            )
              inset.push([
                width,
                i,
                rect.right - close.right,
                close.top - rect.top,
                close.width,
                close.height,
              ])
          }
        }
      } finally {
        row.style.width = previous
      }
      return { edges: bad.slice(0, 3), buttons: inset.slice(0, 3), misses: [bad.length, inset.length] }
    }, count)
    expect.soft(result, count + ' panes').toEqual({ edges: [], buttons: [], misses: [0, 0] })
    await d.snap(info.outputPath('split-edges-' + count + '.png'))
  }
})

test('keyboard focus leaves room for the archive controls on a narrow split row', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  const handle = p.getByRole('separator', { name: 'Resize Sidebar' })
  for (let i = 0; i < 7; i++) await handle.press('Shift+ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '164')
  const split = p.locator('.today .split-tab.current')
  for (const [index, selector] of ['#link', '#new', '#link'].entries()) {
    await d.guestClick(selector, ['alt'])
    await expect(p.locator('.page-frame.split.visible')).toHaveCount(index + 2)
    await d.ready(selector === '#new' ? 'Around Rome' : 'Italian Gardens')
    if (!index) continue
    await p.mouse.move(260, 100)
    await split.focus()
    await p.keyboard.press('Tab')
    const buttons = split.locator('.pane-archive')
    await expect(buttons).toHaveCount(index + 2)
    await expect(split.locator('.pane-chip').first()).toBeFocused()
    await d.snap(info.outputPath('split-keyboard-' + (index + 2) + '.png'))
    const overlap = await buttons.evaluateAll((items) =>
      items.map((button) => {
        const close = button.getBoundingClientRect()
        const siblings = [...button.parentElement!.children].filter(
          (el) =>
            el !== button &&
            getComputedStyle(el).visibility !== 'hidden' &&
            el.getBoundingClientRect().width > 0,
        )
        return [
          close.width,
          button.parentElement!.getBoundingClientRect().right - close.right,
          siblings.some((el) => el.getBoundingClientRect().right > close.left),
        ]
      }),
    )
    expect.soft(overlap).toEqual(Array(index + 2).fill([24, 2, false]))
  }
})

test('hover on a pinned split shortens only the last pill and leaves the minus clear of the pane', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  await command(d, 'pin')
  const row = p.locator('.pinned .split-tab.current')
  await expect(row.locator('.pane-chip')).toHaveCount(2)
  await p.mouse.move(380, 120)
  const minus = row.locator('.row-close')
  await expect(minus).not.toBeVisible()
  const widths = () =>
    row
      .locator('.pane-chip')
      .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().width))
  const rest = await widths()
  await row.hover()
  await expect(minus).toBeVisible()
  await expect(minus).toHaveAttribute('data-tip', 'Close this item')
  await minus.hover()
  await d.snap(info.outputPath('split-keep-pinned.png'))
  const detail = await minus.evaluate((button) => {
    const row = button.closest('.split-tab')!
    const last = [...row.querySelectorAll('.pane-chip')].at(-1)!.getBoundingClientRect()
    const hit = button.getBoundingClientRect()
    const glyph = button.querySelector('svg')!
    const stroke = glyph.querySelector<SVGGeometryElement>('path,line')!
    const width =
      ((stroke.getTotalLength() + parseFloat(getComputedStyle(stroke).strokeWidth)) *
        glyph.getBoundingClientRect().width) /
      glyph.viewBox.baseVal.width
    return [
      hit.width,
      hit.height,
      row.getBoundingClientRect().right - hit.right,
      hit.left - last.right,
      width,
    ]
  })
  expect.soft(detail).toEqual([24, 24, 6, 5, 14])
  expect.soft(await widths()).toEqual([rest[0], rest[1] - 31])
  await p.mouse.move(380, 120)
  await expect.poll(widths).toEqual(rest)
  await row.hover()
  await minus.click()
  await expect(row).toHaveCount(0)
  await expect(p.locator('.pinned .split-tab .pane-chip')).toHaveCount(2)
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('Option over a split pane close button separates just that live page and keeps its draft', async ({
  desktop: d,
}, info) => {
  await normal(d)
  const p = d.page
  const draft = 'Hotel de Russie · unfinished'
  await d.guest('document.querySelector("input").value = ' + JSON.stringify(draft))
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  await d.guestClick('#new', ['alt'])
  await d.ready('Around Rome')
  const split = p.locator('.today .split-tab')
  const chips = split.locator('.pane-chip')
  await expect(chips).toHaveCount(3)
  const original = await chips.evaluateAll((els) => els.map((el) => el.getAttribute('data-page')))
  const exit = chips.first().locator('.pane-archive')
  await split.hover()
  await exit.hover()
  const tip = p.getByRole('tooltip')
  await expect(tip).toHaveText('Archive this item')
  const guest = await p
    .locator('.page-frame.active webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  const option = (down: boolean) =>
    d.app.evaluate(
      ({ webContents }, { guest, down }) => {
        const page = webContents.fromId(guest)!
        page.focus()
        page.sendInputEvent({
          type: down ? 'keyDown' : 'keyUp',
          keyCode: 'Alt',
          modifiers: down ? ['alt'] : [],
        })
      },
      { guest, down },
    )
  await option(true)
  await expect.soft(tip).toHaveText('Separate from Split View', { timeout: 1250 })
  await d.snap(info.outputPath('split-option-tip.png'))
  await option(false)
  await expect.soft(tip).toHaveText('Archive this item', { timeout: 1250 })
  await exit.click({ modifiers: ['Alt'] })
  await expect(chips).toHaveCount(2)
  expect(await chips.evaluateAll((els) => els.map((el) => el.getAttribute('data-page')))).toEqual(
    original.slice(1),
  )
  const data = await d.snapshot()
  expect(data.archive).toHaveLength(0)
  const separated = p
    .locator('.today .side-row.tab:not(.split-tab)')
    .filter({ hasText: 'Hotel de Russie' })
  await expect(separated).toHaveClass(/current/)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe(draft)
  await chips.last().click()
  await d.ready('Around Rome')
  await split.hover()
  await chips.first().locator('.pane-archive').click()
  await expect(p.locator('.today .split-tab')).toHaveCount(0)
  expect((await d.snapshot()).archive).toHaveLength(1)
})

test('inactive split rows draw a single hairline as tall as the favicons between consecutive panes', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const space = data.spaces[0]
  space.theme = {
    ...emptyTheme,
    appearance: 'dark',
    angle: 90,
    intensity: 1,
    colors: ['#393939', '#393943'],
  }
  data.settings.appearance = 'dark'
  data.settings.sidebarWidth = 261
  data.settings.devLocalhost = false
  openTab(
    data,
    'https://github.com/',
    { spaceId: space.id, zone: 'favorites' },
    'GitHub',
    false,
  ).sleeping = true
  const destination = { spaceId: space.id, zone: 'today' as const }
  for (const panes of [2, 3, 4]) {
    const make = () =>
      openTab(data, 'https://github.com/', destination, 'Issues · VictorKildahl/cra', false)
    const row = make()
    for (let i = 1; i < panes; i++) combine(data, row.id, make().id, 'horizontal', false, space.id)
    row.sleeping = true
  }
  openTab(data, d.url, destination)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.resizeSidebar(261)
  await p.mouse.move(600, 280)
  const rows = p.locator('.today .split-tab:not(.current)')
  await expect(rows).toHaveCount(3)
  const path = info.outputPath('sidebar-split-inactive.png')
  await d.snap(path)
  if (process.env.ARC_TYPE_SAMPLES === '1' && (await p.evaluate(() => devicePixelRatio === 1))) {
    const { sampleSplitLabels } = await import('./sidebarLabels')
    await sampleSplitLabels(p, info)
  }
  const boxes = await rows.evaluateAll((rows) =>
    rows.map((row) =>
      Array.from(row.querySelectorAll('.pane-chip'), (chip) => {
        const icon = chip.querySelector('.symbol-mark')!.getBoundingClientRect()
        const { x, right } = chip.getBoundingClientRect()
        return {
          x,
          right,
          icon: icon.x,
          y: icon.y,
          title: chip.querySelector('.truncate')!.getBoundingClientRect().x,
        }
      }),
    ),
  )
  const pair = boxes.find((panes) => panes.length === 2)!
  expect(pair[0]).toMatchObject({ x: 12, icon: 16, title: 44 })
  const scale = await p.evaluate(() => devicePixelRatio)
  expect(pair[1].icon).toBe(scale === 1 ? 137 : 136.5)
  expect(pair[1].title).toBe(pair[1].icon + 28)
  expect(boxes.map((row) => row.length).sort()).toEqual([2, 3, 4])
  const lines = await d.app.evaluate(
    ({ nativeImage }, { path, boxes, scale }) => {
      const image = nativeImage.createFromPath(path)
      const { width } = image.getSize()
      const bytes = image.toBitmap()
      const at = (x: number, y: number) => {
        const i = 4 * (width * y + x)
        return (bytes[i] + bytes[i + 1] + bytes[i + 2]) / 3
      }
      return boxes.flatMap((row) =>
        row.slice(0, -1).map((chip) => {
          const x = Math.round(chip.right * scale)
          const top = Math.round(chip.y * scale)
          const ink: number[] = []
          let extra = 0
          for (let y = top - 3; y < top + 16 * scale + 3; y++) {
            const bg = at(x + 2, y)
            const alpha = (at(x, y) - bg) / (255 - bg)
            if (y >= top && y < top + 16 * scale) ink.push(alpha)
            else extra = Math.max(extra, alpha)
            extra = Math.max(extra, (at(x + 1, y) - bg) / (255 - bg), (at(x - 1, y) - bg) / (255 - bg))
          }
          return { x, top, min: Math.min(...ink), max: Math.max(...ink), extra }
        }),
      )
    },
    { path, boxes, scale },
  )
  expect(lines).toHaveLength(6)
  for (const line of lines) {
    expect(line.min, JSON.stringify(line)).toBeGreaterThan(0.125)
    expect(line.max, JSON.stringify(line)).toBeLessThan(0.175)
    expect(line.extra, JSON.stringify(line)).toBeLessThan(0.025)
  }
})

test('the active dark split lights its gutter and each 24 pt divider brightens under the pointer', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace('blank')
  const space = data.spaces[0]
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  const pale = newSpace('Pale', space.profileId)
  data.spaces.push(pale)
  for (const s of [space, pale]) {
    const dark = s === space
    s.theme = {
      ...emptyTheme,
      colors: [dark ? '#212121' : '#e6d3ac'],
      appearance: 'dark',
      contentAppearance: dark ? 'dark' : 'light',
      intensity: 1,
    }
    const pos = { spaceId: s.id, zone: 'today' as const }
    const a = openTab(data, d.url, pos)
    const b = openTab(data, d.url + 'next', pos)
    expect(combine(data, a.id, b.id, dark ? 'horizontal' : 'vertical', false, s.id)).toBe(true)
    a.activePage = a.pages[0].id
    s.activeId = a.id
  }
  data.lastSpaceId = space.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const gap = p.getByRole('separator', { name: 'Resize Split View' })
  const pill = gap.locator('i')
  const active = p.locator('.page-frame.visible.split.active')
  const shadow = () => active.evaluate((el) => getComputedStyle(el, '::before').boxShadow)
  const scale = await p.evaluate(() => devicePixelRatio)
  for (const dark of [true, false]) {
    if (!dark) {
      await command(d, 'nextSpace')
      await expect(gap).toHaveClass(/vertical/)
      await d.ready('Hotel de Russie')
    } else await expect(gap).toHaveClass(/horizontal/)
    await p.mouse.move(70, 50)
    await expect(pill).toHaveCSS('opacity', dark ? '0.22' : '0.18')
    const box = (await gap.boundingBox())!
    const bars = p.locator('.page-frame.visible.split > .page-toolbar')
    await expect(bars).toHaveCount(2)
    for (const bar of await bars.all()) await expect(bar).toHaveCSS('height', '32px')
    const mark = (await pill.boundingBox())!
    expect(dark ? box.width : box.height).toBe(10)
    expect([mark.width, mark.height]).toEqual(dark ? [2, 24] : [24, 2])
    expect(Math.abs(mark.x + mark.width / 2 - box.x - box.width / 2)).toBeLessThanOrEqual(0.5 / scale)
    expect(Math.abs(mark.y + mark.height / 2 - box.y - box.height / 2)).toBeLessThanOrEqual(0.5 / scale)
    await expect(pill).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    if (dark) expect(await shadow()).not.toBe('none')
    else expect(await shadow()).toBe('none')
    const snap = async (hover = false) => {
      const path = info.outputPath(
        'split-handle-' + (dark ? 'dark' : 'light') + (hover ? '-hover' : '') + '.png',
      )
      await d.snap(path)
      return path
    }
    const normal = await snap()
    await p.mouse.move(box.x + 2, box.y + 2)
    await expect(pill).toHaveCSS('opacity', dark ? '0.53' : '0.4')
    const hover = await snap(true)
    if (dark) {
      // The Space is a solid color. Use the exposed strip beyond the
      // inactive pane on the right as a simultaneous background sample.
      const margin = await p.evaluate(() => innerWidth - 5)
      await p.mouse.move(70, 50)
      await command(d, 'focusNextPane')
      await d.ready('Italian Gardens')
      expect((await active.boundingBox())!.x).toBeGreaterThan(box.x)
      expect(await shadow()).not.toBe('none')
      const reverse = info.outputPath('split-handle-right.png')
      await d.snap(reverse)
      const sample = await d.app.evaluate(
        ({ nativeImage }, { normal, hover, margin, reverse, box, scale }) => {
          const column = (file: string) => {
            const image = nativeImage.createFromPath(file)
            const { width } = image.getSize()
            const bytes = image.toBitmap()
            return (x: number, y: number) => {
              const i = 4 * (width * Math.round(y * scale) + Math.round(x * scale))
              return (bytes[i] + bytes[i + 1] + bytes[i + 2]) / 3
            }
          }
          const mid = box.y + box.height / 2
          const rest = column(normal)
          const base = rest(margin, mid - 40)
          const pressed = column(hover)
          const alpha = (a: number, b: number) => (a - b) / (255 - b)
          const strength = (at: typeof rest) => alpha(at(box.x + 5, mid), at(box.x + 5, mid - 20))
          const light = (at: typeof rest) =>
            Array.from({ length: 10 * scale }, (_, i) => {
              const x = box.x + i / scale
              return alpha(at(x, mid - 40), base)
            })
          return {
            rest: strength(rest),
            hover: strength(pressed),
            left: light(rest),
            right: light(column(reverse)).reverse(),
          }
        },
        { normal, hover, margin, reverse, box, scale },
      )
      // Arc 1.177, from the first pixel to the far edge. Swapping the
      // active page should mirror the light without moving the gap.
      for (const light of [sample.left, sample.right]) {
        for (const [index, expected] of [
          [0, 0.24],
          [2 * scale - 1, 0.2],
          [5 * scale - 1, 0.145],
          [Math.floor(8.5 * scale), 0.09],
        ]) {
          expect(Math.abs(light[index] - expected), JSON.stringify(light)).toBeLessThan(0.026)
        }
      }
      expect(sample.rest).toBeCloseTo(0.22, 1)
      expect(sample.hover).toBeCloseTo(0.53, 1)
    }
    await gap.press('Arrow' + (dark ? 'Left' : 'Up'))
    await expect(pill).toHaveCSS('opacity', '1')
    await gap.press('Enter')
  }
})
