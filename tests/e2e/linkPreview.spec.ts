import { test, expect, primary, type Desktop } from './browser'
import { buildFixture } from './macFixture'
import { focusNativeWindow } from './nativeMenu'

const selected = '.page-frame.visible.active'
async function pointer(
  d: Desktop,
  selector: string,
  frame = selected,
  modifiers: Electron.MouseInputEvent['modifiers'] = [],
) {
  const where = await d.page
    .locator(frame + ' webview')
    .first()
    .evaluate(async (el, selector) => {
      const view = el as Electron.WebviewTag
      const r = await view.executeJavaScript(
        'document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect().toJSON()',
      )
      return {
        id: view.getWebContentsId(),
        x: Math.round(r.left + 10),
        y: Math.round(r.top + r.height / 2),
      }
    }, selector)
  await d.app.evaluate(
    ({ webContents }, { id, x, y, modifiers }) => {
      const wc = webContents.fromId(id)!
      wc.sendInputEvent({ type: 'mouseMove', x, y, modifiers })
    },
    { ...where, modifiers },
  )
  return where.id
}

async function hold(
  d: Desktop,
  id: number,
  keyCode: string,
  modifiers: Electron.KeyboardInputEvent['modifiers'],
  up = false,
) {
  await d.app.evaluate(
    ({ webContents }, { id, keyCode, modifiers, up }) => {
      webContents.fromId(id)!.sendInputEvent({ type: up ? 'keyUp' : 'keyDown', keyCode, modifiers })
    },
    { id, keyCode, modifiers, up },
  )
}

test('hover shows the compact path, changes the click instructions without moving, and fades away', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const addr = 'https://adblock-tester.com/ad-blockers/'
  await d.guest('document.querySelector("#link").href=' + JSON.stringify(addr))
  const id = await pointer(d, '#link')
  const pill = d.page.locator('.status-pill')
  await expect(pill).toHaveText('adblock-tester.com/ad-blockers')
  const card = await d.page.locator(selected).boundingBox()
  const pos = await pill.boundingBox()
  expect(pos?.height).toBe(24)
  expect(pos!.x - card!.x).toBe(10)
  expect(card!.y + card!.height - pos!.y - pos!.height).toBe(10)
  await d.snap(info.outputPath('link-hover.png'))
  const command = primary === 'control' ? 'Control' : 'Meta'
  await hold(d, id, 'Shift', ['shift'])
  await expect(pill).toHaveText('Open ' + addr + ' in Peek')
  await hold(d, id, command, [primary, 'shift'])
  await expect(pill).toHaveText('Open ' + addr + ' in a new tab and focus it')
  await d.snap(info.outputPath('link-focus.png'))
  await hold(d, id, 'Shift', [primary], true)
  await expect(pill).toHaveText('Open ' + addr + ' in a new tab')
  await hold(d, id, 'Alt', [primary, 'alt'])
  await expect(pill).toHaveText('Open ' + addr + ' in Little Arc')
  await hold(d, id, command, ['alt'], true)
  await expect(pill).toHaveText('Open ' + addr + ' in Split View')
  await hold(d, id, 'Alt', [], true)
  await expect(pill).toHaveText('adblock-tester.com/ad-blockers')
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    const { sampleLinkLabels } = await import('./findLabels')
    await sampleLinkLabels(d.page, info)
  }
  await pointer(d, 'h1')
  await expect(pill).toHaveCount(0)
})

