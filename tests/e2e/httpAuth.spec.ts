import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'
import { buildFixture } from './macFixture'
import { focusNativeWindow } from './nativeMenu'

// A loopback-only origin with no real accounts. Keep only the response
// counts, never the incoming browser headers, in diagnostics.
async function challenge(d: Desktop) {
  const count = { refused: 0, accepted: 0, answered: 0 }
  const server = createServer((req, res) => {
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
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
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
      if (fixture) await native(key.toLowerCase())
      else {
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
    await site.fill(false)
    await site.press('Enter')
    await expect.poll(() => site.count.refused).toBe(2)
    await site.expectDialog(true)
    await site.fill()
    await site.press('Escape')
    await d.ready('No entry')
    await expect.poll(site.showing).toBe(false)
    expect(site.count).toEqual({ refused: 2, answered: 1, accepted: 0 })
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
