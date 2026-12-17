import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import type { Desktop } from './browser'

// Outside app.asar, compiled only for the isolated fixture. The only
// permitted recipients are the fixture's own PID and current key window.
export function buildFixture(d: Desktop) {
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
    'tests/mac/appleEvents.m',
    '-o',
    fixture,
  ])
  return fixture
}

export async function editorArrows(d: Desktop) {
  if (process.platform !== 'darwin')
    return (forward: boolean) =>
      forward ? d.guestKey('Right', ['control', 'shift']) : d.guestKey('Left', ['control'])
  const path = buildFixture(d)
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  return async (forward: boolean) => {
    const sent = await d.app.evaluate(
      ({ webContents }, { path, forward, id }) => {
        const req = process.getBuiltinModule('node:module')!.createRequire(path)
        const guest = webContents.fromId(id)!
        guest.focus()
        return req(path).editorArrow(forward)
      },
      { path, forward, id },
    )
    if (!sent) throw new Error('The fixture has no active native window')
  }
}