test('a fading link keeps its complete label while a modifier changes', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const address = 'https://example.org/preview/'
  await d.guest('document.querySelector("#link").href=' + JSON.stringify(address))
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 3000)
  const id = await pointer(d, '#link')
  const pill = p.locator('.status-pill')
  await expect(pill).toHaveText('example.org/preview')
  await pointer(d, 'h1')
  await expect(pill).toHaveClass(/leaving/)
  const modifier = await p.evaluateHandle(() => ({
    changed: new Promise<void>((resolve) => {
      const stop = window.arc.on('linkKeys', ({ shift }) => {
        if (shift) {
          stop()
          resolve()
        }
      })
    }),
  }))
  await hold(d, id, 'Shift', ['shift'])
  await modifier.evaluate(({ changed }) => changed)
  await modifier.dispose()
  await p.clock.runFor(64)
  await expect(pill).toHaveText('example.org/preview')
  await pointer(d, '#link', selected, ['shift'])
  await expect(pill).toHaveText('Open ' + address + ' in Peek')
  await pointer(d, 'h1', selected, ['shift'])
  await expect(pill).toHaveClass(/leaving/)
  await hold(d, id, 'Shift', [], true)
  await p.clock.runFor(249)
  await expect(pill).toHaveText('Open ' + address + ' in Peek')
  await p.clock.fastForward(1)
  await expect(pill).toHaveCount(0)
  await p.clock.resume()
})

test('a pointer entering with modifiers updates the hint before any key press in the window', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const url = 'https://example.org/places/'
  await d.guest('document.querySelector("#link").href=' + JSON.stringify(url))
  const pill = d.page.locator('.status-pill')
  await pointer(d, '#link', selected, [primary, 'shift'])
  await expect(pill).toHaveText('Open ' + url + ' in a new tab and focus it')
  await pointer(d, 'h1')
  await pointer(d, '#link', selected, ['alt'])
  await expect(pill).toHaveText('Open ' + url + ' in Split View')
  await d.guest("window.dispatchEvent(new PointerEvent('pointermove',{shiftKey:true}))")
  await d.snap(info.outputPath('link-entry.png'))
  await expect(pill).toHaveText('Open ' + url + ' in Split View')
  await pointer(d, 'h1')
  await pointer(d, '#link')
  await expect(pill).toHaveText('example.org/places')
})

test('the preview stays inside the hovered split or Peek without activating the other pane', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const address = new URL(d.url).host
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  const inactive = '.page-frame.visible.split:not(.active)'
  await pointer(d, '#new', inactive)
  await expect(d.page.locator(inactive + ' .status-pill')).toHaveText(address + '/elsewhere')
  await expect(d.page.locator(selected + ' .status-pill')).toHaveCount(0)
  expect(await d.guest('document.title')).toBe('Italian Gardens')
  await d.snap(info.outputPath('link-split.png'))
  await d.guestClick('#new', ['shift'])
  await d.ready('Around Rome')
  await pointer(d, '#file')
  await expect(d.page.locator('.page-frame.peek .status-pill')).toHaveText(address + '/download')
  await expect(d.page.locator('.status-pill')).toHaveCount(1)
  await d.guestKey('Escape')
  await expect(d.page.locator('.page-frame.peek')).toHaveCount(0)
  await expect(d.page.locator('.status-pill')).toHaveCount(0)
})

async function hoverTopLeft(d: Desktop) {
  // Route input through Chromium's compositor so a cross-process child
  // frame gets its own hit test.
  const box = (await d.page.locator(selected + ' webview').boundingBox())!
  const native = d.page.locator(selected + ' webview[data-native-page]')
  if (await native.count()) {
    const id = await native.evaluate((node: Electron.WebviewTag) => node.getWebContentsId())
    await d.app.evaluate(async ({ webContents }, id) => {
      const guest = webContents.fromId(id)!
      const protocol = guest.debugger
      const attach = !protocol.isAttached()
      if (attach) protocol.attach()
      try {
        for (const [x, y] of [
          [26, 42],
          [28, 35],
          [30, 30],
          [32, 25],
          [34, 19],
          [35, 16],
        ]) {
          await protocol.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
          await new Promise<void>((resolve) => setTimeout(resolve, 16))
        }
      } finally {
        if (attach) protocol.detach()
      }
    }, id)
  } else {
    await d.page.mouse.move(box.x + 26, box.y + 42)
    await d.page.mouse.move(box.x + 35, box.y + 16, { steps: 6 })
  }
}

