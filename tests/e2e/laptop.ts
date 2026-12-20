import { expect, type Desktop } from './browser'

export async function laptop(d: Desktop, clock = false) {
  await d.skip()
  if (clock) await d.page.clock.install()
  await d.page.addInitScript(() => {
    if (location.protocol !== 'file:' || self !== top) return
    const device = Object.assign(new EventTarget(), { level: 0.6, charging: true })
    Object.defineProperty(navigator, 'getBattery', { value: async () => device })
    document.addEventListener('test-power', (e) => {
      const prior = device.charging
      const { level, charging } = (e as CustomEvent).detail
      device.level = level
      device.charging = charging
      if (prior !== charging) device.dispatchEvent(new Event('chargingchange'))
      device.dispatchEvent(new Event('levelchange'))
    })
  })
  await d.page.reload()
  await expect(d.page.locator('.side-row.current')).toContainText('Getting Started')
  return (level: number, charging = false) =>
    d.page.evaluate(
      (detail) => {
        document.dispatchEvent(new CustomEvent('test-power', { detail }))
      },
      { level, charging },
    )
}
