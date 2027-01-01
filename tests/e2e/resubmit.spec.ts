import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, primary } from './browser'

async function counter(redirect = false) {
  let posts = 0,
    arrivals = 0
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html')
    response.setHeader('cache-control', 'no-store')
    if (request.method === 'POST') {
      request.resume()
      posts++
      if (redirect) {
        response.writeHead(303, { Location: '/after' })
        response.end()
        return
      }
      response.end('<title>Confirmed ' + posts + '</title><a href="/after">Next</a>')
    } else if (request.url === '/after') {
      arrivals++
      response.end('<title>Next</title>')
    } else if (request.url === '/ticket') response.end('<title>Not submitted</title>')
    else
      response.end(
        '<title>Ticket</title><form method="post" action="/ticket"><input name="line" value="Z"><button>Confirm</button></form>',
      )
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  return {
    url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/',
    count: () => posts,
    arrivals: () => arrivals,
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}

test('reloading a submitted form waits for confirmation', async ({ desktop: d }, info) => {
  const site = await counter()
  try {
    await d.skip()
    await d.open(site.url)
    await d.ready('Ticket')
    await d.guestClick('button')
    await d.ready('Confirmed 1')
    expect(site.count()).toBe(1)

    const p = d.page
    const guest = () =>
      p.locator('.page-frame.active webview').evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
    const id = await guest()
    const sheet = p.getByRole('dialog', { name: 'Confirm Form Resubmission' })
    const proceed = sheet.getByRole('button', { name: 'Continue' })
    await d.guestKey('R', [primary])
    await expect(sheet).toBeVisible()
    await expect(sheet).toContainText(new URL(site.url).origin)
    await expect(proceed).toBeEnabled()
    await d.snap(info.outputPath('resubmit-sheet.png'))
    await p.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await d.ready('Confirmed 1')
    expect(site.count()).toBe(1)
    await p.getByRole('button', { name: 'Reload', exact: true }).first().click()
    await expect(sheet).toBeVisible()
    await proceed.click()
    await d.ready('Confirmed 2')
    expect(site.count()).toBe(2)
    await d.guestClick('a')
    await d.ready('Next')
    // The error surface may arrive before the guest's did-stop-loading.
    // Press Reload on its very first render, without waiting for a frame.
    await p.evaluate(() => {
      const first = new MutationObserver(() => {
        const button = document.querySelector<HTMLButtonElement>(
          '.page-frame.visible .network-error button',
        )
        if (button?.textContent !== 'Reload') return
        first.disconnect()
        button.click()
      })
      first.observe(document.body, { childList: true, subtree: true })
    })
    await p.getByRole('button', { name: 'Back', exact: true }).first().click()
    const failed = p.locator('.page-frame.visible .load-failed')
    await expect(failed).toContainText('ERR_CACHE_MISS')
    await expect(sheet).toBeVisible()
    expect(site.count()).toBe(2)
    await proceed.click()
    await d.ready('Confirmed 3')
    await expect(failed).toHaveCount(0)
    expect(site.count()).toBe(3)
    expect(await guest()).toBe(id)
  } finally {
    site.close()
  }
})

test('a redirect after POST clears the resubmission flag for the final GET', async ({ desktop: d }) => {
  const site = await counter(true)
  try {
    await d.skip()
    await d.open(site.url)
    await d.ready('Ticket')
    await d.guestClick('button')
    await d.ready('Next')
    expect(site.arrivals()).toBe(1)
    await d.guestKey('R', [primary])
    await expect.poll(site.arrivals).toBe(2)
    await expect(d.page.locator('dialog.resubmit')).toHaveCount(0)
    expect(site.count()).toBe(1)
  } finally {
    site.close()
  }
})

test('Return cancels a hard reload and navigation invalidates a visible Continue', async ({
  desktop: d,
}) => {
  const site = await counter()
  try {
    await d.skip()
    await d.open(site.url)
    await d.ready('Ticket')
    await d.guestClick('button')
    await d.ready('Confirmed 1')
    const p = d.page
    const sheet = p.getByRole('dialog', { name: 'Confirm Form Resubmission' })
    const button = p.getByRole('button', { name: 'Reload', exact: true }).first()
    await button.click({ modifiers: ['Shift'] })
    await expect(sheet.getByRole('button', { name: 'Continue' })).toBeEnabled()
    await p.keyboard.press('Enter')
    await expect(sheet).toHaveCount(0)
    await d.ready('Confirmed 1')
    await button.click()
    await expect(sheet).toBeVisible()
    await d.guest("location.assign('/after')")
    await expect(sheet).toHaveCount(0)
    await d.ready('Next')
    expect(site.count()).toBe(1)
  } finally {
    site.close()
  }
})

test('Return in the current address of a form response requests a fresh page without resubmitting', async ({
  desktop: d,
}) => {
  const site = await counter()
  try {
    await d.skip()
    await d.open(site.url)
    await d.ready('Ticket')
    await d.guestClick('button')
    await d.ready('Confirmed 1')
    expect(site.count()).toBe(1)
    await d.guestKey('L', [primary])
    const address = d.page.locator('.command [role="combobox"]')
    await expect(address).toHaveValue(site.url + 'ticket')
    await address.press('Enter')
    await d.ready('Not submitted')
    await expect(d.page.locator('dialog.resubmit')).toHaveCount(0)
    expect(await d.guest('location.href')).toBe(site.url + 'ticket')
    expect(site.count()).toBe(1)
  } finally {
    site.close()
  }
})
