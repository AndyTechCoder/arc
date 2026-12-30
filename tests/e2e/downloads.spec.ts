import { windowPixel } from './windowCapture'
import { pick } from './nativeMenu'
import { readFile, rename, symlink, unlink, writeFile, mkdir, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, primary, type Desktop } from './browser'

async function prepare(d: Desktop) {
  await d.skip()
  await d.app.evaluate(({ app }, profile) => app.setPath('downloads', profile), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
}
const download = (d: Desktop) => d.guest('document.querySelector("#file").click()')

async function pauseFlight(d: Desktop) {
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(() => {
    const observer = new MutationObserver(() => {
      const element = document.querySelector('.download-flight')
      const animation = element?.getAnimations()[0]
      if (!animation) return
      observer.disconnect()
      animation.pause()
      animation.currentTime = Number(animation.effect?.getTiming().duration) / 2
    })
    observer.observe(document.querySelector('.flight-layer')!, { childList: true })
  })
}

test('a tucked sidebar slides the Library under the falling arrow and keeps the full page interactive', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.guestKey('S', [primary])
  await expect(p.locator('.app.sidebar-hidden')).toBeVisible()
  const page = p.locator('.page-frame.visible')
  const box = await page.boundingBox()
  await pauseFlight(d)
  await d.guestClick('#file')
  const flight = p.locator('.download-flight')
  const landing = p.getByRole('button', { name: 'View Downloads' })
  const badge = landing.locator('.download-bin')
  await expect(badge).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
  await expect(badge).toBeHidden()
  const measure = () => landing.boundingBox()
  await expect.poll(measure).toEqual({ x: 30, y: 564, width: 46, height: 46 })
  expect(await page.boundingBox()).toEqual(box)
  const track = await landing.evaluate((el) => {
    const effect = el
      .getAnimations()
      .find((a) => a instanceof CSSAnimation && a.animationName === 'library-arrive')
      ?.effect as KeyframeEffect
    return effect.getKeyframes().map((f) => new DOMMatrix(String(f.transform)).e)
  })
  expect(track[0]).toBe(-76)
  expect(Math.max(...track)).toBe(2)
  await d.snap(info.outputPath('download-hidden-in-flight.png'))
  const end = await flight.evaluate((el) => {
    const a = el.getAnimations()[0]
    const frame = (a.effect as KeyframeEffect).getKeyframes().at(-1)!
    const matrix = new DOMMatrix(String(frame.transform))
    a.finish()
    return [matrix.e, matrix.f]
  })
  await expect(flight).toHaveCount(0)
  await expect(badge).toBeVisible()
  const dot = await landing.locator('.landed-arrow').boundingBox()
  expect(dot).toEqual({ x: end[0] - 10.5, y: end[1] - 10.5, width: 21, height: 21 })
  expect(await page.boundingBox()).toEqual(box)
  await expect.poll(async () => Math.max(...(await windowPixel(d, 40, 602)))).toBeLessThan(100)
  await d.snap(info.outputPath('download-hidden-arrival.png'))
  await d.guestClick('input')
  await expect.poll(() => d.guest('document.activeElement?.tagName')).toBe('INPUT')
  await landing.click()
  await expect(p.locator('.download-row')).toContainText('Rome.txt')
  await expect(landing).toHaveCount(0)
})

