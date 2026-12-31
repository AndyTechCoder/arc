import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { emptyTheme } from '../../src/shared/themes'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect, primary, type Desktop } from './browser'
import { buildFixture } from './macFixture'
import { focusNativeWindow } from './nativeMenu'
import { windowPixel } from './windowCapture'

test.skip(process.env.ARC_NATIVE_PAGES === '0', 'This group exercises native movable pages')

test('the Command Bar gets real keyboard focus above a live webpage and releases the surface on Escape', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const view = p.locator('.page-frame.active webview')
  const id = await view.evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  const focused = () => d.app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.id)
  const win = await d.app.browserWindow(p)
  const shell = await win.evaluate((w) => w.webContents.id)
  const inFront = () =>
    win.evaluate((w) => {
      const layers = w.contentView.children.filter((v: Electron.View) => v.getVisible())
      return (
        layers.length === 2 &&
        (layers.at(-1) as Electron.WebContentsView).webContents?.id === w.webContents.id
      )
    })
  await d.guest('document.body.style.backgroundColor="#2a715e"')
  await d.guestKey('T', [primary])
  await expect(p.locator('.command input')).toBeFocused()
  await expect(view).toHaveAttribute('data-under', '')
  await expect.poll(inFront).toBe(true)
  await expect.poll(focused).toBe(shell)
  await expect(view.locator('video,iframe')).toHaveCount(0)
  const contrast = async () => {
    const [red, green] = await windowPixel(d, 760, 90)
    return red - green
  }
  await expect.poll(contrast).toBeLessThan(-50)
  await d.guest('document.body.style.backgroundColor="#e34a36"')
  await expect.poll(contrast).toBeGreaterThan(110)
  await d.snap(info.outputPath('moving-tab-command.png'))
  await win.evaluate((w) => w.webContents.sendInputEvent({ type: 'char', keyCode: 'Z' }))
  await expect(p.locator('.command input')).toHaveValue('Z')
  await p.keyboard.press('Escape')
  await expect(view).not.toHaveAttribute('data-under', '')
  await expect.poll(inFront).toBe(false)
  await expect.poll(focused).toBe(id)
  await win.dispose()
})

test('a quit delivered inside a native focus transfer waits for the view to return', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const view = d.page.locator('.page-frame.active webview')
  const id = await view.evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  // Keep the website untouched. Otherwise its unload check would
  // independently defer quit and obscure the native focus transition.
  await d.page.locator('.side-row.new-tab').first().click()
  await expect(d.page.locator('.command input')).toBeFocused()
  const file = info.outputPath('focus-order.txt')
  await d.app.evaluate(
    ({ app, webContents }, { id, file }) => {
      const fs = process.getBuiltinModule('node:fs')!
      const page = webContents.fromId(id)!
      const focus = page.focus.bind(page)
      let transferring = false
      // Ask for quit from inside the exact native call made on Escape.
      // A veto here also keeps a regression safe on the test machine.
      app.on('before-quit', (event) => {
        fs.appendFileSync(file, event.defaultPrevented ? 'deferred ' : 'accepted ')
        if (transferring) event.preventDefault()
      })
      page.focus = () => {
        page.focus = focus
        transferring = true
        app.quit()
        focus()
        fs.appendFileSync(file, 'focused ')
        transferring = false
      }
    },
    { id, file },
  )
  const child = d.app.process()
  const closed = d.app.waitForEvent('close')
  await d.page.keyboard.press('Escape').catch((error) => {
    if (!String(error).includes('closed')) throw error
  })
  await closed
  expect(await readFile(file, 'utf8')).toBe('deferred focused accepted ')
  await expect.poll(() => child.exitCode).toBe(0)
  expect(child.signalCode).toBeNull()
})

