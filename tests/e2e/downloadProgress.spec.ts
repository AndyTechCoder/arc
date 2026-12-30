import { transfers } from './transfers'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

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
    // Back and Library occupy the same corner. Re-enter the dock after
    // the transition so the hover is a real pointer crossing on AppKit.
    await expect(button).toBeVisible()
    await p.mouse.move(290, 330)
    await button.hover()
    await expect(row.locator('small')).toHaveText('Cancelled · from 127.0.0.1')
    await pick(d, row, ['Hide from Arc'])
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

async function catchFileLaunch(d: Desktop) {
  await d.app.evaluate(({ shell }) => {
    const files: string[] = []
    Reflect.set(globalThis, 'launchedFiles', files)
    shell.openPath = async (path) => {
      files.push(path)
      return ''
    }
  })
}
const openedFiles = (d: Desktop) => d.app.evaluate(() => Reflect.get(globalThis, 'launchedFiles'))

test('Open when done follows the transfer between the tray and Library and fires only on completion', async ({
  desktop: d,
}, info) => {
  await transfers(d, async (finish) => {
    await catchFileLaunch(d)
    const p = d.page
    await d.guestClick('#file')
    await expect(p.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    const library = p.getByRole('button', { name: 'Library', exact: true })
    await library.hover()
    const file = p.locator('.recent-download .file-label')
    await expect(file).toHaveAttribute('aria-pressed', 'false')
    await file.click()
    await expect(file).toHaveAttribute('aria-pressed', 'true')
    await expect(file).toContainText('Open when done')
    await library.click()
    const row = p.locator('.download-row .row-info')
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    await row.click()
    await expect(row).toHaveAttribute('aria-pressed', 'false')
    const more = p.locator('.download-row').getByRole('button', { name: 'More', exact: true })
    await pick(d, more, ['Pause'], false, 'left')
    await expect(row).toContainText('Paused')
    await row.click()
    await expect(row).toHaveAttribute('aria-pressed', 'true')
    await expect(row).toContainText('Paused · Open when done')
    await d.snap(info.outputPath('download-when-done.png'))
    await pick(d, more, ['Resume'], false, 'left')
    await expect(row).not.toContainText('Paused')
    expect(await openedFiles(d)).toEqual([])
    finish()
    const path = join(d.profile, 'Guide.txt')
    await expect.poll(() => openedFiles(d)).toEqual([path])
    expect((await readFile(path)).length).toBe(160000)
    await expect(row).not.toHaveAttribute('aria-pressed')
    expect((await records(d))[0]).not.toHaveProperty('openWhenDone')
    expect(await openedFiles(d)).toEqual([path])
  })
})

test('turning off Open when done before completion keeps the file closed', async ({ desktop: d }) => {
  await transfers(d, async (finish) => {
    await catchFileLaunch(d)
    const p = d.page
    await d.guestClick('#file')
    await expect(p.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    await p.getByRole('button', { name: 'Library', exact: true }).hover()
    const file = p.locator('.recent-download .file-label')
    await file.click()
    await expect(file).toHaveAttribute('aria-pressed', 'true')
    await file.click()
    await expect(file).toHaveAttribute('aria-pressed', 'false')
    finish()
    await expect(file).toHaveAttribute('draggable', 'true')
    await expect.poll(async () => !!(await records(d))[0].fileVersion).toBe(true)
    expect(await openedFiles(d)).toEqual([])
  })
})

test('closing the window that armed Open when done disarms the transfer in its original window', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    await catchFileLaunch(d)
    const main = d.page
    await d.guestClick('#file')
    await expect(main.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    const next = d.app.waitForEvent('window')
    await main.evaluate(() => window.arc.request('openWindow', { mode: 'browser' }))
    const other = await next
    await d.waitForWindowFocus(other)
    await other.keyboard.press('Escape')
    await other.getByRole('button', { name: 'Library', exact: true }).hover()
    const file = other.locator('.recent-download .file-label')
    await file.click()
    await expect(file).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => (await records(d))[0].openWhenDone).toBe(true)
    // Close via the native window. A renderer cannot reliably return
    // an IPC response after its own WebContents has closed on macOS.
    const host = await d.app.browserWindow(other)
    const closed = other.waitForEvent('close')
    try {
      await host.evaluate((win) => win.close())
      await closed
    } finally {
      await host.dispose()
    }
    await expect.poll(async () => (await records(d))[0].openWhenDone).toBeUndefined()
    expect((await records(d))[0].state).toBe('progressing')
    finish()
    await expect.poll(async () => !!(await records(d))[0].fileVersion).toBe(true)
    expect(await openedFiles(d)).toEqual([])
  })
})

