import { test, expect, type Desktop } from './browser'

async function laptop(d: Desktop, clock = false) {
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

test('Battery Saver reacts to power changes and its toast opens the real Performance settings', async ({
  desktop: d,
}, info) => {
  const power = await laptop(d)
  const p = d.page
  const app = p.locator('.app')
  const toast = p.locator('.toast')
  await power(0.21)
  await expect(app).not.toHaveClass(/saving-power/)
  await expect(toast).toHaveCount(0)
  await power(0.2)
  await expect(app).toHaveClass(/saving-power/)
  await expect(toast).toContainText('Battery Saver Mode Activated')
  await expect(p.locator('.lesson-preview')).toHaveAccessibleName(/^Play/)
  await d.snap(info.outputPath('battery-saver.png'))
  await toast.getByRole('button', { name: 'Edit this setting' }).click()
  const settings = p.locator('.web-settings')
  await expect(settings).toHaveAttribute('data-route', 'performance')
  const low = settings.getByRole('radio', { name: /20%/ })
  const unplugged = settings.getByRole('radio', { name: /unplugged/ })
  await expect(low).toBeChecked()
  const saver = settings.getByRole('switch', { name: 'Energy Saver' })
  await expect(saver).toContainText('Battery Saver Mode is active.')
  await power(0.2, true)
  await expect(toast).toContainText('Battery Saver Mode Deactivated')
  await expect(app).not.toHaveClass(/saving-power/)
  await power(0.77)
  await expect(app).not.toHaveClass(/saving-power/)
  await unplugged.click()
  await expect(app).toHaveClass(/saving-power/)
  await expect(unplugged).toBeChecked()
  await saver.click()
  await expect(unplugged).toHaveCount(0)
  await power(0.08)
  await expect(app).not.toHaveClass(/saving-power/)
  await saver.click()
  await expect(unplugged).toBeChecked()
  await d.snap(info.outputPath('energy-settings.png'))
  await d.restart()
  await expect(d.page.locator('.web-settings')).toHaveAttribute('data-route', 'performance')
  await expect(d.page.getByRole('radio', { name: /unplugged/ })).toBeChecked()
  await expect(d.page.locator('.app')).not.toHaveClass(/saving-power/)
})

test('Battery Saver keeps active pages, edits and audio while sleeping only an eligible idle tab', async ({
  desktop: d,
}) => {
  const power = await laptop(d, true)
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.guest(
    'document.querySelector("input").focus(); document.execCommand("insertText",false," unsaved")',
  )
  await d.open(d.url + 'music')
  await d.ready('Night Train')
  await d.guest('document.querySelector("audio").play().then(()=>true)')
  await expect.poll(() => d.guest('document.querySelector("audio").currentTime')).toBeGreaterThan(0)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const pages = p.locator('.page-frame webview')
  await expect(pages).toHaveCount(4)
  await p.clock.fastForward(360000)
  await expect(pages).toHaveCount(4)
  await power(0.15)
  await expect(p.locator('.app')).toHaveClass(/saving-power/)
  await p.clock.fastForward(61000)
  await expect(pages).toHaveCount(3)
  await expect(p.locator('.mini-player')).toBeVisible()
  await expect(p.locator('.side-row.current')).toContainText('Italian Gardens')
  await p.locator('.side-row.tab').filter({ hasText: 'A postcard from Rome' }).click()
  await d.ready('A postcard from Rome')
  expect(await d.guest('document.querySelector("input").value')).toContain(' unsaved')
  await expect(p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' })).toBeVisible()
  await expect(pages).toHaveCount(3)
})

test('the Peek background changes its frame rate in place while a call remains protected', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Only native pages need a clipped overlay surface')
  const power = await laptop(d, true)
  await d.open()
  await d.ready('Hotel de Russie')
  expect(
    await d.app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  ).toBe(true)
  await d.guest(
    `navigator.mediaDevices.getUserMedia({audio:true,video:true}).then(stream=>{window.call=stream});true`,
  )
  const p = d.page
  const tab = (await d.snapshot()).spaces[0].activeId!
  await p
    .locator('.permission')
    .getByText('Allow', { exact: true })
    .click({ modifiers: ['Alt'] })
  await expect.poll(() => d.guest('window.call?.active')).toBe(true)
  const camera = await d.guest('window.call.getVideoTracks()[0].getSettings().frameRate')
  await power(0.17)
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const video = p.locator('.page-frame.visible:not(.peek) video.page-layer.painted')
  await expect(video).toBeVisible()
  const max = () =>
    video.evaluate((el: HTMLVideoElement) => {
      const [track] = (el.srcObject as MediaStream).getVideoTracks()
      return (track.getConstraints().frameRate as ConstrainDoubleRange)?.max
    })
  await expect.poll(max).toBe(15)
  await video.evaluate((el) => el.setAttribute('data-original', ''))
  await power(0.18, true)
  await expect.poll(max).toBe(30)
  await power(0.18)
  await expect.poll(max).toBe(15)
  await expect(video).toHaveAttribute('data-original', '')
  await d.guestKey('Escape')
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.call.getVideoTracks()[0].getSettings().frameRate')).toBe(camera)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await p.clock.fastForward(7 * 60000)
  await expect
    .poll(() => p.evaluate(() => window.arc.request('protectedTabs', undefined)))
    .toContain(tab)
  await expect(p.locator('.page-frame webview')).toHaveCount(2)
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('window.call.active')).toBe(true)
  await d.guest('window.call.getTracks().forEach(t=>t.stop())')
})
