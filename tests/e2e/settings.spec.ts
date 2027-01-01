import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, mod, primary, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'
import { createWorkspace, tabsIn } from '../../src/shared/workspace'

// The window may disappear on key down before Chromium acknowledges key up.
async function closeWith(page: Desktop['page'], key: string) {
  const closed = page.waitForEvent('close')
  await page.keyboard.press(key).catch((e) => {
    if (!String(e).includes('Target page, context or browser has been closed')) throw e
  })
  await closed
}

async function open(d: Desktop) {
  await d.skip()
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await wait
  settings.setDefaultTimeout(6000)
  await expect(settings.getByRole('tab', { name: 'Account' })).toHaveAttribute('aria-selected', 'true')
  await settings.evaluate(async () => {
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations().map((a) => a.finished))
  })
  return settings
}

async function toolbarArtwork(page: Desktop['page']) {
  await expect(page.locator('#pref-Links .settings-glyph > svg')).toBeVisible()
  const native = process.platform === 'darwin' && (await page.evaluate(() => devicePixelRatio >= 1.5))
  for (const name of ['General', 'Profiles', 'Shortcuts', 'Advanced']) {
    const glyph = page.locator('#pref-' + name + ' .settings-glyph')
    await expect(glyph.locator('[data-system-symbol]')).toBeVisible({ visible: native })
    await expect(glyph.locator('svg')).toBeVisible({ visible: !native })
  }
}

