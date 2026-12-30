import { test, expect, primary, type Desktop } from './browser'
import type { Page } from 'playwright'
import { DatabaseSync } from 'node:sqlite'
import { readFile, writeFile } from 'node:fs/promises'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { join } from 'node:path'

function shells(d: Desktop) {
  return d.app.windows().filter((page) => page.url().startsWith('file:'))
}

async function setFrame(d: Desktop, page: Page, x: number, y: number) {
  const win = await d.app.browserWindow(page)
  const frame = await win.evaluate(
    (w, { x, y }) => {
      w.setBounds({ x, y, width: 782, height: 518 })
      w.show()
      w.focus()
      return w.getNormalBounds()
    },
    { x, y },
  )
  await win.dispose()
  return frame
}

async function create(d: Desktop, mode: 'browser' | 'incognito' | 'little' | 'blank' | 'settings') {
  const upcoming = d.app.waitForEvent('window')
  await d.page.evaluate(
    (mode) =>
      window.arc.request('openWindow', { mode, command: mode === 'browser' ? 'newTab' : undefined }),
    mode,
  )
  const page = await upcoming
  await expect(page.locator('.app')).toBeVisible()
  return page
}

test('two windows keep independent selected pages, folders, frames and sidebars through a quit', async ({
  desktop: d,
}) => {
  await d.skip()
  const a = d.page
  const frame = await setFrame(d, a, 30, 88)
  const folder = a.getByRole('button', { name: 'Arc Basics' })
  await folder.click()
  await expect(folder).toHaveAttribute('aria-expanded', 'true')
  await d.open()
  await d.ready('Hotel de Russie')
  const second = await create(d, 'browser')
  await expect(second.locator('.command')).toBeVisible()
  await setFrame(d, second, 184, 120)
  d.page = second
  await second.keyboard.press('Escape')
  const otherFolder = second.getByRole('button', { name: 'Arc Basics' })
  await otherFolder.click()
  await expect(otherFolder).toHaveAttribute('aria-expanded', 'false')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guestKey('S', [primary])
  await expect(second.locator('.app')).toHaveClass(/sidebar-hidden/)
  await expect(a.locator('.side-row.current')).toContainText('Hotel de Russie')
  await d.restart()
  await expect.poll(() => shells(d).length).toBe(2)
  await d.ready('Italian Gardens')
  const activeWindow = await d.app.browserWindow(d.page)
  await expect.poll(() => activeWindow.evaluate((w) => w.isFocused())).toBe(true)
  await activeWindow.dispose()
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
  await d.guestKey('S', [primary])
  await expect(d.page.getByRole('button', { name: 'Arc Basics' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  const background = shells(d).find((w) => w !== d.page)!
  await expect(background.locator('.app')).not.toHaveClass(/sidebar-hidden/)
  await expect(background.getByRole('button', { name: 'Arc Basics' })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await expect(background.locator('.side-row.current')).toContainText('Hotel de Russie')
  const restored = await d.app.browserWindow(background)
  await expect.poll(() => restored.evaluate((w) => w.getNormalBounds())).toEqual(frame)
  await restored.dispose()
  const closing = background.waitForEvent('close')
  await background.evaluate(() => window.arc.request('window', 'close')).catch(() => {})
  await closing
  await d.restart()
  await d.ready('Italian Gardens')
  expect(shells(d)).toHaveLength(1)
})

test('private and temporary windows never reappear, and disabling restore leaves the sidebar intact', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const tab = (await d.snapshot()).spaces[0].activeId
  for (const mode of ['incognito', 'blank', 'little', 'settings'] as const) await create(d, mode)
  await d.restart()
  await d.ready('Hotel de Russie')
  expect(shells(d)).toHaveLength(1)
  const settings = await create(d, 'settings')
  await settings.getByRole('tab', { name: 'Advanced' }).click()
  const option = settings.getByRole('switch', {
    name: 'When opening Arc, restore windows from previous session',
  })
  await expect(option).toBeChecked()
  await option.click()
  await expect.poll(async () => (await d.snapshot()).settings.restoreTabs).toBe(false)
  const second = await create(d, 'browser')
  await expect(second.locator('.command')).toBeVisible()
  await second.keyboard.press('Escape')
  await second.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await expect(second.locator('.page-frame.visible webview')).toHaveCount(1)
  await d.restart()
  expect(shells(d)).toHaveLength(1)
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].today).toContain(tab)
  await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
})

test('a locked library defers a window snapshot until the other writer finishes', async ({
  desktop: d,
}) => {
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'))
  const saved = () => {
    const data = db.prepare("SELECT value FROM prefs WHERE key='browser-windows-v1'").get()
    return data ? JSON.parse(String(data.value))[0]?.frame : undefined
  }
  try {
    // Let the welcome window finish its first quiet save. A person can
    // spend minutes here before setup completes without resizing at all.
    await expect
      .poll(() => db.prepare("SELECT value FROM prefs WHERE key='browser-windows-v1'").get()?.value)
      .toBe('[]')
    await d.page.waitForTimeout(520)
    await d.skip()
    await expect.poll(saved).toMatchObject({ width: 1024, height: 640 })
    db.exec('PRAGMA busy_timeout=1000; BEGIN IMMEDIATE')
    const changed = await setFrame(d, d.page, 82, 79)
    // Hold past the normal coalescing interval and SQLite's busy timeout.
    await d.page.waitForTimeout(435)
    expect(saved()).toMatchObject({ width: 1024, height: 640 })
    db.exec('COMMIT')
    await expect.poll(saved).toEqual(changed)
    const prefs = await create(d, 'settings')
    await prefs.getByRole('tab', { name: 'Advanced' }).click()
    const restore = prefs.getByRole('switch', {
      name: 'When opening Arc, restore windows from previous session',
    })
    // Settings belongs to a different BrowserWindow. Changing this option
    // must clear and re-snapshot the idle browser without another resize.
    await restore.click()
    await expect.poll(saved).toBeUndefined()
    await restore.click()
    await expect.poll(saved).toEqual(changed)
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK')
    db.close()
  }
})

test('a launch lights the window then its rim once, leaving the controls usable', async ({
  desktop: d,
}, info) => {
  const count = (page: Page) =>
    page.evaluate(() => performance.getEntriesByName('arc-launch-glow').length)
  expect(await count(d.page)).toBe(0) // Setup has its own opening.
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.sidebarWidth = 263
  const space = data.spaces[1]
  data.lastSpaceId = space.id
  space.name = 'Temp'
  space.icon = ''
  space.theme = { ...emptyTheme, colors: ['#323232'], intensity: 1, appearance: 'dark' }
  openTab(
    data,
    'https://github.com/',
    { spaceId: space.id, zone: 'favorites' },
    'GitHub',
    false,
  ).sleeping = true
  openTab(
    data,
    'https://example.org/',
    { spaceId: space.id, zone: 'pinned' },
    'Example Domain',
    false,
  ).sleeping = true
  openTab(
    data,
    'https://crabrowser.app/',
    { spaceId: space.id, zone: 'today' },
    'Cra - Free, open-source Arc alternative',
    false,
  ).sleeping = true
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  if (!(await p.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)))
    await expect.poll(() => count(p)).toBe(1)
  const glow = p.locator('.launch-light')
  await expect(glow).toHaveCount(0)
  await expect(p.locator('.empty-page')).toBeVisible()
  const win = await d.app.browserWindow(p)
  await win.evaluate((w) => w.setContentSize(1183, 785))
  await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([1183, 785])
  const divider = p.getByRole('separator', { name: 'Resize Sidebar' })
  const start = (await divider.boundingBox())!
  const width = Number(await divider.getAttribute('aria-valuenow'))
  if (width !== 263) {
    const x = start.x + start.width / 2
    await p.mouse.move(x, 185)
    await p.mouse.down()
    await p.mouse.move(x + 263 - width, 185, { steps: 5 })
    await p.mouse.up()
  }
  await expect(p.locator('.address.empty')).toHaveText('Search or Enter URL...')
  await p.mouse.move(805, 350)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const base = info.outputPath('launch-window.png')
  // The empty Space has no sibling document view. Capture its surface
  // directly so the compositor includes the latest high-DPI resize.
  const frame = async (path: string) => {
    await p.screenshot({ path, animations: 'allow', scale: 'device' })
  }
  await frame(base)
  await expect(p.locator('.window-header button:focus-visible')).toHaveCount(0)
  // The real launch can be complete before a test connects. Deliver the
  // same native notice, freezing both layers inside that event's task.
  async function play() {
    await p.evaluate(() => {
      const stop = window.arc.on('launchGlow', () => {
        stop()
        const animations =
          document.querySelector('.launch-light')?.getAnimations({ subtree: true }) ?? []
        for (const a of animations) {
          a.pause()
          a.currentTime = 140
        }
        document.body.dataset.passes = String(animations.length)
      })
      delete document.body.dataset.passes
    })
    await win.evaluate((w) => w.webContents.send('arc:notice:launchGlow'))
    await expect(p.locator('body')).toHaveAttribute('data-passes', /\d+/)
    return p.locator('body').getAttribute('data-passes')
  }
  expect(await play()).toBe('2')
  await expect(glow).toHaveAttribute('aria-hidden', 'true')
  const setTime = async (ms: number) =>
    glow.evaluate((el, time) => {
      for (const a of el.getAnimations({ subtree: true })) a.currentTime = time
      const at = (selector: string) => {
        const rect = el.querySelector(selector)!.getBoundingClientRect()
        return (rect.top + rect.height / 2) / innerHeight
      }
      return [at(':scope > div'), at('.launch-edge > div')]
    }, ms)
  const [body, rim] = await setTime(140)
  expect(body).toBeCloseTo(0.481, 2)
  expect(rim).toBeCloseTo(0.893, 2)
  const middle = info.outputPath('launch-sweep.png')
  await frame(middle)
  // Read the window, including a pixel just inside the rim and the
  // adjacent material. A misplaced mask can turn the whole page white.
  const deltas = await d.app.evaluate(
    ({ nativeImage }, { base, middle, body, rim }) => {
      const images = [base, middle].map((file) => nativeImage.createFromPath(file))
      const [before, after] = images.map((image) => image.toBitmap())
      const { width, height } = images[0].getSize()
      function opacity(x: number, y: number) {
        const offset = 4 * (Math.floor(y * height) * width + Math.floor((x * width) / 1183)) + 1
        return (after[offset] - before[offset]) / (255 - before[offset])
      }
      return [opacity(575, body), opacity(575, body + 0.25), opacity(1, rim), opacity(5, rim)]
    },
    { base, middle, body, rim },
  )
  expect(deltas[0]).toBeCloseTo(0.37, 1)
  expect(deltas[1]).toBeCloseTo(0.185, 1)
  expect(deltas[2]).toBeGreaterThan(0.9)
  expect(deltas[3]).toBeLessThan(0.14)
  const [leaving, edge] = await setTime(260)
  expect(leaving).toBeCloseTo(-0.16, 2)
  expect(edge).toBeCloseTo(0.333, 2)
  await frame(info.outputPath('launch-rim.png'))
  await p.locator('.new-tab').click()
  await expect(p.locator('.command')).toBeVisible()
  await p.keyboard.press('Escape')
  await glow.evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.play()))
  await expect(glow).toHaveCount(0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  expect(await play()).toBe('0')
  await expect(glow).toHaveCount(0)
  await win.dispose()
  const another = await create(d, 'browser')
  await expect(another.locator('.command')).toBeVisible()
  expect(await count(another)).toBe(0)
})

