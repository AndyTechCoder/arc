import { test, expect, type Desktop } from './browser'
import { transfers } from './transfers'
import { windowPixel } from './windowCapture'
import { applicationAction, pick } from './nativeMenu'

async function start(d: Desktop) {
  const url = await d.guest<string>('document.querySelector("#file").href')
  const opened = d.app.waitForEvent('window')
  await d.page.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url)
  const p = (d.page = await opened)
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("#file").href=' + JSON.stringify(url))
  await d.guestClick('#file')
  return p
}

test('Little Arc paints the transfer over the page and makes room for Cancel on hover', async ({
  desktop: d,
}, info) => {
  const name = 'opencode-desktop-darwin-arm64.txt'
  await transfers(
    d,
    async (_, requests) => {
      const main = d.page
      try {
        await applicationAction(d, 'dark')
        const p = await start(d)
        await p.mouse.move(370, 120)
        const card = p.locator('.little-transfer')
        const cancel = card.getByRole('button', { name: 'Cancel Download' })
        const title = card.locator('strong')
        await expect(card).toBeVisible()
        await expect(main.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
        await expect(p.locator('.floating-download')).toHaveCount(0)
        await expect(card.locator('small')).toHaveText(/^64\/160 KB · \d+[hms]/)
        await expect(card.locator('.transfer-fraction')).toHaveAttribute('stroke-dashoffset', '0.6')
        await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
        await expect(card.getByRole('progressbar')).toHaveAccessibleName(name)
        const y = await p.evaluate(() => innerHeight - 80)
        expect(await card.boundingBox()).toEqual({ x: 20, y, width: 240, height: 54 })
        await expect(cancel).toHaveCSS('opacity', '0')
        await expect(title).toHaveText(/^opencode.*….*arm64\.txt$/)
        const idle = (await title.innerText()).length
        // Inspect a real window pixel, including the native page layer.
        await expect.poll(async () => Math.max(...(await windowPixel(d, 25, y + 22)))).toBeLessThan(20)
        await d.snap(info.outputPath('little-transfer.png'))
        await card.hover()
        await expect(cancel).toHaveCSS('opacity', '1')
        await expect(title).toHaveText(/^open.*….*64\.txt$/)
        expect((await title.innerText()).length).toBeLessThan(idle)
        await d.snap(info.outputPath('little-transfer-hover.png'))
        await cancel.click()
        await expect(card).toHaveCount(0)
        await expect(main.locator('.download-bin')).toHaveCount(0)
        await expect
          .poll(() =>
            main.evaluate(
              async () => (await window.arc.request('bootstrap', undefined)).downloads[0]?.state,
            ),
          )
          .toBe('cancelled')
        expect(requests()).toBe(1)
        await d.guestClick('input')
        await expect.poll(() => d.guest('document.activeElement?.tagName')).toBe('INPUT')
      } finally {
        d.page = main
      }
    },
    { name },
  )
})

test('Little Arc shows received bytes without guessing a total and returns to the saved file', async ({
  desktop: d,
}) => {
  await transfers(
    d,
    async (finish) => {
      const main = d.page
      try {
        const p = await start(d)
        const card = p.locator('.little-transfer')
        await expect(card.locator('small')).toHaveText('64 KB')
        await expect(card.locator('strong')).toHaveText('Guide.txt')
        await expect(card.locator('.download-ring.indefinite')).toHaveCount(1)
        await expect(card.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow')
        await p.mouse.move(430, 290)
        await card.getByRole('button', { name: 'View Downloads' }).focus()
        await p.keyboard.press('Tab')
        const cancel = card.getByRole('button', { name: 'Cancel Download' })
        await expect(cancel).toBeFocused()
        await expect(cancel).toHaveCSS('opacity', '1')
        finish()
        await expect(card).toHaveCount(0)
        await expect(p.locator('.floating-download .download-bin')).toHaveAttribute(
          'data-file',
          'Guide.txt',
          { timeout: 25000 },
        )
      } finally {
        d.page = main
      }
    },
    { unknownSize: true },
  )
})

test('finishing a second download in Little Arc uncovers the first without restarting it', async ({
  desktop: d,
}) => {
  await transfers(d, async (_, requests) => {
    const main = d.page
    try {
      const p = await start(d)
      const card = p.locator('.little-transfer')
      await expect(card.locator('strong')).toHaveText('Guide.txt')
      // A separate user gesture starts an ordinary, short transfer. The
      // earlier response stays open until the user actually cancels it.
      await d.guest("document.querySelector('#file').href=" + JSON.stringify(d.url + 'download'))
      await d.guestClick('#file')
      const records = () =>
        main.evaluate(async () =>
          (await window.arc.request('bootstrap', undefined)).downloads.map(({ name, state }) => [
            name,
            state,
          ]),
        )
      await expect.poll(records).toContainEqual(['Rome.txt', 'completed'])
      await expect(card.locator('strong')).toHaveText('Guide.txt')
      await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
      await card.hover()
      await card.getByRole('button', { name: 'Cancel Download' }).click()
      await expect(card).toHaveCount(0)
      await expect.poll(records).toContainEqual(['Guide.txt', 'cancelled'])
      expect(requests()).toBe(1)
    } finally {
      d.page = main
    }
  })
})

test('Little Arc opens the shared Downloads list and follows Pause, Resume and Cancel there', async ({
  desktop: d,
}) => {
  await transfers(d, async (_, requests) => {
    const main = d.page
    try {
      const p = await start(d)
      const card = p.locator('.little-transfer')
      // Chromium can expose the row on receipt of the headers alone.
      // Pause after the first chunk so the expected byte count is stable.
      await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
      await card.getByRole('button', { name: 'View Downloads' }).click()
      await d.waitForWindowFocus(main)
      const row = main.locator('.download-row').filter({ hasText: 'Guide.txt' })
      await row.hover()
      const more = row.getByRole('button', { name: 'More' })
      await pick(d, more, ['Pause'], false, 'left')
      await expect(card).toHaveAttribute('data-state', 'paused')
      await expect(card.locator('small')).toHaveText('64/160 KB · Paused')
      await pick(d, more, ['Resume'], false, 'left')
      await expect(card).toHaveAttribute('data-state', 'progressing')
      await pick(d, more, ['Cancel Download'], false, 'left')
      await expect(card).toHaveCount(0)
      await expect(row).toContainText('Cancelled')
      expect(requests()).toBe(1)
    } finally {
      d.page = main
    }
  })
})
