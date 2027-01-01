import { test, expect, primary, mod, type Desktop } from './browser'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab, combine, selectTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { sampleSwitcherLabels } from './switcherLabels'
import { focusNativeWindow } from './nativeMenu'

import { pressControlTab, waitForPreview } from './tabPreview'

async function command(d: Desktop, id: string) {
  await d.page.evaluate((id) => window.arc.request('command', { id }), id)
}

test('recent tab previews match the live page, arrows wrap, Escape cancels and releasing Control switches Spaces', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  for (const [path, title] of [
    ['', 'Hotel de Russie'],
    ['next', 'Italian Gardens'],
    ['elsewhere', 'Around Rome'],
  ]) {
    await d.open(d.url + path)
    await d.ready(title)
    await waitForPreview(d)
  }
  await command(d, 'space:1')
  await expect(p.locator('.side-row.current')).toContainText('Around Rome')
  await d.guestKey('Right', [primary, 'alt'])
  await expect
    .poll(async () => (await d.snapshot()).lastSpaceId)
    .toEqual((await d.snapshot()).spaces[1].id)
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await pressControlTab(d)
  const panel = p.locator('.switcher')
  const cards = panel.getByRole('option')
  await expect(cards).toHaveCount(5)
  await expect(panel.locator('.preview-pane img')).toHaveCount(4)
  const selected = panel.locator('.picked')
  await expect(selected).toHaveAccessibleName('Around Rome')
  expect(await panel.boundingBox()).toMatchObject({ x: 41, y: 225, width: 941, height: 190 })
  expect(await selected.boundingBox()).toMatchObject({ x: 238.5, y: 241, width: 182, height: 158 })
  expect(await selected.locator('.preview-screen').boundingBox()).toMatchObject({
    x: 250.5,
    y: 253,
    width: 158,
    height: 105,
  })
  await d.snap(info.outputPath('tab-switcher.png'))
  await p.keyboard.press('ArrowLeft')
  await expect(selected).toHaveAccessibleName('A postcard from Rome')
  await p.keyboard.press('Shift+Tab')
  await expect(cards.last()).toHaveAttribute('aria-selected', 'true')
  await p.keyboard.press('ArrowRight')
  await expect(cards.first()).toHaveAttribute('aria-selected', 'true')
  await cards.nth(2).hover()
  await expect(selected).toHaveAccessibleName('Italian Gardens')
  await p.keyboard.press('Escape')
  // The panel must disappear on Escape. Waiting for Control-up would
  // commit whichever preview happened to be under the pointer.
  await expect(panel).toHaveCount(0)
  await p.keyboard.up('Control')
  await d.ready('A postcard from Rome')
  await pressControlTab(d)
  await d.guestKey('Escape', ['control', 'shift'])
  await expect(panel).toHaveCount(0)
  await p.keyboard.up('Control')
  await d.ready('A postcard from Rome')
  await pressControlTab(d)
  await p.keyboard.up('Control')
  await expect(panel).toHaveCount(0)
  await d.ready('Around Rome')
  expect((await d.snapshot()).lastSpaceId).toBe((await d.snapshot()).spaces[0].id)
})

test('a split has one thumbnail and two icons, and closing a switcher card keeps the other tabs', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await waitForPreview(d)
  await d.guestClick('#new', [primary])
  await expect(p.locator('.side-row.tab').filter({ hasText: 'Around Rome' })).toHaveCount(1)
  await pressControlTab(d)
  const first = p.locator('.preview-card').first()
  await expect(first.locator('.preview-screen.multiple')).toHaveCount(1)
  await expect(first.locator('.preview-pane img')).toHaveCount(2)
  await expect(first.locator('.preview-icons > *')).toHaveCount(2)
  await expect(first.locator('.preview-title')).toHaveCount(0)
  await expect(p.locator('.preview-card.picked')).toHaveAccessibleName('Around Rome')
  await d.snap(info.outputPath('switcher-split.png'))
  await p.keyboard.up('Control')
  await d.ready('Around Rome')
  await pressControlTab(d)
  await p.keyboard.press('ArrowLeft')
  await expect(p.locator('.preview-card.picked')).toHaveAccessibleName('Around Rome')
  // Use the close action dispatched by the Mac menu, independent of the
  // modifier still held down by the switcher.
  await command(d, 'close')
  await expect(p.locator('.preview-card.picked')).not.toHaveAccessibleName('Around Rome')
  await expect(p.locator('.preview-card.picked')).toContainText('')
  await p.keyboard.up('Control')
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  expect((await d.snapshot()).archive[0].tab.pages[0].title).toBe('Around Rome')
})

