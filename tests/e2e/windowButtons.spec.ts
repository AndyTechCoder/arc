import { buildFixture } from './macFixture'
import { writeFile } from 'node:fs/promises'
import { release } from 'node:os'
import { join } from 'node:path'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { expect, mod, test, type Desktop } from './browser'
import { captureNative, nativeCaptureAvailable } from './windowCapture'

test.skip(
  process.platform !== 'darwin' || parseInt(release()) < 25 || !nativeCaptureAvailable,
  'Requires a disposable Mac desktop on Tahoe or newer',
)

test('the quiet window buttons lose their colored edges when another window takes focus', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.lastSpaceId = space.id
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.devLocalhost = false
  space.theme = { ...emptyTheme, appearance: 'dark', intensity: 1, colors: ['#454545'] }
  openTab(data, d.url, { spaceId: space.id, zone: 'today' })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const win = await d.app.browserWindow(p)
  await p.mouse.move(260, 360)
  const buttons = async (label: string) => {
    const file = info.outputPath('buttons-' + label + '.png')
    expect(await captureNative(win, file, true)).toBe(true)
    const width = await win.evaluate((w) => w.getContentSize()[0])
    return d.app.evaluate(
      ({ nativeImage }, { file, width }) => {
        const image = nativeImage.createFromPath(file)
        const scale = image.getSize().width / width
        const w = Math.round(80 * scale)
        const h = Math.round(40 * scale)
        const bytes = image.crop({ x: 0, y: 0, width: w, height: h }).toBitmap()
        return [20, 43, 66].map((center, i) => {
          let tint = 0,
            n = 0,
            centerSum = 0,
            count = 0,
            base = 0,
            edgeCount = 0
          for (let y = 0; y < h; ++y) {
            for (let x = 0; x < w; ++x) {
              const r = Math.hypot((x + 0.5) / scale - center, (y + 0.5) / scale - 24)
              if (r > 10) continue
              const off = (y * w + x) * 4
              const [blue, green, red] = bytes.subarray(off, off + 3)
              if (r < 4) {
                centerSum += green
                count++
              } else if (r >= 6 && r < 7) {
                tint += i === 0 ? red - green : i === 1 ? green - blue : green - red
                n++
              } else if (r >= 9) {
                base += green
                edgeCount++
              }
            }
          }
          const bg = base / edgeCount
          return { alpha: (centerSum / count - bg) / (255 - bg), tint: tint / n }
        })
      },
      { file, width },
    )
  }
  async function check(active: boolean, label: string) {
    await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(active)
    await expect(async () => {
      for (const { alpha, tint } of await buttons(label)) {
        expect(alpha).toBeGreaterThan(0.23)
        expect(alpha).toBeLessThan(0.38)
        if (active) expect(tint).toBeGreaterThan(7)
        else expect(Math.abs(tint)).toBeLessThan(6)
      }
    }).toPass({ timeout: 6000 })
  }
  try {
    await check(true, 'on')
    const wait = d.app.waitForEvent('window')
    await p.keyboard.press(mod + '+n')
    const second = await wait
    await expect(second.getByRole('dialog', { name: 'Command Bar' })).toBeVisible()
    await check(false, 'dim')
    await win.evaluate((w) => w.focus())
    await check(true, 'again')
  } finally {
    await win.dispose()
  }
})

async function buttonTargets(
  d: Desktop,
  win: Awaited<ReturnType<Desktop['app']['browserWindow']>>,
  path: string,
) {
  const id = await win.evaluate((w) => Number(w.getMediaSourceId().split(':')[1]))
  const targets = () =>
    d.app.evaluate(
      (_e, { path, id }) => {
        const local = process.getBuiltinModule('node:module')!.createRequire(path)
        const rows = local(path).windowButtonTargets(id)
        return rows
          ? (JSON.parse(rows) as { x: number; y: number; opacity: number; hits: string[] }[])
          : []
      },
      { path, id },
    )
  const expected = [20, 43, 66].map((x) => ({ x, y: 24, hits: Array(5).fill('button') }))
  return { targets, expected }
}

test('all three quiet buttons keep their hit areas while the window fills the desktop', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const path = buildFixture(d)
  const win = await d.app.browserWindow(d.page)
  const { targets, expected } = await buttonTargets(d, win, path)
  try {
    await d.page.mouse.move(260, 360)
    await expect.poll(targets).toMatchObject(expected)
    for (const full of [true, false, true]) {
      await win.evaluate((w, full) => (full ? w.maximize() : w.unmaximize()), full)
      await expect.poll(() => win.evaluate((w) => w.isMaximized())).toBe(full)
      await expect.poll(targets).toMatchObject(expected)
      await d.page.mouse.move(43, 24)
      await expect.poll(targets).toMatchObject(expected)
      await d.page.mouse.move(260, 360)
      await expect.poll(targets).toMatchObject(expected)
    }
  } finally {
    await win.dispose()
  }
})