test('Settings uses a fixed frame, precise cards, independent Profiles and immediate saves', async ({
  desktop: d,
}, info) => {
  const page = await open(d)
  expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([684, 650])
  await page.getByRole('tab', { name: 'General' }).click()
  const card = page.locator('.pref-card').first()
  await expect(card).toBeVisible()
  await page.screenshot({ path: info.outputPath('general.png') })
  await expect(page.locator('.general-settings > .pref-card')).toHaveCount(3)
  expect(await card.boundingBox()).toEqual({ x: 64, y: 108, width: 556, height: 73 })
  expect(await page.locator('.general-settings > .pref-card').nth(1).boundingBox()).toEqual({
    x: 64,
    y: 189,
    width: 556,
    height: 90,
  })
  for (const name of ['Automatically check for updates', 'Warn before quitting']) {
    expect(await card.getByRole('switch', { name }).boundingBox()).toMatchObject({
      width: 36,
      height: 16,
    })
  }
  const previews = page.getByRole('button', { name: 'Previews Settings…' })
  expect(await previews.boundingBox()).toEqual({ x: 467.5, y: 199, width: 142.5, height: 24 })
  await previews.click()
  const sheet = page.getByRole('dialog', { name: 'Show Arc Previews' })
  await expect(sheet).toBeVisible()
  await page.screenshot({ path: info.outputPath('preview-sheet.png'), animations: 'disabled' })
  const box = await sheet.boundingBox()
  expect(box).toMatchObject({ x: 131, width: 422 })
  expect(box?.height).toBeCloseTo(371.5, 0)
  const folder = sheet.getByRole('checkbox', { name: 'Arc Folders' })
  expect(await folder.locator('i').boundingBox()).toMatchObject({ x: 154.5, width: 16, height: 16 })
  expect(
    (await sheet.getByRole('checkbox').last().boundingBox())!.y - (await folder.boundingBox())!.y,
  ).toBe(171)
  await sheet.getByRole('button', { name: 'Learn more' }).click()
  await expect(sheet).toContainText('unread feed')
  await folder.click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(previews).toBeFocused()
  await previews.click()
  await expect(sheet.getByRole('heading')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(previews).toBeFocused()
  await expect(page.locator('.settings-window')).toBeVisible()
  await page.getByRole('button', { name: 'Profile Settings…' }).click()
  await expect(page.getByRole('tab', { name: 'Profiles' })).toHaveAttribute('aria-selected', 'true')
  await toolbarArtwork(page)
  await page.screenshot({ path: info.outputPath('profiles.png') })
  expect(await page.locator('.profile-settings-grid').boundingBox()).toEqual({
    x: 64,
    y: 160,
    width: 556,
    height: 478,
  })
  expect(await page.locator('.profile-list').boundingBox()).toMatchObject({
    x: 64,
    width: 205,
    height: 478,
  })
  expect(await page.locator('.profile-list [aria-pressed=true]').boundingBox()).toEqual({
    x: 80,
    y: 202,
    width: 173,
    height: 32,
  })
  const profileCards = page.locator('.profile-settings-grid > div:last-child > .pref-card')
  expect(await profileCards.first().boundingBox()).toEqual({ x: 279, y: 160, width: 341, height: 126 })
  expect(await profileCards.nth(1).boundingBox()).toEqual({ x: 279, y: 294, width: 341, height: 134 })
  expect(await profileCards.last().boundingBox()).toEqual({ x: 279, y: 458, width: 341, height: 180 })
  await expect(profileCards.last().getByRole('button')).toHaveCount(5)
  await page.getByRole('button', { name: 'Learn more about Auto-Archive' }).click()
  await expect(page.getByRole('dialog')).toContainText('Today tabs')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Add Profile' }).click()
  await page.getByRole('textbox', { name: 'Profile name' }).fill('Travel')
  await page.getByRole('button', { name: 'Create Profile' }).click()
  await page.getByLabel('Search engine', { exact: true }).selectOption('DuckDuckGo')
  await page.getByLabel('Archive tabs after').selectOption('168')
  const interval = page.getByRole('dialog', { name: 'Arc will now archive your tabs after 7 days' })
  await expect(interval).toContainText('or only your Travel Profile?')
  expect(
    await interval
      .locator('.sheet-actions button')
      .evaluateAll((buttons) => buttons.every((b) => b.scrollWidth <= b.clientWidth)),
  ).toBe(true)
  await page.screenshot({
    path: info.outputPath('profile-archive-interval.png'),
    animations: 'disabled',
  })
  await interval.getByRole('button', { name: 'Only this Profile' }).click()
  await page.getByRole('button', { name: 'Search Settings…' }).click()
  await page.getByRole('button', { name: 'Add Site Search' }).click()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Exchange')
  await page.getByRole('textbox', { name: 'Shortcut' }).fill('xc')
  await page.getByRole('textbox', { name: /URL with/ }).fill(d.url + '?q=%s')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Exchange', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: /Default —/ }).click()
  await expect(page.getByLabel('Archive tabs after')).toHaveValue('12')
  await expect(page.getByLabel('Search engine', { exact: true })).toHaveValue('Google')
  const data = await d.snapshot()
  expect(data.profiles[1]).toMatchObject({ name: 'Travel', engine: 'DuckDuckGo', archiveHours: 168 })
  expect(data.profiles[1].searches.at(-1)).toMatchObject({ keyword: 'xc', template: d.url + '?q=%s' })
  expect(data.settings.folderPreview).toBe(false)
  await closeWith(page, mod + '+w')
  await d.restart()
  expect((await d.snapshot()).profiles[1]).toEqual(data.profiles[1])
})

test('Link destinations, custom shortcuts, command dispatch and dark mode', async ({
  desktop: d,
}, info) => {
  const page = await open(d)
  await page.getByRole('tab', { name: 'Links' }).click()
  await page.screenshot({ path: info.outputPath('links.png') })
  const cardsInLinks = page.locator('.links-settings > .pref-card')
  expect(await page.locator('.little-illustration').boundingBox()).toMatchObject({
    x: 60,
    y: 135,
    width: 563,
  })
  expect(await cardsInLinks.first().boundingBox()).toMatchObject({
    x: 64,
    y: 303,
    width: 556,
    height: 155,
  })
  expect(await cardsInLinks.nth(1).boundingBox()).toMatchObject({
    x: 64,
    y: 563,
    width: 556,
    height: 93,
  })
  await page.getByRole('tab', { name: 'Links' }).press('ArrowLeft')
  await expect(page.getByRole('tab', { name: 'Max' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Links' })).toBeFocused()
  await page.locator('.links-settings').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  expect(await cardsInLinks.first().boundingBox()).toMatchObject({ y: 160 })
  await page.screenshot({ path: info.outputPath('links-bottom.png') })
  await page.getByRole('button', { name: 'Air Traffic Control…' }).click()
  await page.getByRole('button', { name: 'New Route' }).click()
  await page.getByLabel('Route pattern').last().fill('travel.test')
  await page.getByLabel('Match type').last().selectOption('equals')
  const second = (await d.snapshot()).spaces[1]
  await page.getByLabel('Open in', { exact: true }).last().selectOption(second.id)
  await page.getByLabel('Default destination').selectOption('current')
  await page.screenshot({ path: info.outputPath('routing.png') })
  await page.keyboard.press('Escape')
  const data = await d.snapshot()
  expect(data.settings.routes.at(-1)).toMatchObject({
    match: 'equals',
    pattern: 'travel.test',
    target: second.id,
  })
  expect(data.settings.littleArc).toBe(false)
  await page.getByRole('tab', { name: 'Shortcuts' }).click()
  await page.getByRole('searchbox').fill('Show/Hide Sidebar')
  await page.getByRole('button', { name: 'Record Show/Hide Sidebar' }).click()
  await page.keyboard.press(mod + '+Shift+u')
  expect((await d.snapshot()).settings.shortcuts.sidebar).toBe('Mod+Shift+U')
  await page.getByRole('searchbox').fill('')
  await page.screenshot({ path: info.outputPath('shortcuts.png') })
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(page.locator('.settings-window')).toHaveCSS('color', /rgb\(193, 193, (?:193|200)\)/)
  await page.getByRole('tab', { name: 'Advanced' }).click()
  const cards = page.locator('.advanced-settings > .pref-card')
  const feedback = cards.first().getByRole('switch', { name: /Haptic feedback/ })
  if (process.platform === 'darwin') {
    await expect(feedback).toBeChecked()
    await feedback.click()
    expect((await d.snapshot()).settings.haptics).toBe(false)
    await feedback.click()
    await expect(feedback).toBeChecked()
  } else await expect(feedback).toHaveCount(0)
  const first = (await cards.first().boundingBox())!
  const switchCard = (await cards.nth(1).boundingBox())!
  expect(switchCard.y - first.y - first.height).toBe(10)
  const offset = process.platform === 'darwin' ? 0 : 41
  expect(first).toMatchObject({ x: 64, y: 108, width: 556, height: 81 - offset })
  expect(switchCard).toMatchObject({ x: 64, y: 199 - offset, width: 556, height: 173 })
  expect(await cards.last().boundingBox()).toMatchObject({ y: 382 - offset, height: 122 })
  expect(await page.getByRole('button', { name: 'Export Data' }).boundingBox()).toMatchObject({
    x: 524.5,
    y: 514 - offset,
    width: 95.5,
    height: 24,
  })
  const rows = cards.nth(1).locator('.pref-field')
  const heights = await rows.evaluateAll((items) =>
    items.map((row) => row.getBoundingClientRect().height),
  )
  expect(heights).toEqual([39, 41, 41, 50])
  await page.screenshot({ path: info.outputPath('advanced-dark.png') })
  await closeWith(page, 'Escape')
  await d.page.keyboard.press(mod + '+Shift+u')
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
  await d.page.keyboard.press(mod + '+s')
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
})

test('Max changes six switches together, remembers separate choices and explains network requests', async ({
  desktop: d,
}, info) => {
  const page = await open(d)
  await page.getByRole('tab', { name: 'Max' }).click()
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(page.locator('.settings-window')).toHaveCSS('color', /rgb\(193, 193, (?:193|200)\)/)
  const hero = page.getByRole('img', { name: 'Arc Max' })
  expect(await hero.boundingBox()).toMatchObject({ x: 0, y: 88, width: 684, height: 128 })
  const list = page.locator('.max-features')
  expect(await list.boundingBox()).toMatchObject({ x: 64, width: 556 })
  await expect(list.locator('.max-art')).toHaveCount(6)
  expect(
    await list.getByRole('switch').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label'))),
  ).toEqual([
    'Tidy Tabs',
    'Instant Links',
    '5-Second Previews',
    'Tidy Tab Titles',
    'Tidy Downloads',
    'ChatGPT in the Command Bar',
  ])
  const enabled = list.getByRole('switch', { checked: true })
  const auto = page.getByRole('switch', { name: 'Automatically enable future Arc Max features' })
  await expect(enabled).toHaveCount(0)
  await expect(auto).not.toBeChecked()
  await page.screenshot({ path: info.outputPath('max-features.png'), animations: 'disabled' })
  expect(await page.locator('.max-master').boundingBox()).toMatchObject({
    x: 64,
    y: 296,
    width: 556,
    height: 84,
  })
  expect(await list.boundingBox()).toMatchObject({ x: 64, y: 404, width: 556, height: 485 })
  expect(await list.locator('.max-art').first().boundingBox()).toMatchObject({
    x: 74,
    y: 413,
    width: 94,
    height: 62,
  })
  expect(await list.getByRole('switch').first().boundingBox()).toMatchObject({
    x: 574,
    y: 436,
    width: 36,
    height: 16,
  })
  await expect(list.locator('.max-art').first()).toHaveCSS('overflow', 'hidden')
  for (const [name, title] of [
    ['You can also search multiple queries!', 'Search for several pages'],
    ['certain websites.', 'Preview links'],
  ]) {
    await page.getByRole('button', { name }).click()
    await expect(page.getByRole('dialog', { name: title })).toBeVisible()
    await page.getByRole('button', { name: 'Done' }).click()
  }
  await page.getByRole('button', { name: 'Learn more about what we send' }).click()
  const dialog = page.getByRole('dialog', { name: 'What Max sends' })
  await expect(dialog).toContainText('Bing')
  await expect(dialog).toContainText('cookies')
  await page.screenshot({ path: info.outputPath('max-data.png'), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Turn On Max' }).click()
  await expect(enabled).toHaveCount(6)
  await expect(auto).not.toBeChecked()
  await list.getByRole('switch', { name: 'ChatGPT in the Command Bar' }).click()
  await expect(enabled).toHaveCount(5)
  await page.locator('.settings-body').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  expect(await list.boundingBox()).toMatchObject({ y: 103 })
  await page.screenshot({ path: info.outputPath('max-bottom.png'), animations: 'disabled' })
  await page.getByRole('button', { name: 'Turn On All' }).click()
  await expect(enabled).toHaveCount(6)
  await page.getByRole('button', { name: 'Turn Off Max' }).click()
  await expect(enabled).toHaveCount(0)
  await auto.click()
  await list.getByRole('switch', { name: 'Tidy Tabs', exact: true }).click()
  await expect(enabled).toHaveCount(1)
  await expect(auto).toBeChecked()
  await expect.poll(async () => (await d.snapshot()).settings.tidyTabs).toBe(true)
  await closeWith(page, mod + '+w')
  await d.restart()
  expect((await d.snapshot()).settings).toMatchObject({
    maxAutoOptIn: true,
    tidyTabs: true,
    tidyTitles: false,
    tidyDownloads: false,
    chatGPT: false,
    hoverCards: false,
    instantLinks: false,
  })
})

test('Export Data saves each Space as Markdown and More Settings can save bookmark HTML', async ({
  desktop: d,
}) => {
  const page = await open(d)
  const dir = d.profile
  const files = ['Arc Data Export.md', 'Bookmarks.html']
  await d.app.evaluate(({ dialog }, directory) => {
    dialog.showSaveDialog = async (_win, options?: Electron.SaveDialogOptions) => {
      const name = options?.defaultPath
      if (name !== 'Arc Data Export.md' && name !== 'Bookmarks.html')
        return { canceled: true, filePath: '' }
      return { canceled: false, filePath: directory + '/' + name }
    }
  }, dir)
  const saved = (file: string) => readFile(join(dir, file), 'utf8').catch(() => '')
  await page.getByRole('tab', { name: 'Advanced' }).click()
  await page.getByRole('button', { name: 'Export Data' }).click()
  const spaces = (await d.snapshot()).spaces
  for (const space of spaces) await expect.poll(() => saved(files[0])).toContain('# ' + space.name)
  await page.getByRole('button', { name: 'More Settings…' }).click()
  const web = d.page.locator('.web-settings')
  await web.getByRole('button', { name: 'Export bookmarks as HTML' }).click()
  await expect.poll(() => saved(files[1])).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>')
  for (const space of spaces) expect(await saved(files[1])).toContain('<H3>' + space.name + '</H3>')
})

test('Icon uses one keyboard group, reveals the last full row and retains the Dock choice', async ({
  desktop: d,
}, info) => {
  const page = await open(d)
  await page.getByRole('tab', { name: 'Icon' }).click()
  const group = page.getByRole('radiogroup', { name: 'App icon' })
  const icons = group.getByRole('radio')
  await expect(icons).toHaveCount(9)
  await expect(icons.first()).toBeChecked()
  await expect
    .poll(() =>
      group
        .locator('img')
        .evaluateAll((nodes) => nodes.every((node) => (node as HTMLImageElement).naturalWidth === 256)),
    )
    .toBe(true)
  expect(await group.boundingBox()).toEqual({ x: 64, y: 108, width: 556, height: 515 })
  expect(await icons.first().boundingBox()).toEqual({ x: 80, y: 147, width: 22, height: 22 })
  expect(await group.locator('img').nth(1).boundingBox()).toEqual({
    x: 122,
    y: 207,
    width: 64,
    height: 64,
  })
  await page.screenshot({ path: info.outputPath('icon.png') })
  await group.getByText('by Dmitry Novikov', { exact: false }).click()
  await expect(icons.nth(1)).toBeChecked()
  await icons.nth(1).focus()
  await page.keyboard.press('ArrowDown')
  await expect(icons.nth(2)).toBeChecked()
  await expect(icons.nth(2)).toBeFocused()
  await expect(group.getByText('CURRENT ICON')).toHaveCount(1)
  for (let i = 3; i <= 7; i++) await page.keyboard.press('ArrowDown')
  await expect(group.getByRole('radio', { name: 'Canary' })).toBeChecked()
  await page.keyboard.press('ArrowDown')
  await expect(group.getByRole('radio', { name: 'Early Birds' })).toBeChecked()
  await expect(icons.last()).toBeChecked()
  await expect(group.locator('label').last()).toBeInViewport({ ratio: 0.99 })
  await page.screenshot({ path: info.outputPath('icon-last.png') })
  await page.keyboard.press('ArrowRight')
  await expect(icons.first()).toBeChecked()
  await expect(group.locator('label').first()).toBeInViewport({ ratio: 0.99 })
  await icons.last().click()
  await expect.poll(async () => (await d.snapshot()).settings.icon).toBe(8)
  await closeWith(page, mod + '+w')
  await d.restart()
  expect((await d.snapshot()).settings.icon).toBe(8)
  const created = d.app.waitForEvent('window')
  await applicationAction(d, 'about')
  const panel = await created
  await expect(panel.locator('img')).toHaveAttribute('src', 'icon-8.png')
  await expect(panel.locator('img')).toHaveJSProperty('naturalWidth', 512)
  await panel.screenshot({ path: info.outputPath('about-early-birds.png') })
})

test('Shortcuts shows the desktop accent and blinks twice before winking on its first two entrances', async ({
  desktop: d,
}, info) => {
  const p = await open(d)
  const win = await d.app.browserWindow(p)
  const desktop = (major: number) =>
    win.evaluate(
      (w, macOSMajor) =>
        w.webContents.send('arc:notice:appearance', {
          dark: true,
          systemDark: true,
          accent: '#ff454d',
          macOSMajor,
        }),
      major,
    )
  await desktop(27)
  const general = p.getByRole('tab', { name: 'General' })
  const shortcuts = p.getByRole('tab', { name: 'Shortcuts' })
  const face = p.locator('.shortcut-smile')
  const pose = (at: number) =>
    face.evaluate((el, ms) => {
      const animations = el
        .getAnimations({ subtree: true })
        .filter((a) => a.id.startsWith('shortcut-smile-'))
      for (const a of animations) {
        a.pause()
        a.currentTime = ms
      }
      return {
        count: animations.length,
        scale: Array.from(el.children)
          .slice(0, 2)
          .map(
            (eye) => Math.round(new DOMMatrixReadOnly(getComputedStyle(eye).transform).d * 100) / 100,
          ),
      }
    }, at)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await shortcuts.click()
  expect(await pose(1000)).toEqual({ count: 0, scale: [1, 1] })
  await expect(face).toHaveCSS('color', 'rgb(255, 69, 77)')
  await expect(p.locator('.app.settings')).toHaveCSS('background-color', 'rgb(27, 27, 27)')
  await expect(shortcuts).toHaveCSS('color', 'rgb(255, 69, 77)')
  await p.mouse.move(50, 100)
  const shot = info.outputPath('shortcuts-accent.png')
  await p.screenshot({ path: shot })
  const chip = (await shortcuts.boundingBox())!
  expect(chip).toMatchObject({ y: 32, width: 63, height: 48 })
  // Average each one-point strip, including both physical rows at 2x.
  const levels = (shot: string) =>
    d.app.evaluate(
      ({ nativeImage }, { shot, chip }) => {
        const image = nativeImage.createFromPath(shot)
        const scale = image.getSize().width / 684
        return [-3, 0, 2, 25, 45, 47].map((y) => {
          const strip = image
            .crop({
              x: Math.round((chip.x + 17) * scale),
              y: (chip.y + y) * scale,
              width: 29 * scale,
              height: scale,
            })
            .toBitmap()
          let sum = 0
          for (let i = 1; i < strip.length; i += 4) sum += strip[i]
          return Math.round((sum * 4) / strip.length)
        })
      },
      { shot, chip },
    )
  const [above, top, belowTop, middle, aboveBottom, bottom] = await levels(shot)
  expect(Math.abs(above - 33)).toBeLessThanOrEqual(4)
  expect(Math.abs(middle - 58)).toBeLessThanOrEqual(4)
  for (const edge of [top, bottom]) expect(Math.abs(edge - 101)).toBeLessThanOrEqual(6)
  for (const inside of [belowTop, aboveBottom]) expect(Math.abs(inside - 63)).toBeLessThanOrEqual(4)
  // An older Mac uses the page background up to the title and a thin outline.
  await desktop(26)
  await expect(shortcuts).toHaveCSS('border-radius', '7px', { timeout: 2600 })
  await expect(shortcuts).toHaveCSS('color', 'rgb(255, 69, 77)')
  expect(await shortcuts.boundingBox()).toEqual(chip)
  const flat = info.outputPath('shortcuts-outline.png')
  await p.screenshot({ path: flat })
  const [bar, start, insideTop, fill, insideBottom, end] = await levels(flat)
  expect(Math.abs(bar - 27)).toBeLessThanOrEqual(3)
  expect(Math.abs(fill - 34)).toBeLessThanOrEqual(4)
  for (const inside of [insideTop, insideBottom]) expect(Math.abs(inside - fill)).toBeLessThanOrEqual(2)
  for (const edge of [start, end]) {
    expect(edge).toBeGreaterThan(fill + 10)
    expect(edge).toBeLessThan(85)
  }
  await general.click()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  for (let i = 0; i < 2; i++) {
    await shortcuts.click()
    expect(await pose(1000)).toEqual({ count: 3, scale: [0.25, 0.25] })
    expect(await pose(1935)).toEqual({ count: 3, scale: [0.25, 0.25] })
    expect(await pose(2980)).toEqual({ count: 3, scale: [1, 0.25] })
    if (!i) await p.screenshot({ path: info.outputPath('shortcuts-smile.png') })
    await general.click()
  }
  await shortcuts.click()
  expect(await pose(1000)).toEqual({ count: 0, scale: [1, 1] })
})

test('shortcut details keep selection during key search, handle conflicts and open the right extension route', async ({
  desktop: d,
}, info) => {
  const p = await open(d)
  await p.getByRole('tab', { name: 'Shortcuts' }).click()
  await p.screenshot({ path: info.outputPath('shortcuts-default.png') })
  expect(await p.locator('.shortcut-basics').boundingBox()).toEqual({
    x: 152,
    y: 108,
    width: 380,
    height: 36,
  })
  expect(await p.locator('.shortcuts-panel').boundingBox()).toEqual({
    x: 64,
    y: 174,
    width: 340,
    height: 449,
  })
  const buttons = p.locator('.shortcut-name')
  await expect(buttons.first()).toHaveText('Add Split View')
  const archive = p.getByRole('button', { name: 'Archive Tab', exact: true })
  const cap = p.getByRole('button', { name: 'Record Archive Tab' })
  expect(await cap.boundingBox()).toEqual({ x: 316, y: 313, width: 64, height: 24 })
  await expect(p.getByRole('button', { name: 'Reset All Shortcuts' })).toBeDisabled()
  await archive.click()
  await expect(p.locator('.big-key')).toHaveCount(2)
  expect(await p.locator('.big-key').first().boundingBox()).toEqual({
    x: 420,
    y: 174,
    width: 64,
    height: 64,
  })
  await expect(p.getByLabel('Shortcut priority')).toHaveValue('browser')
  await p.screenshot({ path: info.outputPath('shortcuts-archive.png') })
  const reset = p.getByRole('button', { name: 'Reset Shortcut to Default' })
  await expect(reset).toBeDisabled()
  await p.getByLabel('Shortcut priority').selectOption('web')
  await expect(reset).toBeEnabled()
  await reset.click()
  await expect(p.getByLabel('Shortcut priority')).toHaveValue('browser')
  await cap.click()
  await p.keyboard.press(mod + '+s')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(p.locator('.shortcut-conflict')).toHaveCount(2)
  await expect(p.locator('.shortcut-rows h3').first()).toHaveText('Customized Shortcuts')
  await expect(buttons.first()).toHaveText('Archive Tab')
  await cap.hover()
  await expect(p.getByRole('tooltip')).toContainText('is already in use by “Show/Hide Sidebar”')
  await p.screenshot({ path: info.outputPath('shortcuts-collision.png') })
  await expect(reset).toBeEnabled()
  await reset.click()
  await expect(p.locator('.shortcut-conflict')).toHaveCount(0)
  await expect(reset).toBeDisabled()
  await p.getByRole('button', { name: 'Capture Full Page', exact: true }).click()
  const search = p.getByRole('searchbox')
  await search.fill(mod === 'Meta' ? 'command e' : 'control e')
  await expect(buttons).toHaveCount(1)
  await expect(buttons.first()).toHaveText('Open Extensions')
  await expect(p.getByRole('heading', { name: 'Capture Full Page' })).toBeVisible()
  await expect(p.getByLabel('Shortcut priority')).toHaveCount(0)
  await p.screenshot({ path: info.outputPath('shortcuts-search-e.png') })
  await search.press('ArrowDown')
  await expect(buttons.first()).toBeFocused()
  await buttons.first().press('Enter')
  const more = p.getByRole('button', { name: 'More Shortcut Options' })
  await pick(d, more, ['Remove Shortcut'], false, 'left')
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts.openExtensions).toBe('')
  await reset.click()
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts.openExtensions).toBeUndefined()
  await expect(buttons.first()).toHaveText('Open Extensions')
  await pick(d, more, ['Extension Shortcuts…'], false, 'left')
  await expect(d.page.locator('.web-extensions')).toHaveAttribute('data-view', 'shortcuts')
})

test('the recorder previews held modifiers, names Spaces and can clear two competing shortcuts together', async ({
  desktop: d,
}, info) => {
  const p = await open(d)
  await p.getByRole('tab', { name: 'Shortcuts' }).click()
  const search = p.getByRole('searchbox')
  const detail = p.locator('.shortcut-detail')
  const pictures = detail.locator('.big-key')
  const spaceMod = mod === 'Meta' ? 'Control' : 'Alt'
  const stroke = spaceMod + '+2'
  const binding = mod === 'Meta' ? 'Ctrl+2' : 'Alt+2'
  await search.fill('Go to Space 2')
  const work = p.getByRole('button', { name: 'Record Go to “Work”' })
  await work.click()
  await expect(detail.getByRole('heading')).toHaveText('Work')
  await expect(detail).toContainText('Jumps over to your 2nd Space without needing to swipe.')
  await expect(detail.getByLabel('Shortcut priority')).toHaveValue('web')
  const original = await work.textContent()
  await expect(pictures).toHaveCount(2)
  await p.keyboard.down(spaceMod)
  await expect(pictures).toHaveCount(1)
  await expect(work).toHaveText(original!)
  await p.screenshot({ path: info.outputPath('shortcuts-hold.png') })
  await p.keyboard.down('Shift')
  await expect(pictures).toHaveCount(2)
  await p.keyboard.up('Shift')
  await expect(pictures).toHaveCount(1)
  await p.keyboard.up(spaceMod)
  await expect(pictures).toHaveCount(2)
  await p.keyboard.press('Escape')
  await expect(work).toHaveAttribute('aria-pressed', 'false')
  await search.fill('')
  const split = p.getByRole('button', { name: 'Record Add Split View' })
  const full = p.getByRole('button', { name: 'Record Capture Full Page' })
  await split.click()
  await expect(detail.getByLabel('Shortcut priority')).toHaveValue('both')
  await p.keyboard.press(stroke)
  await expect(p.locator('.shortcut-conflict')).toHaveCount(2)
  await full.click()
  await p.keyboard.press(stroke)
  await expect(p.locator('.shortcut-conflict')).toHaveCount(3)
  await expect(p.locator('.shortcut-rows h3').nth(1)).toHaveText('Default Shortcuts')
  expect(await p.locator('.shortcut-name').nth(2).boundingBox()).toMatchObject({ y: 401 })
  await expect(full).toHaveAttribute('aria-description', /“Add Split View” and “Work”/)
  await expect
    .poll(async () => (await d.snapshot()).settings.shortcuts)
    .toEqual({ split: binding, captureFull: binding })
  await p.screenshot({ path: info.outputPath('shortcuts-three.png'), animations: 'disabled' })
  await pick(d, full, ['Remove Conflicting Shortcuts'])
  await expect(p.locator('.shortcut-conflict')).toHaveCount(0)
  await expect
    .poll(async () => (await d.snapshot()).settings.shortcuts)
    .toEqual({ split: '', 'space:2': '', captureFull: binding })
  await pick(d, full, ['Remove Shortcut'])
  await expect(full).toHaveText('---')
  await pick(d, split, ['Reset Shortcut to Default'])
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts).toEqual({ 'space:2': '' })
})

test('dragging the Sidebar closed with no shortcut leaves the first-use hint available', async ({
  desktop: d,
}) => {
  const settings = await open(d)
  await settings.getByRole('tab', { name: 'Shortcuts' }).click()
  await settings.getByRole('searchbox').fill('Show/Hide Sidebar')
  const cap = settings.getByRole('button', { name: 'Record Show/Hide Sidebar' })
  await pick(d, cap, ['Remove Shortcut'])
  await expect(cap).toHaveText('---')
  await closeWith(settings, mod + '+w')
  const p = d.page
  await d.dragSidebarClosed()
  await expect(p.locator('.sidebar-notice')).toHaveCount(0)
  expect((await d.snapshot()).settings.sidebarHintSeen).toBeFalsy()
})

test('the browser and application menu use the explicit binding while a duplicate stays visible', async ({
  desktop: d,
}) => {
  const p = await open(d)
  await p.getByRole('tab', { name: 'Shortcuts' }).click()
  await p.getByRole('searchbox').fill('Show/Hide Sidebar')
  const cap = p.getByRole('button', { name: 'Record Show/Hide Sidebar' })
  await cap.click()
  await p.keyboard.press(mod + '+l')
  await expect(cap).toHaveAttribute('aria-description', /Open Command Bar/)
  await closeWith(p, mod + '+w')
  await expect
    .poll(() =>
      d.app.evaluate(({ Menu }) => {
        const menu = Menu.getApplicationMenu()!
        return ['sidebar', 'location'].map((name) => menu.getMenuItemById(name)?.accelerator ?? null)
      }),
    )
    .toEqual(['CommandOrControl+L', null])
  await d.page.keyboard.press(mod + '+l')
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
  await d.page.keyboard.press(mod + '+l')
  await expect(d.page.locator('.app')).not.toHaveClass(/sidebar-hidden/)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('L', [primary])
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
})

test('ninth item switches between the last tab and its own position, with a custom key for another item', async ({
  desktop: d,
}) => {
  const p = await open(d)
  await p.getByRole('tab', { name: 'Shortcuts' }).click()
  await p.getByRole('searchbox').fill('Sidebar Item 9')
  await p.getByRole('button', { name: 'Go to Sidebar Item 9', exact: true }).click()
  await p.getByRole('switch', { name: 'Switch to ninth tab.' }).click()
  await p.getByRole('switch', { name: 'Include Favorites in ordering.' }).click()
  await p.getByRole('searchbox').fill('Sidebar Item 2')
  await p.getByRole('button', { name: 'Record Go to Sidebar Item 2' }).click()
  await p.keyboard.press(mod + '+Shift+u')
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts['index:2']).toBe('Mod+Shift+U')
  await closeWith(p, mod + '+w')
  for (let i = 0; i < 9; i++) await d.open(d.url + '?tab=' + i)
  const data = await d.snapshot()
  const ids = tabsIn(data, data.spaces[0], true, false)
  expect(ids.length).toBeGreaterThan(9)
  const active = async () => (await d.snapshot()).spaces[0].activeId
  // Focus is now inside a Chromium guest. Use a native keyboard event,
  // and exercise the new binding from a different item.
  await d.ready('A postcard from Rome')
  await d.guestKey('9', [primary])
  await expect.poll(active).toBe(ids[8])
  await d.ready('A postcard from Rome')
  await d.guestKey('U', [primary, 'shift'])
  await expect.poll(active).toBe(ids[1])
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts/index:9' }),
  )
  const q = await next
  await q.getByRole('switch', { name: 'Switch to ninth tab.' }).click()
  await closeWith(q, mod + '+w')
  await d.ready('A postcard from Rome')
  await d.guestKey('9', [primary])
  await expect.poll(active).toBe(ids.at(-1))
})
test('the Capture gesture can leave a modified drag to the website', async ({ desktop: d }) => {
  const p = await open(d)
  await p.getByRole('tab', { name: 'Shortcuts' }).click()
  await p.getByRole('button', { name: 'Capture…', exact: true }).click()
  await p.getByRole('switch', { name: 'Hold modifiers to capture' }).click()
  await closeWith(p, mod + '+w')
  await d.open()
  await d.ready('Hotel de Russie')
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((v) => (v as Electron.WebviewTag).getWebContentsId())
  await d.guest('window.releases=0; document.addEventListener("pointerup",()=>window.releases++); true')
  const drag = () =>
    d.app.evaluate(
      ({ webContents }, { id, primary }) => {
        const wc = webContents.fromId(id)!
        wc.focus()
        const modifiers: NonNullable<Electron.MouseInputEvent['modifiers']> = [
          primary === 'meta' ? 'meta' : 'control',
          'shift',
        ]
        wc.sendInputEvent({ type: 'mouseMove', x: 88, y: 96, modifiers })
        wc.sendInputEvent({ type: 'mouseDown', button: 'left', x: 88, y: 96, clickCount: 1, modifiers })
        wc.sendInputEvent({
          type: 'mouseMove',
          x: 311,
          y: 212,
          modifiers: [...modifiers, 'leftbuttondown'],
        })
        wc.sendInputEvent({ type: 'mouseUp', button: 'left', x: 311, y: 212, clickCount: 1, modifiers })
      },
      { id, primary },
    )
  await drag()
  await expect.poll(() => d.guest('window.releases')).toBe(1)
  await expect(d.page.locator('.capture-field')).toHaveCount(0)
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts/capture' }),
  )
  const q = await next
  await q.getByRole('switch', { name: 'Hold modifiers to capture' }).click()
  await closeWith(q, mod + '+w')
  await drag()
  await expect(d.page.locator('.capture-field')).toBeVisible()
  expect(await d.guest('window.releases')).toBe(1)
})