test('a click through a passive link label reaches precisely one target', async ({ desktop: d }) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const view = p.locator('.page-frame.active webview')
  const id = await view.evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  const link = await d.guest<{ x: number; y: number }>(`(()=>{
    window.hits=0
    const link=document.querySelector("#link")
    link.addEventListener("click",e=>{e.preventDefault();window.hits++})
    const rect=link.getBoundingClientRect()
    return {x:Math.round(rect.left+8),y:Math.round(rect.top+8)}
  })()`)
  await d.app.evaluate(
    ({ webContents }, { link, id }) =>
      webContents.fromId(id)!.sendInputEvent({ type: 'mouseMove', ...link }),
    { link, id },
  )
  await expect(p.locator('.status-pill')).toBeVisible()
  const overlay = p.locator('video.page-layer.painted')
  await expect(overlay).toBeVisible()
  const track = await overlay.evaluateHandle(
    (v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0],
  )
  const box = (await view.boundingBox())!
  await p.mouse.click(box.x + link.x, box.y + link.y)
  await expect.poll(() => d.guest('window.hits')).toBe(1)
  await d.ready('Hotel de Russie')
  await p.mouse.move(box.x + 10, box.y + 12)
  await expect(p.locator('.status-pill')).toHaveCount(0)
  await expect.poll(() => track.evaluate((t) => t.readyState)).toBe('ended')
  await track.dispose()
  await expect(view.locator('iframe,video')).toHaveCount(0)
  expect(await d.guest('window.hits')).toBe(1)
})

test('mouse history buttons over a link preview never press the link and only travel on release', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const view = p.locator('.page-frame.active webview')
  const id = await view.evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  const link = await d.guest<{ x: number; y: number }>(`(()=>{
    history.pushState({}, "", "#first")
    history.pushState({}, "", "#second")
    window.linkEvents=[]
    const link=document.querySelector("#link")
    for (const type of ["click", "mousedown", "mouseup"])
      link.addEventListener(type, e=>{
        if(e.button===0) window.linkEvents.push(type)
        if(type==="click") e.preventDefault()
      })
    const rect=link.getBoundingClientRect()
    return {x:Math.round(rect.left+8),y:Math.round(rect.top+8)}
  })()`)
  const box = (await view.boundingBox())!
  const session = await p.context().newCDPSession(p)
  const hover = async () => {
    // The address change hides the label even if the pointer has
    // remained on the link. Cross its boundary again for Forward.
    const move = (point: { x: number; y: number }) =>
      d.app.evaluate(
        ({ webContents }, { point, id }) =>
          webContents.fromId(id)!.sendInputEvent({ type: 'mouseMove', ...point }),
        { point, id },
      )
    await move({ x: 10, y: 12 })
    await expect.poll(() => d.guest("!!document.querySelector('#link:hover')")).toBe(false)
    await move(link)
    await expect(p.locator('.status-pill')).toBeVisible()
    await expect(view.locator('video.page-layer.painted')).toBeVisible()
  }
  const mouse = (button: 'back' | 'forward', type: 'mousePressed' | 'mouseReleased') =>
    session.send('Input.dispatchMouseEvent', {
      x: box.x + link.x,
      y: box.y + link.y,
      type,
      button,
      buttons: type === 'mouseReleased' ? 0 : button === 'back' ? 8 : 16,
      clickCount: 1,
    })
  const state = () => d.guest('[location.hash, window.linkEvents]')
  try {
    await hover()
    await mouse('back', 'mousePressed')
    expect(await state()).toEqual(['#second', []])
    await mouse('back', 'mouseReleased')
    await expect.poll(state).toEqual(['#first', []])
    await hover()
    await mouse('forward', 'mousePressed')
    expect(await state()).toEqual(['#first', []])
    await mouse('forward', 'mouseReleased')
    await expect.poll(state).toEqual(['#second', []])
  } finally {
    await session.detach()
  }
})