test('a subframe shows its destination and Little Arc sends a Shift-click to a regular window', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const address = new URL(d.url).host
  // The frame has an opaque origin. Its markup never needs the host's preload bridge.
  await d.guest(`new Promise(done=>{
    const item=document.createElement('iframe')
    item.setAttribute('sandbox','')
    item.srcdoc='<a href="https://fast.com/">Test the connection</a>'
    item.style='position:fixed;left:0;top:0;width:200px;height:80px;border:0'
    item.onload=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))
    document.body.appendChild(item)
  })`)
  await hoverTopLeft(d)
  await expect(d.page.locator('.status-pill')).toHaveText('fast.com')
  await d.snap(info.outputPath('link-frame.png'))
  await d.guest('document.querySelector("iframe").remove();true')
  await expect(d.page.locator('.status-pill')).toHaveCount(0)
  // Electron can expose both the child and its browser shell to Playwright.
  async function clickToWindow(selector: string, modifiers: Electron.MouseInputEvent['modifiers']) {
    const prior = d.app.windows()
    const shellURL = d.page.url()
    const shell = () => d.app.windows().find((w) => !prior.includes(w) && w.url() === shellURL)
    await d.guestClick(selector, modifiers)
    await expect.poll(() => !!shell(), { timeout: 12000 }).toBe(true)
    d.page = shell()!
  }
  await clickToWindow('#link', [primary, 'alt'])
  await d.page.locator('.app').waitFor({ timeout: 20_000 })
  await d.ready('Italian Gardens')
  if (process.env.ARC_NATIVE_PAGES !== '0')
    expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url, true])
  await pointer(d, '#new')
  await expect(d.page.locator('.status-pill')).toHaveText(address + '/elsewhere')
  await d.snap(info.outputPath('link-little.png'))
  const little = d.page
  await clickToWindow('#new', ['shift'])
  // The new regular window has a separate renderer. Start the page
  // navigation check after the browser interface is ready, as at launch.
  await d.page.locator('.app').waitFor({ timeout: 20_000 })
  await d.ready('Around Rome')
  if (process.env.ARC_NATIVE_PAGES !== '0')
    expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url + 'next', true])
  await expect(d.page.locator('.sidebar')).toBeVisible()
  await expect(d.page.locator('.page-frame.peek,.little-toolbar')).toHaveCount(0)
  expect(d.app.windows().filter((w) => w.url().startsWith('file:'))).toHaveLength(3)
  d.page = little
  await d.ready('Italian Gardens')
  await d.guestClick('#new', [primary])
  await d.ready('Around Rome')
  if (process.env.ARC_NATIVE_PAGES !== '0')
    expect(await d.guest('document.referrer')).toBe(d.url + 'next')
  await d.guestClick('#link', [], undefined, 'middle')
  await d.ready('Italian Gardens')
  if (process.env.ARC_NATIVE_PAGES !== '0')
    expect(await d.guest('document.referrer')).toBe(d.url + 'elsewhere')
  await d.guest("document.querySelector('#new').rel='noreferrer'")
  await d.guestClick('#new', ['alt'])
  await d.ready('Around Rome')
  expect(await d.guest('document.referrer')).toBe('')
  await expect(d.page.locator('.little-toolbar')).toBeVisible()
  expect(d.app.windows().filter((w) => w.url().startsWith('file:'))).toHaveLength(3)
})

