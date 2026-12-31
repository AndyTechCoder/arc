import { writeFile } from 'node:fs/promises'
import { sampleEntrance } from './entrance'
import { join } from 'node:path'
import { test, expect, mod } from './browser'

test('closed folder opens at its row, preserves keyboard choice under the pointer and searches in place', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const folder = p.getByRole('button', { name: 'Arc Basics', exact: true })
  const card = p.getByRole('dialog', { name: 'Preview Folder' })
  const field = card.getByRole('combobox', { name: 'Search folder' })
  await folder.hover()
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute('placeholder', 'Search Arc Basics…')
  await d.snap(info.outputPath('folder-preview.png'))
  const box = (await folder.boundingBox())!
  const preview = await card.boundingBox()
  expect(preview).toMatchObject({
    x: 232,
    y: Math.round(box.y + box.height / 2 - 71.5),
    width: 240,
    height: 143,
  })
  const tabs = card.getByRole('option')
  await expect(tabs).toHaveCount(2)
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await p.keyboard.press('ArrowDown')
  await tabs.first().hover()
  await expect(tabs.last()).toHaveAttribute('aria-selected', 'true')
  await p.keyboard.type('Brazil')
  await expect(card).toContainText('No tabs matching that search')
  expect(await card.boundingBox()).toEqual(preview)
  await p.keyboard.press(mod + '+a')
  await p.keyboard.type('shortcuts')
  await expect(tabs).toHaveCount(1)
  await p.keyboard.press('Enter')
  await expect(card).toHaveCount(0)
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await expect(p.locator('.side-row.current')).toContainText('Essential Shortcuts')
  await folder.hover()
  await expect(field).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await folder.click()
  await expect(folder).toHaveAttribute('aria-expanded', 'true')
  await expect(field).not.toBeAttached()
  await folder.getByLabel('Preview Folder').click()
  await expect(field).toBeFocused()
  await field.fill('shortcuts')
  // An explicit search, unlike a hover, owns its input until dismissed.
  const unhandled = await folder.evaluate((row) =>
    row.dispatchEvent(new WheelEvent('wheel', { deltaX: -235, bubbles: true, cancelable: true })),
  )
  expect(unhandled).toBe(true)
  await expect(field).toHaveValue('shortcuts')
  await expect(field).toBeFocused()
  await p.keyboard.press('Escape')
  await folder.click()
  await p.mouse.move(737, 430)
  await folder.hover()
  await expect(field).toBeVisible()
  await p.mouse.move(737, 430)
  await expect(card).toHaveCount(0)
})

test('Recent Pages looks up a Favorite by Profile and service without starting the website', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const path = join(d.profile, 'Arc Data Export.md')
  await writeFile(path, '# Design\n\n## Favorites\n- https://www.figma.com/files/recent\n')
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, path)
  await d.beginSetup()
  await p.getByRole('button', { name: /Import Spaces/ }).click()
  await p.getByRole('button', { name: /Choose File/ }).click()
  await p.getByText('Use the first links as shared Favorites').click()
  await p.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Design')
  const profileId = (await d.snapshot()).spaces.find((s) => s.name === 'Design')!.profileId
  await p.evaluate(async (profileId) => {
    for (const [url, title] of [
      ['https://www.figma.com/design/abc/Guide', 'City guide – Figma'],
      ['https://figma.com/files/recent', 'Recent files'],
      ['https://www.figma.com/design/def/Summer', 'Summer collection – Figma'],
      ['https://notfigma.com/review', 'Unrelated item'],
    ])
      await window.arc.request('visit', { profileId, count: true, page: { url, title } })
  }, profileId)
  await p.evaluate(() => window.arc.request('command', { id: 'light' }))
  await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('light')
  const favorite = p.locator('.favorite').first()
  await favorite.hover()
  const card = p.getByRole('dialog', { name: 'Recent Figma Pages' })
  await expect(card.getByRole('option')).toHaveCount(2)
  const reveal = await sampleEntrance(card, [0, 0.5])
  expect(reveal.duration).toBeCloseTo(70, 1)
  expect(reveal.frames[0].scale).toBeCloseTo(0.85, 3)
  expect(reveal.frames[0].opacity).toBe(0)
  expect(reveal.frames[1].scale).toBeGreaterThan(0.95)
  await expect(card).toContainText('Summer collection')
  await expect(card).toContainText('City guide')
  await expect(card).not.toContainText('Unrelated item')
  await expect(card).not.toContainText('Recent files')
  await expect(p.locator('webview')).toHaveCount(0)
  await expect(card).toHaveCSS('color-scheme', 'light')
  const tile = (await favorite.boundingBox())!
  const origin = { x: tile.x + tile.width - 3, y: tile.y + tile.height - 3 }
  await expect.poll(() => card.boundingBox()).toEqual({ ...origin, width: 238, height: 134 })
  await card.getByRole('option').first().hover()
  await expect(card.getByRole('option').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.075)')
  await d.snap(info.outputPath('recent-files.png'))
  await p.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profileId,
  )
  await expect(card).toHaveCount(0)
  await p.mouse.move(640, 430)
  await p.locator('.favorite').first().hover()
  await expect(card).toContainText('Recent Figma files appear here.')
  await expect.poll(() => card.boundingBox()).toEqual({ ...origin, width: 238, height: 64 })
  await expect(p.locator('webview')).toHaveCount(0)
})

