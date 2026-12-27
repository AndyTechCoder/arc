import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'

// A virtual USB key and a loopback site. Keep even the synthetic
// credential IDs and responses in Chromium, out of test output.
async function securityKey(d: Desktop) {
  await d.skip()
  await d.open(d.url.replace('127.0.0.1', 'localhost'))
  await d.ready('Hotel de Russie')
  await focusNativeWindow(d, d.page)
  const id = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((element) => (element as Electron.WebviewTag).getWebContentsId())
  await d.app.evaluate(async ({ webContents }, id) => {
    const guest = webContents.fromId(id)!
    guest.debugger.attach()
    await guest.debugger.sendCommand('WebAuthn.enable')
    await guest.debugger.sendCommand('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'usb',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })
  }, id)
  const created = await d.guest(`(async () => {
    const options = {rp:{id:'localhost',name:'Travel journal'}, pubKeyCredParams:[{type:'public-key',alg:-7}],
      authenticatorSelection: {authenticatorAttachment:'cross-platform',residentKey:'required',userVerification:'required'}, timeout:8000}
    try {
      for (const n of [1,2]) {
        const user = {id:Uint8Array.of(n),name:'guest'+n+'@example.test',displayName:'Traveler '+n}
        await navigator.credentials.create({publicKey:{...options, user, challenge:crypto.getRandomValues(new Uint8Array(32))}})
      }
      return true
    } catch (e) {return e.name}
  })()`)
  expect(created).toBe(true)
}

async function begin(d: Desktop) {
  await d.guest(`window.accountChoice='waiting'
    navigator.credentials.get({publicKey:{rpId:'localhost',challenge:crypto.getRandomValues(new Uint8Array(32)), userVerification:'required',timeout:30000}}).then(
      result=>window.accountChoice=new Uint8Array(result.response.userHandle)[0],
      error=>window.accountChoice=error.name
    )
    void 0`)
}

async function choose(d: Desktop) {
  const next = d.app.waitForEvent('window', { timeout: 10000 })
  await begin(d)
  const sheet = await next
  await expect(sheet).toHaveURL(/\/passkey\.html$/)
  const row = sheet.getByRole('button', { name: /guest2@example.test/ })
  await expect(row).toBeVisible()
  return { sheet, row }
}

test('the passkey sheet returns only the account chosen on a virtual USB key', async ({
  desktop: d,
}, info) => {
  await securityKey(d)
  const { sheet, row } = await choose(d)
  await expect(sheet.locator('#site')).toHaveText('localhost')
  await expect(sheet.locator('#origin')).toHaveText(d.url.replace('127.0.0.1', 'localhost').slice(0, -1))
  await expect(sheet.locator('#cancel')).toBeFocused()
  await expect(sheet.locator('main button')).toHaveCount(2)
  await expect(sheet.locator('input')).toHaveCount(0)
  expect(await sheet.evaluate(() => [typeof window.arc, typeof window.require])).toEqual([
    'undefined',
    'undefined',
  ])
  expect(await d.guest('document.body.innerText.includes("guest2@example.test")')).toBe(false)
  expect(JSON.stringify(await d.snapshot()).includes('guest2@example.test')).toBe(false)
  await expect(row).toBeEnabled()
  await sheet.keyboard.press('ArrowDown')
  await expect(sheet.locator('main button').first()).toBeFocused()
  await row.hover()
  if (process.env.ARC_DETAIL_SAMPLES)
    await sheet.screenshot({ path: info.outputPath('choose-passkey.png') })
  const done = sheet.waitForEvent('close')
  await row.click()
  await done
  await expect.poll(() => d.guest('window.accountChoice')).toBe(2)
})

test('Escape dismisses the passkey chooser and same-document navigation cancels a second request', async ({
  desktop: d,
}) => {
  await securityKey(d)
  const first = await choose(d)
  await expect(first.sheet.locator('#cancel')).toBeFocused()
  const closed = first.sheet.waitForEvent('close', { timeout: 7000 })
  // The keydown destroys the sheet before a keyup can be dispatched.
  await first.sheet.keyboard.down('Escape').catch((error) => {
    if (!first.sheet.isClosed()) throw error
  })
  await closed
  await expect.poll(() => d.guest('window.accountChoice')).toBe('NotAllowedError')
  await focusNativeWindow(d, d.page)
  const next = await choose(d)
  const gone = next.sheet.waitForEvent('close', { timeout: 7000 })
  await d.guest("history.pushState({},'','#other');true")
  await gone
  await expect.poll(() => d.guest('window.accountChoice')).toBe('NotAllowedError')
})

test('an embedded frame cannot put its own passkey chooser over the main document', async ({
  desktop: d,
}) => {
  await securityKey(d)
  const requests: string[] = []
  d.app.on('window', (win) => requests.push(win.url()))
  await d.guest(`new Promise(resolve=>{
    const child=document.createElement('iframe')
    child.onload=()=>{
      child.contentWindow.navigator.credentials.get({publicKey:{rpId:'localhost',challenge:crypto.getRandomValues(new Uint8Array(32)), userVerification:'required',timeout:30000}}).then(
        ()=>window.accountChoice='unexpected',
        e=>window.accountChoice=e.name
      )
      resolve()
    }
    child.src='/next'
    document.body.append(child)
  })`)
  await expect.poll(() => d.guest('window.accountChoice')).toBe('NotAllowedError')
  expect(requests).toEqual([])
})

test('clearing site data cancels a passkey choice without removing the security key', async ({
  desktop: d,
}) => {
  await securityKey(d)
  const { sheet } = await choose(d)
  const gone = sheet.waitForEvent('close', { timeout: 7000 })
  const profileId = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['cookies'] }),
    profileId,
  )
  await gone
  await expect.poll(() => d.guest('window.accountChoice')).toBe('NotAllowedError')
  await focusNativeWindow(d, d.page)
  const second = await choose(d)
  await expect(second.row).toBeEnabled()
  const secondGone = second.sheet.waitForEvent('close', { timeout: 7000 })
  await second.sheet.keyboard.press('ArrowUp')
  const last = second.sheet.locator('main button').last()
  await expect(last).toBeFocused()
  const selected = (await last.textContent())?.includes('guest2') ? 2 : 1
  await second.sheet.keyboard.down('Enter').catch((error) => {
    if (!second.sheet.isClosed()) throw error
  })
  await secondGone
  await expect.poll(() => d.guest('window.accountChoice')).toBe(selected)
})