test('the completed file travels to the Library and lands under the thumbnail', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await pauseFlight(d)
  await d.guestClick('#file')
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
  const flight = p.locator('.download-flight')
  await expect(flight).toHaveCSS('opacity', '1')
  const frames = await flight.evaluate((el) =>
    (el.getAnimations()[0].effect as KeyframeEffect).getKeyframes().map((f) => {
      const matrix = new DOMMatrix(String(f.transform))
      return { x: matrix.e, y: matrix.f, diameter: Math.hypot(matrix.a, matrix.c) * 48 }
    }),
  )
  expect(frames.length).toBeGreaterThan(40)
  expect(frames[0].diameter).toBeCloseTo(32, 1)
  expect(Math.max(...frames.map((f) => f.diameter))).toBeGreaterThan(47)
  await d.snap(info.outputPath('download-flight.png'))
  const bin = (await p.locator('.download-bin').boundingBox())!
  expect(bin).toMatchObject({ width: 32, height: 32 })
  const last = frames.at(-1)!
  expect(last.y - last.diameter / 2).toBeGreaterThan(await p.evaluate(() => innerHeight))
  const contact = frames.findLastIndex((f) => f.y <= bin.y + 16)
  const a = frames[contact]
  const b = frames[contact + 1]
  const atBin = contact + (bin.y + 16 - a.y) / (b.y - a.y)
  expect(a.x + (b.x - a.x) * (atBin - contact)).toBeCloseTo(bin.x + 16, 1)
  // The actual desktop pointer can be on either side of the button
  // (or off the window). Keep the same horizontal velocity through it.
  const projected = frames[0].x + ((bin.x + 16 - frames[0].x) * (frames.length - 1)) / atBin
  expect(last.x).toBeCloseTo(projected, 1)
  const disk = (await flight.boundingBox())!
  // Sample the navy ring next to the arrow. A native guest can otherwise
  // cut off the part of the animation crossing the document.
  const x = Math.round(disk.x + disk.width * 0.26),
    y = Math.round(disk.y + disk.height * 0.36)
  if (x >= 0 && y >= 0) {
    await expect.poll(async () => Math.max(...(await windowPixel(d, x, y)))).toBeLessThan(80)
  }
  await flight.evaluate((el) => el.getAnimations()[0].finish())
  await expect(flight).toHaveCount(0)
  await expect(p.locator('.download-bin')).toBeVisible()
  await p.getByLabel('Library', { exact: true }).click()
  await expect(p.locator('.library')).toBeVisible()
  await expect(p.getByRole('button', { name: 'Downloads', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(p.locator('.download-row')).toContainText('Rome.txt')
  await expect(p.locator('.download-bin')).toHaveCount(0)
  await p.getByRole('button', { name: 'Media', exact: true }).click()
  await p.getByRole('button', { name: 'Back to Sidebar' }).click()
  await p.getByLabel('Library', { exact: true }).click()
  await expect(p.getByRole('button', { name: 'Media', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('recent Downloads are ordered, draggable and scoped to regular files in the active Profile', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await download(d)
  const bin = p.locator('.download-bin')
  await expect(bin).toHaveAttribute('data-file', 'Rome.txt')
  await expect(p.locator('.download-flight')).toHaveCount(0)
  await d.guestClick('#file')
  await expect(bin).toHaveAttribute('data-file', 'Rome (1).txt')
  const library = p.getByLabel('Library', { exact: true })
  await library.hover()
  const labels = p.locator('.file-label strong')
  await expect(labels).toHaveText(['Rome.txt', 'Rome (1).txt'])
  await d.snap(info.outputPath('dock-files.png'))
  const [a, b] = await p
    .locator('.recent-thumbnail')
    .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().toJSON()))
  expect(a).toMatchObject({ x: 8, width: 40, height: 40 })
  expect(b.y - a.y).toBe(56)
  const expanded = (await bin.boundingBox())!
  expect(expanded.x).toBeCloseTo(b.x)
  expect(expanded.y).toBeCloseTo(b.y)
  expect(expanded.width).toBe(40)
  expect((await labels.first().boundingBox())?.x).toBe(61)
  await expect(p.locator('.file-label').first()).toHaveAttribute('draggable', 'true')
  await p.mouse.move(110, 60)
  await expect(labels).toHaveCount(0)
  await expect(bin).toHaveCount(0)
  const result = await p.evaluate(async () => {
    const { downloads } = await window.arc.request('bootstrap', undefined)
    return window.arc.request('downloadImages', {
      profileId: 'unknown',
      ids: downloads.map((d) => d.id),
    })
  })
  expect(result).toEqual([])
  const first = join(d.profile, 'Rome.txt')
  const second = join(d.profile, 'Rome (1).txt')
  await unlink(first)
  await symlink(second, first)
  await library.hover()
  await expect(labels).toHaveText(['Rome (1).txt'])
  await pick(d, labels.first(), ['Hide from Arc'])
  await expect(labels).toHaveCount(0)
  await expect(bin).toHaveCount(0)
  expect(await readFile(second, 'utf8')).toBe('Travel journal')
})

test('the Library opens before a stalled system thumbnail arrives', async ({ desktop: d }) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.app.evaluate(({ app, nativeImage }) => {
    const hold = () => new Promise<Electron.NativeImage>(() => {})
    if (process.platform === 'darwin') nativeImage.createThumbnailFromPath = hold
    app.getFileIcon = hold
  })
  await download(d)
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt')
  await p.getByLabel('Library', { exact: true }).hover()
  const file = p.locator('.recent-download')
  await expect(file.locator('strong')).toHaveText('Rome.txt', { timeout: 1200 })
  await expect(file.locator('.recent-thumbnail svg')).toBeVisible()
  if (process.platform === 'darwin') {
    // Neither provider can resolve. The installed icon or symbol must still
    // decode to visible pixels and must not keep Electron alive at quit.
    const image = file.locator('.recent-thumbnail img')
    await expect(image).toBeVisible()
    await expect
      .poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0))
      .toBe(true)
  }
  await pick(d, file.locator('.file-label'), ['Hide from Arc'])
  await expect(file).toHaveCount(0)
  expect(await readFile(join(d.profile, 'Rome.txt'), 'utf8')).toBe('Travel journal')
})

test('optional Downloads folder joins the hover list only, tracks changes and forgets access when disabled', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Downloads')
  await mkdir(join(root, 'Tickets'), { recursive: true })
  await writeFile(join(root, 'Tickets', 'Private.pdf'), 'nested')
  await writeFile(join(root, 'Costs.txt'), 'external')
  await writeFile(join(root, '.secret'), 'private')
  await writeFile(join(root, 'active.crdownload'), 'part')
  const stamp = Date.now() / 1000
  await utimes(join(root, 'Tickets'), stamp - 10, stamp - 10)
  await utimes(join(root, 'Costs.txt'), stamp - 80, stamp - 80)
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ app }, root) => app.setPath('downloads', root), root)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await download(d)
  await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt')
  const trigger = p.getByRole('button', { name: 'Library', exact: true })
  const labels = p.locator('.file-label strong')
  const toggle = () => pick(d, trigger, ['Show Recent Items from Downloads on Hover'])
  const list = () =>
    p.evaluate((profileId) => window.arc.request('recentFolder', { op: 'watch', profileId }), profileId)
  expect(await list()).toMatchObject({ enabled: false, files: [] })
  await trigger.hover()
  await expect(labels).toHaveText(['Rome.txt'])
  await toggle()
  await p.mouse.move(350, 160)
  await expect(labels).toHaveCount(0)
  await trigger.hover()
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt'])
  if (process.platform === 'darwin') {
    const icons = p.locator('.recent-thumbnail img')
    await expect(icons).toHaveCount(3)
    await expect
      .poll(() =>
        icons.evaluateAll((images) => images.map((node) => (node as HTMLImageElement).naturalWidth > 0)),
      )
      .toEqual([true, true, true])
    expect(await icons.nth(1).getAttribute('src')).not.toEqual(await icons.first().getAttribute('src'))
  }
  await d.snap(info.outputPath('tray-other-items.png'))
  const state = await list()
  expect(state.files.map((i) => i.name)).toEqual(['Tickets', 'Costs.txt'])
  expect(JSON.stringify(state)).not.toContain(root)
  const first = state.files[1]
  await writeFile(join(root, 'New document.part'), 'new')
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt', 'New document.part'])
  const costs = p.locator('.recent-download').filter({ hasText: 'Costs.txt' })
  await pick(d, costs, ['Remove from List'])
  await expect(labels).toHaveText(['Tickets', 'Rome.txt', 'New document.part'])
  // Removing the top row leaves the pointer stationary over the sidebar.
  // Keep the remaining items live, even as the browser retargets pointerover.
  const tickets = (await list()).files.find((item) => item.name === 'Tickets')
  expect(tickets?.id).toBe(state.files[0].id)
  const tray = p.locator('.recent-files')
  await p.locator('.sidebar').dispatchEvent('pointerover', { pointerType: 'mouse' })
  await p.evaluate(() => new Promise((done) => setTimeout(done, 180)))
  await expect(tray).not.toHaveClass(/closing/)
  await expect(labels).toHaveText(['Tickets', 'Rome.txt', 'New document.part'])
  expect(await readFile(join(root, 'Costs.txt'), 'utf8')).toBe('external')
  await trigger.click()
  await p.locator('.library-button').filter({ hasText: 'Downloads' }).click()
  await expect(p.locator('.download-row')).toHaveCount(1)
  await expect(p.locator('.download-row')).toContainText('Rome.txt')
  await p.keyboard.press('Escape')
  await expect(p.locator('.library')).toHaveCount(0)
  await pick(d, trigger, ['Show Hidden Downloads on Hover'])
  await p.mouse.move(420, 160)
  await trigger.hover()
  await expect(labels).toHaveText(['Costs.txt', 'Tickets', 'Rome.txt', 'New document.part'])
  await toggle()
  await expect.poll(list).toMatchObject({ enabled: false, files: [] })
  expect(
    await p.evaluate(
      ({ id, profileId }) => window.arc.request('recentFolder', { op: 'icon', id, profileId }),
      { id: first.id, profileId },
    ),
  ).not.toHaveProperty('icon')
  await p.mouse.move(350, 165)
  await expect(labels).toHaveCount(0)
  await trigger.hover()
  await expect(labels).toHaveText(['Rome.txt'])
})

