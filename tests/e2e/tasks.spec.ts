import { test, expect, mod, type Desktop } from './browser'
import { applicationAction, pick } from './nativeMenu'
async function openTasks(d: Desktop) {
  const next = d.app.waitForEvent('window', { timeout: 6000 })
  await applicationAction(d, 'taskManager')
  const tasks = await next
  await expect(tasks.getByRole('grid')).toBeVisible()
  return tasks
}
test('Task Manager selects the current page, searches, resizes, sorts and jumps to live tabs in a separate window', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const t = await openTasks(d)
  const rows = t.locator('tbody tr')
  const hotel = rows.filter({ hasText: 'Hotel de Russie' })
  const garden = rows.filter({ hasText: 'Italian Gardens' })
  await expect(garden).toHaveAttribute('aria-selected', 'true')
  await expect(hotel).toHaveCount(1)
  await expect(t.locator('.task-search')).toHaveCSS('width', '160px')
  await expect(t.locator('[data-field=cpu]').first()).toHaveAttribute('aria-sort', 'descending')
  expect(
    await t
      .locator('th button span')
      .evaluateAll((labels) => labels.every((l) => l.scrollWidth <= l.clientWidth)),
  ).toBe(true)
  await t.screenshot({ path: info.outputPath('task-manager.png') })
  await t.getByRole('tab', { name: 'Browser', exact: true }).click()
  await expect(hotel).toHaveCount(0)
  await expect(t.getByText('Browser', { exact: true }).last()).toBeVisible()
  await rows.first().click()
  await expect(t.locator('.task-end')).toBeDisabled()
  await t.getByRole('tab', { name: 'All tasks' }).click()
  await expect(t.locator('.task-end')).toBeDisabled()
  await expect(hotel).toHaveCount(1)
  const search = t.getByRole('textbox', { name: 'Search tasks' })
  await search.fill('de Rus')
  await expect(rows).toHaveCount(1)
  await expect(hotel).toBeVisible()
  await hotel.click()
  await expect(t.locator('.task-end')).toBeEnabled()
  await search.fill('not a match')
  await expect(rows).toHaveCount(0)
  await expect(t.locator('.task-end')).toBeDisabled()
  await search.press('Escape')
  await expect(hotel).toBeVisible()
  const memory = t.locator('th[data-field=memory]')
  await memory.click()
  await expect(memory).toHaveAttribute('aria-sort', 'descending')
  await memory.click()
  await expect(memory).toHaveAttribute('aria-sort', 'ascending')
  const grip = (await memory.locator('.task-grip').boundingBox())!
  const old = (await memory.boundingBox())!.width
  await t.mouse.move(grip.x + 4, grip.y + 14)
  await t.mouse.down()
  await t.mouse.move(grip.x + 40, grip.y + 14, { steps: 5 })
  await t.mouse.up()
  await expect.poll(async () => (await memory.boundingBox())!.width).toBeCloseTo(old + 36, 0)
  await pick(d, memory, ['Profile'])
  await expect(t.locator('th[data-field=profile]')).toBeVisible()
  await t.screenshot({ path: info.outputPath('tasks-wider.png') })
  await hotel.dblclick()
  await d.ready('Hotel de Russie')
  await applicationAction(d, 'taskManager')
  await expect(hotel).toHaveAttribute('aria-selected', 'true')
  expect(d.app.windows().filter((p) => p.url().endsWith('tasks.html'))).toHaveLength(1)
  const handle = await d.app.browserWindow(t)
  await handle.evaluate((w) => w.setContentSize(764, 430))
  await expect.poll(() => t.evaluate(() => window.innerWidth)).toBe(764)
  await handle.dispose()
  // The native window can be destroyed between the keydown and keyup.
  await t.keyboard.press(mod + '+w').catch((error: Error) => {
    if (!/Target page, context or browser has been closed/.test(error.message)) throw error
  })
  await expect.poll(() => t.isClosed()).toBe(true)
  const restored = await openTasks(d)
  await expect.poll(() => restored.evaluate(() => window.innerWidth)).toBe(764)
  await expect(restored.getByRole('tab', { name: 'All tasks' })).toHaveAttribute('aria-selected', 'true')
  await expect(restored.locator('th[data-field=profile]')).toHaveCount(1)
  await expect(restored.locator('th[data-field=memory]')).toHaveAttribute('aria-sort', 'ascending')
  await restored.close()
  await expect
    .poll(() =>
      d.app.evaluate(
        ({ BaseWindow }) =>
          BaseWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.getTitle() === 'Task Manager')
            .length,
      ),
    )
    .toBe(0)
  await d.ready('Hotel de Russie')
})

