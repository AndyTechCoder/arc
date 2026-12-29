import { createServer, type RequestListener } from 'node:http'
import { createServer as httpsServer } from 'node:https'
import { testCertificate } from './certificate'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'
import { buildFixture } from './macFixture'
import { focusNativeWindow } from './nativeMenu'

// A loopback-only origin with no real accounts. Keep only the response
// counts, never the incoming browser headers, in diagnostics.
async function challenge(d: Desktop, secure = false) {
  const count = { refused: 0, accepted: 0, answered: 0 }
  const respond: RequestListener = (req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: '/private?item=1' }).end()
      return
    }
    if (req.url === '/article') {
      res.end('<title>Public</title><iframe src="/private"></iframe><img src="/private?image">')
      return
    }
    if (!req.url?.startsWith('/private')) {
      res.end()
      return
    }
    if (req.headers.authorization) count.answered++
    if (
      req.headers.authorization ===
      'Basic ' + Buffer.from('reader:Fixture jelly 37').toString('base64')
    ) {
      count.accepted++
      res.end('<title>Reading Room</title>')
    } else {
      count.refused++
      const challenge =
        req.url === '/private-digest'
          ? 'Digest realm="Untrusted realm text", nonce="test", qop="auth", algorithm=SHA-256'
          : 'Basic realm="Untrusted realm text"'
      res.writeHead(401, { 'WWW-Authenticate': challenge })
      res.end('<title>No entry</title>')
    }
  }
  const tls = secure ? await testCertificate(d.profile) : undefined
  const server = tls ? httpsServer(tls, respond) : createServer(respond)
  const profile = (await d.snapshot()).profiles[0].id
  // Only trust this disposable HTTPS fixture's exact certificate on
  // loopback in its temporary Profile. Other sites use normal validation.
  if (tls)
    await d.app.evaluate(
      ({ session }, { profile, cert }) => {
        session.fromPartition('persist:arc-' + profile).setCertificateVerifyProc((request, done) => {
          done(
            request.hostname === '127.0.0.1' && request.certificate.data.trim() === cert.trim() ? 0 : -3,
          )
        })
      },
      { profile, cert: tls.cert.toString() },
    )
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const origin = (secure ? 'https' : 'http') + '://127.0.0.1:' + (server.address() as AddressInfo).port
  const fixture = process.platform === 'darwin' ? buildFixture(d) : undefined
  if (fixture) await focusNativeWindow(d, d.page)
  async function native(op = 'read', text = '') {
    const owner = await d.app.browserWindow(d.page)
    try {
      return await owner.evaluate(
        (win, { fixture, op, text }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(fixture)
          const status = req(fixture).pageQuestion(op, text, win.getNativeWindowHandle())
          return status ? JSON.parse(status) : null
        },
        { fixture: fixture!, op, text },
      )
    } finally {
      await owner.dispose()
    }
  }
  const panel = () => d.app.windows().find((win) => win.url().endsWith('/http-auth.html'))
  const showing = async () => (fixture ? !!(await native()) : !!panel())
  return {
    count,
    origin,
    showing,
    async expectDialog(retry = false) {
      if (fixture) {
        await expect.poll(native).toMatchObject({
          key: true,
          usernameFocused: true,
          secure: true,
          emptySignIn: true,
          cancel: true,
        })
        const labels = (await native()).labels.join(' ')
        expect(labels).toContain(origin)
        expect(labels).not.toContain('Untrusted realm text')
        if (retry) expect(labels).toContain('Try again')
      } else {
        await expect.poll(showing).toBe(true)
        const page = panel()!
        await expect(page.getByLabel('Username')).toBeFocused()
        await expect(page.getByLabel('Password')).toHaveAttribute('type', 'password')
        await expect(
          page
            .locator('input')
            .evaluateAll((fields) =>
              fields.every((field) => field instanceof HTMLInputElement && !field.value),
            ),
        ).resolves.toBe(true)
        await expect(page.locator('body')).toContainText(origin)
        await expect(page.locator('body')).not.toContainText('Untrusted realm text')
        if (retry) await expect(page.locator('body')).toContainText('Try again')
        expect(await page.evaluate(() => typeof window.arc)).toBe('undefined')
      }
    },
    async hasSaved() {
      return fixture
        ? !!(await native())?.saved
        : !!(await panel()?.getByRole('button', { name: 'Use Saved Password…' }).isVisible())
    },
    async saved() {
      const after = d.app.waitForEvent('window', { timeout: 8000 })
      if (fixture) await native('saved')
      else {
        const dialog = panel()!
        await dialog
          .getByRole('button', { name: 'Use Saved Password…' })
          .click()
          .catch((err) => {
            if (!dialog.isClosed()) throw err
          })
      }
      const manager = await after
      await expect(manager.getByRole('heading', { name: 'Use Saved Password' })).toBeVisible()
      await d.waitForWindowFocus(manager)
      return manager
    },
    async fill(correct = true) {
      const secret = correct ? 'Fixture jelly 37' : 'Missing'
      if (fixture) {
        await native('type', 'reader')
        await native('tab')
        await expect.poll(native).toMatchObject({ passwordFocused: true })
        await native('type', secret)
      } else {
        const page = panel()!
        await page.keyboard.type('reader')
        await page.keyboard.press('Tab')
        await expect(page.getByLabel('Password')).toBeFocused()
        await page.keyboard.type(secret)
      }
    },
    async press(key: 'Enter' | 'Escape') {
      if (fixture) {
        const previous = await native(key.toLowerCase())
        if (key === 'Enter') expect(previous?.passwordFocused).toBe(true)
        if (previous?.passwordFocused) await expect.poll(() => native('fieldEnded')).toBe(true)
      } else {
        const dialog = panel()!
        // The window closes on keyDown, before Playwright can send keyUp.
        const closed = dialog.waitForEvent('close', { timeout: 5000 })
        await dialog.keyboard.down(key).catch((error) => {
          if (!dialog.isClosed()) throw error
        })
        await closed
      }
    },
    async close() {
      if (await showing().catch(() => false)) {
        if (fixture) await native('cancel').catch(() => {})
        else
          await panel()
            ?.close()
            .catch(() => {})
      }
      if (tls)
        await d.app.evaluate(
          ({ session }, id) => session.fromPartition('persist:arc-' + id).setCertificateVerifyProc(null),
          profile,
        )
      server.closeAllConnections()
      server.close()
    },
  }
}