test('dragging a recent file carries the complete highlighted row and its continuous corners', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await download(d)
  const bin = p.locator('.download-bin')
  await expect(bin).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
  await p.getByRole('button', { name: 'Library', exact: true }).hover()
  const row = p.locator('.recent-download')
  await row.hover()
  await d.snap(info.outputPath('download-drag-start.png'))
  const win = await d.app.browserWindow(p)
  type Capture = { file?: string; scale: number; pixels: number[]; png: string }
  type Host = Electron.WebContents & { capture?: Capture }
  try {
    await win.evaluate((w) => {
      const source = w.webContents as Host
      source.startDrag = (options) => {
        if (typeof options.icon === 'string') return
        const icon = options.icon,
          scale = icon.getScaleFactors().at(-1) ?? 1
        const bgra = icon.toBitmap({ scaleFactor: scale })
        source.capture = {
          file: options.file,
          scale,
          pixels: [bgra[3], bgra[bgra.length - 1], bgra[Math.floor(bgra.length / 8) * 4 + 3]],
          png: icon.toPNG({ scaleFactor: scale }).toString('base64'),
        }
      }
    })
    await row.locator('button.file-label').dispatchEvent('dragstart')
    const capture = () => win.evaluate((w) => (w.webContents as Host).capture)
    await expect.poll(async () => (await capture())?.file).toEqual(join(d.profile, 'Rome.txt'))
    const preview = (await capture())!
    const png = Buffer.from(preview.png, 'base64')
    await writeFile(info.outputPath('download-drag-image.png'), png)
    const bounds = (await row.boundingBox())!
    expect(png.readUInt32BE(16)).toBeCloseTo(Math.floor(bounds.width - 16) * preview.scale, 0)
    expect(png.readUInt32BE(20)).toBeCloseTo(48 * preview.scale, 0)
    expect(preview.pixels).toEqual([0, 0, 255])
  } finally {
    await win.dispose()
  }
})

