import { createServer } from 'node:http'
import { test, expect, mod } from './browser'
import { addStudioProfile } from './studio'

test('site requests keep opt-out and Do Not Track independent on live requests, new documents, Profiles and Incognito', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const seen = new Map<string, (string | undefined)[]>()
  const server = createServer((req, res) => {
    const signals = [req.headers['sec-gpc'], req.headers.dnt].map((value) =>
      typeof value === 'string' ? value : '',
    )
    seen.set(req.url ?? '', signals)
    if (req.url === '/read') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(signals))
    } else {
      res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
      res.end(
        `<!doctype html><script>window.onEntry=[navigator.globalPrivacyControl===true,navigator.doNotTrack==='1']</script><title>Lookout</title><textarea></textarea>`,
      )
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Expected a loopback port')
    const url = 'http://127.0.0.1:' + address.port
    await d.skip()
    await addStudioProfile(d)
    const p = d.page
    const read = "fetch('/read').then(r=>r.json())"
    const background = () => d.guest(read, '.page-frame.sleep webview')
    const settings = p.locator('.web-settings')
    const optOut = settings.getByRole('switch', { name: /Send an opt-out request/ })
    const dnt = settings.getByRole('switch', { name: /Do Not Track/ })
    await d.open(url + '/before')
    await d.ready('Lookout')
    expect(await d.guest('window.onEntry')).toEqual([false, false])
    expect(seen.get('/before')).toEqual(['', ''])
    await d.guest("document.querySelector('textarea').value='untouched'")
    await d.open('arc://settings/cookies')
    await expect(optOut).not.toBeChecked()
    await expect(settings.getByRole('heading', { name: 'Site requests' })).toBeVisible()
    await expect(settings.getByRole('link', { name: 'Learn more', exact: true })).toBeVisible()
    await settings
      .getByText('Send an opt-out request to sites regarding use of your data', { exact: false })
      .first()
      .click()
    await expect(optOut).toBeChecked()
    await expect(dnt).not.toBeChecked()
    await d.snap(info.outputPath('site-requests.png'))
    expect(await background()).toEqual(['1', ''])
    await dnt.click()
    await settings
      .getByRole('dialog', { name: 'Do Not Track' })
      .getByRole('button', { name: 'Confirm' })
      .click()
    expect(await background()).toEqual(['1', '1'])
    await optOut.press('Space')
    await expect(optOut).not.toBeChecked()
    expect(await background()).toEqual(['', '1'])
    await optOut.press('Enter')
    await expect(optOut).toBeChecked()
    await dnt.click()
    expect(await background()).toEqual(['1', ''])
    expect(await d.guest("document.querySelector('textarea').value", '.page-frame.sleep webview')).toBe(
      'untouched',
    )
    const next = d.app.waitForEvent('window')
    await p.keyboard.press(mod + '+Shift+n')
    const privateWindow = await next
    const bar = privateWindow.getByRole('combobox', { name: /Search or Enter URL/ })
    await bar.fill(url + '/incognito')
    await bar.press('Enter')
    await expect(privateWindow.locator('.side-row.tab.current')).toContainText('Lookout')
    expect(seen.get('/incognito')).toEqual(['1', ''])
    await privateWindow.close()
    await p.getByLabel('Switch to Work', { exact: true }).click()
    await d.open(url + '/work')
    await d.ready('Lookout')
    expect(seen.get('/work')).toEqual(['', ''])
    expect(await d.guest('window.onEntry')).toEqual([false, false])
    await p.getByLabel('Switch to Personal', { exact: true }).click()
    await dnt.click()
    await settings
      .getByRole('dialog', { name: 'Do Not Track' })
      .getByRole('button', { name: 'Confirm' })
      .click()
    await d.restart()
    await d.open(url + '/again')
    await d.ready('Lookout')
    expect(seen.get('/again')).toEqual(['1', '1'])
    expect(await d.guest('window.onEntry')).toEqual([true, true])
    expect(await d.guest(read)).toEqual(['1', '1'])
    await d.open('arc://settings/privacy')
    const privacy = d.page.locator('.web-settings')
    await privacy.getByRole('switch', { name: /Send an opt-out request/ }).click()
    await privacy.getByRole('switch', { name: /Do Not Track/ }).click()
    await d.open(url + '/off')
    await d.ready('Lookout')
    expect(seen.get('/off')).toEqual(['', ''])
    expect(await d.guest('window.onEntry')).toEqual([false, false])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('opt-out signals reach frame and worker requests in the selected Profile', async ({
  desktop: d,
}) => {
  const seen = new Map<string, string>()
  const server = createServer((req, res) => {
    seen.set(req.url ?? '', String(req.headers['sec-gpc'] ?? ''))
    res.setHeader('cache-control', 'no-store')
    if (req.url === '/worker.js') {
      res.setHeader('content-type', 'application/javascript')
      res.end(`self.addEventListener('message', e=>e.waitUntil((async()=>{
        await fetch('/from-worker')
        e.ports[0].postMessage(navigator.globalPrivacyControl === true)
      })()))`)
    } else {
      res.setHeader('content-type', 'text/html')
      res.end(`<!doctype html><script>window.onEntry=navigator.globalPrivacyControl===true</script>
        <title>City Walk</title>${req.url === '/' ? '<iframe src="/frame"></iframe>' : ''}`)
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Expected a loopback port')
    await d.skip()
    await d.open('arc://settings/cookies')
    const optOut = d.page
      .locator('.web-settings')
      .getByRole('switch', { name: /Send an opt-out request/ })
    await optOut.click()
    await expect(optOut).toBeChecked()
    await d.open('http://127.0.0.1:' + address.port + '/')
    await d.ready('City Walk')
    expect(await d.guest('window.onEntry')).toBe(true)
    const worker = await d.guest(`(async()=>{
      await navigator.serviceWorker.register('/worker.js')
      const registration=await navigator.serviceWorker.ready
      const channel=new MessageChannel()
      return new Promise(resolve=>{
        channel.port1.onmessage=e=>resolve(e.data)
        registration.active.postMessage('status',[channel.port2])
      })
    })()`)
    expect(seen.get('/')).toBe('1')
    expect(seen.get('/frame')).toBe('1')
    expect(seen.get('/from-worker')).toBe('1')
    expect(worker).toBe(true)
    // An iframe must get the network preference without gaining access to
    // the shell preload or Node. Only the top document has the JS shim.
    const child = await d.guest(`(async()=>{
      const frame=document.querySelector('iframe').contentWindow
      await frame.fetch('/from-frame')
      return [typeof frame.arc, typeof frame.require, typeof frame.process]
    })()`)
    expect(seen.get('/from-frame')).toBe('1')
    expect(child).toEqual(['undefined', 'undefined', 'undefined'])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('WebRTC routing follows the Profile before navigation, across live edits and into a private window', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  const policy = (url: string) =>
    d.app.evaluate(({ webContents }, url) => {
      const current = webContents.getAllWebContents().find((wc) => wc.getURL() === url)
      return current?.getWebRTCIPHandlingPolicy()
    }, url)
  const setting = () =>
    d.page.locator('.web-settings').getByRole('combobox', { name: 'WebRTC IP handling' })
  await p.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      { op: 'add', path: ['profiles', 0, 'rtcPolicy'], value: 'default_public_interface_only' },
    ])
  })
  await expect
    .poll(async () => (await d.snapshot()).profiles[0].rtcPolicy)
    .toBe('default_public_interface_only')
  await d.restart()
  // Only inspect Chromium's routing preference, never open a real connection.
  const first = await d.app.evaluateHandle(({ app }, url) => {
    const log: string[] = []
    app.on('web-contents-created', (_, page) => {
      page.on('did-start-navigation', (event) => {
        if (event.url === url) log.push(page.getWebRTCIPHandlingPolicy())
      })
    })
    return log
  }, d.url)
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(() => policy(d.url)).toBe('default_public_interface_only')
  expect(await first.jsonValue()).toEqual(['default_public_interface_only'])
  await first.dispose()
  await d.guest("window.callDraft = 'unchanged'")
  await d.open('arc://settings/cookies')
  await expect(setting()).toHaveValue('default_public_interface_only')
  await setting().selectOption('disable_non_proxied_udp')
  await expect.poll(() => policy(d.url)).toBe('disable_non_proxied_udp')
  await setting().evaluate((field) => field.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await expect(setting()).toBeInViewport({ ratio: 1 })
  await d.snap(info.outputPath('webrtc-policy.png'))
  expect(await d.guest('window.callDraft', '.page-frame.sleep webview')).toBe('unchanged')

  const next = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Shift+n')
  const privateWindow = await next
  const bar = privateWindow.getByRole('combobox', { name: /Search or Enter URL/ })
  await bar.fill(d.url + 'incognito')
  await bar.press('Enter')
  await expect.poll(() => policy(d.url + 'incognito')).toBe('disable_non_proxied_udp')
  await privateWindow.close()
  await setting().selectOption('default_public_and_private_interfaces')
  await expect.poll(() => policy(d.url)).toBe('default_public_and_private_interfaces')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await expect.poll(() => policy(d.url + 'next')).toBe('default_public_and_private_interfaces')
  await d.page.getByLabel('Switch to Work', { exact: true }).click()
  await d.open(d.url + 'work')
  await d.ready('A postcard from Rome')
  await expect.poll(() => policy(d.url + 'work')).toBe('default')
  await d.open('arc://settings/cookies')
  await expect(
    d.page.locator('.web-settings').getByRole('heading', { name: 'Site requests' }),
  ).toBeVisible()
  await expect(setting()).toHaveCount(0)
  await d.page.getByLabel('Switch to Personal', { exact: true }).click()
  await d.open('arc://settings/privacy')
  await setting().selectOption('default')
  await expect.poll(() => policy(d.url + 'next')).toBe('default')
  await expect.poll(() => policy(d.url)).toBe('default')
})