test('Settings opens with the keyboard from a focused webpage and closes without reloading the tab', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(
    "document.querySelector('input').focus();document.querySelector('input').value='My draft'",
  )
  const [page] = await Promise.all([
    d.app.waitForEvent('window', { timeout: 7500 }),
    d.guestKey(',', [primary]),
  ])
  await expect(page.getByRole('tab', { name: 'Account' })).toHaveAttribute('aria-selected', 'true')
  await closeWith(page, mod + '+w')
  await expect.poll(() => d.guest("document.querySelector('input').value")).toBe('My draft')
})

import { sampleSettingsLabels } from './settingsLabels'

// Locations and ink are in pixels of the 1368 × 1300 light Profiles capture.
// Compare the artwork independently of the size and position of its button.
const toolbarReference = [
  ['Account', 274.23, 96.5, 704],
  ['Max', 610.87, 95.76, 669],
  ['Icon', 963.09, 97.97, 575],
  ['General', 386.11, 96.96, 534],
  ['Profiles', 498.45, 99.93, 341],
  ['Links', 721.27, 95.7, 617],
  ['Shortcuts', 842.37, 96.99, 643],
  ['Advanced', 1083.45, 96.59, 411],
] as const

async function checkToolbar(d: Desktop, png: string, scale: 1 | 2) {
  const ratio = scale / 2
  const glyphs = await d.app.evaluate(
    ({ nativeImage }, { png, scale, centers }) => {
      const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
      const width = 26 * scale
      const y = 35 * scale
      return centers.map((center) => {
        const x = Math.round(center) - width / 2
        const crop = image.crop({ x, y, width, height: width }).toBitmap()
        let ink = 0,
          u = 0,
          v = 0,
          hole = 0
        for (let i = 0; i < width * width; i++) {
          const amount = (255 - crop[i * 4 + 1]) / 127
          if (amount < 0.082) continue
          const px = x + (i % width),
            py = y + Math.floor(i / width)
          ink += amount
          u += amount * (px + 0.5)
          v += amount * (py + 0.5)
          if (px >= 959 && px <= 961 && py >= 86 && py <= 89) hole += amount
        }
        return { ink, x: u / ink, y: v / ink, hole }
      })
    },
    { png, scale, centers: toolbarReference.map(([, x]) => x * ratio) },
  )
  toolbarReference.forEach(([name, x, y, ink], i) => {
    const label = name + ' at ' + scale + '× '
    expect(Math.abs(glyphs[i].x - x * ratio), label + 'horizontal').toBeLessThan(0.5)
    expect(Math.abs(glyphs[i].y - y * ratio), label + 'vertical').toBeLessThan(0.5)
    expect(Math.abs(glyphs[i].ink / (ink * ratio * ratio) - 1), label + 'ink').toBeLessThan(0.07)
  })
  // No accidental closing stroke across the open top of the icon.
  if (scale === 2) expect(glyphs[2].hole).toBeLessThan(1)
}