if (process.platform === 'darwin') {
  test('Cocoa history buttons reach the native page over a link without closing its child tab', async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    await d.guestClick('#new')
    await d.ready('Around Rome')
    const path = buildFixture(d)
    await focusNativeWindow(d, d.page)
    const page = (await d.page.locator('.page-frame.active webview').boundingBox())!
    const link = await d.guest<{ x: number; y: number }>(`(()=>{
      window.linkHits = 0
      const link = document.querySelector('#link')
      link.addEventListener('click', e=>{ e.preventDefault(); window.linkHits++ })
      const box = link.getBoundingClientRect()
      history.pushState({}, "", "#second")
      return { x:box.x + 12, y:box.y + box.height/2 }
    })()`)
    // Send only to this fixture's key window. Let AppKit hit-test the
    // real WebContentsView rather than calling the browser's page API.
    const click = async (button: 3 | 4) => {
      expect(
        await d.app.evaluate(
          async (_, { path, x, y, button }) => {
            const fixture = process.getBuiltinModule('node:module')!.createRequire(path)(path)
            await new Promise<void>((done) => setImmediate(done))
            return fixture.editorClick(x, y, button)
          },
          { path, x: Math.round(page.x + link.x), y: Math.round(page.y + link.y), button },
        ),
      ).toBe(true)
    }
    const state = () => d.guest('[location.hash, window.linkHits]')
    await click(3)
    await expect.poll(state).toEqual(['', 0])
    await click(3)
    await click(4)
    await expect.poll(state).toEqual(['#second', 0])
    expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
    expect((await d.snapshot()).archive).toHaveLength(0)
  })
}

async function follow(d: import('./browser').Desktop, name: string) {
  const next = d.app.waitForEvent('window')
  await d.guestKey('N', [primary])
  const p = await next
  const win = await d.app.browserWindow(p)
  await expect(p.locator('.command')).toBeVisible()
  await win.evaluate((w) => {
    w.show()
    w.focus()
  })
  await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
  await win.dispose()
  await p.keyboard.press('Escape')
  await p.locator('.side-row.tab').filter({ hasText: name }).click()
  const view = p.locator('.page-frame.active.visible webview')
  await expect
    .poll(() => view.evaluate((el: Electron.WebviewTag) => el.getTitle()).catch(() => ''))
    .toBe(name)
  await expect(d.page.locator('.elsewhere')).toBeVisible()
  return {
    p,
    read: (script: string) =>
      view.evaluate((el: Electron.WebviewTag, code) => el.executeJavaScript(code), script),
  }
}

test('the previous host drops an unanswered permission and its temporary page surface', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('void Notification.requestPermission().then(answer=>window.answered=answer)')
  const question = d.page.locator('.permission')
  await expect(question).toContainText('send notifications')
  await expect(d.page.locator('webview[data-under]')).toBeVisible()
  const { p, read } = await follow(d, 'Hotel de Russie')
  await expect(question).toHaveCount(0)
  await expect(p.locator('.permission')).toHaveCount(0)
  await expect(d.page.locator('webview[data-under]')).toHaveCount(0)
  await expect(p.locator('webview[data-under]')).toHaveCount(0)
  await expect.poll(() => read('window.answered')).toBe('denied')
  const origin = new URL(d.url).origin
  expect((await d.snapshot()).profiles[0].sites[origin]?.permissions).toBeUndefined()
  await read('void Notification.requestPermission().then(answer=>window.retry=answer)')
  await expect(p.locator('.permission')).toContainText('send notifications')
  await p
    .locator('.permission')
    .getByText('Allow', { exact: true })
    .click({ modifiers: ['Alt'] })
  await expect.poll(() => read('window.retry')).toBe('granted')
})

test('a handoff keeps one live Boost and removes the original stylesheet when disabled', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const first = d.page
  await first.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await first.getByRole('button', { name: 'New Boost' }).click()
  const panel = first.getByRole('dialog', { name: 'Boost Editor' })
  await panel.getByRole('button', { name: 'Code', exact: true }).click()
  await panel.getByLabel('Boost CSS').fill('header {letter-spacing:17px !important}')
  await panel.getByRole('tab', { name: 'JS', exact: true }).click()
  await panel.getByLabel('Boost JavaScript').fill('window.applied=(window.applied||0)+1')
  await panel.getByRole('button', { name: 'Save Script…' }).click()
  await panel.getByRole('button', { name: 'Save and Run' }).click()
  const status = '[window.applied,getComputedStyle(document.querySelector("header")).letterSpacing]'
  await expect.poll(() => d.guest(status)).toEqual([1, '17px'])
  await panel.getByRole('button', { name: 'Back' }).click()
  await panel.getByLabel('Done').click()
  const { p, read } = await follow(d, 'Hotel de Russie')
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('switch', { name: 'My Boost' }).click()
  await expect.poll(() => read(status)).toEqual([1, '3px'])
  await p.getByRole('switch', { name: 'My Boost' }).click()
  await expect.poll(() => read(status)).toEqual([2, '17px'])
})

