import { test, expect, primary, type Desktop } from './browser'

async function start(d: Desktop, priority: 'both' | 'web' | 'browser') {
  await d.skip()
  const ready = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Shortcuts' }),
  )
  const prefs = await ready
  await prefs.getByRole('searchbox').fill('Show/Hide Sidebar')
  await prefs.getByRole('button', { name: 'Show/Hide Sidebar', exact: true }).click()
  await prefs.getByLabel('Shortcut priority').selectOption(priority)
  if (priority !== 'browser')
    await expect.poll(async () => (await d.snapshot()).settings.priorities.sidebar).toBe(priority)
  const handle = await d.app.browserWindow(prefs)
  const closed = prefs.waitForEvent('close')
  await handle.evaluate((w) => w.close())
  await closed
  await handle.dispose()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`
    window.canceled=true;window.presses=0
    window.addEventListener('keydown',event=>{
      if(event.code==='KeyS'){
        window.presses++
        if(window.canceled){
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      }
    },true)
    true`)
}

test('Use Both waits for a page and offers a second press, intercepted before the site', async ({
  desktop: d,
}, info) => {
  await start(d, 'both')
  const p = d.page
  const app = p.locator('.app')
  await d.guestKey('S', [primary])
  const prompt = p.getByRole('status').filter({ hasText: 'again to Show/Hide Sidebar' })
  await expect(prompt).toBeVisible()
  await expect(app).not.toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.presses')).toBe(1)
  await d.snap(info.outputPath('shortcut-choice.png'))
  await d.guestKey('S', [primary])
  await expect(app).toHaveClass(/sidebar-hidden/)
  await expect(prompt).toHaveCount(0)
  expect(await d.guest('window.presses')).toBe(1)
  await d.guest('window.canceled=false')
  await d.guestKey('S', [primary])
  await expect(app).not.toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.presses')).toBe(2)
  await d.guest('window.canceled=true')
  await d.guestKey('S', [primary])
  await expect(prompt).toBeVisible()
  await expect.poll(() => p.locator('.page-frame.active').boundingBox()).toMatchObject({ x: 228 })
  const ready = d.app.waitForEvent('window')
  await prompt.getByRole('button', { name: 'Edit the Shortcut' }).click()
  const settings = await ready
  await expect(settings.getByRole('tab', { name: 'Shortcuts' })).toHaveAttribute('aria-selected', 'true')
  await expect(settings.getByRole('button', { name: 'Show/Hide Sidebar', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(settings.getByLabel('Shortcut priority')).toHaveValue('both')
})

test('Prefer Websites respects a consumed command and returns an unused one to the browser', async ({
  desktop: d,
}) => {
  await start(d, 'web')
  const app = d.page.locator('.app')
  await d.guestKey('S', [primary])
  await d.guestKey('S', [primary])
  await expect.poll(() => d.guest('window.presses')).toBe(2)
  await expect(app).not.toHaveClass(/sidebar-hidden/)
  await expect(d.page.getByText('Edit the Shortcut')).toHaveCount(0)
  await d.guest('window.canceled=false')
  await d.guestKey('S', [primary])
  await expect(app).toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.presses')).toBe(3)
})

test('Prefer Arc keeps the shortcut out of the page', async ({ desktop: d }) => {
  await start(d, 'browser')
  await d.guestKey('S', [primary])
  await expect(d.page.locator('.app')).toHaveClass(/sidebar-hidden/)
  expect(await d.guest('window.presses')).toBe(0)
})
