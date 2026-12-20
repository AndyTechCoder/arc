import { test, expect, type Desktop } from './browser'

const panel = (d: Desktop) => d.app.windows().find((p) => p.url().includes('/document-picture.html?'))

async function begin(d: Desktop) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  return (await d.snapshot()).spaces[0].activeId
}
async function floating(d: Desktop) {
  await expect.poll(() => !!panel(d)).toBe(true)
  const control = panel(d)!
  await expect(control.locator('#host')).toHaveText(new URL(d.url).host)
  await expect(control.getByLabel('Close Picture in Picture')).toBeVisible()
  return control
}

test('a floating document keeps the actual call controls, page events and original tab', async ({
  desktop: d,
}, info) => {
  const parent = await begin(d)
  expect(
    await d.guest(`(async()=>{
   const pip=documentPictureInPicture
   pip.addEventListener('enter',e=>window.entered=e.window===pip.window)
   const w=window.floating=await pip.requestWindow({width:375,height:270})
   w.document.body.innerHTML='<button>Open Chat</button>'
   w.document.querySelector('button').onclick=()=>window.chatOpened=true
   w.addEventListener('pagehide',()=>window.hiddenCount=(window.hiddenCount??0)+1)
   return [w===pip.window,w.closed,window.entered,w.opener===window,typeof w.require,typeof w.arc]
 })()`),
  ).toEqual([true, false, true, true, 'undefined', 'undefined'])
  const header = await floating(d)
  const win = await d.app.browserWindow(header)
  await expect
    .poll(() => win.evaluate((w) => [w.isAlwaysOnTop(), w.getContentSize()]))
    .toEqual([true, [375, 302]])
  await expect.poll(() => d.guest('[floating.innerWidth,floating.innerHeight]')).toEqual([375, 270])
  await header.screenshot({
    path: info.outputPath('document-header.png'),
    clip: { x: 0, y: 0, width: 375, height: 32 },
  })
  await win.dispose()
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  expect(
    await d.guest(
      "floating.document.querySelector('button').click(); window.chatOpened",
      '.page-frame.sleep webview',
    ),
  ).toBe(true)
  await header.getByLabel('Back to Tab').click()
  await expect.poll(() => header.isClosed()).toBe(true)
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].activeId).toBe(parent)
  await expect(d.page.locator('.today .tab')).toHaveCount(2)
  await expect
    .poll(() => d.guest('[floating.closed,documentPictureInPicture.window===null,window.hiddenCount]'))
    .toEqual([true, true, 1])
})

test('a site may hide Back, resize and close its own document, and forget its placement on request', async ({
  desktop: d,
}) => {
  await begin(d)
  const show = async (options: Record<string, unknown>) => {
    await d.guest(
      `documentPictureInPicture.requestWindow(${JSON.stringify(options)}).then(w=>{window.p=w;return true})`,
    )
    return floating(d)
  }
  const header = await show({ disallowReturnToOpener: true })
  await expect(header.getByLabel('Back to Tab')).toBeHidden()
  const handle = await d.app.browserWindow(header)
  await handle.evaluate((w) => w.setContentSize(420, 310, false))
  await expect.poll(() => d.guest('[p.innerWidth,p.innerHeight]')).toEqual([420, 278])
  await handle.dispose()
  await d.guest('p.close()')
  await expect.poll(() => header.isClosed()).toBe(true)
  const again = await show({ width: 360, height: 210 })
  await expect.poll(() => d.guest('[p.innerWidth,p.innerHeight]')).toEqual([420, 278])
  await again.getByLabel('Close Picture in Picture').click()
  await expect.poll(() => again.isClosed()).toBe(true)
  const reset = await show({ width: 360, height: 210, preferInitialWindowPlacement: true })
  await expect.poll(() => d.guest('[p.innerWidth,p.innerHeight]')).toEqual([360, 210])
  await d.guest("location.assign('/next')")
  await d.ready('Italian Gardens')
  await expect.poll(() => reset.isClosed()).toBe(true)
  await expect(d.page.locator('.today .tab')).toHaveCount(1)
})

test('floating document requests check activation, dimensions and the popup decision', async ({
  desktop: d,
}) => {
  await begin(d)
  const request = "documentPictureInPicture.requestWindow().then(w=>'opened',err=>err.name)"
  const view = d.page.locator('.page-frame.active webview').first()
  const quiet = () =>
    view.evaluate((el, js) => (el as Electron.WebviewTag).executeJavaScript(js, false), request)
  await expect
    .poll(() =>
      view.evaluate((el) =>
        (el as Electron.WebviewTag).executeJavaScript('navigator.userActivation.isActive', false),
      ),
    )
    .toBe(false)
  expect(await quiet()).toBe('NotAllowedError')
  for (const options of ['{width:300}', '{height:20,width:-100}', '{height:20,width:NaN}'])
    expect(await d.guest(`documentPictureInPicture.requestWindow(${options}).catch(e=>e.name)`)).toBe(
      'RangeError',
    )
  const p = d.page
  await p.getByLabel('Site Settings', { exact: true }).click()
  await p.locator('.site-card .site-preferences h3').hover()
  await p.getByLabel('All Site Settings', { exact: true }).click()
  const details = p.locator('.peek .ws-site-details')
  await details.getByLabel('Pop-ups', { exact: true }).selectOption('deny')
  await p.getByRole('button', { name: 'Close Peek' }).click()
  await expect(details).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect(await d.guest(request)).toBe('NotAllowedError')
  expect(panel(d)).toBeUndefined()
  await expect(p.locator('.today .tab')).toHaveCount(1)
})