test('ending one background task keeps its sidebar entry and other tabs alive until Reload', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guest("location.href='/';true")
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest("window.untouched='still loaded';true")
  const t = await openTasks(d)
  const hotel = t.locator('tbody tr').filter({ hasText: 'Hotel de Russie' })
  await hotel.click()
  const end = t.locator('.task-end')
  await expect(end).toBeEnabled()
  await end.click()
  await expect(t.getByRole('status')).toHaveText('Task ended')
  await expect(hotel).toHaveCount(0)
  await expect(t.locator('tbody')).toContainText('Italian Gardens')
  await t.close()
  await d.ready('Italian Gardens')
  expect(await d.guest('window.untouched')).toBe('still loaded')
  await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  const failure = d.page.locator('.page-frame.visible .load-failed')
  await expect(failure.locator('h1')).toHaveText('Tab crashed. Maybe reload the page?')
  const status = failure.locator('small')
  await expect(status).toHaveText(/^Error code: -?\d+$/)
  await expect(failure).toHaveCSS('background-color', 'rgb(34, 34, 34)')
  const page = (await failure.boundingBox())!
  const code = (await status.boundingBox())!
  expect(page.x + page.width - code.x - code.width).toBeCloseTo(20, 0)
  expect(page.y + page.height - code.y - code.height).toBeCloseTo(20, 0)
  const face = (await failure.locator('svg').boundingBox())!
  const text = (await failure.locator('h1').boundingBox())!
  expect(face.height).toBe(96)
  expect(text.height).toBe(16)
  expect(text.y - face.y - face.height).toBe(64)
  expect(face.y + 88 - page.y).toBeCloseTo(page.height / 2, 0)
  await d.snap(info.outputPath('ended-tab.png'))
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    // Match the source pane independently of its sidebar and developer bar.
    const win = await d.app.browserWindow(d.page)
    const gap = await failure.evaluate((node) => [
      innerWidth - node.clientWidth,
      innerHeight - node.clientHeight,
    ])
    await win.evaluate((w, gap) => w.setContentSize(811 + gap[0], 649 + gap[1]), gap)
    await expect.poll(() => failure.boundingBox()).toMatchObject({ width: 811, height: 649 })
    await d.snap(info.outputPath('ended-tab-arc.png'))
    await win.dispose()
  }
  await failure.getByRole('button', { name: 'Reload' }).click()
  await d.ready('Hotel de Russie')
  await expect(failure).toHaveCount(0)
  await d.page.getByRole('button', { name: 'Back', exact: true }).first().click()
  await d.ready('Around Rome')
  await d.page.locator('.side-row.tab').filter({ hasText: 'Italian Gardens' }).click()
  await d.ready('Italian Gardens')
  expect(await d.guest('window.untouched')).toBe('still loaded')
})

test('a stopped split pane accepts keyboard Reload without disturbing its live neighbor', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest('document.querySelector("input").value = "Unsaved"')
  const result = await p.evaluate(async () => {
    const { rows } = await window.arc.request('tasks', { kind: 'list' })
    const row = rows?.find((r) => r.name === 'Tab: Hotel de Russie' && r.canEnd)
    if (!row) return
    return (await window.arc.request('tasks', { kind: 'end', keys: [row.key] })).message
  })
  expect(result).toBe('Task ended')
  const stopped = p.locator('.page-frame.visible.split').filter({ has: p.locator('.sad-tab') })
  await expect(stopped).toHaveCount(1)
  await expect(stopped).not.toHaveClass(/active/)
  await stopped.locator('.sad-tab svg').click()
  await expect(stopped).toHaveClass(/active/)
  await d.snap(info.outputPath('ended-split.png'))
  await p.keyboard.press(mod + '+r')
  await expect(stopped).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect(
    await d.guest(
      'document.querySelector("input").value',
      '.page-frame.visible.split:not(.active) webview',
    ),
  ).toBe('Unsaved')
})

