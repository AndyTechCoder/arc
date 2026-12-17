import { expect, mod, type Desktop } from './browser'

export async function optInMax(d: Desktop, name: string, snap?: string) {
  const next = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await next
  await settings.getByRole('tab', { name: 'Max' }).click()
  const toggle = settings.getByRole('switch', { name, exact: true })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  if (snap) await settings.screenshot({ path: snap, animations: 'disabled' })
  await settings.close()
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.focus())
  await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
  await win.dispose()
}