test('a fresh launch keeps the sidebar and limits Control-Tab to this session', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const space = (await d.snapshot()).spaces[0]
  const [gardens, hotel] = space.today
  await d.restart()
  await d.ready('Italian Gardens')
  const p = d.page
  expect((await d.snapshot()).spaces[0].today).toEqual(space.today)
  const shown = p.getByRole('listbox', { name: 'Recent Tabs' })
  await p.keyboard.down('Control')
  await d.guestKey('Tab', ['control'])
  // Hold through the switcher's opening delay.
  await p.waitForTimeout(330)
  await expect(shown).toHaveCount(0)
  await p.keyboard.up('Control')
  await expect(p.locator('.side-row.current')).toHaveAttribute('data-item', gardens)
  await p
    .locator('.side-row[data-item="' + hotel + '"]')
    .first()
    .click()
  await d.ready('Hotel de Russie')
  await pressControlTab(d)
  await expect(shown.getByRole('option')).toHaveText(['Hotel de Russie', 'Italian Gardens'])
  await p.keyboard.up('Control')
  await d.ready('Italian Gardens')
  await pressControlTab(d)
  await expect(shown.locator('.picked')).toHaveAccessibleName('Hotel de Russie')
  await p.keyboard.up('Control')
  await d.ready('Hotel de Russie')
})

test('a background link is the next Control-Tab card before its first visit', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const space = (await d.snapshot()).spaces[0]
  await d.guestClick('#link', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(2)
  const [opener, child] = (await d.snapshot()).spaces[0].today
  expect(opener).toBe(space.activeId)
  await pressControlTab(d)
  const panel = d.page.locator('.switcher')
  await expect(panel.locator('.picked')).toHaveAttribute('id', 'recent-1')
  await d.page.keyboard.up('Control')
  await d.ready('Italian Gardens')
  expect((await d.snapshot()).spaces[0].activeId).toBe(child)
  await pressControlTab(d)
  await expect(panel.locator('.picked')).toHaveAccessibleName('Hotel de Russie')
  await d.page.keyboard.up('Control')
  await d.ready('Hotel de Russie')
})

test('a quick Control-Tab switches without flashing the panel', async ({ desktop: d }) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await p.evaluate(() => {
    document.body.dataset.showed = 'no'
    new MutationObserver(() => {
      if (document.querySelector('.switcher')) document.body.dataset.showed = 'yes'
    }).observe(document.body, { subtree: true, childList: true })
  })
  // Tab goes to the guest. Once browser chrome takes keyboard focus the
  // operating system sends the modifier release to the outer window.
  await p.keyboard.down('Control')
  await d.guestKey('Tab', ['control'])
  await p.waitForFunction(() => document.activeElement?.classList.contains('switcher-layer'))
  await p.keyboard.up('Control')
  await d.ready('Hotel de Russie')
  await expect(p.locator('body')).toHaveAttribute('data-showed', 'no')
})

test('an empty first compositor surface and a transient capture error still produce a preview', async ({
  desktop: d,
}) => {
  await d.skip()
  // A WebContentsView need not have getType() === 'webview'. Exercise
  // both implementations and prove that the real preview reached the
  // empty image, the transient error and a successful retry, in order.
  const calls = await d.app.evaluateHandle(({ app, nativeImage }, url) => {
    const attempts: string[] = []
    app.on('web-contents-created', (_, guest) => {
      guest.on('did-navigate', (_event, committed) => {
        if (committed !== url || attempts.length) return
        const capture = guest.capturePage.bind(guest)
        guest.capturePage = async (rect, options) => {
          if (!options?.stayHidden || options.stayAwake || guest.getURL() !== url)
            return capture(rect, options)
          if (!attempts.length) {
            attempts.push('empty')
            return nativeImage.createEmpty()
          }
          if (attempts.length === 1) {
            attempts.push('transient')
            throw new Error('UnknownVizError')
          }
          const image = await capture(rect, options)
          if (!image.isEmpty()) attempts.push('ready')
          return image
        }
      })
    })
    return attempts
  }, d.url)
  try {
    await d.open()
    await d.ready('Hotel de Russie')
    await waitForPreview(d)
    expect(await calls.evaluate((steps) => steps.slice(0, 3))).toEqual(['empty', 'transient', 'ready'])
  } finally {
    await calls.dispose()
  }
})