test('a top-level HTTP authentication challenge follows the redirect and signs in only on Return', async ({
  desktop: d,
}) => {
  await d.skip()
  const site = await challenge(d)
  try {
    await d.open(site.origin + '/redirect#preview')
    await site.expectDialog()
    await site.fill()
    expect(site.count).toEqual({ refused: 1, answered: 0, accepted: 0 })
    await site.press('Enter')
    await d.ready('Reading Room')
    await expect.poll(site.showing).toBe(false)
    expect(site.count).toEqual({ refused: 1, answered: 1, accepted: 1 })
    expect(await d.guest('location.origin + location.pathname')).toBe(site.origin + '/private')
    expect(JSON.stringify(await d.snapshot())).not.toContain('Fixture jelly 37')
  } finally {
    await site.close()
  }
})

test('an HTTP authentication retry starts blank and Escape cancels the challenge', async ({
  desktop: d,
}) => {
  await d.skip()
  const site = await challenge(d)
  try {
    await d.open(site.origin + '/private')
    await site.expectDialog()
    // Reopen the sheet twice within the same navigation. A field
    // editor left on its old window can break Tab in the next sheet.
    for (let attempt = 1; attempt <= 2; attempt++) {
      await site.fill(false)
      await site.press('Enter')
      await expect.poll(() => site.count.refused).toBe(attempt + 1)
      await site.expectDialog(true)
    }
    await site.fill()
    await site.press('Escape')
    await d.ready('No entry')
    await expect.poll(site.showing).toBe(false)
    expect(site.count).toEqual({ refused: 3, answered: 2, accepted: 0 })
  } finally {
    await site.close()
  }
})

test('an embedded frame and an image cannot open HTTP authentication over a public page', async ({
  desktop: d,
}) => {
  await d.skip()
  const site = await challenge(d)
  try {
    await d.open(site.origin + '/article')
    await d.ready('Public')
    await expect.poll(() => d.guest('document.readyState')).toBe('complete')
    expect(await site.showing()).toBe(false)
    expect(site.count).toMatchObject({ refused: 2, answered: 0 })
  } finally {
    await site.close()
  }
})

test('a replaced Digest navigation dismisses the secure sheet without sending the draft', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const site = await challenge(d)
  try {
    await d.guest('location.assign(' + JSON.stringify(site.origin + '/private-digest') + ')')
    await site.expectDialog()
    await site.fill()
    await d.app.evaluate(({ webContents }, url) => {
      const guest = webContents.getAllWebContents().find((w) => w.getURL() === url)!
      void guest.loadURL(url + 'next')
    }, d.url)
    await expect.poll(site.showing).toBe(false)
    await d.ready('Italian Gardens')
    expect(site.count).toEqual({ refused: 1, answered: 0, accepted: 0 })
  } finally {
    await site.close()
  }
})