test('a confirmed screen share keeps one track and follows the calling page’s Stop control', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest(
    'void navigator.mediaDevices.getDisplayMedia({video:true}).then(s=>window.track=s.getVideoTracks()[0])',
  )
  const picker = d.page.getByRole('dialog', { name: 'Choose what to share' })
  await picker.getByRole('button', { name: /Hotel de Russie/ }).click()
  await picker.getByRole('button', { name: 'Share', exact: true }).click()
  await expect.poll(() => d.guest('window.track?.readyState')).toBe('live')
  await expect(d.page.locator('.side-row[data-sharing]')).toContainText('Hotel de Russie')
  const { p, read } = await follow(d, 'Italian Gardens')
  expect(await read('track.readyState')).toBe('live')
  await p.getByRole('button', { name: 'Stop Sharing' }).click()
  await expect.poll(() => read('track.readyState')).toBe('ended')
  await expect(d.page.locator('.side-row[data-sharing]')).toHaveCount(0)
})

test('canceling an address then moving the tab keeps the same ready document and live draft', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.app.evaluate(({ dialog }) => {
    let canceled = false
    dialog.showMessageBoxSync = () => {
      if (canceled) return 1
      canceled = true
      return 0
    }
  })
  await d.guestClick('input')
  await d.guest(`window.canceled=0
 document.querySelector("input").value="Left unsent"
 window.onbeforeunload=()=>{window.canceled++;return "save"}
 true`)
  await d.guestKey('L', [primary])
  const field = d.page.locator('.command').getByRole('combobox', { name: 'Developer URL' })
  await field.fill(d.url + 'next')
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect.poll(() => d.guest('window.canceled')).toBe(1)
  await d.guest('window.onbeforeunload=null')
  const { p, read } = await follow(d, 'Hotel de Russie')
  const view = p.locator('.page-frame.active webview')
  await expect(view).toHaveAttribute('data-guest-id', /^\d+$/)
  await expect(p.locator('.page-frame.active .elsewhere')).toHaveCount(0)
  expect(await read('[location.href,window.canceled,document.querySelector("input").value]')).toEqual([
    d.url,
    1,
    'Left unsent',
  ])
})

test('the scaled page behind Peek stays live, then drops its temporary frames', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const owner = p.locator('.page-frame.visible:not(.peek) webview')
  await d.guest('document.body.style.background="#19b74a"')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const video = owner.locator('video.page-layer.painted')
  await expect(video).toBeVisible()
  const channels = () =>
    video.evaluate((v: HTMLVideoElement) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 2
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(v, 0, 0)
      const [, green, blue] = ctx.getImageData(0, 0, 1, 1).data
      return green - blue
    })
  await expect.poll(channels).toBeGreaterThan(70)
  // Losing the video track must not leave a scaled page frozen for the
  // lifetime of the Peek. Simulate the stream ending at its source.
  await video.evaluate((v: HTMLVideoElement) => {
    const [track] = (v.srcObject as MediaStream).getVideoTracks()
    v.dataset.beforeLoss = 'true'
    track.stop()
    track.dispatchEvent(new Event('ended'))
  })
  await expect(owner.locator('video.page-layer.painted:not([data-before-loss])')).toBeVisible()
  await expect(owner.locator('iframe')).toHaveCount(1)
  await expect(owner.locator('video')).toHaveCount(1)
  await expect.poll(channels).toBeGreaterThan(70)
  await owner.evaluate((v: Electron.WebviewTag) =>
    v.executeJavaScript('document.body.style.background="#3155ff"'),
  )
  await expect.poll(channels).toBeLessThan(-110)
  await expect(owner.locator('img.still')).toHaveCount(0)
  await p.getByLabel('Close Peek').click()
  await expect(p.locator('.page-frame.peek')).toHaveCount(0)
  await leaveOwnerLink(d, await owner.evaluate((v: Electron.WebviewTag) => v.getWebContentsId()))
  await expect(owner.locator('video,iframe,img.still')).toHaveCount(0)
  expect(await d.guest('document.body.style.backgroundColor')).toBe('rgb(49, 85, 255)')
})

