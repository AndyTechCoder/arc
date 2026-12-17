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
  await d.app.evaluate(({ webContents }, id) => {
    const guest = webContents.fromId(id)!
    for (const target of [guest, guest.hostWebContents!]) {
      target.on('before-input-event', (_, key) => {
        if (key.type === 'keyDown' && key.code.startsWith('Arrow'))
          console.warn(
            'ArcFixture: ' +
              [target.getType(), key.code, key.meta, key.shift, target.isFocused()].join(' '),
          )
      })
    }
    guest.ipc.on('arc:page-key-result', (_, token, handled) =>
      console.warn('ArcFixture: Guest handled', token, handled),
    )
  }, id)
  d.page.on('console', (e) => {
    if (e.text().startsWith('ArcFixture:')) console.log(e.text())
  })
  await d.page.evaluate(() => {
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.code.startsWith('Arrow'))
          console.log('ArcFixture: Shell received', event.code, document.activeElement?.tagName)
      },
      true,
    )
  })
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
