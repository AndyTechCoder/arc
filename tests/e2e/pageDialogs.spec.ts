import { dismissTestPrompt, pageQuestion } from './pageQuestion'
import { buildFixture } from './macFixture'
import { applicationAction, focusNativeWindow } from './nativeMenu'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'

// A failed assertion must not leave the synthetic prompt holding a
// renderer in a synchronous call while the test application quits.
test.afterEach(async ({ desktop: d }, info) => {
  if (info.status !== info.expectedStatus && d.running) await dismissTestPrompt(d).catch(() => {})
})

async function ask(d: Desktop, message = 'Where to next?', initial = 'Roma') {
  await d.guest(`window.answer = false; setTimeout(() => {
    try { window.answer = window.prompt(${JSON.stringify(message)}, ${JSON.stringify(initial)}) }
    catch (e) { document.title = e.message }
  }, 50); void 0`)
}
test('a site prompt shows the actual origin, selects the default and returns only the approved text', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = await pageQuestion(d)
  await ask(d)
  await dialog.check('Where to next?', 'Roma')
  await dialog.snapshot(info.outputPath('site-prompt.png'))
  await dialog.type('Via del Corso')
  await dialog.act('enter')
  await dialog.hidden()
  expect(await d.guest('window.answer')).toBe('Via del Corso')
  await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
})

test('prompt cancellations, empty answers and the repeat control stay distinct across navigation', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = await pageQuestion(d)
  await ask(d, '<img alt="never rendered">', '')
  await dialog.check('<img alt="never rendered">', '')
  await dialog.act('accept')
  expect(await d.guest('window.answer')).toBe('')
  await ask(d)
  await dialog.check('Where to next?', 'Roma', true)
  await dialog.suppress()
  await dialog.snapshot(info.outputPath('site-prompt-repeat.png'))
  await dialog.act('escape')
  await dialog.hidden()
  expect(await d.guest('window.answer')).toBe(null)
  expect(await d.guest("prompt('again')")).toBe(null)
  await d.guest('location.assign("/next"); void 0')
  await d.ready('Italian Gardens')
  // Only a foreground page may show a question. Check that the sheet
  // gave focus back before exercising the next document's prompt policy.
  await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
  await ask(d)
  await dialog.check('Where to next?', 'Roma')
  await dialog.act('cancel')
  expect(await d.guest('window.answer')).toBe(null)
})

test('a top-level navigation cancels a prompt before committing the next document', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = await pageQuestion(d)
  await ask(d)
  await dialog.check('Where to next?', 'Roma')
  await dialog.type('pending answer')
  await d.app.evaluate(({ webContents }, url) => {
    const guest = webContents.getAllWebContents().find((w) => w.getURL() === url)!
    void guest.loadURL(url + 'next')
  }, d.url)
  await dialog.hidden()
  await d.ready('Italian Gardens')
  expect(await d.guest('typeof window.answer')).toBe('undefined')
})