test('clearing Profile site data also signs out of an HTTP authentication session', async ({
  desktop: d,
}) => {
  await d.skip()
  const site = await challenge(d)
  try {
    await d.open(site.origin + '/private')
    await site.expectDialog()
    await site.fill()
    await site.press('Enter')
    await d.ready('Reading Room')
    await d.guest('location.assign("/private?second")')
    await expect.poll(() => site.count.accepted).toBe(2)
    await d.ready('Reading Room')
    const profileId = (await d.snapshot()).profiles[0].id
    await d.page.evaluate(
      (profileId) => window.arc.request('clear', { profileId, kinds: ['cookies'] }),
      profileId,
    )
    await d.guest('location.assign("/private?third")')
    await site.expectDialog()
    await site.press('Escape')
    await d.ready('No entry')
    expect(site.count).toEqual({ accepted: 2, refused: 2, answered: 2 })
  } finally {
    await site.close()
  }
})

const phrase = 'A temporary test phrase for the library'
async function importChallengeLogins(d: Desktop, origin: string) {
  const csv = join(d.profile, 'reading-room.csv')
  await writeFile(
    csv,
    [
      'name,url,username,password,note',
      'Demo,' + origin + '/start,reader,Fixture jelly 37,Sample',
      'Wrong port,https://127.0.0.1/,other,Example only,',
      'Other,https://elsewhere.test/,elsewhere,Example only,',
    ].join('\r\n') + '\r\n',
  )
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, csv)
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate(() =>
    window.arc.request('openWindow', { mode: 'settings', section: 'Profiles' }),
  )
  const settings = await opened
  await focusNativeWindow(d, settings)
  await d.waitForWindowFocus(settings)
  const picked = d.app.waitForEvent('window')
  await settings.getByRole('button', { name: 'Passwords', exact: true }).click()
  const manager = await picked
  await d.waitForWindowFocus(manager)
  await manager.getByRole('button', { name: 'Import CSV…' }).click()
  await manager.getByRole('button', { name: 'Choose CSV…' }).click()
  await manager.getByLabel('New passphrase').fill(phrase)
  await manager.getByLabel('Confirm passphrase').fill(phrase)
  await d.waitForWindowFocus(manager)
  await manager.getByRole('button', { name: 'Continue' }).click()
  const review = manager.getByRole('dialog', { name: 'Review passwords' })
  await expect(review).toContainText('3 logins ready to import', { timeout: 15000 })
  await review.getByRole('button', { name: 'Import Passwords' }).click()
  await expect(manager.getByRole('dialog', { name: 'Passwords imported' })).toBeVisible()
  await manager.close()
  await settings.close()
  await focusNativeWindow(d, d.page)
}

test('a saved HTTP login requires an exact HTTPS origin, unlock, account choice and explicit Sign In', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  await d.skip()
  const site = await challenge(d, true)
  try {
    await importChallengeLogins(d, site.origin)
    await d.open(site.origin + '/redirect#hint')
    await site.expectDialog()
    expect(await site.hasSaved()).toBe(true)
    const chooser = await site.saved()
    const confirm = chooser.getByRole('button', { name: 'Sign In', exact: true })
    await expect(chooser.getByText(site.origin, { exact: true })).toBeVisible()
    await expect(chooser.getByText(/HTTP Basic authentication/)).toBeVisible()
    expect(await chooser.evaluate(() => typeof window.arc)).toBe('undefined')
    await chooser.getByLabel('Passphrase for this Profile').fill(phrase)
    await chooser.getByRole('button', { name: 'Unlock', exact: true }).click()
    const options = chooser.getByRole('group', { name: 'Matching entries' })
    await expect(options.getByRole('button')).toHaveCount(1, { timeout: 15000 })
    await expect(confirm).toBeDisabled()
    await options.getByRole('button', { name: /reader/ }).click()
    await expect(confirm).toBeEnabled()
    await expect(chooser.locator('body')).not.toContainText('Fixture jelly 37')
    await chooser.screenshot({ path: info.outputPath('http-choose.png'), animations: 'disabled' })
    expect(site.count).toEqual({ refused: 1, answered: 0, accepted: 0 })
    const closed = chooser.waitForEvent('close')
    await confirm.click().catch((e) => {
      if (!chooser.isClosed()) throw e
    })
    await closed
    await d.ready('Reading Room')
    expect(site.count).toEqual({ refused: 1, answered: 1, accepted: 1 })
    expect(JSON.stringify(await d.snapshot())).not.toContain('Fixture jelly 37')
    expect(await d.guest('typeof window.savedData')).toBe('undefined')
  } finally {
    await site.close()
  }
})