// Chromium can restore hover on the clicked anchor when macOS raises
// the owner again. Its URL label needs a separate live strip until the
// pointer leaves. Move the native pointer off the link before checking
// that the last layer and stream have been retired.
async function leaveOwnerLink(d: Desktop, id: number) {
  await d.app.evaluate(({ webContents }, id) => {
    webContents.fromId(id)!.sendInputEvent({ type: 'mouseMove', x: 12, y: 12 })
  }, id)
  await expect(d.page.locator('.status-pill')).toHaveCount(0)
}

test('a transient compositor loss and an empty frame recover before the live Peek background paints', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const owner = p.locator('.page-frame.visible:not(.peek) webview')
  const id = await owner.evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  await d.guest('document.body.style.background="#19b74a"')
  // Keep the first callback pending. Otherwise a fast video frame can hide
  // an absent or broken transition image before the assertion sees it.
  await p.evaluate(() => {
    const video = HTMLVideoElement.prototype
    const request = video.requestVideoFrameCallback
    // Subscribe immediately and hold the notification. A static page
    // may deliver its only frame before the test releases the gate.
    let resume!: () => void
    const ready = new Promise<void>((done) => (resume = done))
    video.requestVideoFrameCallback = function (callback) {
      if (!this.matches('.page-frame:not(.peek) video.page-layer')) return request.call(this, callback)
      this.dataset.held = 'true'
      this.addEventListener(
        'resume-layer',
        () => {
          video.requestVideoFrameCallback = request
          resume()
        },
        { once: true },
      )
      return request.call(this, (time, metadata) => {
        void ready.then(() => callback(time, metadata))
      })
    }
  })
  const attempts = await d.app.evaluateHandle(({ webContents, nativeImage }, id) => {
    const guest = webContents.fromId(id)!
    const capture = guest.capturePage.bind(guest)
    const progress = { count: 0 }
    guest.capturePage = async (rect, options) => {
      if (!options?.stayAwake || !options.stayHidden) return capture(rect, options)
      progress.count++
      if (progress.count === 1) throw Error('UnknownVizError')
      if (progress.count === 2) return nativeImage.createEmpty()
      // Hold the real frame past the mandatory fallback. The delayed
      // request should share the in-flight capture, not start a fourth.
      if (progress.count === 3) await new Promise((resolve) => setTimeout(resolve, 340))
      return capture(rect, options)
    }
    return progress
  }, id)
  try {
    await d.guestClick('#link', ['shift'])
    await d.ready('Italian Gardens')
    const still = owner.locator('img.still')
    await expect(still).toBeVisible()
    expect(await attempts.evaluate((v) => v.count)).toBe(3)
    const diff = () =>
      still.evaluate((img: HTMLImageElement) => {
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.drawImage(img, 0, 0)
        const [, g, b] = ctx.getImageData(0, 0, 1, 1).data
        return g - b
      })
    expect(await diff()).toBeGreaterThan(70)
    // The stream ends without painting a single frame. A reconnect
    // should refresh the background even while its own video is held.
    await owner.evaluate((v: Electron.WebviewTag) =>
      v.executeJavaScript('document.body.style.background="#3155ff"'),
    )
    const held = owner.locator('video[data-held]')
    await held.dispatchEvent('error')
    await expect.poll(diff).toBeLessThan(-110)
    await expect(still).toHaveCount(1)
    await held.dispatchEvent('resume-layer')
    await expect(owner.locator('video.page-layer.painted')).toBeVisible()
    await expect(still).toHaveCount(0)
    await p.getByLabel('Close Peek').click()
    await d.ready('Hotel de Russie')
    await expect(p.locator('.page-frame.peek')).toHaveCount(0)
    await leaveOwnerLink(d, id)
    await expect(owner.locator('img.still,iframe,video')).toHaveCount(0)
  } finally {
    await attempts.dispose()
  }
})

