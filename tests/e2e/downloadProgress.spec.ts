import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

async function transfers(d: Desktop, work: (finish: () => void) => Promise<void>) {
  let pipe: ServerResponse | undefined
  const server = createServer((_, res) => {
    pipe = res
    res.writeHead(200, {
      'Content-Type': 'text/plain',
      'Content-Length': 160000,
      'Content-Disposition': 'attachment; filename=Guide.txt',
    })
    res.write('A'.repeat(64000))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  try {
    await d.skip()
    await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
    await d.open()
    await d.ready('Hotel de Russie')
    await d.guest(
      'document.querySelector("#file").href="http://127.0.0.1:' +
        (server.address() as AddressInfo).port +
        '/files"',
    )
    await work(() => pipe!.end('B'.repeat(96000)))
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

test('a live ring moves into the tray, back to the dock and straight to the completed file', async ({
  desktop: d,
}, info) => {
  await transfers(d, async (finish) => {
    const p = d.page
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    const launchCount = () =>
      p.evaluate(() => document.querySelector('.flight-layer')?.getAttribute('data-count'))
    await p.evaluate(() => {
      const layer = document.querySelector('.flight-layer')!
      layer.setAttribute('data-count', '0')
      new MutationObserver((records) => {
        for (const change of records)
          for (const node of change.addedNodes)
            if (node instanceof HTMLElement && node.matches('.download-flight'))
              layer.setAttribute('data-count', String(Number(layer.getAttribute('data-count')) + 1))
      }).observe(layer, { childList: true })
    })
    const bin = p.locator('.download-bin')
    const button = p.getByRole('button', { name: 'Library', exact: true })
    const row = p.locator('.recent-download')
    const ring = bin.locator('.download-ring')
    await d.guestClick('#file')
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await expect(ring).toBeVisible()
    await expect(ring.locator('.transfer-fraction')).toHaveAttribute('stroke-dashoffset', '0.6')
    await expect(p.locator('.shelf-download')).toHaveCount(0)
    await expect(bin).toHaveAttribute('draggable', 'false')
    await expect.poll(launchCount).toBe('1')
    await d.snap(info.outputPath('download-progress.png'))
    expect((await ring.boundingBox())?.width).toBe(20)
    await button.hover()
    await expect(row.locator('strong')).toHaveText('Guide.txt')
    await expect(row.locator('small')).toContainText('64/160 KB')
    await expect(row.locator('.file-label')).toHaveAttribute('draggable', 'false')
    await expect(row.getByRole('button', { name: 'Cancel Download' })).toBeVisible()
    await d.snap(info.outputPath('download-tray-live.png'))
    const carried = (await ring.boundingBox())!
    const expanded = (await row.locator('.download-ring').boundingBox())!
    expect(expanded.width).toBe(24)
    expect(carried.x + carried.width / 2).toBeCloseTo(expanded.x + expanded.width / 2)
    expect(carried.y + carried.height / 2).toBeCloseTo(expanded.y + expanded.height / 2)
    await pick(d, row, ['Pause'])
    await expect(bin).toHaveAttribute('data-state', 'paused')
    await expect(row.locator('small')).toHaveText('64/160 KB · Paused')
    await pick(d, row, ['Resume'])
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await p.mouse.move(410, 180)
    await expect(row).toHaveCount(0)
    await expect(bin).toHaveCSS('opacity', '1')
    await expect.poll(async () => Math.round((await ring.boundingBox())?.width ?? 0)).toBe(20)
    finish()
    await expect(bin).toHaveAttribute('data-file', 'Guide.txt', { timeout: 25000 })
    await expect(bin).toHaveAttribute('draggable', 'true')
    await expect(ring).toHaveCount(0)
    expect(await launchCount()).toBe('1')
    expect((await readFile(join(d.profile, 'Guide.txt'))).length).toBe(160000)
    await button.hover()
    await expect(row.locator('.file-label')).toHaveAttribute('draggable', 'true')
    await p.mouse.move(405, 140)
    await expect(bin).toHaveCount(0)
  })
})

test('a direct URL has no pointer flight, and Cancel leaves the site and no file actions', async ({
  desktop: d,
}, info) => {
  await transfers(d, async () => {
    const p = d.page
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.evaluate(() => {
      const layer = document.querySelector('.flight-layer')!
      new MutationObserver(() => layer.setAttribute('data-launched', 'true')).observe(layer, {
        childList: true,
      })
    })
    await d.guest('document.querySelector("#file").click()')
    await expect(p.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    const button = p.getByRole('button', { name: 'Library', exact: true })
    await button.hover()
    const row = p.locator('.recent-download')
    await expect(row.locator('.download-ring')).toBeVisible()
    await row.getByRole('button', { name: 'Cancel Download' }).click()
    await expect(row.locator('small')).toHaveText('Cancelled · from 127.0.0.1')
    await expect(row.locator('.recent-thumbnail > *')).toHaveCount(0)
    await expect(row.locator('.file-label')).toHaveAttribute('aria-disabled', 'true')
    await expect(row.locator('.file-label')).toHaveAttribute('draggable', 'false')
    await expect(row.locator('.recent-actions button')).toHaveCount(0)
    await expect(p.locator('.download-bin')).toHaveCount(0)
    await expect(p.locator('.flight-layer')).not.toHaveAttribute('data-launched', 'true')
    await p.mouse.move(320, 180)
    await expect(row).toHaveCount(0)
    await button.hover()
    await expect(row.locator('small')).toHaveText('Cancelled · from 127.0.0.1')
    await d.snap(info.outputPath('download-cancelled.png'))
    await button.click()
    await expect(p.getByRole('button', { name: 'Archived Tabs', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await p.getByRole('button', { name: 'Back to Sidebar' }).click()
    await button.hover()
    await pick(d, row, ['Remove from List'])
    await expect(row).toHaveCount(0)
  })
})