for (const trigger of ['Command Bar', 'target=_blank']) {
  test(
    'a ' + trigger + ' download can finish after its temporary page goes away',
    async ({ desktop: d }) => {
      await transfers(d, async (finish) => {
        const first = await d.snapshot()
        const url = await d.guest<string>('document.querySelector("#file").href')
        if (trigger === 'Command Bar') await d.open(url)
        else {
          await d.guest('document.querySelector("#file").target="_blank"')
          await d.guestClick('#file')
        }
        const bin = d.page.locator('.download-bin')
        await expect(bin).toHaveAttribute('data-state', 'progressing')
        await expect
          .poll(async () => (await d.snapshot()).spaces[0].today)
          .toEqual(first.spaces[0].today)
        await d.ready('Hotel de Russie')
        finish()
        await expect
          .poll(
            async () =>
              readFile(join(d.profile, 'Guide.txt'), 'utf8').then(
                (data) => data === 'A'.repeat(64000) + 'B'.repeat(96000),
                () => false,
              ),
            { timeout: 25000 },
          )
          .toBe(true)
        await expect(bin).toHaveAttribute('data-file', 'Guide.txt')
        expect((await d.snapshot()).archive).toEqual(first.archive)
      })
    },
  )
}

test('the first move after Cancel dismisses the tray even when its removed button delivered no mouseout', async ({
  desktop: d,
}) => {
  await transfers(d, async () => {
    const p = d.page
    await d.guest('document.querySelector("#file").click()')
    await expect(p.locator('.download-bin')).toHaveAttribute('data-state', 'progressing')
    await p.getByRole('button', { name: 'Library', exact: true }).hover()
    const row = p.locator('.recent-download')
    await row.getByRole('button', { name: 'Cancel Download' }).click()
    await expect(row.locator('small')).toHaveText('Cancelled · from 127.0.0.1')
    // AppKit can detach the hovered control before its boundary event.
    // Reproduce the event sequence while still moving the actual pointer.
    await p.evaluate(() => {
      window.addEventListener('mouseout', (event) => event.stopImmediatePropagation(), {
        capture: true,
        once: true,
      })
    })
    await p.mouse.move(110, 166)
    await expect(row).toHaveCount(0, { timeout: 2500 })
  })
})

test('a running download in Library shows a live speed tip beside its ring without flicker', async ({
  desktop: d,
}, info) => {
  await transfers(d, async (finish, _requests, writeChunk) => {
    const p = d.page
    await d.guestClick('#file')
    const bin = p.locator('.download-bin')
    await expect(bin).toHaveAttribute('data-state', 'progressing')
    await bin.click()
    const row = p.locator('.download-row')
    await expect(row.locator('.download-ring')).toBeVisible()
    await expect(row.locator('.transfer-fraction')).toHaveAttribute('stroke-dashoffset', '0.6')
    await expect(row.locator('small')).toContainText('64/160 KB')
    await expect(row.locator('small')).not.toContainText('/s')
    const positions = () =>
      row.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const icon = el.querySelector('.archive-image')!.getBoundingClientRect()
        const label = el.querySelector('.row-info > span')!.getBoundingClientRect()
        return [r.width, r.height, icon.left + icon.width / 2 - r.left, label.left - r.left]
      })
    expect(await positions()).toEqual([288, 56, 26, 52])
    await row.locator('.row-info').hover()
    const tip = p.getByRole('tooltip')
    await expect(tip).toHaveText(/^\d+(?:[.,]\d+)? (?:[KM]B|B)\/s$/)
    const anchor = (await row.boundingBox())!
    const box = (await tip.boundingBox())!
    expect(box.x - anchor.x - anchor.width).toBeCloseTo(1.5, 0)
    expect(box.y - anchor.y - anchor.height).toBeCloseTo(-5.5, 0)
    expect(box.height).toBe(28)
    await tip.evaluate((el) => el.setAttribute('data-first', 'visible'))
    const text = await tip.textContent()
    for (let i = 0; i < 6; i++) {
      writeChunk(8000)
      await expect(row.locator('small')).toContainText(72 + 8 * i + '/160 KB')
      await expect(tip).toHaveAttribute('data-first', 'visible')
    }
    await expect(tip).not.toHaveText(text!)
    await d.snap(info.outputPath('download-speed.png'))
    await p.mouse.move(450, 280)
    await expect(tip).toHaveCount(0)
    await row.hover()
    await expect(tip).toHaveText(/\/s$/)
    finish()
    await expect(row.locator('.download-ring')).toHaveCount(0)
    await expect(tip).toHaveCount(0)
    expect(await positions()).toEqual([288, 56, 22, 44])
  })
})

test('a live badge opens Downloads again after a visit to Archived Tabs and More can cancel it', async ({
  desktop: d,
}) => {
  await transfers(d, async (finish) => {
    const p = d.page
    try {
      await d.guestClick('#file')
      const library = p.getByRole('button', { name: 'Library', exact: true })
      const ring = p.locator('.download-bin .download-ring')
      await expect(ring).toBeVisible()
      await library.click()
      const row = p.locator('.download-row')
      await expect(row).toBeVisible()
      await p.getByRole('button', { name: 'Archived Tabs', exact: true }).click()
      await expect(row).toHaveCount(0)
      await p.getByRole('button', { name: 'Back to Sidebar' }).click()
      await p.mouse.move(415, 262)
      await expect(ring).toBeVisible()
      await library.click()
      await expect(row).toBeVisible()
      await row.hover()
      await pick(d, row.getByRole('button', { name: 'More' }), ['Cancel Download'], false, 'left')
      await expect(row).toContainText('Cancelled')
      await expect(row.locator('.download-ring')).toHaveCount(0)
      await expect(p.getByRole('tooltip')).toHaveCount(0)
    } finally {
      finish()
    }
  })
})
