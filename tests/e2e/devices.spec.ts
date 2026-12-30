import { test, expect, type Desktop } from './browser'

async function setup(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const guest = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((node: Electron.WebviewTag) => node.getWebContentsId())
  const panel = d.page.locator('.device-picker')
  const answers = () => d.app.evaluate(() => Reflect.get(globalThis, 'deviceAnswers') as string[])
  // Feed the normal Electron listeners synthetic device lists. These tests
  // neither initiate a scan nor pair with a device on the machine running CI.
  const emit = (kind: 'usb' | 'serial' | 'hid' | 'bluetooth' | 'scan' | 'add' | 'remove' | 'detached') =>
    d.app.evaluate(
      ({ webContents }, { guest, kind }) => {
        const wc = webContents.fromId(guest)!
        const frame = wc.mainFrame
        const ses = wc.session
        const responses: string[] = Reflect.get(globalThis, 'deviceAnswers') ?? []
        Reflect.set(globalThis, 'deviceAnswers', responses)
        const callback = (id?: string) => {
          responses.push(id || 'canceled')
        }
        let handled = false
        const event = {
          preventDefault: () => {
            handled = true
          },
        }
        const tablet = {
          deviceId: 'guid-01',
          productName: 'Slate Mini',
          manufacturerName: 'Wacom',
          vendorId: 10,
          productId: 20,
          serialNumber: 'sensitive',
        }
        const second = { ...tablet, productName: 'Drawing Pad', deviceId: 'guid-02' }
        if (kind === 'add' || kind === 'remove') {
          Reflect.apply(ses.emit, ses, [
            kind === 'add' ? 'usb-device-added' : 'usb-device-removed',
            event,
            second,
            wc,
          ])
          return true
        }
        if (kind === 'bluetooth' || kind === 'scan') {
          const list = [{ deviceId: 'radio-id', deviceName: 'Gamepad' }]
          if (kind === 'scan') list.push({ deviceId: 'radio-2', deviceName: 'Speaker' })
          Reflect.apply(wc.emit, wc, ['select-bluetooth-device', event, list, callback])
        } else if (kind === 'serial') {
          const ports = [
            {
              portName: '/dev/cu.test',
              displayName: 'Development Board',
              portId: 'serial-id',
              serialNumber: 'sensitive',
            },
          ]
          Reflect.apply(ses.emit, ses, ['select-serial-port', event, ports, wc, callback])
        } else if (kind === 'hid') {
          const deviceList = [
            { name: 'Trackball', deviceId: 'hid-id', vendorId: 42, productId: 8, collections: [] },
          ]
          Reflect.apply(ses.emit, ses, ['select-hid-device', event, { frame, deviceList }, callback])
        } else {
          const details = { frame: kind === 'detached' ? null : frame, deviceList: [tablet] }
          Reflect.apply(ses.emit, ses, ['select-usb-device', event, details, callback])
        }
        return handled
      },
      { guest, kind },
    )
  return { panel, answers, emit }
}

test('USB choices follow hotplug and require an explicit selection even for a single device', async ({
  desktop: d,
}, info) => {
  const { emit, panel, answers } = await setup(d)
  expect(await emit('usb')).toBe(true)
  await expect(panel).toContainText(new URL(d.url).host + ' wants to connect to a USB device')
  const connect = panel.getByRole('button', { name: 'Connect' })
  await expect(connect).toBeDisabled()
  await expect(panel.getByRole('radio')).not.toBeChecked()
  await emit('add')
  await panel.getByText('Drawing Pad').click()
  await expect(connect).toBeEnabled()
  await d.snap(info.outputPath('usb-chooser.png'))
  expect(await panel.evaluate((node) => node.outerHTML)).not.toMatch(/sensitive|guid-/)
  await emit('remove')
  await expect(connect).toBeDisabled()
  await emit('add')
  await expect(connect).toBeDisabled()
  await panel.getByRole('radio').first().focus()
  await d.page.keyboard.press('Space')
  await d.page.keyboard.press('ArrowDown')
  await expect(panel.getByRole('radio').last()).toBeChecked()
  await connect.click()
  await expect(panel).toHaveCount(0)
  await expect.poll(answers).toEqual(['guid-02'])
  expect(JSON.stringify(await d.snapshot())).not.toMatch(/sensitive|guid-02|Drawing Pad/)
  expect(await emit('detached')).toBe(true)
  await expect.poll(answers).toEqual(['guid-02', 'canceled'])
})