test('Settings switch thumbs align on the track with each pane’s measured tint', async ({
  desktop: d,
}, info) => {
  const page = await open(d)
  const win = await d.app.browserWindow(page)
  const session = await page.context().newCDPSession(page)
  const appearance = async (dark: boolean, accent = dark ? '#0a84ff' : '#007aff') => {
    await win.evaluate((w, value) => w.webContents.send('arc:notice:appearance', value), {
      dark,
      systemDark: false,
      accent,
    })
    await expect(page.locator('.app.settings')).toHaveCSS(
      'background-color',
      dark ? 'rgb(31, 30, 53)' : 'rgb(255, 255, 255)',
    )
  }
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    for (const [dark, scale] of [
      [false, 2],
      [true, 2],
      [true, 1],
    ] as const) {
      await session.send('Emulation.clearDeviceMetricsOverride')
      await session.send('Emulation.setDeviceMetricsOverride', {
        mobile: false,
        width: 684,
        height: 650,
        deviceScaleFactor: scale,
      })
      await appearance(dark)
      // Track and thumb samples in sRGB, at the center height of each
      // switch in the light and dark 1368 × 1300 Arc captures.
      const checks = [
        [
          'Advanced',
          'Play Arc sound effects',
          dark ? [17, 125, 253] : [3, 118, 246],
          dark ? [223, 235, 255] : [255, 255, 255],
        ],
        [
          'General',
          'Warn before quitting',
          dark ? [24, 120, 244] : [27, 124, 246],
          dark ? [196, 219, 253] : [223, 234, 251],
        ],
        [
          'Links',
          'Links from other apps open in Little Arc',
          dark ? [24, 111, 223] : [60, 139, 248],
          dark ? [194, 204, 226] : [255, 255, 255],
        ],
      ] as const
      for (const [section, label, track, thumb] of checks) {
        await page.getByRole('tab', { name: section }).click()
        const control = page.getByRole('switch', { name: label })
        if (section === 'General') {
          await expect(control).not.toBeChecked()
          await control.click()
        }
        await expect(control).toBeChecked()
        await page.mouse.move(72, 102)
        const box = (await control.boundingBox())!
        expect(box).toMatchObject({ width: 36, height: 16 })
        const { data } = await session.send('Page.captureScreenshot', {
          format: 'png',
          clip: { ...box, scale: 1 },
          captureBeyondViewport: true,
        })
        await writeFile(
          info.outputPath(
            'switch-' + section + '-' + (dark ? 'dark' : 'light') + (scale === 1 ? '-1x' : '') + '.png',
          ),
          Buffer.from(data, 'base64'),
        )
        const samples = await d.app.evaluate(({ nativeImage }, png) => {
          const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
          const bytes = image.toBitmap()
          const { width, height } = image.getSize()
          const rgb = (x: number, y: number) => {
            const i = 4 * (y * width + x)
            return [bytes[i + 2], bytes[i + 1], bytes[i]]
          }
          const cx = (width * 2) / 3,
            cy = height / 2
          const track = rgb(width / 6, cy)
          const thumb = rgb(cx, cy)
          // Integrate the red channel along both centerlines. At 1× the
          // edges land on half pixels, so include partial coverage.
          const span = (size: number, red: (n: number) => number) => {
            let weight = 0,
              moment = 0
            for (let i = 0; i < size; i++) {
              const amount = Math.max(0, Math.min(1, (red(i) - track[0]) / (thumb[0] - track[0])))
              weight += amount
              moment += (i + 0.5) * amount
            }
            return [moment / weight, weight]
          }
          return {
            width,
            height,
            track,
            thumb,
            x: span(width, (i) => rgb(i, cy)[0]),
            y: span(height, (i) => rgb(cx, i)[0]),
          }
        }, data)
        const context = section + (dark ? ' dark ' : ' light ') + scale + '×'
        expect(samples, context).toMatchObject({ width: 36 * scale, height: 16 * scale })
        for (const [key, center, size] of [
          ['x', 24, 21],
          ['y', 8, 13],
        ] as const) {
          const [position, length] = samples[key]
          expect.soft(Math.abs(position - center * scale), context + ' thumb ' + key).toBeLessThan(0.25)
          expect.soft(Math.abs(length - size * scale), context + ' size ' + key).toBeLessThan(0.35)
        }
        for (const [key, expected] of [
          ['track', track],
          ['thumb', thumb],
        ] as const) {
          const error = Math.max(...samples[key].map((v, i) => Math.abs(v - expected[i])))
          expect.soft(error, context + ' ' + key).toBeLessThanOrEqual(3)
        }
        if (section === 'General') await control.click()
      }
    }
    await appearance(true, '#ff454d')
    const custom = page.getByRole('switch', { name: 'Links from other apps open in Little Arc' })
    await expect(custom).toHaveCSS('background-color', 'rgb(255, 69, 77)')
  } finally {
    await session.detach()
  }
})