async function delayFirstFrame(d: Desktop, id: number) {
  // Hold both providers. This isolates the first layout without relying
  // on how quickly the host can capture a page or decode a video frame.
  await d.page.evaluate(() => {
    const video = HTMLVideoElement.prototype
    const request = video.requestVideoFrameCallback
    video.requestVideoFrameCallback = function (callback) {
      return this.classList.contains('page-layer') ? 0 : request.call(this, callback)
    }
  })
  return d.app.evaluateHandle(({ webContents }, id) => {
    const page = webContents.fromId(id)!
    const capture = page.capturePage.bind(page)
    let resume!: () => void
    const ready = new Promise<void>((done) => (resume = done))
    page.capturePage = async (rect, options) => {
      if (options?.stayAwake && options.stayHidden) await ready
      return capture(rect, options)
    }
    return () => {
      page.capturePage = capture
      resume()
    }
  }, id)
}

test('Find takes input over a live document before the first overlay frame arrives', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const view = d.page.locator('.page-frame.active webview')
  const id = await view.evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  await d.guest('document.body.style.background="#19b74a"')
  const gate = await delayFirstFrame(d, id)
  const bar = d.page.getByRole('search', { name: 'Find in page' })
  const field = bar.getByRole('textbox')
  try {
    await d.guestKey('F', [primary])
    await expect(field).toBeFocused()
    const shade = async () => {
      const area = (await bar.boundingBox())!
      const [r, g, b] = await windowPixel(d, Math.round(area.x + 201), Math.round(area.y + 16))
      return r < 66 && b > g + 10
    }
    await expect.poll(shade).toBe(true)
    await expect(view.locator('.page-layer.painted')).toHaveCount(0)
    const page = (await view.boundingBox())!
    const sample = async () => {
      const [r, g] = await windowPixel(d, Math.round(page.x + 74), Math.round(page.y + 16))
      return g - r
    }
    await expect.poll(sample).toBeGreaterThan(100)
    await d.guest('document.body.style.background="#e34a36"')
    await expect.poll(sample).toBeLessThan(-110)
    await d.page.keyboard.type('Rome')
    await expect(field).toHaveValue('Rome')
    await expect(bar.getByRole('status')).toHaveText('1/1')
    await d.snap(info.outputPath('find-before-frame.png'))
  } finally {
    await gate.evaluate((release) => release())
    await gate.dispose()
  }
  await expect(view.locator('img.still')).toBeVisible()
  await expect(field).toBeFocused()
  await field.press('Escape')
  await expect(view.locator('img.still,iframe,video')).toHaveCount(0)
  await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
})

test('Find stays above the document when a delayed page frame is replaced during resize', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const view = p.locator('.page-frame.active webview')
  const id = await view.evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  const win = await d.app.browserWindow(p)
  const clip = () =>
    win.evaluate(
      (w, id) =>
        w.contentView.children
          .find(
            (v: Electron.View) =>
              v.getVisible() &&
              v.children.some(
                (c: Electron.View) => (c as Electron.WebContentsView).webContents?.id === id,
              ),
          )
          ?.getBounds(),
      id,
    )
  try {
    await p.evaluate(() => {
      const video = HTMLVideoElement.prototype
      const request = video.requestVideoFrameCallback
      video.requestVideoFrameCallback = function (callback) {
        if (!this.classList.contains('page-layer')) return request.call(this, callback)
        this.dataset.delayed = 'true'
        video.requestVideoFrameCallback = request
        return 0
      }
    })
    await d.guestKey('F', [primary])
    const field = p.getByRole('textbox', { name: 'Find in page' })
    await expect(field).toBeFocused()
    const first = view.locator('video[data-delayed]')
    await expect(first).toHaveCount(1)
    await expect(view.locator('img.still')).toBeVisible()
    const line = async () => Math.round((await view.boundingBox())!.y) + 67
    await expect.poll(async () => (await clip())?.y).toBe(await line())
    await first.dispatchEvent('error')
    await expect(view.locator('video.page-layer.painted')).toBeVisible()
    await expect(view.locator('img.still')).toHaveCount(0)
    const previous = (await clip())!
    await win.evaluate((w) => {
      const [width, height] = w.getContentSize()
      w.setContentSize(width - 40, height)
    })
    await expect.poll(async () => (await clip())?.width).toBe(previous.width - 40)
    await expect.poll(async () => (await clip())?.y).toBe(await line())
    await expect(field).toBeFocused()
    await field.press('Escape')
    await expect(view.locator('img.still,iframe,video')).toHaveCount(0)
    await expect.poll(async () => (await clip())?.y).toBeLessThan(previous.y)
  } finally {
    await win.dispose()
  }
})