test('the four most recent items stay up while crossing the footer and close promptly off the dock', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  for (let i = 0; i < 5; i++) {
    await d.guestClick('#file')
    await expect(p.locator('.download-bin')).toHaveAttribute(
      'data-file',
      i ? 'Rome (' + i + ').txt' : 'Rome.txt',
      { timeout: 25000 },
    )
  }
  const trigger = p.getByRole('button', { name: 'Library', exact: true })
  await trigger.hover()
  const names = p.locator('.recent-download strong')
  await expect(names).toHaveText([1, 2, 3, 4].map((n) => 'Rome (' + n + ').txt'))
  await d.snap(info.outputPath('recent-four.png'))
  const start = new Date()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(new Date(start.getTime() + 2200))
  const target = (await trigger.boundingBox())!
  await p.mouse.move(83, target.y + 18)
  await p.clock.fastForward(400)
  await expect(p.locator('.recent-files:not(.closing)')).toHaveCount(1)
  await names.last().hover()
  await p.clock.fastForward(500)
  await expect(p.locator('.recent-files:not(.closing)')).toHaveCount(1)
  await p.mouse.move(380, 164)
  await p.clock.fastForward(110)
  await expect(p.locator('.recent-files.closing')).toHaveCount(1)
  await p.clock.resume()
  await expect(names).toHaveCount(0)
  await expect(p.locator('.download-bin')).toHaveCount(0)
})