test('CSP sandbox and inactive tabs cannot put a prompt over another site', async ({ desktop: d }) => {
  const server = createServer((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/html',
      'Content-Security-Policy': 'sandbox allow-scripts allow-same-origin',
    })
    res.end('<!doctype html><title>A sandboxed page</title><body>Sandbox</body>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const guest = await d.app.evaluateHandle(
      ({ webContents }, url) => webContents.getAllWebContents().find((w) => w.getURL() === url)!,
      d.url,
    )
    await d.open('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/')
    await d.ready('A sandboxed page')
    const dialog = await pageQuestion(d)
    expect(await d.guest('prompt("sandboxed")')).toBe(null)
    expect(await d.guest('confirm("sandboxed")')).toBe(false)
    expect(await guest.evaluate((w) => w.executeJavaScript('confirm("background")'))).toBe(false)
    await dialog.hidden()
    expect(await guest.evaluate((w) => w.executeJavaScript('prompt("background")'))).toBe(null)
    await expect(d.page.locator('dialog.prompt')).toHaveCount(0)
    await guest.dispose()
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('two synchronous questions in one page task cannot reuse a response', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = await pageQuestion(d)
  await d.guest(`setTimeout(() => {
    const first = prompt('First question')
    const second = prompt('Second question')
    window.responseList = [first, second]
  }, 50); void 0`)
  await dialog.check('First question', '')
  await dialog.type('One')
  await dialog.act('enter')
  await dialog.check('Second question', '', true)
  await dialog.act('escape')
  expect(await d.guest('window.responseList')).toEqual(['One', null])
})

test('an early inline question in an active document can complete before first paint', async ({
  desktop: d,
}) => {
  const server = createServer((_req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/html',
      'Content-Security-Policy': 'sandbox allow-scripts allow-same-origin allow-modals',
    })
    res.end(
      '<!doctype html><title>Arriving</title><script>document.title=prompt("Which city?", "Madrid") || "No answer"</script><body>Sandbox</body>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.skip()
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/'
    const dialog = await pageQuestion(d)
    await d.open(url)
    await dialog.check('Which city?', 'Madrid', false, url)
    await dialog.act('accept')
    await d.ready('Madrid')
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('long website questions keep an editable single line and return the selected replacement in Unicode', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = await pageQuestion(d)
  const message = 'Which city?\n'.repeat(46) + '旅の目的地'
  await ask(d, message, 'Rom\ra\n🌿')
  await dialog.check(message, 'Roma🌿')
  await dialog.snapshot(info.outputPath('site-prompt-long.png'))
  await dialog.type('日本・東京 🌏')
  await dialog.act('accept')
  await dialog.hidden()
  expect(await d.guest('window.answer')).toBe('日本・東京 🌏')
})

test('native website alerts and confirmations share the displayed origin and repeat choice with prompts', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = await pageQuestion(d)
  expect(await d.guest("[alert, confirm].every(f => f.toString().includes('[native code]'))")).toBe(true)
  await d.guest(`setTimeout(() => {
    const seen = alert('A postcard from Rome')
    const first = confirm('Send the postcard?')
    const second = confirm('Send <another> postcard?')
    const third = prompt('Where to next?')
    const fourth = confirm('Another confirmation')
    window.answers = [typeof seen, first, second, third, fourth]
  }, 50); void 0`)
  await dialog.notice('A postcard from Rome', 'alert')
  await dialog.snapshot(info.outputPath('site-alert.png'))
  await dialog.act('enter')
  await dialog.notice('Send the postcard?', 'confirm', true)
  await dialog.snapshot(info.outputPath('site-confirm.png'))
  await dialog.act('accept')
  await dialog.notice('Send <another> postcard?', 'confirm', true)
  await dialog.suppress()
  await dialog.act('escape')
  await dialog.hidden()
  await expect.poll(() => d.guest('window.answers')).toEqual(['undefined', true, false, null, false])
  await d.guest('location.assign("/next"); void 0')
  await d.ready('Italian Gardens')
  await d.guest("setTimeout(() => window.answer = confirm('Keep browsing?'), 50); void 0")
  await dialog.notice('Keep browsing?', 'confirm')
  await dialog.act('cancel')
  await dialog.hidden()
  expect(await d.guest('window.answer')).toBe(false)
})

test('a same-origin frame can confirm and navigating away closes a waiting confirmation', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = await pageQuestion(d)
  await d.guest(`const inner = document.createElement('iframe')
    document.body.append(inner)
    setTimeout(() => window.answer = inner.contentWindow.confirm('Keep the frame?'), 50); void 0`)
  await dialog.notice('Keep the frame?', 'confirm')
  await dialog.act('enter')
  await dialog.hidden()
  expect(await d.guest('window.answer')).toBe(true)
  await d.guest("setTimeout(() => confirm('Leave the gardens?'), 50); void 0")
  await dialog.notice('Leave the gardens?', 'confirm', true)
  await d.app.evaluate(({ webContents }, url) => {
    const guest = webContents.getAllWebContents().find((w) => w.getURL() === url)!
    void guest.loadURL(url + 'next')
  }, d.url)
  await dialog.hidden()
  await d.ready('Italian Gardens')
})

// Use the dedicated Mac desktop. A first-use system notification can
// take focus from Print on the hosted macOS 26 image.
if (process.platform === 'darwin' && process.env.ARC_TEST_PRINT_DIALOG === '1') {
  test('the page and File menu print only the focused pane with a full system panel', async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const events = `window.printEvents = []
      window.onbeforeprint = () => printEvents.push('before')
      window.onafterprint = () => printEvents.push('after')
      void 0`
    await d.guest(events)
    await d.page.evaluate(() => window.arc.request('command', { id: 'splitRight' }))
    await d.enter(d.url + 'next')
    await d.ready('Italian Gardens')
    const left = '.page-frame.split.visible:not(.active) webview'
    expect(await d.guest('document.title', left)).toBe('Hotel de Russie')
    const owner = await d.app.browserWindow(d.page)
    const driver = buildFixture(d)
    try {
      for (const trigger of ['page', 'menu']) {
        await focusNativeWindow(d, d.page)
        await d.guest(events)
        const armed = await owner.evaluate((win, path) => {
          const local = process.getBuiltinModule('node:module')!.createRequire(path)
          return local(path).printDialog(Number(win.getMediaSourceId().split(':')[1]))
        }, driver)
        expect(armed).toBe(true)
        if (trigger === 'page') {
          await d.guest(`const control = document.createElement('button')
            control.textContent = 'Print'
            control.onclick = () => window.print()
            document.body.prepend(control)
            setTimeout(() => control.click(), 50)
            void 0`)
        } else await applicationAction(d, 'print')
        const sample = () =>
          d.app.evaluate((_e, path) => {
            const local = process.getBuiltinModule('node:module')!.createRequire(path)
            const report = local(path).printDialog()
            return report ? JSON.parse(report) : undefined
          }, driver)
        await expect.poll(sample, { timeout: 16000, message: trigger + ' print dialog' }).toBeTruthy()
        const panel = await sample()
        expect(panel, trigger + ' ' + JSON.stringify(panel)).toMatchObject({
          key: true,
          onscreen: true,
          width: expect.any(Number),
          height: expect.any(Number),
        })
        // The system can size its own dialog independently of a narrow pane.
        expect(panel.width).toBeGreaterThan(300)
        expect(panel.height).toBeGreaterThan(300)
        await expect.poll(() => owner.evaluate((w) => w.isFocused())).toBe(true)
        await expect.poll(() => d.guest('window.printEvents')).toEqual(['before', 'after'])
        expect(await d.guest('window.printEvents', left)).toEqual([])
      }
    } finally {
      await owner.dispose()
    }
  })
}