test('Settings retains point geometry at double backing scale in both desktop appearances', async ({
  desktop: d,
}, info) => {
  const p = await open(d)
  const win = await d.app.browserWindow(p)
  const session = await p.context().newCDPSession(p)
  const density = async (scale: 1 | 2) => {
    // Replacing a CDP override at the same viewport size changes
    // devicePixelRatio but can leave resolution rules at the old value
    // until captureScreenshot. End the last emulation before switching.
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.send('Emulation.setDeviceMetricsOverride', {
      mobile: false,
      width: 684,
      height: 650,
      deviceScaleFactor: scale,
    })
    await expect
      .poll(() => p.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]))
      .toEqual([684, 650, scale])
    await toolbarArtwork(p)
    // A non-Mac runner has no SF mask. Its vector still changes alignment
    // at this boundary, so check the media query took effect before paint.
    const vector = p.locator('#pref-Advanced .settings-glyph > svg')
    await expect
      .poll(() => vector.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42))
      .toBeCloseTo(scale === 1 ? 0.17 : 0, 2)
  }
  try {
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await density(2)
    // A dark app over a light desktop uses a different material and rim.
    for (const appearance of ['light', 'dark', 'mixed']) {
      const dark = appearance !== 'light'
      const mixed = appearance === 'mixed'
      await win.evaluate((w, style) => w.webContents.send('arc:notice:appearance', style), {
        dark,
        systemDark: dark && !mixed,
        accent: dark ? '#0a84ff' : '#007aff',
      })
      await expect(p.locator('.app.settings')).toHaveCSS(
        'background-color',
        mixed ? 'rgb(31, 30, 53)' : dark ? 'rgb(27, 27, 27)' : 'rgb(255, 255, 255)',
      )
      const panes = mixed ? ['Profiles'] : ['Profiles', 'General', 'Shortcuts', 'Advanced']
      for (const name of panes) {
        const tab = p.getByRole('tab', { name })
        await tab.click()
        await expect(tab).toHaveAttribute('aria-selected', 'true')
        await p.mouse.move(50, 112)
        expect(await tab.boundingBox()).toMatchObject({ y: 32, height: 48 })
        if (process.platform === 'darwin' && name !== 'Shortcuts') {
          // A change in the width of the actual SF labels can move a
          // dark-mode control even while the enclosing card stays put.
          const label = p.locator('.settings-body .pref-name').first()
          await expect(label).toHaveCSS('font-weight', '400')
          await expect(label).toHaveCSS('-webkit-font-smoothing', 'auto')
          await expect(label).toHaveCSS('-webkit-text-stroke-width', dark ? '0.11px' : '0px')
        }
        const { data } = await session.send('Page.captureScreenshot', {
          format: 'png',
          fromSurface: true,
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: 684, height: 650, scale: 1 },
        })
        const bytes = Buffer.from(data, 'base64')
        await writeFile(info.outputPath([name.toLowerCase(), appearance, '2x.png'].join('-')), bytes)
        expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1368, 1300])
        if (name === 'Profiles' && !dark) {
          await checkToolbar(d, data, 2)
          // Force a real 1× paint. Rescaling the Retina bitmap would miss
          // changes in Chromium's rounding of half-point offsets.
          await density(1)
          const toolbar = await session.send('Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
            captureBeyondViewport: true,
            clip: { x: 0, y: 0, width: 684, height: 80, scale: 1 },
          })
          await writeFile(
            info.outputPath('profiles-toolbar-1x.png'),
            Buffer.from(toolbar.data, 'base64'),
          )
          await checkToolbar(d, toolbar.data, 1)
          await density(2)
        }
        if (process.env.ARC_TYPE_SAMPLES === '1' && name === 'Profiles' && !dark) {
          await sampleSettingsLabels(p, session, info)
        }
      }
    }
  } finally {
    await session.send('Emulation.clearDeviceMetricsOverride')
    await session.detach()
    await win.dispose()
  }
})

