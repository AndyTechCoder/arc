import { test, expect, primary, type Desktop } from './browser'
import type { Page } from 'playwright'
import { DatabaseSync } from 'node:sqlite'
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