test('long links keep both ends, expand in one step after a dwell and stay within the page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const address =
    'cdn.example.org/releases/2026/december/universal-browser-setup-for-desktop-2026.12.17.dmg'
  await d.guest(`document.querySelector('#link').href='https://${address}'
    document.querySelector('#new').href='https://docs.example.org/'+'very-long/'.repeat(300)+'final-page.html'
    true`)
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 3000)
  await pointer(d, '#link')
  const pill = p.locator('.status-pill')
  const partial = /^cdn\.example\.org\/.+….+2026\.12\.17\.dmg$/
  await expect(pill).toHaveText(partial)
  const width = async () => (await pill.boundingBox())!.width
  expect(await width()).toBeGreaterThan(384)
  expect(await width()).toBeLessThanOrEqual(400)
  // Flush the native surface placement on the next animation frame
  // before capturing the composed window.
  await p.clock.runFor(64)
  await d.snap(info.outputPath('link-compact.png'))
  await p.clock.fastForward(875)
  await expect(pill).toHaveText(partial)
  await p.clock.fastForward(1)
  await expect(pill).toHaveText(address)
  expect(await width()).toBeGreaterThan(450)
  await d.snap(info.outputPath('link-expanded.png'))
  await pointer(d, '#new')
  await expect(pill).toHaveText(/^docs\.example\.org\/.+….+final-page\.html$/)
  expect(await width()).toBeLessThanOrEqual(400)
  await p.clock.fastForward(940)
  const limit = (await p.locator(selected).boundingBox())!.width - 20
  expect(await width()).toBeGreaterThan(limit - 16)
  expect(await width()).toBeLessThanOrEqual(limit)
  await expect(pill).toHaveText(/^docs\.example\.org\/.+….+final-page\.html$/)
  await d.snap(info.outputPath('link-wide.png'))
  await p.clock.resume()
})