test('folder preview times its two delays separately and scales around the left midpoint in both directions', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.body.style.display="none";document.documentElement.style.background="#606062"')
  const folder = p.getByRole('button', { name: 'Arc Basics', exact: true })
  const card = p.locator('.folder-preview')
  const origin = (await folder.boundingBox())!
  const center = { x: origin.x + 40, y: origin.y + 18 }
  await p.mouse.move(125, 58)
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 5000)
  await p.mouse.move(center.x, center.y)
  await p.clock.fastForward(429)
  await expect(card).toHaveCount(0)
  await p.clock.fastForward(1)
  await expect(card).toHaveCount(1)
  await expect(card.getByRole('option').first()).toHaveAttribute('title', 'Learn Arc in Minutes')
  await expect(card.getByRole('option').last()).toHaveAttribute('title', 'Essential Shortcuts')
  if (process.platform === 'darwin')
    await expect(card.locator('[data-system-symbol="previewSearch"]')).toHaveCount(1)
  const midpoint = async () =>
    card.evaluate((el) => {
      const motion = el
        .getAnimations()
        .find((a) => a instanceof CSSAnimation && a.animationName === 'folder-reveal')!
      motion.pause()
      motion.currentTime = 50
      const bounds = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      return {
        opacity: +style.opacity,
        duration: motion.effect!.getTiming().duration,
        width: bounds.width,
        left: bounds.left,
        center: bounds.top + bounds.height / 2,
      }
    })
  const mid = await midpoint()
  expect(mid.duration).toBe(100)
  expect(mid.opacity).toBeCloseTo(0.5, 2)
  expect(mid.width).toBeCloseTo(216, 1)
  expect(mid.left).toBeCloseTo(232, 1)
  expect(mid.center).toBeCloseTo(Math.round(origin.y + origin.height / 2 - 71.5) + 71.5, 1)
  await card.evaluate((el) => el.getAnimations()[0].finish())
  await p.clock.runFor(100)
  const neutral = info.outputPath('preview-neutral.png')
  await d.snap(neutral)
  const top = (await card.boundingBox())!.y
  const gray = await d.app.evaluate(
    ({ nativeImage }, { neutral, top }) => {
      const image = nativeImage.createFromPath(neutral)
      const { width } = image.getSize()
      const scale = width / 1024
      const bytes = image.toBitmap()
      const channel = (offset: number) => bytes[4 * ((top * scale + offset) * width + 441 * scale) + 1]
      return { scale, outer: channel(-1), inner: channel(0), divider: channel(48 * scale) }
    },
    { neutral, top },
  )
  expect(Math.abs(gray.divider - 59)).toBeLessThanOrEqual(4)
  if (gray.scale === 2) {
    expect(Math.abs(gray.outer - 61)).toBeLessThanOrEqual(4)
    expect(Math.abs(gray.inner - 81)).toBeLessThanOrEqual(4)
  }
  // Pause the real reverse call at its midpoint. setTimeout is on the
  // page clock, but the compositor has its own high-resolution timeline.
  await p.evaluate(() => {
    const reverse = Animation.prototype.reverse
    Animation.prototype.reverse = function () {
      reverse.call(this)
      if (this instanceof CSSAnimation && this.animationName === 'folder-reveal') {
        Animation.prototype.reverse = reverse
        this.pause()
        this.currentTime = 50
        document.body.dataset.reversed = 'yes'
      }
    }
  })
  await p.mouse.move(121, 70)
  await p.clock.fastForward(124)
  await expect(card).toHaveCSS('opacity', '1')
  await p.clock.fastForward(1)
  await expect(p.locator('body')).toHaveAttribute('data-reversed', 'yes')
  expect(await midpoint()).toEqual(mid)
  await p.mouse.move(center.x, center.y)
  await expect(card).toHaveCSS('opacity', '1')
  await p.mouse.move(121, 70)
  await p.clock.fastForward(125)
  await expect(card).toHaveCount(0)
  await p.clock.resume()
})