test('an unviewed completed file turns into the glyph after thirty seconds and the button rebounds', async ({
  desktop: d,
}) => {
  await prepare(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const start = new Date()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(new Date(start.getTime() + 2000))
  // Launch a real flight so a delay measured from touchdown instead
  // of the first frame of the badge is observable.
  await pauseFlight(d)
  await d.guestClick('#file')
  await expect(p.locator('.download-flight')).toHaveCount(1)
  const bin = p.locator('.download-bin')
  await expect(bin).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
  await bin.evaluate((el) =>
    el
      .querySelector('.bin-symbol')!
      .getAnimations()
      .forEach((a) => a.finish()),
  )
  await p.clock.fastForward(29999)
  await expect(bin).not.toHaveClass(/fading/)
  await p.clock.fastForward(1)
  await expect(bin).toHaveClass(/fading/)
  const glyph = p.locator('.library-trigger > svg')
  const bounce = await glyph.evaluate((el) => {
    const a = el
      .getAnimations()
      .find((a) => a instanceof CSSAnimation && a.animationName === 'library-receive')
    return a?.effect?.getTiming()
  })
  expect(bounce).toMatchObject({ delay: 150, duration: 250 })
  await p.clock.fastForward(400)
  await expect(bin).toHaveCount(0)
  await p.clock.resume()
})

type FileDecisions = typeof globalThis & {
  trashRequest?: Electron.MessageBoxOptions
  decideTrash?: (value: Electron.MessageBoxReturnValue) => void
  movedFiles: string[]
}

async function catchTrash(d: Desktop) {
  await d.app.evaluate(({ dialog, shell }) => {
    const state = globalThis as FileDecisions
    state.movedFiles = []
    dialog.showMessageBox = (...args: unknown[]) => {
      state.trashRequest = args.at(-1) as Electron.MessageBoxOptions
      return new Promise<Electron.MessageBoxReturnValue>((resolve) => {
        state.decideTrash = resolve
      })
    }
    // Exercise the real popup and the main process checks without
    // putting any test documents in the user's system Trash.
    shell.trashItem = async (path) => {
      state.movedFiles.push(path)
    }
  })
}
async function answerTrash(d: Desktop, response: number) {
  await expect
    .poll(() => d.app.evaluate(() => (globalThis as FileDecisions).trashRequest))
    .toMatchObject({
      message: 'Move “Rome.txt” to the Trash?',
      buttons: ['Cancel', 'Move to Trash'],
      cancelId: 0,
      defaultId: 0,
    })
  await d.app.evaluate((_, response) => {
    const state = globalThis as FileDecisions
    delete state.trashRequest
    state.decideTrash!({ response, checkboxChecked: false })
  }, response)
}

const moved = (d: Desktop) => d.app.evaluate(() => (globalThis as FileDecisions).movedFiles)
async function openDownload(d: Desktop) {
  await prepare(d)
  await catchTrash(d)
  await download(d)
  await expect
    .poll(() =>
      d.page.evaluate(
        async () => (await window.arc.request('bootstrap', undefined)).downloads[0]?.fileVersion,
      ),
    )
    .toMatch(/^\d+:\d+:\d+:\d+:\d+$/)
  const button = d.page.getByRole('button', { name: 'Library', exact: true })
  await button.hover()
  const file = d.page.locator('.recent-download .file-label')
  await expect(file).toContainText('Rome.txt')
  return { button, file }
}

test('Copy File, cancelling Trash and the confirmed Library action refer to the same downloaded file', async ({
  desktop: d,
}) => {
  const { button, file } = await openDownload(d)
  const path = join(d.profile, 'Rome.txt')
  const mac = process.platform === 'darwin'
  await d.app.evaluate(({ clipboard }) => clipboard.writeText('Before copying'))
  await pick(d, file, [mac ? 'Copy txt' : 'Copy File Path'])
  const copy = () => d.app.evaluate(({ clipboard }) => clipboard.readText())
  if (mac) {
    // NSPasteboard writes a real public.file-url object. Plain text would
    // mean our native call failed and used the path fallback instead.
    await expect.poll(copy).not.toBe('Before copying')
    expect(await copy()).not.toBe(path)
  } else await expect.poll(copy).toBe(path)
  await pick(d, file, ['Move to Trash'])
  await answerTrash(d, 0)
  expect(await moved(d)).toEqual([])
  expect(await readFile(path, 'utf8')).toBe('Travel journal')
  await button.click()
  const row = d.page.locator('.download-row')
  await expect(row).toContainText('Rome.txt')
  await pick(d, row, ['Move to Trash'])
  await answerTrash(d, 1)
  await expect(row).toHaveCount(0)
  expect(await moved(d)).toEqual([path])
})

test('the Trash decision rejects a same-name same-size replacement and leaves it out of the trash', async ({
  desktop: d,
}) => {
  const { file } = await openDownload(d)
  const path = join(d.profile, 'Rome.txt')
  await pick(d, file, ['Move to Trash'])
  await expect.poll(() => d.app.evaluate(() => !!(globalThis as FileDecisions).trashRequest)).toBe(true)
  await rename(path, path + '.old')
  await writeFile(path, 'Newer document')
  await answerTrash(d, 1)
  await expect(d.page.getByText('This download changed or moved.', { exact: false })).toBeVisible()
  expect(await moved(d)).toEqual([])
  expect(await readFile(path, 'utf8')).toBe('Newer document')
  expect(await readFile(path + '.old', 'utf8')).toBe('Travel journal')
})

test('the Mac names download kinds through UTType without reading a file', async ({ desktop: d }) => {
  test.skip(process.platform !== 'darwin')
  const kinds = await d.app.evaluate(() => {
    const req = process.getBuiltinModule('node:module')!.createRequire(process.cwd() + '/dist/main.cjs')
    const binding = req('./window.node')
    return ['png', 'dmg', 'pdf', 'mov', 'mp3', 'zip', 'txt'].map((ext) =>
      binding.downloadKind('/Sample.' + ext),
    )
  })
  expect(kinds).toEqual(['Image', 'Disk Image', 'PDF', 'Movie', 'Audio', 'Zip Archive', ''])
})

test('Library recognizes moved, replaced and restored files when returning from Finder', async ({
  desktop: d,
}, info) => {
  const { button } = await openDownload(d)
  const p = d.page
  const path = join(d.profile, 'Rome.txt')
  const former = path + '.old'
  await rename(path, former)
  await button.click()
  const row = p.locator('.download-row .row-info')
  const state = row.locator('small')
  await expect(state).toHaveText('File deleted or moved')
  await expect(row).toHaveAttribute('draggable', 'false')
  await expect(row).toHaveAttribute('aria-haspopup', 'menu')
  await d.snap(info.outputPath('download-moved.png'))
  const refresh = () => p.evaluate(() => window.dispatchEvent(new Event('focus')))
  await writeFile(path, 'Newer document')
  await refresh()
  await expect(state).toHaveText('File changed')
  await expect(row).toHaveAttribute('draggable', 'false')
  await pick(d, row, ['Copy Download Link'])
  await expect
    .poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText()))
    .toBe(d.url + 'download')
  await rename(path, path + '.other')
  await rename(former, path)
  await refresh()
  await expect(row).toHaveAttribute('draggable', 'true')
  await expect(state).toHaveText('Download from ' + new URL(d.url).hostname)
  await expect(row).toHaveAccessibleDescription('14 B')
  await pick(d, row, ['Hide from Arc'])
  await expect(row).toHaveCount(0)
  expect(await moved(d)).toEqual([])
  expect(await readFile(path, 'utf8')).toBe('Travel journal')
})