test('one Bluetooth scan updates in place and HID and serial prompts close with their page', async ({
  desktop: d,
}) => {
  const { emit, panel, answers } = await setup(d)
  expect(await emit('bluetooth')).toBe(true)
  await panel.getByText('Gamepad').click()
  await emit('scan')
  await expect(panel).toHaveCount(1)
  await expect(panel.getByRole('radio')).toHaveCount(2)
  await expect(panel.getByRole('radio').first()).toBeChecked()
  await panel.getByRole('button', { name: 'Pair' }).click()
  await expect.poll(answers).toEqual(['radio-id'])
  expect(await emit('hid')).toBe(true)
  await expect(panel).toContainText('Trackball')
  await d.page.keyboard.press('Escape')
  await expect.poll(answers).toEqual(['radio-id', 'canceled'])
  expect(await emit('serial')).toBe(true)
  await expect(panel).toContainText('cu.test')
  await d.page.locator('.side-row').filter({ hasText: 'Getting Started' }).first().click()
  await expect.poll(answers).toEqual(['radio-id', 'canceled', 'canceled'])
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).first().click()
  await d.ready('Hotel de Russie')
  await expect(panel).toHaveCount(0)
  await emit('serial')
  await panel.getByText('Development Board').click()
  await panel.getByText('Connect', { exact: true }).click()
  await expect.poll(answers).toEqual(['radio-id', 'canceled', 'canceled', 'serial-id'])
  await emit('hid')
  await expect(panel).toBeVisible()
  await d.guest('location.assign("/next")')
  await expect.poll(answers).toEqual(['radio-id', 'canceled', 'canceled', 'serial-id', 'canceled'])
  await expect(panel).toHaveCount(0)
})

test('the site lock blocks hardware prompts and reset re-enables asking', async ({ desktop: d }) => {
  const { emit, panel, answers } = await setup(d)
  const p = d.page
  const settings = async () => {
    await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
    await p.locator('.site-card').getByRole('button', { name: 'Insecure', exact: true }).click()
  }
  await emit('usb')
  await expect(panel).toBeVisible()
  await settings()
  await p.locator('.site-permissions').getByLabel('USB devices').selectOption('deny')
  await expect.poll(answers).toEqual(['canceled'])
  await p.keyboard.press('Escape')
  await emit('usb')
  await expect.poll(answers).toEqual(['canceled', 'canceled'])
  await expect(panel).toHaveCount(0)
  await settings()
  await p.getByRole('button', { name: 'Reset Permissions' }).click()
  await p.keyboard.press('Escape')
  await emit('usb')
  await expect(panel).toBeVisible()
  await panel.getByText('Cancel').click()
  await expect.poll(answers).toEqual(['canceled', 'canceled', 'canceled'])
})

test('a pending hardware choice belongs to the original window even when the live tab moves', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0', 'Requires native page views')
  const { emit, panel, answers } = await setup(d)
  const first = d.page
  await emit('serial')
  await panel.getByText('Development Board').click()
  const moved = d.app.waitForEvent('window')
  await first.evaluate(() => window.arc.request('openWindow', { mode: 'browser', command: 'newTab' }))
  const second = await moved
  await expect(second.locator('.command')).toBeVisible()
  await second.keyboard.press('Escape')
  await second.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await expect(first.locator('.elsewhere')).toBeVisible()
  await expect.poll(answers).toEqual(['canceled'])
  await expect(second.locator('.device-picker')).toHaveCount(0)
  await expect
    .poll(() =>
      second
        .locator('.page-frame.active.visible webview')
        .evaluate((node: Electron.WebviewTag) => node.getTitle())
        .catch(() => ''),
    )
    .toBe('Hotel de Russie')
  await emit('serial')
  await expect(second.locator('.device-picker')).toBeVisible()
  await second.getByText('Development Board').click()
  await second.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect.poll(answers).toEqual(['canceled', 'serial-id'])
})

test('an exception to a profile block only enables a site to ask for a device', async ({
  desktop: d,
}) => {
  const { emit, panel, answers } = await setup(d)
  const p = d.page
  const settings = p.locator('.web-settings')
  const site = new URL(d.url).origin
  const hotel = p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).first()
  await d.open('arc://settings/content/serialPorts')
  await settings.getByRole('radio', { name: "Don't allow sites to connect to serial ports" }).check()
  await hotel.click()
  await d.ready('Hotel de Russie')
  await emit('serial')
  await expect.poll(answers).toEqual(['canceled'])
  await expect(panel).toHaveCount(0)
  await d.open('arc://settings/content/serialPorts')
  await settings.getByRole('button', { name: 'Add allowed site' }).click()
  const form = settings.locator('form')
  await form.getByLabel('Site').fill(site)
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(settings.getByLabel('Permission for ' + site)).toHaveAccessibleDescription(/^Allowed to /)
  await hotel.click()
  await d.ready('Hotel de Russie')
  await emit('serial')
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Connect' })).toBeDisabled()
  const profileId = (await d.snapshot()).profiles[0].id
  await p.evaluate((arg) => window.arc.request('clear', { ...arg, kinds: ['cookies'] }), {
    profileId,
    origin: site,
  })
  await expect(panel).toHaveCount(0)
  await expect.poll(answers).toEqual(['canceled', 'canceled'])
})