if (process.platform === 'darwin') {
  test('the page and File menu print only the focused pane with a full system panel', async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const events = `window.printEvents = []
      window.onbeforeprint = () => printEvents.push('before')
      window.onafterprint = () => printEvents.push('after')
      void 0`
    await d.guest(events)
    await d.page.evaluate(() => window.arc.request('command', { id: 'splitRight' }))
    await d.enter(d.url + 'next')
    await d.ready('Italian Gardens')
    const left = '.page-frame.split.visible:not(.active) webview'
    expect(await d.guest('document.title', left)).toBe('Hotel de Russie')
    const owner = await d.app.browserWindow(d.page)
    const driver = buildFixture(d)
    try {
      for (const trigger of ['page', 'menu']) {
        await focusNativeWindow(d, d.page)
        await d.guest(events)
        const armed = await owner.evaluate((win, path) => {
          const local = process.getBuiltinModule('node:module')!.createRequire(path)
          return local(path).printDialog(Number(win.getMediaSourceId().split(':')[1]))
        }, driver)
        expect(armed).toBe(true)
        if (trigger === 'page') {
          await d.guest(`const control = document.createElement('button')
            control.textContent = 'Print'
            control.onclick = () => window.print()
            document.body.prepend(control)
            setTimeout(() => control.click(), 50)
            void 0`)
        } else await applicationAction(d, 'print')
        const sample = () =>
          d.app.evaluate((_e, path) => {
            const local = process.getBuiltinModule('node:module')!.createRequire(path)
            const report = local(path).printDialog()
            return report ? JSON.parse(report) : undefined
          }, driver)
        await expect.poll(sample, { timeout: 16000, message: trigger + ' print dialog' }).toBeTruthy()
        const panel = await sample()
        expect(panel, trigger + ' ' + JSON.stringify(panel)).toMatchObject({
          key: true,
          onscreen: true,
          width: expect.any(Number),
          height: expect.any(Number),
        })
        // The system can size its own dialog independently of a narrow pane.
        expect(panel.width).toBeGreaterThan(300)
        expect(panel.height).toBeGreaterThan(300)
        await expect.poll(() => owner.evaluate((w) => w.isFocused())).toBe(true)
        await expect.poll(() => d.guest('window.printEvents')).toEqual(['before', 'after'])
        expect(await d.guest('window.printEvents', left)).toEqual([])
      }
    } finally {
      await owner.dispose()
    }
  })

  test('the application panel honors Cancel defaults, Escape, scrolling, checkbox and app-modal Quit', async ({
    desktop: d,
  }) => {
    await d.skip()
    await focusNativeWindow(d, d.page)
    const driver = buildFixture(d)
    const owner = await d.app.browserWindow(d.page)
    try {
      const shown = await owner.evaluate(async (win, driver) => {
        const local = process.getBuiltinModule('node:module')!.createRequire(driver)
        const { browserQuestion } = local(driver)
        const binding = Object.values(local.cache).find((m) =>
          m?.filename?.endsWith('/window.node'),
        )?.exports
        if (!binding?.browserMessage) throw Error('Mac application questions are unavailable')
        async function run(
          action: string,
          options: Electron.MessageBoxOptions,
          sync = false,
          alone = false,
        ) {
          browserQuestion(action)
          const response = await binding.browserMessage(
            alone ? undefined : win.getNativeWindowHandle(),
            JSON.stringify(options),
            sync,
          )
          return { ...JSON.parse(browserQuestion()), response }
        }
        const warning = {
          type: 'warning' as const,
          message: 'Load this extension?',
          detail: 'These permissions apply to one Profile.\n'.repeat(48),
          buttons: ['Cancel', 'Load Extension'],
          defaultId: 0,
          cancelId: 0,
        }
        const leave = {
          message: 'Leave site?',
          buttons: ['Cancel', 'OK'],
          defaultId: 1,
          cancelId: 0,
        }
        return [
          await run('Return', warning),
          await run('Load Extension', warning),
          await run('Change Profile', {
            message: 'Change Profile to “Studio”?',
            checkboxLabel: 'Don’t ask again',
            buttons: ['Change Profile', 'Cancel'],
            defaultId: 0,
            cancelId: 1,
          }),
          await run('Escape', leave, true),
          await run('Return', leave, true),
          await run(
            'Return',
            { ...leave, message: 'Quit Arc?', buttons: ['Cancel', 'Quit'] },
            true,
            true,
          ),
        ]
      }, driver)
      expect(shown).toHaveLength(6)
      const [cancel, allow, remember, escape, leave, quit] = shown
      expect(shown.every((s) => s.fits)).toBe(true)
      expect(cancel).toMatchObject({
        title: 'Load this extension?',
        attached: true,
        scroll: true,
        primary: 'Cancel',
        response: { response: 0, checkboxChecked: false },
      })
      expect(allow.response).toEqual({ response: 1, checkboxChecked: false })
      expect(remember).toMatchObject({
        attached: true,
        scroll: false,
        primary: 'Change Profile',
        response: { response: 0, checkboxChecked: true },
      })
      expect(escape).toMatchObject({ title: 'Leave site?', attached: true, primary: 'OK', response: 0 })
      expect(leave).toMatchObject({ attached: true, response: 1 })
      expect(quit).toMatchObject({ title: 'Quit Arc?', attached: false, primary: 'Quit', response: 1 })
    } finally {
      await owner.dispose()
    }
  })
}