test('a Notion Favorite shows both eras of the app from this Profile without loading a page', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const path = join(d.profile, 'Notion.md')
  await writeFile(path, '# Notes\n\n## Favorites\n- https://app.notion.com/\n')
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, path)
  await d.beginSetup()
  await p.getByRole('button', { name: /Import Spaces/ }).click()
  await p.getByRole('button', { name: /Choose File/ }).click()
  await p.getByText('Use the first links as shared Favorites').click()
  await p.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Notes')
  const profileId = (await d.snapshot()).spaces.find((s) => s.name === 'Notes')!.profileId
  await p.evaluate(async (profileId) => {
    const visit = async (url: string, title: string) =>
      window.arc.request('visit', { profileId, count: true, page: { url, title } })
    await visit('https://notion.so/old', 'Studio handbook – Notion')
    await visit('https://www.notion.so/First-330048003cdf48c0a08cbc8608c34eb9', 'Earlier title')
    await visit('https://app.notion.com/p/New-330048003cdf48c0a08cbc8608c34eb9', 'New title – Notion')
    await visit('https://app.notion.com/p/one', 'Team trip – Notion')
    await visit('https://app.notion.com/login', 'Sign in to Notion')
    await visit('https://calendar.notion.so/today', 'Calendar')
    for (let i = 0; i < 130; i++)
      await visit('https://example.test/guide/' + i, 'Help for app.notion.com and notion.so')
  }, profileId)
  await p.locator('.favorite').first().hover()
  const card = p.getByRole('dialog', { name: 'Recent Notion Pages' })
  await expect(card.getByRole('option')).toHaveCount(3)
  await expect(card.getByRole('option').first()).toContainText('Team trip')
  await expect(card).toContainText('New title')
  await expect(card).toContainText('Studio handbook')
  await expect(card).not.toContainText('Earlier title')
  await expect(card).not.toContainText('Sign in')
  await expect(p.locator('webview')).toHaveCount(0)
  await d.snap(info.outputPath('notion-favorite.png'))
  await p.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profileId,
  )
  await expect(card).toHaveCount(0)
})

test('a horizontal swipe clears a tab title or folder preview and hands focus to Library', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const title = p.locator('.today .side-row.tab.current .row-title')
  const tip = p.getByRole('tooltip')
  const folder = p.getByRole('button', { name: 'Arc Basics', exact: true })
  const card = p.getByRole('dialog', { name: 'Preview Folder' })
  const search = p.getByLabel('Search Archive')
  const swipe = async () => {
    await p.mouse.wheel(-235, 0)
    await expect(search).toBeFocused()
    await expect(tip).toHaveCount(0)
    await expect(card).toHaveCount(0)
    await p.mouse.wheel(235, 0)
    await expect(p.locator('.library')).toHaveCount(0)
    await expect(p.locator('.app')).not.toHaveClass(/with-library/)
    await expect(tip).toHaveCount(0)
    await expect(card).toHaveCount(0)
  }
  await title.hover()
  await expect(tip).toContainText('Hotel de Russie')
  await swipe()
  await folder.hover()
  await expect(card.getByRole('combobox')).toBeFocused()
  await swipe()
  // Chromium can re-hit-test the row under a stationary pointer when the
  // Library finishes sliding away. Let the full folder delay expire.
  await expect.poll(() => folder.evaluate((el) => el.matches(':hover'))).toBe(true)
  await folder.dispatchEvent('pointerover', { pointerType: 'mouse' })
  await p.waitForTimeout(550)
  await expect(card).toHaveCount(0)
  const bounds = (await folder.boundingBox())!
  await p.mouse.move(bounds.x + bounds.width / 2 + 3, bounds.y + bounds.height / 2)
  await expect(card.getByRole('combobox')).toBeFocused()
  await p.mouse.move(45, 547)
  await expect(card).toHaveCount(0)
  await folder.hover()
  await expect(card.getByRole('combobox')).toBeFocused()
  // The discrete macOS gesture may have no corresponding DOM wheel.
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.webContents.send('arc:notice:swipe', { x: 40, y: 165, direction: 'left' }))
  await win.dispose()
  await expect(p.locator('.space-name')).toHaveText('Work')
  await expect(card).toHaveCount(0)
})