test('two Recent Tabs use the neutral Space palette and preserve the screenshot crop at both densities', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.devLocalhost = false
  data.settings.animations = false
  const space = data.spaces[0]
  space.theme = { ...emptyTheme, appearance: 'dark', colors: ['#161616'], intensity: 1 }
  for (const t of Object.values(data.items)) if (t.kind === 'tab') t.sleeping = true
  const first = openTab(data, d.url + 'next', { spaceId: space.id, zone: 'today' })
  first.name = 'SailfishBrowser…'
  const active = openTab(data, d.url, { spaceId: space.id, zone: 'today' })
  active.name = 'Example Domain'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p
    .locator('.side-row[data-item="' + first.id + '"]')
    .first()
    .click()
  await d.ready('Italian Gardens')
  await p
    .locator('.side-row[data-item="' + active.id + '"]')
    .first()
    .click()
  await d.ready('Hotel de Russie')
  await p.mouse.move(22, 540)
  // The viewport is taller than the card. Only the bottom band should be
  // cropped. Centering the image vertically would cut off both bands.
  await d.guest(`document.body.replaceChildren()
    document.documentElement.style.background =
      'linear-gradient(#a04040 10%,#222 10% 90%,#40a040 90%) fixed'
    new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))`)
  await waitForPreview(d)
  await pressControlTab(d)
  const cards = p.locator('.preview-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toHaveAccessibleName('Example Domain')
  await expect(cards.last()).toHaveAccessibleName('SailfishBrowser…')
  const panel = p.locator('.switcher')
  const session = await p.context().newCDPSession(p)
  try {
    for (const scale of [1, 2]) {
      for (const w of [1023, 1024])
        await session.send('Emulation.setDeviceMetricsOverride', {
          mobile: false,
          width: w,
          height: 640,
          deviceScaleFactor: scale,
        })
      await expect.poll(() => p.evaluate(() => devicePixelRatio)).toBe(scale)
      await expect
        .poll(() => panel.boundingBox())
        .toEqual({ x: 314, y: 225, width: scale === 2 ? 395.5 : 395, height: 190 })
      const image = cards.first().locator('img')
      await expect(image).toHaveCount(1)
      await expect
        .poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0))
        .toBe(true)
      expect(await image.boundingBox()).toMatchObject({
        x: scale === 2 ? 342 : 341.5,
        y: 253,
        width: scale === 2 ? 157.5 : 158,
        height: 105,
      })
      expect(await cards.first().locator('.preview-icon').boundingBox()).toMatchObject({
        x: scale === 2 ? 344 : 343.5,
        y: scale === 2 ? 370 : 370.5,
        width: 16,
        height: 16,
      })
      expect(await cards.last().locator('.preview-icon').boundingBox()).toMatchObject({
        x: 525.5,
        y: scale === 2 ? 370 : 370.5,
        width: 16,
        height: 16,
      })
      // A display-density change can invalidate the compositor's first
      // surface even after Blink has laid out the right number of pixels.
      await expect(async () => {
        const { data: png } = await session.send('Page.captureScreenshot', {
          format: 'png',
          fromSurface: true,
          captureBeyondViewport: true,
          clip: { x: 299, y: 208, width: 426, height: 227, scale: 1 },
        })
        await writeFile(info.outputPath('neutral-tabs-' + scale + 'x.png'), Buffer.from(png, 'base64'))
        const sample = await p.evaluate(async (encoded) => {
          const img = new Image()
          img.src = 'data:image/png;base64,' + encoded
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = img.width
          canvas.height = img.height
          const ctx = canvas.getContext('2d')!
          ctx.drawImage(img, 0, 0)
          const at = (x: number, y: number) =>
            Array.from(ctx.getImageData(x * devicePixelRatio, y * devicePixelRatio, 1, 1).data).slice(
              0,
              3,
            )
          return {
            top: at(115, 49),
            bottom: at(115, 144),
            fill: at(252, 185),
            rim:
              devicePixelRatio === 2
                ? [816, 817, 818, 819, 820].map((x) => at(x / 2, 85)[0])
                : undefined,
          }
        }, png)
        if (scale === 2) expect(sample.rim).toEqual([25, 77, 77, 25, 1])
        expect(sample.top[0] - sample.top[1]).toBeGreaterThan(65)
        for (const value of sample.bottom) expect(Math.abs(value - 34)).toBeLessThan(5)
        for (const value of sample.fill) expect(Math.abs(value - 55)).toBeLessThanOrEqual(2)
      }).toPass({ timeout: 3000, intervals: [32, 64, 128, 256] })
      if (process.env.ARC_TYPE_SAMPLES === '1') await sampleSwitcherLabels(p, session, info, scale)
    }
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
  }
  await p.keyboard.press('Escape')
  await p.keyboard.up('Control')
  await d.ready('Hotel de Russie')
})