test('the preview avoids the pointer even while moving within one link at the bottom of a page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`const link=document.querySelector('#link')
    link.style='position:fixed;left:8px;right:8px;bottom:8px;height:24px;display:block'
    link.href='https://example.org/arc/'
    link.innerHTML='<span id="end" style="float:right">Same link</span>Start here'
    true`)
  const id = await pointer(d, '#link')
  const pill = d.page.locator('.status-pill')
  const page = (await d.page.locator(selected).boundingBox())!
  await expect(pill).toHaveText('example.org/arc')
  await expect
    .poll(async () => {
      const rect = (await pill.boundingBox())!
      return Math.round(page.x + page.width - rect.x - rect.width)
    })
    .toBe(10)
  await d.snap(info.outputPath('link-avoid.png'))
  await d.guest("history.replaceState({draft:1}, '', location.href);true")
  await pointer(d, '#end')
  await expect.poll(async () => (await pill.boundingBox())!.x).toBe(page.x + 10)
  await pointer(d, '#link')
  await expect(d.page.locator('.status-anchor')).toHaveAttribute('data-side', 'trailing')
  await hold(d, id, 'Shift', ['shift'])
  await expect(pill).toHaveText('Open https://example.org/arc/ in Peek')
  await expect(d.page.locator('.status-anchor')).toHaveAttribute('data-side', 'trailing')
  await d.guest(`document.querySelector('#link').href='https://example.org/'+'even-longer/'.repeat(40)
    true`)
  await pointer(d, 'h1')
  await expect(pill).toHaveCount(0)
  await pointer(d, '#link')
  await expect(d.page.locator('.status-anchor')).toHaveAttribute('data-side', 'above')
  const box = (await pill.boundingBox())!
  expect(page.y + page.height - box.y - box.height).toBe(42)
  await d.snap(info.outputPath('link-raised.png'))
})

test('an Option-click from Peek respects an unsaved draft before opening beside the owner', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('window.marker="owner";true')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const card = d.page.locator('.page-frame.visible.peek')
  const panes = d.page.locator('.page-frame.visible.split')
  await d.app.evaluate(({ dialog }) => {
    const choices = [0, 1]
    dialog.showMessageBoxSync = () => choices.shift() ?? 1
  })
  await d.guestClick('input')
  await d.guest(`document.activeElement.value="Bring this back"
    window.questions=0
    window.onbeforeunload=()=>{window.questions++;return 'stay'}
    true`)
  await d.guestClick('#new', ['alt'])
  await expect.poll(() => d.guest('window.questions')).toBe(1)
  await expect(card).toBeVisible()
  expect(await d.guest('document.querySelector("input").value')).toBe('Bring this back')
  await expect(panes).toHaveCount(0)
  await d.guestClick('#new', ['alt', 'shift', primary])
  await expect(card).toHaveCount(0)
  await expect(panes).toHaveCount(2)
  await d.ready('Around Rome')
  const owner = panes.first().locator('webview')
  expect(
    await owner.evaluate((node: Electron.WebviewTag) => node.executeJavaScript('window.marker')),
  ).toBe('owner')
  expect((await d.snapshot()).archive[0].reason).toBe('peek')
  await d.snap(info.outputPath('link-from-peek.png'))
})

test('a middle click on a page link opens one background tab without leaving the document', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const space = (await d.snapshot()).spaces[0]
  await d.guest("document.querySelector('input').value = 'Keep the room'; true")
  if (process.platform === 'darwin') {
    // Exercise Cocoa's otherMouseDown and otherMouseUp route through the
    // browser window and on to its embedded Chromium view.
    const path = buildFixture(d)
    await focusNativeWindow(d, d.page)
    const page = (await d.page.locator(selected + ' webview').boundingBox())!
    const link = await d.guest<{ x: number; y: number; height: number }>(
      'document.querySelector("#link").getBoundingClientRect().toJSON()',
    )
    expect(
      await d.app.evaluate(
        async (_electron, { path, x, y }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(path)
          const fixture = req(path)
          await new Promise<void>((done) => setImmediate(done))
          return fixture.editorClick(x, y, 2)
        },
        { path, x: Math.round(page.x + link.x + 14), y: Math.round(page.y + link.y + link.height / 2) },
      ),
    ).toBe(true)
  } else await d.guestClick('#link', [], undefined, 'middle')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(space.today.length + 1)
  const after = (await d.snapshot()).spaces[0]
  const added = after.today.filter((id) => !space.today.includes(id))
  expect(added).toHaveLength(1)
  expect(after.activeId).toBe(space.activeId)
  expect(await d.guest('location.href')).toBe(d.url)
  expect(await d.guest('document.querySelector("input").value')).toBe('Keep the room')
  await expect(d.page.locator('.page-frame.peek')).toHaveCount(0)
  await d.page.locator('[data-item="' + added[0] + '"]').click()
  await d.ready('Italian Gardens')
})

test('a site saving its scroll state under the pointer keeps the link preview and modifier hint', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const address = 'https://example.org/next'
  await d.guest('document.querySelector("#link").href=' + JSON.stringify(address))
  const id = await pointer(d, '#link')
  const pill = d.page.locator('.status-pill')
  await expect(pill).toHaveText('example.org/next')
  await d.page.locator(selected + ' webview').evaluate(async (el) => {
    const view = el as Electron.WebviewTag
    const saved = new Promise<void>((resolve) => {
      let left = 20
      function changed() {
        if (--left) return
        view.removeEventListener('did-navigate-in-page', changed)
        resolve()
      }
      view.addEventListener('did-navigate-in-page', changed)
    })
    await view.executeJavaScript("for(let i=0;i<20;i++)history.replaceState({i},'',location.href);true")
    await saved
  })
  await hold(d, id, 'Shift', ['shift'])
  await expect(pill).toHaveText('Open ' + address + ' in Peek')
  await hold(d, id, 'Shift', [], true)
  await pointer(d, 'h1')
  await expect(pill).toHaveCount(0)
})

test('links stay visible when the other split changes address or opens a document', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const address = new URL(d.url).host
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  const inactive = '.page-frame.visible.split:not(.active)'
  const id = await pointer(d, '#new', inactive)
  const pill = d.page.locator(inactive + ' .status-pill')
  await expect(pill).toHaveText(address + '/elsewhere')
  await d.guest("history.pushState({}, '', '#new'); true")
  await expect(d.page.getByRole('button', { name: 'Back', exact: true }).first()).toBeEnabled()
  await d.guest("location.assign('/postcard'); true")
  await d.ready('A postcard from Rome')
  await hold(d, id, 'Shift', ['shift'])
  // IP literals keep their compact label even with Shift down.
  await expect(pill).toHaveText(address + '/elsewhere')
  await hold(d, id, 'Shift', [], true)
  await pointer(d, 'h1', inactive)
  await expect(pill).toHaveCount(0)
})

for (const target of ['frame', 'frame in a component', 'link in a component']) {
  test(`the preview over a ${target} survives removal of an unrelated frame`, async ({ desktop: d }) => {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    await d.guest(`new Promise(done=>{
      const host=window.linkHost=document.createElement('section')
      const parent=${target === 'frame' ? 'host' : "host.attachShadow({mode:'open'})"}
      const other=window.unrelated=document.createElement('iframe')
      other.setAttribute('sandbox','')
      other.srcdoc='<p>Another frame</p>'
      other.style='position:fixed;left:300px;top:200px;width:100px;height:80px;border:0'
      const item=document.createElement('${target.startsWith('frame') ? 'iframe' : 'a'}')
      const ready=new Promise(resolve=>{
        if(item.localName==='iframe'){
          item.setAttribute('sandbox','')
          item.srcdoc='<a href="https://fast.com/">Test the connection</a>'
          item.onload=resolve
        }else{
          item.href='https://fast.com/'
          item.textContent='Test the connection'
          resolve()
        }
      })
      const loaded=new Promise(resolve=>other.onload=resolve)
      item.style='position:fixed;left:0;top:0;width:200px;height:80px;border:0'
      parent.append(item)
      document.body.append(other,host)
      Promise.all([ready,loaded]).then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))
    })`)
    await hoverTopLeft(d)
    const pill = d.page.locator('.status-pill')
    await expect(pill).toHaveText('fast.com')
    const view = d.page.locator(selected + ' webview')
    const id = await view.evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
    await d.guest(`new Promise(done=>{
      unrelated.remove()
      requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))
    })`)
    await hold(d, id, 'Shift', ['shift'])
    await expect(pill).toHaveText('Open https://fast.com in Peek')
    await hold(d, id, 'Shift', [], true)
    await d.guest('linkHost.remove();true')
    await expect(pill).toHaveCount(0)
  })
}

test('a changing link cannot leave a preview for a destination no longer under the pointer', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(
    `document.body.insertAdjacentHTML('beforeend','<section id="test-links" style="position:fixed;left:100px;top:80px;z-index:100"><a id="first" style="display:block;width:220px;height:60px" href="https://fast.com/"><em>First call</em></a><a id="second" style="display:block;width:220px;height:60px" href="https://fast.com/"><em>Second call</em></a></section>');true`,
  )
  const pill = d.page.locator('.status-pill')
  await pointer(d, '#first')
  await expect(pill).toHaveText('fast.com')
  const id = await pointer(d, '#second')
  await expect.poll(() => d.guest('second.matches(":hover")')).toBe(true)
  await d.guest(`new Promise(done=>{
    first.replaceWith(Object.assign(document.createElement('div'),{style:'height:60px'}))
    requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))
  })`)
  await hold(d, id, 'Shift', ['shift'])
  await expect(pill).toHaveText('Open https://fast.com in Peek')
  await hold(d, id, 'Shift', [], true)
  await d.guest(`second.removeAttribute('href');true`)
  await expect(pill).toHaveCount(0)
})

test('two links with the same destination keep the preview with the link under the pointer', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`document.body.insertAdjacentHTML('beforeend','<section style="position:fixed;left:100px;top:80px;z-index:100"><div id="first"></div><div id="second"></div></section>')
    for(const host of [first,second]){
      host.style.height='60px'
      const root=host.attachShadow({mode:'open'})
      root.innerHTML='<a href="https://fast.com/" style="display:block;width:220px;height:60px"><em>Test the connection</em></a>'
    }
    true`)
  const pill = d.page.locator('.status-pill')
  await pointer(d, '#first')
  await expect(pill).toHaveText('fast.com')
  const id = await pointer(d, '#second')
  await expect.poll(() => d.guest('second.shadowRoot.querySelector("a").matches(":hover")')).toBe(true)
  await d.guest(`new Promise(done=>{
    first.shadowRoot.querySelector("a").remove()
    requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))
  })`)
  await hold(d, id, 'Shift', ['shift'])
  await expect(pill).toHaveText('Open https://fast.com in Peek')
  await hold(d, id, 'Shift', [], true)
  await d.guest(`second.remove();true`)
  await expect(pill).toHaveCount(0)
})
