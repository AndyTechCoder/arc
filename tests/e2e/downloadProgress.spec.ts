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

type Decisions = typeof globalThis & { questions: Electron.MessageBoxSyncOptions[] }
async function decisions(d: Desktop, choices: number[]) {
  await d.app.evaluate(({ dialog }, choices) => {
    const questions = ((globalThis as Decisions).questions = [] as Electron.MessageBoxSyncOptions[])
    dialog.showMessageBoxSync = (...args: unknown[]) => {
      questions.push(args.at(-1) as Electron.MessageBoxSyncOptions)
      return choices.shift() ?? 1
    }
  }, choices)
}
const questions = (d: Desktop) => d.app.evaluate(() => (globalThis as Decisions).questions)
const records = (d: Desktop) =>
  d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads)

test('Quit protects a paused transfer and waits for unsaved pages before cancelling anything', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    await decisions(d, [0, 1, 0])
    expect((await d.snapshot()).settings.warnBeforeQuit).toBe(false)
    await d.guestClick('#file')
    const bin = d.page.locator('.download-bin')
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    const id = (await records(d))[0].id
    await d.page.evaluate((id) => window.arc.request('download', { id, op: 'pause' }), id)
    await expect(bin).toHaveAttribute('data-state', 'paused')
    await d.app.evaluate(({ app }) => app.quit())
    const alerts = await questions(d)
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      type: 'warning',
      message: 'Downloads in progress',
      detail: 'There are downloads in progress. Closing the application will cancel them.',
      buttons: ['Keep browsing', 'Close Arc'],
      defaultId: 0,
      cancelId: 0,
    })
    await expect(bin).toHaveAttribute('data-state', 'paused')
    await d.page.evaluate((id) => window.arc.request('download', { id, op: 'resume' }), id)
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await d.guestClick('input')
    await d.guest("window.onbeforeunload=()=>'Unsaved'; true")
    await d.app.evaluate(({ app }) => app.quit())
    await expect
      .poll(async () => (await questions(d)).map((q) => q.message))
      .toEqual(['Downloads in progress', 'Downloads in progress', 'Leave site?'])
    await d.guest('window.onbeforeunload=null; true')
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    finish()
    await expect.poll(async () => (await records(d))[0].state).toBe('completed')
    expect((await readFile(join(d.profile, 'Guide.txt'))).length).toBe(160000)
  })
})

test('Close Arc replaces the optional quit reminder and restores a cancelled row on launch', async ({
  desktop: d,
}) => {
  await transfers(d, async () => {
    await decisions(d, [0, 0, 1])
    await d.page.evaluate(async () => {
      const { revision } = await window.arc.request('bootstrap', undefined)
      window.arc.commit(revision, [{ op: 'replace', path: ['settings', 'warnBeforeQuit'], value: true }])
    })
    await expect.poll(async () => (await d.snapshot()).settings.warnBeforeQuit).toBe(true)
    // A transfer can start while the initial quit sheet is already up.
    await d.app.evaluate(({ app }) => app.quit())
    const sheet = d.page.getByRole('dialog', { name: 'Quit Arc?' })
    await expect(sheet).toBeVisible()
    await d.guest('document.querySelector("#file").click()')
    await expect(d.page.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    await sheet.getByRole('button', { name: 'Quit', exact: true }).click()
    await expect.poll(async () => (await questions(d)).length).toBe(1)
    await expect(sheet).toHaveCount(0)
    await d.app.evaluate(({ app }) => app.quit())
    expect((await questions(d)).map((q) => q.message)).toEqual([
      'Downloads in progress',
      'Downloads in progress',
    ])
    await expect(sheet).toHaveCount(0)
    await d.restart()
    await d.ready('Hotel de Russie')
    const state = await d.page.evaluate(async () => {
      const { revision, downloads } = await window.arc.request('bootstrap', undefined)
      window.arc.commit(revision, [
        { op: 'replace', path: ['settings', 'warnBeforeQuit'], value: false },
      ])
      return downloads
    })
    expect(state).toMatchObject([{ name: 'Guide.txt', state: 'cancelled' }])
    expect(state[0]).not.toHaveProperty('bytesPerSecond')
    await expect(d.page.locator('.download-bin')).toHaveCount(0)
  })
})

test('closing Incognito protects only the transfers in that private window', async ({ desktop: d }) => {
  await transfers(d, async () => {
    await decisions(d, [0, 1])
    await d.guestClick('#file')
    const main = d.page
    await expect(main.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    const url = await d.guest<string>('document.querySelector("#file").href')
    const next = d.app.waitForEvent('window')
    await main.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
    d.page = await next
    await d.enter(d.url)
    await d.ready('Hotel de Russie')
    expect(await records(d)).toEqual([])
    await d.guest('document.querySelector("#file").href=' + JSON.stringify(url))
    await d.guestClick('#file')
    await expect.poll(async () => (await records(d))[0]?.state).toBe('progressing')
    const win = await d.app.browserWindow(d.page)
    await win.evaluate((w) => w.close())
    expect((await questions(d))[0]).toMatchObject({
      message: 'Downloads in progress',
      buttons: ['Keep browsing', 'Close Window'],
    })
    expect((await records(d))[0].state).toBe('progressing')
    const closed = d.page.waitForEvent('close')
    await win.evaluate((w) => w.close())
    await closed
    await win.dispose()
    d.page = main
    const entries = await records(d)
    expect(entries).toMatchObject([{ name: 'Guide.txt', state: 'progressing' }])
    await d.page.evaluate((id) => window.arc.request('download', { id, op: 'cancel' }), entries[0].id)
    await expect.poll(async () => (await records(d))[0].state).toBe('cancelled')
  })
})