test('Library window buttons follow the search row and return to the sidebar with and without motion', async ({
  desktop: d,
}) => {
  await d.skip()
  const path = buildFixture(d)
  const p = d.page
  const win = await d.app.browserWindow(p)
  try {
    const { targets, expected } = await buttonTargets(d, win, path)
    const library = [23, 46, 69].map((x) => ({ x, y: 28, hits: Array(5).fill('button') }))
    await expect.poll(targets).toMatchObject(expected)
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await p.emulateMedia({ reducedMotion })
      await p.getByRole('button', { name: 'Library', exact: true }).click()
      await expect(p.locator('.library-tools input')).toBeFocused()
      await expect.poll(targets).toMatchObject(library)
      await p.mouse.move(46, 28)
      await expect.poll(targets).toMatchObject(library)
      await p.keyboard.press('Escape')
      await expect(p.locator('.library')).toHaveCount(0)
      await expect.poll(targets).toMatchObject(expected)
    }
  } finally {
    await win.dispose()
  }
})

test('native close still operates after the sidebar buttons return and the other window stays open', async ({
  desktop: d,
}) => {
  await d.skip()
  const path = buildFixture(d)
  const first = d.page
  for (const layout of ['standard', 'toggle', 'library']) {
    const opening = d.app.waitForEvent('window')
    await first.keyboard.press(mod + '+n')
    const second = await opening
    const handle = await d.app.browserWindow(second)
    try {
      await expect(second.getByRole('dialog', { name: 'Command Bar' })).toBeVisible()
      await second.keyboard.press('Escape')
      await expect(second.getByRole('dialog', { name: 'Command Bar' })).toHaveCount(0)
      await second.mouse.move(260, 360)
      if (layout === 'toggle') {
        await handle.evaluate((win) => win.maximize())
        await expect.poll(() => handle.evaluate((win) => win.isMaximized())).toBe(true)
        const chrome = second.locator('.app')
        await second.keyboard.press(mod + '+s')
        await expect(chrome).toHaveClass(/sidebar-hidden/)
        await expect(chrome).not.toHaveClass(/sidebar-toggling/)
        await second.keyboard.press(mod + '+s')
        await expect(chrome).not.toHaveClass(/sidebar-hidden|sidebar-toggling/)
      }
      if (layout === 'library') {
        await second.getByRole('button', { name: 'Library', exact: true }).click()
        await expect(second.locator('.library-tools input')).toBeFocused()
      }
      const click = () =>
        handle.evaluate(
          (win, { path, library }) => {
            const fixture = process.getBuiltinModule('node:module')!.createRequire(path)(path)
            const id = Number(win.getMediaSourceId().split(':')[1])
            return fixture.clickCloseLight(id, library)
          },
          { path, library: layout === 'library' },
        )
      await expect.poll(click).toBe(true)
      await expect.poll(() => second.isClosed()).toBe(true)
      expect(first.isClosed()).toBe(false)
      const remaining = await d.app.browserWindow(first)
      try {
        await expect.poll(() => remaining.evaluate((win) => win.isFocused())).toBe(true)
      } finally {
        await remaining.dispose()
      }
    } finally {
      await handle.dispose()
    }
  }
})

test('window controls wait for the full-screen sidebar button to move out of their way', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const path = buildFixture(d)
  const handle = await d.app.browserWindow(p)
  try {
    await d.setWindowFullScreen(true)
    const toggle = p.locator('.window-header .sidebar-button')
    await expect(p.locator('.app')).toHaveClass(/fullscreen/)
    await expect.poll(async () => (await toggle.boundingBox())!.x).toBeLessThan(30)
    // Timestamp the native request in the same process as AppKit. A
    // renderer-only DOM check can pass before a frame has been painted.
    const shown = await handle.evaluateHandle((win) => {
      const original = win.setWindowButtonVisibility
      const probe = {
        at: 0,
        reset: () => {
          win.setWindowButtonVisibility = original
        },
      }
      win.setWindowButtonVisibility = function (visible: boolean) {
        if (visible) {
          probe.at = Date.now()
          probe.reset()
        }
        original.call(win, visible)
      }
      return probe
    })
    const frames = await toggle.evaluateHandle((button) => {
      const state = { first: 0, prior: false, stop: false }
      function sample() {
        if (state.stop || !button.isConnected) return
        if (button.getBoundingClientRect().x < 73) state.prior = true
        else if (state.prior) {
          state.first = Date.now()
          return
        }
        requestAnimationFrame(sample)
      }
      sample()
      return state
    })
    try {
      await d.setWindowFullScreen(false)
      await expect.poll(() => shown.evaluate((s) => s.at)).toBeGreaterThan(0)
      const first = await frames.evaluate((s) => s.first)
      expect(first).toBeGreaterThan(0)
      expect(first).toBeLessThanOrEqual(await shown.evaluate((s) => s.at))
      const { targets, expected } = await buttonTargets(d, handle, path)
      await expect.poll(targets).toMatchObject(expected)
    } finally {
      await frames.evaluate((s) => {
        s.stop = true
      })
      await frames.dispose()
      await shown.evaluate((s) => s.reset())
      await shown.dispose()
    }
  } finally {
    await handle.dispose()
  }
})