test('Mac website questions use the system alert until the file icon provider stalls', async ({
  desktop: d,
}, info) => {
  test.skip(process.platform !== 'darwin', 'Requires native AppKit questions.')
  await d.skip()
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
  const dialog = await pageQuestion(d)
  await ask(d)
  await dialog.check('Where to next?', 'Roma')
  expect(await dialog.usesPanel()).toBe(false)
  await dialog.act('enter')
  await dialog.hidden()
  expect(await d.guest('window.answer')).toBe('Roma')
  await d.app.evaluate(({ app, nativeImage }) => {
    nativeImage.createThumbnailFromPath = async () => nativeImage.createEmpty()
    app.getFileIcon = () => new Promise<Electron.NativeImage>(() => {})
  })
  await d.guest('document.querySelector("#file").click()')
  // Only after the timeout will a fallback icon be decoded.
  await expect(d.page.locator('.download-bin img')).toBeVisible()
  await ask(d, 'And then?', 'Lucca')
  await dialog.check('And then?', 'Lucca', true)
  expect(await dialog.usesPanel()).toBe(true)
  await dialog.snapshot(info.outputPath('site-prompt-icon-timeout.png'))
  await dialog.act('escape')
  await dialog.hidden()
  expect(await d.guest('window.answer')).toBe(null)
})