test('Task Manager protects browser processes, ignores stale selections and keeps Incognito titles private', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const main = d.page
  const list = () =>
    main.evaluate(async () => (await window.arc.request('tasks', { kind: 'list' })).rows!)
  const end = (keys: string[]) =>
    main.evaluate(
      async (keys) => (await window.arc.request('tasks', { kind: 'end', keys })).message,
      keys,
    )
  const before = await list()
  const tab = before.find((t) => t.name === 'Tab: Hotel de Russie')!
  const browser = before.find((t) => t.kind === 'browser')!
  expect(tab.canEnd).toBe(true)
  expect(browser.canEnd).toBe(false)
  expect(await end([tab.key, browser.key])).toContain('selection changed')
  expect(await end([tab.key, tab.key + '/old'])).toContain('selection changed')
  await d.ready('Hotel de Russie')
  const next = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  d.page = await next
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const hidden = await d.page.evaluate(
    async () => (await window.arc.request('tasks', { kind: 'list' })).rows!,
  )
  const incognito = hidden.find((t) => t.name === 'Tab: Italian Gardens')!
  expect(incognito.canEnd).toBe(true)
  expect(hidden.some((t) => t.name.includes('Hotel de Russie'))).toBe(false)
  const regular = await list()
  expect(regular.some((t) => t.name.includes('Italian Gardens'))).toBe(false)
  expect(await end([incognito.key])).toContain('selection changed')
  await d.ready('Italian Gardens')
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.close())
  await win.dispose()
  d.page = main
  await d.ready('Hotel de Russie')
})

test('only the page receiving a sized response shows traffic and the estimate decays', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const t = await openTasks(d)
  const rate = (label: string) =>
    t.locator('tbody tr').filter({ hasText: label }).locator('[data-field=network]')
  await expect(rate('Italian Gardens')).toHaveText('0 B/s')
  expect(await d.guest("fetch('/sample-bytes').then(r=>r.text()).then(s=>s.length)")).toBe(65536)
  await expect(rate('Italian Gardens')).toHaveText('32.0 kB/s')
  await expect(rate('Hotel de Russie')).toHaveText('0 B/s')
  await expect(rate('Italian Gardens')).toHaveText('0 B/s')
  await t.close()
})

test('Shift-Escape can be assigned to Task Manager without plain Escape becoming a shortcut', async ({
  desktop: d,
}) => {
  await d.skip()
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts' }),
  )
  const settings = await next
  await settings.getByRole('searchbox').fill('Open Task Manager')
  const record = settings.getByRole('button', { name: 'Record Open Task Manager' })
  await record.click()
  await settings.keyboard.press('Escape')
  await expect(record).toHaveAttribute('aria-pressed', 'false')
  expect((await d.snapshot()).settings.shortcuts.taskManager).toBeUndefined()
  await record.click()
  await settings.keyboard.press('Shift+Escape')
  await expect.poll(async () => (await d.snapshot()).settings.shortcuts.taskManager).toBe('Shift+Escape')
  const win = await d.app.browserWindow(settings)
  await win.evaluate((w) => w.close())
  await win.dispose()
  await d.open()
  await d.ready('Hotel de Russie')
  const task = d.app.waitForEvent('window', { timeout: 6000 })
  await d.guestKey('Escape', ['shift'])
  const t = await task
  await expect(t.getByRole('grid')).toContainText('Hotel de Russie')
  await t.close()
})

test('a stopped renderer follows its tab to a new window until that window requests Reload', async ({
  desktop: d,
}, info) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Requires live handoff between browser windows.')
  const main = d.page
  await d.skip()
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guest("location.href='/';true")
  await d.ready('Hotel de Russie')
  const id = await main
    .locator('.page-frame.active webview')
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  const message = await main.evaluate(async () => {
    const { rows } = await window.arc.request('tasks', { kind: 'list' })
    const target = rows?.find((row) => row.name === 'Tab: Hotel de Russie' && row.canEnd)
    if (!target) return
    return (await window.arc.request('tasks', { kind: 'end', keys: [target.key] })).message
  })
  expect(message).toBe('Task ended')
  const original = main.locator('.page-frame.visible .load-failed')
  await expect(original).toBeVisible()
  const text = await original.innerText()
  const next = d.app.waitForEvent('window')
  await main.evaluate(() => window.arc.request('openWindow', { mode: 'browser' }))
  d.page = await next
  await d.waitForWindowFocus(d.page)
  await d.page.keyboard.press('Escape')
  await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  const failure = d.page.locator('.page-frame.visible .load-failed')
  await expect(failure).toBeVisible()
  expect(await failure.innerText()).toBe(text)
  await d.snap(info.outputPath('ended-moved.png'))
  await failure.getByRole('button', { name: 'Reload' }).click()
  await d.ready('Hotel de Russie')
  await expect(failure).toHaveCount(0)
  expect(
    await d.page
      .locator('.page-frame.active webview')
      .evaluate((v: Electron.WebviewTag) => v.getWebContentsId()),
  ).toBe(id)
  await d.page.getByRole('button', { name: 'Back', exact: true }).first().click()
  await d.ready('Around Rome')
})