test('the Downloads tray fans out from the Library on one spring, then drops its rows in order', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Downloads')
  await mkdir(root, { recursive: true })
  const now = Date.now() / 1000
  for (let i = 0; i < 4; i++) {
    const file = join(root, 'Photo ' + i + '.txt')
    await writeFile(file, String(i))
    await utimes(file, now - i, now - i)
  }
  await d.skip()
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), root)
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await pick(d, p.getByRole('button', { name: 'Library', exact: true }), [
    'Show Recent Items from Downloads on Hover',
  ])
  await p.mouse.move(380, 140)
  await p.addStyleTag({ content: '.recent-download {animation-play-state: paused !important}' })
  const start = new Date()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(new Date(start.getTime() + 2000))
  const rows = p.locator('.recent-download')
  const measure = (ms: number) =>
    rows.evaluateAll(
      (items, time) =>
        items.reverse().map((el) => {
          for (const animation of el.getAnimations()) animation.currentTime = time
          const style = getComputedStyle(el)
          return { y: Math.round(new DOMMatrix(style.transform).f), opacity: Number(style.opacity) }
        }),
      ms,
    )
  await p.getByRole('button', { name: 'Library', exact: true }).hover()
  await p.clock.runFor(120)
  await expect(rows).toHaveCount(0)
  await p.clock.runFor(5)
  await expect
    .poll(async () => {
      await p.clock.runFor(1)
      return rows.count()
    })
    .toBe(4)
  expect((await measure(0)).map((r) => r.y)).toEqual([24, 66, 108, 150])
  expect(
    await p.locator('.library-trigger').evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(rect.x + 16, rect.y + 16))
    }),
  ).toBe(true)
  const rise = await measure(60)
  for (const [i, row] of rise.entries()) {
    expect(Math.abs(row.y - [6, 16, 27, 37][i])).toBeLessThanOrEqual(1)
    if (i > 0) expect(row.opacity).toBeLessThan(rise[i - 1].opacity)
  }
  if (process.env.ARC_DETAIL_SAMPLES === '1') await d.snap(info.outputPath('tray-rise-60.png'))
  expect((await measure(220)).map((r) => r.y)).toEqual([0, 0, 0, 0])
  await p.mouse.move(380, 140)
  await p.clock.runFor(75)
  const tray = p.locator('.recent-files.closing')
  await expect(tray).toHaveCount(1)
  const falling = await measure(55)
  expect(falling[0].y).toBe(28)
  expect(falling[3].y).toBeLessThan(3)
  expect(falling[0].opacity).toBeLessThan(falling[3].opacity)
  expect(await measure(160)).toEqual(Array(4).fill({ y: 56, opacity: 0 }))
  await p.clock.runFor(300)
  await expect(rows).toHaveCount(0)
  await p.clock.resume()
})