test('Little Arc releases its system shortcut for recording and follows the active binding across restart', async ({
  desktop: d,
}, info) => {
  // Do not claim keyboard shortcuts from a developer's ordinary desktop.
  test.skip(!process.env.ARC_TEST_VIRTUAL_SCREEN && process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
  const p = await open(d)
  const tab = (name: string) => p.getByRole('tab', { name, exact: true })
  const toggle = p.getByRole('switch', { name: 'Enable global Little Arc shortcut' })
  const set = async (key: string) => {
    await tab('Shortcuts').click()
    await p.getByRole('searchbox').fill('New Little Arc Window')
    const record = p.getByRole('button', { name: 'Record New Little Arc Window' })
    await record.click()
    await expect.poll(registered).toEqual([false, false])
    await p.keyboard.press(mod + '+Alt+Shift+' + key)
    await expect(record).toHaveText(label(key))
  }
  const label = (key: string) => (mod === 'Meta' ? '⌥⇧⌘' : 'Ctrl+Alt+Shift+') + key.toUpperCase()
  const registered = () =>
    d.app.evaluate(({ globalShortcut }) =>
      ['Y', 'U'].map((key) => globalShortcut.isRegistered('CommandOrControl+Alt+Shift+' + key)),
    )
  await set('y')
  await tab('Links').click()
  await expect(p.getByText('Open Little Arc when I press ' + label('y') + ' in any app')).toBeVisible()
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect.poll(registered).toEqual([true, false])
  await set('u')
  await expect.poll(registered).toEqual([false, true])
  await tab('Links').click()
  await expect(p.getByText('Open Little Arc when I press ' + label('u') + ' in any app')).toBeVisible()
  await expect(toggle).toBeChecked()
  await p.screenshot({ path: info.outputPath('links-global-shortcut.png') })
  await closeWith(p, mod + '+w')
  await d.restart()
  await expect.poll(registered).toEqual([false, true])
  const opened = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const restored = await opened
  await restored.getByRole('tab', { name: 'Shortcuts' }).click()
  await restored.getByRole('searchbox').fill('New Little Arc Window')
  const record = restored.getByRole('button', { name: 'Record New Little Arc Window' })
  await record.click()
  await expect.poll(registered).toEqual([false, false])
  await restored.keyboard.press('Backspace')
  await expect(record).toHaveText('---')
  await restored.getByRole('tab', { name: 'Links' }).click()
  await expect(
    restored.getByRole('switch', { name: 'Enable global Little Arc shortcut' }),
  ).toBeDisabled()
  await expect.poll(() => d.snapshot().then((data) => data.settings.globalLittle)).toBe(false)
  await expect.poll(registered).toEqual([false, false])
})

test('Archive tabs after preserves imported intervals and waits for a decision before updating all Profiles', async ({
  desktop: d,
}) => {
  const settings = await open(d)
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  await settings.getByRole('button', { name: 'Add Profile' }).click()
  await settings.getByRole('textbox', { name: 'Profile name' }).fill('Travel')
  await settings.getByRole('button', { name: 'Create Profile' }).click()
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'replace', path: ['profiles', 1, 'archiveHours'], value: 0 },
      { op: 'replace', path: ['profiles', 0, 'archiveHours'], value: 6 },
      { op: 'replace', path: ['settings', 'littleArchiveHours'], value: 168 },
    ])
  })
  const interval = settings.getByLabel('Archive tabs after')
  const times = async () => (await d.snapshot()).profiles.map((p) => p.archiveHours)
  await expect(interval).toHaveValue('0')
  await expect(interval.locator('option:checked')).toHaveText('Never')
  await interval.selectOption('24')
  await expect(settings.getByRole('dialog')).toContainText('Travel Profile?')
  expect(await times()).toEqual([6, 0])
  await settings.keyboard.press('Escape')
  await expect(interval).toHaveValue('0')
  await settings.getByRole('button', { name: /Default —/ }).click()
  await expect(interval.locator('option:checked')).toHaveText('6 hours')
  await interval.selectOption('720')
  await settings.getByRole('button', { name: 'All Profiles', exact: true }).click()
  await expect.poll(times).toEqual([720, 720])
  await settings.getByRole('tab', { name: 'Links' }).click()
  await expect(settings.getByLabel('Archive Little Arcs after').locator('option:checked')).toHaveText(
    '7 days',
  )
})