test('hover previews independently of the keyboard cursor, Return waits and Control-up commits the hover', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  for (const [path, title] of [
    ['', 'Hotel de Russie'],
    ['next', 'Italian Gardens'],
    ['elsewhere', 'Around Rome'],
  ]) {
    await d.open(d.url + path)
    await d.ready(title)
  }
  await pressControlTab(d)
  const cards = p.getByRole('option')
  const picked = p.locator('.preview-card.picked')
  await expect(picked).toHaveAccessibleName('Italian Gardens')
  await p.keyboard.press('Enter')
  await expect(picked).toHaveAccessibleName('Italian Gardens')
  await cards.first().hover()
  await expect(picked).toHaveAccessibleName('Around Rome')
  await p.keyboard.press('Tab')
  await expect(picked).toHaveAccessibleName('Hotel de Russie')
  await cards.nth(1).hover()
  await expect(picked).toHaveAccessibleName('Italian Gardens')
  await p.mouse.move(50, 550)
  await p.keyboard.up('Control')
  await d.ready('Italian Gardens')
})

async function openRecentCards(d: Desktop, count: number) {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  for (const item of Object.values(data.items)) if (item.kind === 'tab') item.sleeping = true
  const spaceId = data.spaces[0].id
  for (let i = count; i >= 1; i--) {
    const t = openTab(data, i === 1 ? d.url : d.url + '?card=' + i, { spaceId, zone: 'today' })
    t.name = 'Card ' + i
    t.lastActive = Date.now() - i * 1000
  }
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await d.ready('Hotel de Russie')
  for (const id of data.spaces[0].today.slice().reverse()) {
    const row = p.locator('.side-row[data-item="' + id + '"]').first()
    await row.click()
    await expect(row).toHaveClass(/current/)
  }
  await d.ready('Hotel de Russie')
  await p.mouse.move(28, 544)
  await pressControlTab(d)
  const panel = p.locator('.switcher'),
    picked = panel.locator('.picked')
  const cards = panel.getByRole('option')
  await expect(cards).toHaveText(['Card 1', 'Card 2', 'Card 3', 'Card 4', 'Card 5'])
  await expect(picked).toHaveAccessibleName('Card 2')
  const freezeNext = (time: number) =>
    panel.evaluate((el, time) => {
      const slides = () => el.getAnimations({ subtree: true }).filter((m) => m.id === 'switcher-slide')
      const existing = new Set(slides())
      const observer = new MutationObserver(() => {
        const next = slides().filter((m) => !existing.has(m))
        if (!next.length) return
        for (const m of next) {
          m.pause()
          m.currentTime = time
        }
        observer.disconnect()
      })
      observer.observe(el, { childList: true, subtree: true })
    }, time)
  return { p, panel, cards, picked, freezeNext }
}