test('a late final frame reaches the scaled page even if its presentation callback is missed', async ({
  desktop: d,
}) => {
  await d.skip()
  const software = await d.app.evaluate(({ app }) =>
    app.getGPUFeatureStatus().gpu_compositing?.endsWith('_software'),
  )
  test.skip(!software, 'Only the software path overlays a color-corrected canvas.')
  await d.open()
  await d.ready('Hotel de Russie')
  const owner = d.page.locator('.page-frame.visible:not(.peek) webview')
  await d.guest('document.body.style.background="#19b74a"')
  await d.page.evaluate(() => {
    const request = HTMLVideoElement.prototype.requestVideoFrameCallback
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
      if (!this.classList.contains('page-layer')) return request.call(this, callback)
      return request.call(this, (time, meta) => {
        if (this.dataset.hold) {
          this.dataset.dropped = 'true'
          return
        }
        callback(time, meta)
      })
    }
  })
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const video = owner.locator('video.page-layer.painted')
  const canvas = owner.locator('canvas.page-layer.painted')
  await expect(video).toBeVisible()
  const color = () =>
    canvas.evaluate((el: HTMLCanvasElement) => {
      const [, g, b] = el.getContext('2d')!.getImageData(20, 70, 1, 1).data
      return g - b
    })
  await expect.poll(color).toBeGreaterThan(70)
  // The capture stream remains active. With no more changes to the site,
  // there might never be another requestVideoFrameCallback notification.
  await video.evaluate((v) => v.setAttribute('data-hold', 'true'))
  await owner.evaluate((v: Electron.WebviewTag) =>
    v.executeJavaScript('document.body.style.background="#3155ff"'),
  )
  await expect.poll(color).toBeLessThan(-110)
  await expect(video).toHaveAttribute('data-dropped', 'true')
  await video.evaluate((v) => v.removeAttribute('data-hold'))
  await owner.evaluate((v: Electron.WebviewTag) =>
    v.executeJavaScript('document.body.style.background="#19b74a"'),
  )
  await expect.poll(color).toBeGreaterThan(70)
  await d.page.getByLabel('Close Peek').click()
  await expect(owner.locator('video,canvas.page-layer')).toHaveCount(0)
})