test('the recording chip pulses in the accent color after a pause and restarts on pointer crossings', async ({
  desktop: d,
}, info) => {
  const p = await open(d)
  await p.getByRole('tab', { name: 'Shortcuts' }).click()
  const chip = p.getByRole('button', { name: 'Record Archive Tab' })
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  const ringAt = (time?: number) =>
    chip.evaluate((el, time) => {
      const ring = el
        .getAnimations({ subtree: true })
        .find((a) => a instanceof CSSAnimation && a.animationName === 'shortcut-ring')
      if (!ring) return null
      if (time !== undefined) {
        ring.pause()
        ring.currentTime = time
      }
      const style = getComputedStyle(el, '::after')
      const transform = new DOMMatrixReadOnly(style.transform)
      return {
        time: ring.currentTime,
        opacity: Number(style.opacity),
        dx: 33 * (transform.a - 1),
        dy: 13 * (transform.d - 1),
        color: style.borderTopColor,
      }
    }, time)
  expect(await ringAt(499)).toMatchObject({ opacity: 0 })
  const crest = await ringAt(600)
  expect(crest?.opacity).toBeCloseTo(0.53, 2)
  expect(crest?.dx).toBeCloseTo(1.12, 1)
  expect(crest?.dy).toBeCloseTo(1.12, 1)
  await expect(chip).toHaveCSS('color', crest!.color)
  const middle = await ringAt(800)
  expect(middle?.dx).toBeCloseTo(2.475, 1)
  expect(middle?.dy).toBeCloseTo(2.47, 1)
  expect((await ringAt(1200))?.opacity).toBeCloseTo(0, 2)
  expect((await ringAt(1800))?.opacity).toBeCloseTo(0.53, 2)
  await p.mouse.move(60, 134)
  expect(await ringAt()).toMatchObject({ time: 0, opacity: 0 })
  await ringAt(785)
  await chip.hover()
  expect(await ringAt()).toMatchObject({ time: 0, opacity: 0 })
  await ringAt(650)
  if (process.env.ARC_DETAIL_SAMPLES)
    await p.screenshot({ path: info.outputPath('shortcut-recording.png') })
  await p.keyboard.press('Escape')
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  expect(await ringAt()).toBeNull()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await chip.click()
  await expect(chip).toHaveAttribute('aria-pressed', 'true')
  expect(await ringAt()).toBeNull()
  await p.keyboard.press('Escape')
})

test('Profile notification preferences remove only the selected site pattern block', async ({
  desktop: d,
}) => {
  const origin = 'https://news.example'
  const end = Date.now() + 3600_000
  const data = createWorkspace()
  data.onboarded = true
  data.profiles[0].timedSiteBlocks = { [origin]: { notifications: end, javascript: end } }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const pattern = 'https://[*.]studio.example:*'
  const web = d.page.locator('.web-settings')
  for (const page of ['notifications', 'images']) {
    await d.open('arc://settings/content/' + page)
    await web.getByRole('button', { name: 'Add blocked site' }).click()
    await web.getByLabel('Site', { exact: true }).fill(pattern)
    await web.locator('form').getByRole('button', { name: 'Add' }).click()
    await expect(
      web.getByRole('button', { name: 'More actions for ' + pattern, exact: true }),
    ).toBeVisible()
  }
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await wait
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  await settings.getByRole('button', { name: 'Notifications' }).click()
  const timed = settings.getByRole('button', { name: origin })
  await timed.click()
  const deadline = await settings.evaluate((date) => new Date(date).toLocaleString(), end)
  await expect(settings.locator('.permission-expiry')).toHaveText('Expires ' + deadline)
  await expect(settings.getByRole('button', { name: 'Remove block for JavaScript' })).toHaveCount(0)
  await settings.getByRole('button', { name: 'Remove block for Notifications' }).click()
  await expect(timed).toHaveCount(0)
  await expect
    .poll(() => d.snapshot().then((s) => s.profiles[0].timedSiteBlocks))
    .toEqual({ [origin]: { javascript: end } })
  await settings.getByRole('button', { name: pattern }).click()
  await expect(settings.getByRole('button', { name: 'Remove block for Images' })).toHaveCount(0)
  await settings.getByRole('button', { name: 'Remove block for Notifications' }).click()
  await expect(settings.getByRole('button', { name: pattern })).toHaveCount(0)
  await expect
    .poll(() => d.snapshot().then((s) => s.profiles[0].blockedSitePatterns))
    .toEqual({ [pattern]: ['images'] })
  await settings.getByRole('button', { name: 'Done', exact: true }).click()
  await settings.getByRole('button', { name: 'Privacy and Security' }).click()
  const row = settings.getByRole('button', { name: pattern })
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
  await settings.getByRole('button', { name: 'Remove block for Images' }).click()
  await expect.poll(() => d.snapshot().then((s) => s.profiles[0].blockedSitePatterns)).toBeUndefined()
})

test('the shortcut recorder shows every modifier and the final character of a long Copy URL binding', async ({
  desktop: d,
}, info) => {
  const p = await open(d)
  await p.getByRole('tab', { name: 'Shortcuts' }).click()
  const mac = process.platform === 'darwin'
  const search = p.getByRole('searchbox')
  await search.fill('Copy URL')
  const record = p.getByRole('button', { name: 'Record Copy URL', exact: true })
  const keys = p.locator('.shortcut-detail .big-key')
  await record.click()
  await expect(record).toHaveAttribute('aria-pressed', 'true')
  const modifiers = mac ? ['Control', 'Alt', 'Shift', 'Meta'] : ['Control', 'Alt', 'Shift']
  for (const name of modifiers) await p.keyboard.down(name)
  await expect(keys).toHaveCount(modifiers.length)
  await p.keyboard.press('KeyC')
  for (const name of modifiers.reverse()) await p.keyboard.up(name)
  await expect(record).toHaveText(mac ? '⌃⌥⇧⌘C' : 'Ctrl+Alt+Shift+C')
  await expect(keys).toHaveCount(modifiers.length + 1)
  await expect(keys.last()).toHaveText('C')
  await expect
    .poll(async () => (await d.snapshot()).settings.shortcuts.copy)
    .toBe(mac ? 'Mod+Ctrl+Alt+Shift+C' : 'Mod+Alt+Shift+C')
  await search.fill(mac ? 'command option shift ctrl c' : 'shift alt control c')
  await expect(record).toBeVisible()
  await p.screenshot({ path: info.outputPath('shortcuts-copy-hyper.png'), animations: 'disabled' })
  const result = await keys.evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect()
      const detail = el.closest('.shortcut-detail')!.getBoundingClientRect()
      const child = el.firstElementChild!.getBoundingClientRect()
      return {
        width: rect.width,
        inside: rect.left >= detail.left && rect.right <= detail.right,
        glyph: child.left >= rect.left && child.right <= rect.right,
        clipped: el.scrollWidth > el.clientWidth,
      }
    }),
  )
  for (const key of result) expect(key).toMatchObject({ inside: true, glyph: true, clipped: false })
  expect(await record.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('Air Traffic Control keeps keyboard focus and the whole new route in view between fixed controls', async ({
  desktop: d,
}, info) => {
  const page = await open(d)
  await page.getByRole('tab', { name: 'Links' }).click()
  const trigger = page.getByRole('button', { name: 'Air Traffic Control…' })
  await trigger.click()
  const sheet = page.getByRole('dialog', { name: 'Air Traffic Control' })
  await expect(sheet).toBeVisible()
  await page.mouse.move(22, 500)
  await sheet.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)))
  const frame = (await sheet.boundingBox())!
  expect(frame).toMatchObject({ width: 508, height: 500 })
  const add = sheet.getByRole('button', { name: 'New Route' })
  const rows = sheet.locator('.route-row')
  const field = sheet.getByLabel('Route pattern')
  const target = sheet.getByLabel('Open in', { exact: true })
  const fallback = sheet.getByLabel('Default destination')
  await expect(field.first()).toHaveValue('meet.google.com')
  const box = async (el: typeof sheet) => {
    const b = (await el.boundingBox())!
    return [b.x - frame.x, b.y - frame.y, b.width, b.height]
  }
  expect(await box(add)).toEqual([306, 32.5, 122, 28])
  expect(await box(sheet.locator('.route-list'))).toEqual([24, 83.5, 460, 327])
  expect(await box(field.first())).toEqual([230, 108.5, 210, 24])
  expect(await box(target.first())).toEqual([207.5, 136.5, 165, 24])
  expect(await box(fallback)).toEqual([164.5, 434, 165, 24])
  await expect(fallback.locator('optgroup + hr + option')).toHaveText('Little Arc')
  await expect(add).toBeFocused()
  if (process.platform === 'darwin') {
    for (const name of ['Link', 'Open', 'Close']) {
      await expect(sheet.locator(`[data-system-symbol="settingsRoute${name}"]`).first()).toBeVisible()
    }
  }
  await page.keyboard.press('Shift+Tab')
  await expect(fallback).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(add).toBeFocused()
  await add.evaluate((el) => (el as HTMLButtonElement).blur())
  await sheet.screenshot({ path: info.outputPath('air-traffic-day.png') })
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await expect(sheet).toHaveCSS('background-color', 'rgb(22, 28, 47)')
  await sheet.screenshot({ path: info.outputPath('air-traffic-night.png') })
  for (let i = 1; i <= 7; i++) {
    await add.click()
    await expect(field.last()).toBeFocused()
    await expect(target.last()).toBeInViewport({ ratio: 1 })
    await expect(field.last()).toBeInViewport({ ratio: 1 })
    await expect(target.last()).toHaveValue('current')
    await field.last().fill('map-' + i + '.test')
  }
  expect(await box(fallback)).toEqual([164.5, 434, 165, 24])
  await rows.last().getByRole('button', { name: 'Move route up' }).click()
  await expect(field.nth(6)).toHaveValue('map-7.test')
  await expect(field.nth(7)).toHaveValue('map-6.test')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(trigger).toBeFocused()
  expect((await d.snapshot()).settings.routes.at(-2)?.pattern).toBe('map-7.test')
})