test('closing again mid-slide keeps each preview on its path and admits the next card in order', async ({
  desktop: d,
}) => {
  const { p, panel, cards, picked, freezeNext } = await openRecentCards(d, 7)
  const offsets = () =>
    cards.evaluateAll((tiles) =>
      tiles.map((tile) =>
        Array.from(tile.children, (child) => {
          const transform = getComputedStyle(child).transform
          return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41
        }),
      ),
    )
  await freezeNext(25)
  await p.keyboard.press('w')
  await expect(cards).toHaveText(['Card 1', 'Card 3', 'Card 4', 'Card 5', 'Card 6'])
  const remaining = (182 * 204) / 318
  const compare = async (positions: number[]) => {
    const measured = await offsets()
    for (const [i, x] of positions.entries()) {
      expect(measured[i]).toHaveLength(2)
      for (const offset of measured[i]) expect(offset).toBeCloseTo(x, 1)
    }
  }
  await compare([0, remaining, remaining, remaining, remaining])
  await p.keyboard.press('ArrowRight')
  await expect(picked).toHaveAccessibleName('Card 4')
  await freezeNext(0)
  await p.keyboard.press('w')
  await expect(cards).toHaveText(['Card 1', 'Card 3', 'Card 5', 'Card 6', 'Card 7'])
  await compare([0, remaining, remaining + 182, remaining + 182, remaining + 182])
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(offsets).toEqual(Array.from({ length: 5 }, () => [0, 0]))
  await p.keyboard.up('Control')
  await expect(panel).toHaveCount(0)
  await expect(d.page.locator('.side-row.current')).toContainText('Card 5')
})

test('closing a highlighted card slides only later contents and admits the sixth most recent tab', async ({
  desktop: d,
}) => {
  const { p, panel, cards, picked, freezeNext } = await openRecentCards(d, 6)
  await freezeNext(0)
  await p.keyboard.press('w')
  await expect(cards).toHaveText(['Card 1', 'Card 3', 'Card 4', 'Card 5', 'Card 6'])
  await expect(picked).toHaveAccessibleName('Card 3')
  const sample = await panel.evaluate((el) => {
    const first = el.querySelector('.preview-card')!
    const tile = el.querySelector('.picked')!
    const image = tile.querySelector('.preview-screen')!
    const slides = el.getAnimations({ subtree: true }).filter((m) => m.id === 'switcher-slide')
    const left = tile.getBoundingClientRect().left
    const frames = [
      0,
      25,
      (1000 * 7) / 120,
      100,
      (1000 * 16) / 120,
      (1000 * 20) / 120,
      (1000 * 25) / 120,
    ].map((time) => {
      for (const m of slides) m.currentTime = time
      return (image.getBoundingClientRect().left - left - 12) / 182
    })
    const summary = {
      frames,
      count: slides.length,
      first: first.getAnimations({ subtree: true }).length,
      still: tile.getBoundingClientRect().left === left,
      clip: getComputedStyle(el).overflow,
    }
    for (const m of slides) m.finish()
    return summary
  })
  expect(sample).toMatchObject({ count: 8, first: 0, still: true, clip: 'clip' })
  const measured = [318, 204, 78, 25, 2, 1, 0].map((x) => x / 318)
  sample.frames.forEach((value, i) => expect(Math.abs(value - measured[i])).toBeLessThan(0.002))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await command(d, 'close')
  await expect(cards).toHaveText(['Card 1', 'Card 4', 'Card 5', 'Card 6'])
  expect((await panel.boundingBox())?.width).toBe(759)
  expect(
    await panel.evaluate(
      (el) => el.getAnimations({ subtree: true }).filter((m) => m.id === 'switcher-slide').length,
    ),
  ).toBe(0)
  await p.keyboard.up('Control')
  await expect(panel).toHaveCount(0)
  await expect(d.page.locator('.side-row.current')).toContainText('Card 4')
})