test('replacing a Digest navigation closes its saved account picker without replying', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await d.skip()
  const site = await challenge(d, true)
  try {
    await importChallengeLogins(d, site.origin)
    await d.open()
    await d.ready('Hotel de Russie')
    await d.guest('location.assign(' + JSON.stringify(site.origin + '/private-digest') + ')')
    await site.expectDialog()
    const manager = await site.saved()
    await expect(manager.getByText(/HTTP Digest authentication/)).toBeVisible()
    await manager.getByLabel('Passphrase for this Profile').fill(phrase)
    await manager.getByRole('button', { name: 'Unlock', exact: true }).click()
    await manager.getByRole('button', { name: /reader/ }).click({ timeout: 15000 })
    await expect(manager.getByRole('button', { name: 'Sign In', exact: true })).toBeEnabled()
    const closed = manager.waitForEvent('close')
    await d.app.evaluate(({ webContents }, url) => {
      const guest = webContents.getAllWebContents().find((w) => w.getURL() === url)!
      void guest.loadURL(url + 'next')
    }, d.url)
    await closed
    await d.ready('Italian Gardens')
    expect(site.count).toEqual({ refused: 1, answered: 0, accepted: 0 })
  } finally {
    await site.close()
  }
})

test('HTTP sign-in respects a Profile’s filling preference and never offers saved passwords on cleartext loopback', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await d.skip()
  const site = await challenge(d, true)
  try {
    await importChallengeLogins(d, site.origin)
    // Another window of this Profile already has a manager. The HTTP
    // sheet must stay useful without trying to take over that window.
    const opened = d.app.waitForEvent('window')
    await d.page.evaluate(() =>
      window.arc.request('openWindow', { mode: 'settings', section: 'Profiles' }),
    )
    const settings = await opened
    await d.waitForWindowFocus(settings)
    const picking = d.app.waitForEvent('window')
    await settings.getByRole('button', { name: 'Passwords', exact: true }).click()
    const manager = await picking
    await d.waitForWindowFocus(manager)
    await focusNativeWindow(d, d.page)
    await d.open(site.origin + '/private')
    await site.expectDialog()
    expect(await site.hasSaved()).toBe(false)
    await site.press('Escape')
    await expect.poll(site.showing).toBe(false)
    await d.ready('No entry')
    await manager.close()
    await settings.close()
    await focusNativeWindow(d, d.page)
    const insecure = await challenge(d)
    try {
      await d.open(insecure.origin + '/private')
      await insecure.expectDialog()
      expect(await insecure.hasSaved()).toBe(false)
      await insecure.press('Escape')
      await expect.poll(insecure.showing).toBe(false)
    } finally {
      await insecure.close()
    }
    await d.open('arc://settings/passwords')
    const toggle = d.page.getByRole('switch', { name: 'Offer to fill usernames and passwords' })
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
    await d.open(site.origin + '/private?again')
    await site.expectDialog()
    expect(await site.hasSaved()).toBe(false)
    await site.press('Escape')
    await expect.poll(site.showing).toBe(false)
    expect(site.count).toEqual({ refused: 2, answered: 0, accepted: 0 })
  } finally {
    await site.close()
  }
})

test('Enter Manually returns to the same unanswered challenge with empty fields', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await d.skip()
  const site = await challenge(d, true)
  try {
    await importChallengeLogins(d, 'https://other.example')
    await d.open(site.origin + '/private')
    await site.expectDialog()
    const manager = await site.saved()
    await manager.getByLabel('Passphrase for this Profile').fill(phrase)
    await manager.getByRole('button', { name: 'Unlock', exact: true }).click()
    await expect(manager.getByText('No saved login matches this exact website and port.')).toBeVisible({
      timeout: 15000,
    })
    const manual = manager.getByRole('button', { name: 'Enter Manually' })
    await expect(manual).toBeVisible()
    const closed = manager.waitForEvent('close')
    await manual.click().catch((e) => {
      if (!manager.isClosed()) throw e
    })
    await closed
    await site.expectDialog()
    expect(site.count).toEqual({ refused: 1, answered: 0, accepted: 0 })
    await site.press('Escape')
    await expect.poll(site.showing).toBe(false)
    expect(site.count.answered).toBe(0)
  } finally {
    await site.close()
  }
})

test('a fast HTTP retry waits for the sheet to return focus to its original window', async ({
  desktop: d,
}) => {
  await d.skip()
  const site = await challenge(d)
  const parent = await d.app.browserWindow(d.page)
  try {
    await d.open(site.origin + '/private')
    await site.expectDialog()
    await site.fill(false)
    // Reproduce a delayed focus notification from the window manager.
    // The test can only withhold focus, never grant it to a background app.
    await parent.evaluate((win) => {
      const focused = win.isFocused
      let held = false
      win.isFocused = () => {
        if (!held) {
          held = true
          setTimeout(() => {
            win.isFocused = focused
            if (!win.isDestroyed() && win.isFocused()) win.emit('focus')
          }, 250)
        }
        return false
      }
    })
    await site.press('Enter')
    await site.expectDialog(true)
    await site.press('Escape')
    await d.ready('No entry')
    expect(site.count).toEqual({ refused: 2, answered: 1, accepted: 0 })
  } finally {
    await parent.dispose()
    await site.close()
  }
})
