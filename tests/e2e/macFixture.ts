import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { Desktop } from './browser'

// Outside app.asar, compiled only for the isolated fixture. The only
// permitted recipients are the fixture's own PID and its own windows.
export function buildFixture(d: Pick<Desktop, 'profile'>) {
  const headers = createRequire(import.meta.url)('node-api-headers').include_dir
  const fixture = join(d.profile, 'event_fixture.node')
  execFileSync('xcrun', [
    'clang',
    '-fobjc-arc',
    '-DNAPI_VERSION=8',
    '-I',
    headers,
    '-bundle',
    '-undefined',
    'dynamic_lookup',
    '-framework',
    'AppKit',
    '-framework',
    'CoreGraphics',
    '-framework',
    'QuartzCore',
    'tests/mac/appleEvents.m',
    '-o',
    fixture,
  ])
  return fixture
}

export async function editorArrows(d: Desktop, position: { x: number; y: number }) {
  const web = d.page.locator('.page-frame.active webview')
  if (process.platform !== 'darwin') {
    await web.click({ position })
    return (forward: boolean) =>
      forward ? d.guestKey('Right', ['control', 'shift']) : d.guestKey('Left', ['control'])
  }
  const path = buildFixture(d)
  const session = await d.page.context().newCDPSession(d.page)
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const rect = await web.boundingBox()
  if (!rect) throw new Error('The page is hidden')
  const sent = await d.app.evaluate(
    (_electron, { path, x, y }) => {
      const req = process.getBuiltinModule('node:module')!.createRequire(path)
      return req(path).editorClick(x, y)
    },
    { path, x: rect.x + position.x, y: rect.y + position.y },
  )
  if (!sent) throw new Error('The fixture has no active native window')
  return async (forward: boolean) => {
    const sent = await d.app.evaluate(
      (_electron, { path, forward }) => {
        const req = process.getBuiltinModule('node:module')!.createRequire(path)
        return req(path).editorArrow(forward)
      },
      { path, forward },
    )
    if (!sent) throw new Error('The fixture has no active native window')
  }
}

// A nil hit in Chromium's content view hands a double-click or drag to
// AppKit. Keep this probe inside the fixture, independent of the user's
// preference for Zoom, Fill, Minimize or no action.
export function titleBarHits(d: Desktop, points: number[][], path = buildFixture(d)) {
  return () =>
    d.app.evaluate(
      (_electron, { path, points }) => {
        const req = process.getBuiltinModule('node:module')!.createRequire(path)
        return points.map(([x, y]) => req(path).titleHit(x, y) as boolean)
      },
      { path, points },
    )
}

export async function launchWithTitleZoom(d: Desktop) {
  if (process.platform !== 'darwin') return
  await d.shutdown()
  await d.launch('.', undefined, { titleZoom: true })
}

// Two full double clicks check the round trip in both a screen-sized
// window and one that starts smaller than its display.
export async function expectTitleZoom(d: Desktop, path: string, x: number, y: number) {
  await d.waitForWindowFocus(d.page)
  const win = await d.app.browserWindow(d.page)
  try {
    const state = () => win.evaluate((w) => ({ zoomed: w.isMaximized(), bounds: w.getBounds() }))
    const original = await state()
    const doubleClick = async () => {
      await expect.poll(titleBarHits(d, [[x, y]], path)).toEqual([true])
      const posted = await d.app.evaluate(
        (_electron, { path, x, y }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(path)
          return req(path).titleDoubleClick(x, y) as boolean
        },
        { path, x, y },
      )
      expect(posted).toBe(true)
    }
    await doubleClick()
    await expect.poll(state).toMatchObject({ zoomed: !original.zoomed })
    expect((await state()).bounds).not.toEqual(original.bounds)
    await doubleClick()
    await expect.poll(state).toEqual(original)
  } finally {
    await win.dispose()
  }
}