test('the background tab notice uses the active Space over the page', async ({ desktop: d }, info) => {
  await d.shutdown()
  const data = createWorkspace()
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.spaces[0].theme = { ...emptyTheme, colors: ['#1a1a1a'] }
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.evaluate(() => window.arc.request('command', { id: 'devMode' }))
  await expect(p.locator('.dev-toolbar')).toHaveCount(0)
  await d.guest(
    "document.body.style.backgroundColor=document.documentElement.style.backgroundColor='#222'",
  )
  const view = p.locator('.page-frame.active webview')
  await d.guestKey('S', [primary])
  await expect.poll(() => view.evaluate((el) => el.clientWidth)).toBeGreaterThan(950)
  await expect(view.locator('.page-layer')).toHaveCount(0)
  const id = await view.evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  const gate = await delayFirstFrame(d, id)
  const note = p.locator('.toast')
  const button = note.getByRole('button', { name: 'New Tab Created' })
  try {
    await d.guestClick('#link', [primary])
    await expect(button).toBeVisible()
    const file = info.outputPath('space-notice.png')
    await d.snap(file)
    const rect = (await note.boundingBox())!
    const width = await p.evaluate(() => innerWidth)
    expect(rect.y).toBe(18)
    expect(rect.height).toBe(42)
    expect(rect.x + rect.width).toBe(width - 19)
    // The top strip is still the actual site. Sample the gradient on
    // both sides of the white lettering while the first frame is held.
    const [top, bottom] = await d.app.evaluate(
      ({ nativeImage }, { file, rect, width }) => {
        const image = nativeImage.createFromPath(file)
        const w = image.getSize().width
        const scale = w / width
        const rgba = image.toBitmap()
        const x = Math.floor((rect.x + rect.width / 2) * scale)
        return [5, rect.height - 5].map((y) => rgba[4 * (Math.floor((rect.y + y) * scale) * w + x) + 1])
      },
      { file, rect, width },
    )
    expect(top).toBeLessThan(30)
    expect(top).toBeGreaterThan(18)
    expect(bottom).toBeLessThan(top)
    expect(bottom).toBeGreaterThan(13)
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(button).toHaveCSS('box-shadow', 'none')
    await expect(view.locator('.page-layer.painted')).toHaveCount(0)
    await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
  } finally {
    await gate.evaluate((release) => release())
    await gate.dispose()
  }
  await expect(view.locator('img.still')).toBeVisible()
  await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
  await button.click()
  await d.ready('Italian Gardens')
})

test('a corner notice leaves native input and frames in the other split pane alone', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const command = (id: string) => p.evaluate((id) => window.arc.request('command', { id }), id)
  await command('devMode')
  await command('splitRight')
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const panes = p.locator('.page-frame.visible.split')
  await expect(panes).toHaveCount(2)
  await expect(panes.locator('.page-layer')).toHaveCount(0)
  await d.guestKey('C', [primary, 'shift'])
  await expect(p.locator('.toast')).toHaveText('Copied Current URL')
  await expect(panes.last().locator('.page-layer.painted').first()).toBeVisible()
  await expect(panes.first().locator('.page-layer')).toHaveCount(0)
  const left = '.page-frame.split:not(.active) webview'
  const box = (await p.locator(left).boundingBox())!
  const input = await d.guest<{ x: number; y: number }>(
    'document.querySelector("input").getBoundingClientRect().toJSON()',
    left,
  )
  await p.mouse.click(box.x + input.x + 12, box.y + input.y + 10)
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.activeElement?.name')).toBe('notes')
})

test('Find keeps the tab at display density when its pane shrinks and grows again', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const view = p.locator('.page-frame.active webview')
  const density = await p.evaluate(() => devicePixelRatio)
  const win = await d.app.browserWindow(p)
  try {
    await d.guestKey('F', [primary])
    const field = p.getByRole('textbox', { name: 'Find in page' })
    const video = view.locator('video.page-layer.painted')
    await expect(video).toBeVisible()
    const sample = () =>
      video.evaluate((v: HTMLVideoElement) => {
        const [track] = (v.srcObject as MediaStream).getVideoTracks()
        const constraints = track.getConstraints()
        const host = v.closest('webview')!
        const pixels = (v: number) => Math.ceil((v * devicePixelRatio) / 2) * 2
        const w = pixels(host.clientWidth),
          h = pixels(host.clientHeight)
        return [
          (constraints.width as ConstrainULongRange)?.max === w,
          (constraints.height as ConstrainULongRange)?.max === h,
          Math.abs(v.videoWidth - w) <= 2,
          Math.abs(v.videoHeight - h) <= 2,
        ]
      })
    for (const [width, height] of [
      [1024, 640],
      [920, 570],
      [1024, 640],
    ]) {
      await win.evaluate((w, [x, y]) => w.setContentSize(x, y), [width, height])
      await expect.poll(() => p.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
      await expect.poll(sample).toEqual([true, true, true, true])
      await expect.poll(() => d.guest('devicePixelRatio')).toBe(density)
      await expect(field).toBeFocused()
    }
    await field.press('Escape')
    await expect(video).toHaveCount(0)
  } finally {
    await win.dispose()
  }
})