test('closing Air Traffic Control eases from the visible frame and restores focus once', async ({
  desktop: d,
}) => {
  const page = await open(d)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('tab', { name: 'Links' }).click()
  const trigger = page.getByRole('button', { name: 'Air Traffic Control…' })
  const sheet = page.locator('.pref-sheet.traffic-sheet')
  const paused = await page.addStyleTag({
    content: '.settings .shade, .settings .pref-sheet { animation-play-state: paused !important }',
  })
  await trigger.click()
  const sample = await sheet.evaluate((el) => {
    const shade = el.parentElement!
    const opening = el
      .getAnimations()
      .find((a) => a instanceof CSSAnimation && a.animationName === 'preferences-enter')
    if (!opening) return
    const frame = () => {
      const style = getComputedStyle(el)
      const matrix = new DOMMatrixReadOnly(style.transform)
      return [matrix.m11, matrix.m42, Number(style.opacity), Number(getComputedStyle(shade).opacity)]
    }
    for (const a of [...el.getAnimations(), ...shade.getAnimations()]) {
      a.pause()
      a.currentTime = 85
    }
    const before = frame()
    for (let i = 0; i < 2; i++)
      (document.activeElement ?? el).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true }),
      )
    const animations = shade
      .getAnimations({ subtree: true })
      .filter((a) => a.id.startsWith('pref-dismiss-'))
    for (const a of animations) {
      a.pause()
      a.currentTime = 0
    }
    const start = frame()
    for (const a of animations) a.currentTime = 105
    const midway = frame()
    return {
      before,
      start,
      midway,
      inert: (el as HTMLElement).inert,
      enter: opening.effect!.getTiming().duration,
      exits: animations
        .map((a) => [a.id, a.effect!.getTiming().duration, a.effect!.getTiming().easing])
        .sort(),
    }
  })
  expect(sample?.enter).toBe(240)
  expect(sample?.exits).toEqual([
    ['pref-dismiss-dim', 210, 'ease-in'],
    ['pref-dismiss-sheet', 210, 'ease-in'],
  ])
  expect(sample?.inert).toBe(true)
  for (let i = 0; i < 4; i++) expect(sample!.start[i]).toBeCloseTo(sample!.before[i], 3)
  expect(sample!.midway[1]).toBeCloseTo(sample!.start[1] - 7 * 0.315, 1)
  expect(sample!.midway[2]).toBeCloseTo(sample!.start[2] * 0.685, 2)
  expect(sample!.midway[3]).toBeCloseTo(sample!.start[3] * 0.685, 2)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Tab')
  await expect(trigger).not.toBeFocused()
  await sheet.evaluate((el) =>
    el.parentElement!.getAnimations({ subtree: true }).forEach((a) => a.finish()),
  )
  await expect(sheet).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await paused.evaluate((el) => (el as HTMLElement).remove())
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await trigger.click()
  await page.getByRole('button', { name: 'Close Air Traffic Control' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('Previews fades its modal backdrop and holds focus until the sheet is gone', async ({
  desktop: d,
}) => {
  const page = await open(d)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('tab', { name: 'General' }).click()
  const trigger = page.getByRole('button', { name: 'Previews Settings…' })
  await trigger.click()
  const modal = page.locator('dialog.previews')
  await expect(modal).toBeVisible()
  const result = await modal.evaluate((el) => {
    for (const a of el.getAnimations({ subtree: true })) a.finish()
    el.querySelector<HTMLButtonElement>('.sheet-submit')!.click()
    const active = el.getAnimations({ subtree: true }).filter((a) => a.id.startsWith('pref-dismiss-'))
    for (const a of active) {
      a.pause()
      a.currentTime = 105
    }
    const card = getComputedStyle(el)
    return {
      open: el.matches(':modal'),
      opacity: Number(card.opacity),
      shift: new DOMMatrixReadOnly(card.transform).m42,
      backdrop: Number(getComputedStyle(el, '::backdrop').opacity),
      layers: active.length,
    }
  })
  expect(result.layers).toBe(2)
  expect(result.open).toBe(true)
  expect(result.opacity).toBeCloseTo(0.685, 2)
  expect(result.backdrop).toBeCloseTo(0.685, 2)
  expect(result.shift).toBeCloseTo(-7 * 0.315, 1)
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(1)
  await modal.evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.finish()))
  await expect(modal).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('deleting Air Traffic Control routes from the keyboard keeps the next field and destination in view', async ({
  desktop: d,
}) => {
  const page = await open(d)
  await page.getByRole('tab', { name: 'Links' }).click()
  const trigger = page.getByRole('button', { name: 'Air Traffic Control…' })
  await trigger.click()
  const sheet = page.getByRole('dialog', { name: 'Air Traffic Control' })
  const rows = sheet.locator('.route-row')
  const add = sheet.getByRole('button', { name: 'New Route' })
  const fields = sheet.getByRole('textbox', { name: 'Route pattern' })
  const remove = sheet.getByRole('button', { name: 'Delete Route' })
  const last = sheet.getByLabel('Open in', { exact: true }).last()
  for (let i = 1; i <= 6; i++) {
    await add.click()
    await fields.last().fill('part-' + i + '.example')
  }
  await expect(rows).toHaveCount(7)
  await remove.nth(5).focus()
  await page.keyboard.press('Space')
  await expect(rows).toHaveCount(6)
  await expect(fields.last()).toHaveValue('part-6.example')
  await expect(fields.last()).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 1 })
  for (let count = 5; count >= 0; count--) {
    await page.keyboard.press('Tab')
    await expect(remove.last()).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(rows).toHaveCount(count)
    if (count) {
      await expect(fields.last()).toBeFocused()
      await expect(last).toBeInViewport({ ratio: 1 })
    }
  }
  await expect(add).toBeFocused()
  await expect(sheet.getByText('Add a route to send matching links to a Space.')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(fields).toHaveCount(1)
  await expect(fields.first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('Exit has the single Escape key in Default Shortcuts and the recorder can reset or clear it', async ({
  desktop: d,
}, info) => {
  const panel = await open(d)
  await panel.getByRole('tab', { name: 'Shortcuts' }).click()
  const search = panel.getByRole('searchbox')
  const record = panel.getByRole('button', { name: 'Record Exit', exact: true })
  const glyph = mod === 'Meta' ? '⎋' : 'Escape'
  for (const term of ['Escape', '⎋', 'esc']) {
    await search.fill(term)
    await expect(record).toHaveText(glyph)
  }
  await expect(panel.locator('.shortcut-rows h3').first()).toHaveText('Default Shortcuts')
  const visible = panel.locator('.shortcut-rows .shortcut-name')
  await expect(visible.first()).toHaveText('Exit')
  expect((await visible.allTextContents()).slice(0, 8)).toEqual([
    'Exit',
    'Archive Tab',
    'Enter/Exit Full Screen',
    'Manage Spaces…',
    'Network Inspector',
    'New Space…',
    'Next Space',
    'Previous Space',
  ])
  expect((await visible.nth(7).boundingBox())!.y - (await visible.first().boundingBox())!.y).toBe(336)
  await panel.screenshot({ path: info.outputPath('shortcuts-exit-filter.png') })
  await record.click()
  await panel.keyboard.press('Escape')
  await expect(record).toHaveText(glyph)
  await search.fill('Exit')
  await panel.getByRole('button', { name: 'Exit', exact: true }).click()
  await expect(panel.locator('.big-key')).toHaveCount(1)
  await expect(panel.getByText('Exit the current context.', { exact: false })).toBeVisible()
  await record.click()
  await panel.keyboard.press(mod + '+Alt+Shift+U')
  await expect(record).toHaveText(mod === 'Meta' ? '⌥⇧⌘U' : 'Ctrl+Alt+Shift+U')
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts.escape).toBe('Mod+Alt+Shift+U')
  await record.click()
  await panel.keyboard.press('Backspace')
  await expect(record).toHaveText('---')
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts.escape).toBe('')
  await panel.getByRole('button', { name: 'Reset Shortcut to Default', exact: true }).click()
  await expect(record).toHaveText(glyph)
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts.escape).toBeUndefined()
})