test('duplicating an open pinned split puts the unopened copy next in Recent Tabs and Control-Tab returns to the source', async ({
  desktop: d,
}) => {
  const data = createWorkspace('blank')
  data.onboarded = true
  data.settings.shortcuts.duplicate = 'Mod+Alt+D'
  data.settings.devLocalhost = false
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'pinned' as const }
  const a = openTab(data, d.url, pos, 'Hotel de Russie')
  const b = openTab(data, d.url + 'next', pos, 'Italian Gardens')
  b.name = 'Villa Borghese'
  b.icon = '🌿'
  combine(data, a.id, b.id, 'horizontal', false, space.id, { surface: 'row', kind: 'insert', index: 1 })
  selectTab(data, a.id, space.id, a.pages[0].id)
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("input").value="source"')
  await d.guestKey('D', [primary, 'alt'])
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned.length).toBe(2)
  const after = await d.snapshot()
  const copy = after.spaces[0].pinned[1]
  expect(after.spaces[0].activeId).toBe(a.id)
  expect(after.items[copy]).toMatchObject({ kind: 'tab', sleeping: true })
  await expect(p.locator('.page-frame.visible webview')).toHaveCount(2)
  await pressControlTab(d)
  const picked = p.locator('.switcher .picked')
  await expect(picked).toHaveAttribute('id', 'recent-1')
  await expect(picked.locator('.preview-pane')).toHaveCount(2)
  await expect(picked).toHaveAccessibleName(/Villa Borghese/)
  await expect(picked.locator('.preview-icons .item-emoji')).toHaveText('🌿')
  await p.keyboard.up('Control')
  await expect.poll(async () => (await d.snapshot()).spaces[0].activeId).toBe(copy)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).not.toBe('source')
  await pressControlTab(d)
  await p.keyboard.up('Control')
  await expect.poll(async () => (await d.snapshot()).spaces[0].activeId).toBe(a.id)
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('source')
})
test('Control-Tab from Site Control Center dismisses the prior site and enters the recent Today copy', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const source = (await d.snapshot()).spaces[0].today[0]
  await d.guestKey('T', [primary])
  const bar = p.locator('.command input')
  await bar.fill('/ Duplicate Current Tab')
  await expect(p.locator('.result.selected strong').first()).toHaveText('Duplicate Current Tab')
  await bar.press('Enter')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(2)
  const after = await d.snapshot()
  expect(after.spaces[0].activeId).toBe(source)
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await expect(p.locator('.site-card')).toBeVisible()
  await p.keyboard.down('Control')
  await p.keyboard.press('Tab')
  await expect(p.locator('.site-card')).toHaveCount(0)
  await expect(p.locator('.switcher .picked')).toHaveAccessibleName('Hotel de Russie')
  await p.keyboard.up('Control')
  await expect.poll(async () => (await d.snapshot()).spaces[0].activeId).toBe(after.spaces[0].today[1])
  await expect(p.locator('.site-card')).toHaveCount(0)
})

test('the assigned Duplicate shortcut copies all selected tabs in one undoable edit', async ({
  desktop: d,
}) => {
  const data = createWorkspace('blank')
  data.settings.shortcuts.duplicate = 'Mod+Alt+D'
  data.settings.animations = false
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'today' as const }
  const a = openTab(data, d.url, pos, 'Hotel de Russie')
  const b = openTab(data, d.url + 'next', pos, 'Italian Gardens')
  const original = space.today.slice()
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await d.ready('Italian Gardens')
  await p
    .locator('.side-row[data-item="' + a.id + '"]')
    .first()
    .click({ modifiers: [mod] })
  await expect(p.locator('.side-row.multi')).toHaveCount(2)
  await p.keyboard.press(mod + '+Alt+d')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(4)
  const after = await d.snapshot()
  expect(after.spaces[0].activeId).toBe(b.id)
  for (const [index, id] of original.entries()) {
    const pair = after.spaces[0].today.slice(index * 2, index * 2 + 2)
    expect(pair[0]).toBe(id)
    expect(pair[1]).not.toBe(id)
    const source = after.items[id]
    expect(source.kind).toBe('tab')
    if (source.kind === 'tab')
      expect(after.items[pair[1]]).toMatchObject({ pages: [{ url: source.pages[0].url }] })
  }
  await p.keyboard.press(mod + '+z')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today).toEqual(original)
})