test('a low download starts tall, reaches full brightness on the way up and turns through vertical', async ({
  desktop: d,
}, info) => {
  await prepare(d)
  const p = d.page
  const win = await d.app.browserWindow(p)
  try {
    await win.evaluate((w) => w.setContentSize(1200, 840))
    await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([1200, 840])
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await d.guestKey('S', [primary])
    await expect(p.locator('.app.sidebar-hidden')).toBeVisible()
    await d.guest("document.body.innerHTML=''; document.body.style.backgroundColor='#eaf0fb'")
    await pauseFlight(d)
    // Keep the launch point reproducible, independently of the real
    // desktop pointer. The adjacent tests use actual download events.
    await win.evaluate(
      (w, profileId) =>
        w.webContents.send('arc:notice:downloadStarted', {
          profileId,
          id: 'low-download',
          point: { x: 983, y: 612 },
        }),
      (await d.snapshot()).profiles[0].id,
    )
    const flight = p.locator('.download-flight')
    const measure = (t: number) =>
      flight.evaluate((el, t) => {
        const animation = el.getAnimations()[0]
        animation.currentTime = t
        const style = getComputedStyle(el)
        const m = new DOMMatrix(style.transform)
        return {
          x: m.e,
          y: m.f,
          width: 48 * Math.hypot(m.a, m.c),
          height: 48 * Math.hypot(m.b, m.d),
          opacity: Number(style.opacity),
          angle: (Math.atan2(-m.c, m.a) * 180) / Math.PI,
        }
      }, t)
    const early = await measure(195)
    expect(early.width).toBeCloseTo(33, 0)
    expect(early.height).toBeCloseTo(40, 0)
    expect(early.angle).toBeCloseTo(-24.6, 0)
    expect(early.opacity).toBeCloseTo(0.93, 1)
    await d.snap(info.outputPath('download-rise.png'))
    const high = await measure(490)
    expect(high.y).toBeCloseTo(300, 0)
    expect(high.width).toBeCloseTo(high.height, 0)
    expect(high.opacity).toBe(1)
    // A clipped layer or a missing arrow would still report the same
    // transform. Sample the rounded white shaft and the dark disc.
    await expect
      .poll(async () => Math.max(...(await windowPixel(d, high.x + 14, high.y))))
      .toBeLessThan(80)
    await expect
      .poll(async () => Math.min(...(await windowPixel(d, high.x, high.y))))
      .toBeGreaterThan(200)
    await d.snap(info.outputPath('download-apex.png'))
    const late = await measure(890)
    expect(late.angle).toBeGreaterThan(2)
    expect(late.angle).toBeLessThan(5)
    expect(late.width).toBeCloseTo(late.height, 1)
    const end = await measure(1500)
    expect(end.x).toBeCloseTo(71, 0)
    expect(end.y).toBeCloseTo(769, 0)
    expect(end.angle).toBeCloseTo(0, 0)
    await flight.evaluate((el) => el.getAnimations()[0].finish())
    await expect(flight).toHaveCount(0)
  } finally {
    await win.dispose()
  }
})