import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { createRequire } from 'node:module'

for(const [selector,setup] of [
    ['h1', 'document.getSelection().selectAllChildren(document.querySelector("h1"))'],
    [
      'input',
      'const field=document.querySelector("input");field.focus();field.value="An unimportant message";field.select()',
    ],
    ['#link', 'document.activeElement.blur();document.getSelection().removeAllRanges()'],
  ]) test('inspect tracked Chromium page menus for native AppKit additions '+selector, async ({ desktop: d }) => {
  test.setTimeout(46000)
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await focusNativeWindow(d, d.page)
  const fixture = join(d.profile, 'menu_probe.node')
  execFileSync('xcrun', [
    'clang',
    '-fobjc-arc',
    '-DNAPI_VERSION=8',
    '-I',
    createRequire(import.meta.url)('node-api-headers').include_dir,
    '-bundle',
    '-undefined',
    'dynamic_lookup',
    '-framework',
    'AppKit',
    'scripts/menu-probe.m',
    '-o',
    fixture,
  ])
  const menu = (on: boolean) =>
    d.app.evaluate(
      (_electron, { fixture, on }) => {
        const req = process.getBuiltinModule('node:module')!.createRequire(fixture)
        return req(fixture).watch(on) as string
      },
      { fixture, on },
    )
  {
    if(selector !== '#link') await d.guestClick(selector)
    await d.guest(setup + ';void 0')
    await d.page.waitForTimeout(300)
    console.log("SELECTION",selector, await d.guest('[document.hasFocus(),String(getSelection()).length]'))
    await menu(true)
    await d.guestClick(selector, [], undefined, 'right')
    await expect.poll(() => menu(false), { timeout: 6500 }).not.toBe('')
    console.log('TRACKED MENU', selector, await menu(false))
    await menu(true)
    const native=await d.app.evaluate((_e, fixture)=>{
      const req=process.getBuiltinModule('node:module')!.createRequire(fixture)
      return req(fixture).popup()
    }, fixture)
    console.log('SYSTEM MENU',selector,native,await menu(false))
  }
})