test('Control–grave steps back from a focused page and again with Recent Tabs open', async ({
  desktop: d,
}) => {
  const data = createWorkspace('blank')
  // Only Arc for Mac ships the alternate chord. On Linux, exercise the
  // same physical key through the customizable backward shortcut.
  if (process.platform !== 'darwin') data.settings.shortcuts.reverseSwitcher = 'Ctrl+`'
  openTab(data, d.url, { spaceId: data.spaces[0].id, zone: 'today' }, 'Hotel de Russie')
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const keyboard = d.page.keyboard
  const picked = d.page.locator('.switcher .picked')
  await keyboard.down('Control')
  await d.guestKey('`', ['control'])
  await expect(picked).toHaveAccessibleName('Hotel de Russie')
  await keyboard.press('Backquote')
  await expect(picked).toHaveAccessibleName('Italian Gardens')
  await keyboard.press('Tab')
  await expect(picked).toHaveAccessibleName('Hotel de Russie')
  await keyboard.up('Control')
  await expect(picked).toHaveCount(0)
  await d.ready('Hotel de Russie')
})

async function customSwitcher(
  d: Desktop,
  key: string,
  priority: 'browser' | 'web' | 'both' = 'browser',
) {
  const data = createWorkspace('blank')
  data.settings.shortcuts.switcher = key
  data.settings.priorities.switcher = priority
  const space = data.spaces[0]
  const pos = { spaceId: space.id, zone: 'today' as const }
  openTab(data, d.url, pos, 'Hotel de Russie')
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
}
test('Escape cancels a reassigned Recent Tabs shortcut while its new modifier stays down', async ({
  desktop: d,
}) => {
  await customSwitcher(d, 'Mod+D')
  const p = d.page
  const panel = p.getByRole('listbox', { name: 'Recent Tabs' })
  await p.keyboard.down(mod)
  await d.guestKey('D', [primary])
  await expect(panel).toBeVisible()
  await expect(panel.locator('.picked')).toHaveAccessibleName('Hotel de Russie')
  await p.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await p.keyboard.up(mod)
  await d.ready('Italian Gardens')
  await p.keyboard.down(mod)
  await d.guestKey('D', [primary])
  await expect(panel).toBeVisible()
  await p.keyboard.up(mod)
  await d.ready('Hotel de Russie')
})
test('a bare function key bound to Recent Tabs switches on press without a phantom modifier', async ({
  desktop: d,
}) => {
  await customSwitcher(d, 'F7')
  await d.guestKey('F7')
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.switcher')).toHaveCount(0)
  await d.page.keyboard.down('F7')
  await d.ready('Italian Gardens')
  await expect(d.page.locator('.switcher')).toHaveCount(0)
  await d.page.keyboard.up('F7')
})

test('a quick Recent Tabs tap survives a delayed website shortcut decision', async ({ desktop: d }) => {
  await customSwitcher(d, 'Mod+D', 'web')
  // Send all four physical transitions in the same main process turn.
  // The key-up therefore precedes the renderer’s default-prevention reply.
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  await d.app.evaluate(
    async ({ webContents }, { id, primary, mod }) => {
      await new Promise<void>((done) => setImmediate(done))
      const page = webContents.fromId(id)!
      page.focus()
      page.sendInputEvent({ type: 'keyDown', keyCode: mod, modifiers: [primary] })
      page.sendInputEvent({ type: 'keyDown', keyCode: 'D', modifiers: [primary] })
      page.sendInputEvent({ type: 'keyUp', keyCode: 'D', modifiers: [primary] })
      page.sendInputEvent({ type: 'keyUp', keyCode: mod })
    },
    { id, primary, mod } as const,
  )
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.switcher')).toHaveCount(0)
})