test('Clear from the Library keeps tabs selected in either window while archiving other Today tabs', async ({
  desktop: d,
}) => {
  await d.skip()
  const first = d.page
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  const unused = (await d.snapshot()).spaces[0].activeId
  await d.open()
  await d.ready('Hotel de Russie')
  const inFirst = (await d.snapshot()).spaces[0].activeId
  await d.guest("document.querySelector('input').value = 'First window'")
  const second = await create(d, 'browser')
  await expect(second.locator('.command')).toBeVisible()
  d.page = second
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const inSecond = (await d.snapshot()).spaces[0].activeId
  await expect(first.locator('.side-row.current')).toContainText('Hotel de Russie')
  await second.getByRole('button', { name: 'Library', exact: true }).click()
  await second.getByRole('button', { name: 'Spaces', exact: true }).click()
  await second.getByLabel('Clear unpinned tabs in Personal').click()
  await expect(second.locator('.toast')).toContainText('1 tab archived')
  const data = await d.snapshot()
  expect(data.spaces[0].today).toEqual([inSecond, inFirst])
  expect(data.archive.map((item) => item.tab.id)).toEqual([unused])
  await expect(first.locator('.side-row.current')).toContainText('Hotel de Russie')
  d.page = first
  expect(await d.guest("document.querySelector('input').value")).toBe('First window')
  d.page = second
  await second.keyboard.press('Escape')
  await d.ready('Italian Gardens')
})

test('a quiet launch shows the light only once after a build upgrade', async ({ desktop: d }) => {
  const local: { number: number; commit: string } = JSON.parse(await readFile('dist/build.json', 'utf8'))
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.launchShimmer = false
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'))
  try {
    const installed = { number: 1, commit: 'f'.repeat(40) }
    db.prepare('INSERT OR REPLACE INTO prefs VALUES(?,?)').run(
      'desktop-builds',
      JSON.stringify({ installed }),
    )
  } finally {
    db.close()
  }
  const count = () => d.page.evaluate(() => performance.getEntriesByName('arc-launch-glow').length)
  await d.launch()
  await expect(d.page.locator('.sidebar')).toBeVisible()
  const reduce = await d.page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const updated = local.number > 1 && !!local.commit && !reduce
  await expect.poll(count).toBe(updated ? 1 : 0)
  await d.restart()
  await expect(d.page.locator('.sidebar')).toBeVisible()
  expect(await count()).toBe(0)
})