test('Recent Tabs follows the recording pane while the switcher stays open', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const panel = p.getByRole('listbox', { name: 'Recent Tabs' })
  const privacy = 'Using camera or microphone'
  const dot = panel.locator('.recording-dot')
  const card = panel.getByRole('option').filter({ has: p.locator('.recording-dot') })
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  await d.guest('navigator.mediaDevices.getUserMedia({video:true}).then(s=>window.activeStream=s);true')
  await p
    .locator('.permission')
    .getByText('Allow', { exact: true })
    .click({ modifiers: ['Alt'] })
  await expect(p.locator('.side-row .recording-dot')).toBeVisible()

  await pressControlTab(d)
  await expect(dot).toHaveCount(1)
  await expect(card).toHaveAccessibleName('Hotel de Russie')
  await expect(card).toHaveAccessibleDescription(privacy)
  await expect(dot).toHaveCSS('animation-duration', '0.75s')
  await expect(dot).toHaveCSS('width', '7px')
  await expect(panel.getByRole('option', { name: 'Around Rome' })).toHaveAccessibleDescription('')
  await d.snap(info.outputPath('switcher-camera.png'))
  await p.keyboard.press('Escape')
  await p.keyboard.up('Control')
  await expect(panel).toBeHidden()

  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  await expect(p.locator('.pane-chip .recording-dot')).toHaveCount(1)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await pressControlTab(d)
  await expect(dot).toHaveCount(1)
  await expect(card.locator('.preview-icons > *').first().locator('.recording-dot')).toBeVisible()
  await expect(card).toHaveAccessibleDescription('Using camera or microphone in pane 1')
  await expect(dot).toHaveCSS('animation-iteration-count', '1')
  await d.snap(info.outputPath('switcher-camera-split.png'))
  await d.guest(
    'activeStream.getTracks().forEach(t => t.stop());true',
    '.page-frame.visible:not(.active) webview',
  )
  await expect(dot).toHaveCount(0)
  await expect(panel.locator('.preview-icons')).toBeVisible()
  await expect(panel.locator('[aria-description]')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await p.keyboard.up('Control')
  await d.ready('Italian Gardens')
})

test('Recent Tabs parks a pinned Peek and returns to the live card with its draft intact', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await expect(p.locator('.pinned .side-row.current')).toContainText('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  await d.guest("document.querySelector('input').value='May 14'")
  const card = p.locator('.page-frame.visible.peek')
  await expect(card).toBeVisible()
  const id = await card.getAttribute('data-page')
  const list = p.getByRole('listbox', { name: 'Recent Tabs' })
  await pressControlTab(d)
  await expect(list.locator('.picked')).toHaveAccessibleName('Around Rome')
  await d.snap(info.outputPath('recent-tabs-from-peek.png'))
  await p.keyboard.up('Control')
  await d.ready('Around Rome')
  await expect(card).toHaveCount(0)
  // Hovering the pinned row offers its archive control in place of the badge.
  await p.locator('.sidebar-footer .plus-btn').hover()
  await expect(p.locator('.side-row .peek-badge')).toBeVisible()
  await pressControlTab(d)
  await p.keyboard.up('Control')
  await expect(card).toHaveAttribute('data-page', id!)
  await d.ready('Italian Gardens')
  expect(await d.guest("document.querySelector('input').value")).toBe('May 14')
  await p.getByLabel('Close Peek', { exact: true }).click()
  await d.ready('Hotel de Russie')
})

test('Control-Tab follows each window’s own recent order even when both revisit the same tabs', async ({
  desktop: d,
}) => {
  await d.skip()
  const first = d.page
  for (const [path, title] of [
    ['', 'Hotel de Russie'],
    ['next', 'Italian Gardens'],
    ['elsewhere', 'Around Rome'],
  ]) {
    await d.open(d.url + path)
    await d.ready(title)
  }
  const opened = d.app.waitForEvent('window')
  await first.evaluate(
    (url) => window.arc.request('openWindow', { mode: 'browser', url }),
    d.url + 'postcard',
  )
  const second = await opened
  d.page = second
  await focusNativeWindow(d, second)
  await d.ready('A postcard from Rome')
  await second.locator('.today .side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('input').value = 'second window draft'")

  d.page = first
  await focusNativeWindow(d, first)
  await d.ready('Around Rome')
  await pressControlTab(d)
  const cards = first.locator('.switcher').getByRole('option')
  await expect(cards.nth(1)).toHaveAccessibleName('Italian Gardens')
  await expect(cards.nth(2)).toHaveAccessibleName('Hotel de Russie')
  await first.keyboard.up('Control')
  await d.ready('Italian Gardens')
  await expect(second.locator('.side-row.current')).toContainText('Hotel de Russie')
  d.page = second
  await focusNativeWindow(d, second)
  expect(await d.guest("document.querySelector('input').value")).toBe('second window draft')
  await pressControlTab(d)
  await expect(second.locator('.switcher .picked')).toHaveAccessibleName('A postcard from Rome')
  await second.keyboard.up('Control')
  await d.ready('A postcard from Rome')
})
