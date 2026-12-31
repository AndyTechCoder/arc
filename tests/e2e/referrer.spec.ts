import { pick } from './nativeMenu'
import { editorArrows } from './macFixture'
import { test, expect, primary, mod } from './browser'

test('Back exhausts the page history, then closes only the child and returns to the live opener', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const back = d.page.getByRole('button', { name: 'Back', exact: true }).first()
  await expect(back).toBeDisabled()
  await d.guest('document.querySelector("input").value="My draft"')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await expect(back).toBeEnabled()
  const {
    spaces: [
      {
        today: [source, child],
      },
    ],
    items,
  } = await d.snapshot()
  expect(items[child]).toMatchObject({ referrerId: source })
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await back.click()
  await d.ready('Around Rome')
  await expect(back).toBeEnabled()
  await d.guestKey('[', [primary])
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.querySelector("input").value')).toBe('My draft')
  await expect(back).toBeDisabled()
  const result = await d.snapshot()
  expect(result.spaces[0].today).toEqual([source])
  expect(result.archive.map((a) => a.tab.id)).toEqual([child])
})

test('background links remember their opener through pin, relaunch, unpin and unrelated selections', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const source = (await d.snapshot()).spaces[0].today[0]
  await d.guestClick('#link', [primary])
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(2)
  const child = (await d.snapshot()).spaces[0].today[1]
  await d.ready('Hotel de Russie')
  await d.page
    .locator('[data-item="' + child + '"]')
    .first()
    .click()
  await d.ready('Italian Gardens')
  await d.guestKey('D', [primary])
  const back = () => d.page.getByRole('button', { name: 'Back', exact: true }).first()
  await expect(back()).toBeDisabled()
  expect((await d.snapshot()).items[child]).toMatchObject({ referrerId: source })
  await d.restart()
  await d.ready('Italian Gardens')
  await expect(back()).toBeDisabled()
  await d.guestKey('D', [primary])
  await expect(back()).toBeEnabled()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await expect(back()).toBeDisabled()
  await d.page.locator('.side-row').filter({ hasText: 'Italian Gardens' }).first().click()
  await d.ready('Italian Gardens')
  await back().click()
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
})

test('Little Arc traverses its page history and stays open when keyboard Back reaches the first entry', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const original = d.page
  const wait = d.app.waitForEvent('window')
  await original.keyboard.press(mod + '+Alt+n')
  d.page = await wait
  await d.enter(d.url)
  await d.ready('Hotel de Russie')
  const bar = d.page.locator('.little-toolbar')
  const pill = bar.locator('.little-address')
  const back = bar.getByLabel('Back', { exact: true })
  const menuBack = () =>
    d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.getMenuItemById('back')?.enabled)
  await expect(back).toHaveCount(0)
  await expect.poll(menuBack).toBe(false)
  expect(await pill.boundingBox()).toMatchObject({ x: 83 })
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect(back).toBeEnabled()
  await expect.poll(menuBack).toBe(true)
  expect(await back.boundingBox()).toEqual({ x: 78, y: 8, width: 30, height: 30 })
  expect(await pill.boundingBox()).toMatchObject({ x: 113 })
  await d.snap(info.outputPath('little-back.png'))
  await back.click()
  await d.ready('Hotel de Russie')
  await expect(back).toHaveCount(0)
  await expect(bar.getByLabel('Forward', { exact: true })).toHaveCount(0)
  await expect.poll(menuBack).toBe(false)
  expect(await pill.boundingBox()).toMatchObject({ x: 83 })
  await d.guestKey(']', [primary])
  await d.ready('Italian Gardens')
  await pick(d, () => d.guestClick('h1', [], undefined, 'right'), ['Back'])
  await d.ready('Hotel de Russie')
  await d.guestKey('[', [primary])
  await d.guestKey(']', [primary])
  await d.ready('Italian Gardens')
  await d.guestKey('[', [primary])
  await d.ready('Hotel de Russie')
  const closed = d.page.waitForEvent('close')
  await d.guestKey('W', [primary])
  await closed
  d.page = original
  await expect(original.locator('.side-row.current')).toContainText('Getting Started')
})

test('horizontal gestures follow page history and the opener, yielding to scrollable or page-owned gestures', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const gesture = async (deltaX: number) => {
    const id = await d.page
      .locator('.page-frame.active webview')
      .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
    await d.app.evaluate(
      ({ webContents }, { id, deltaX }) => {
        const wc = webContents.fromId(id)!
        wc.focus()
        wc.sendInputEvent({
          type: 'mouseWheel',
          x: 160,
          y: 222,
          deltaX,
          deltaY: 0,
          canScroll: true,
          hasPreciseScrollingDeltas: true,
        })
      },
      { id, deltaX },
    )
    // Include the release debounce and the inter-gesture momentum fence.
    await d.page.waitForTimeout(370)
  }
  await d.guest(
    `document.body.insertAdjacentHTML("afterbegin",'<div id="strip" style="position:fixed;inset:0;overflow:auto"><div style="width:200vw;height:100px">Swipe</div></div>');strip.scrollLeft=300`,
  )
  await d.guest('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
  await gesture(99)
  await d.ready('Italian Gardens')
  await expect.poll(() => d.guest('strip.scrollLeft')).toBeLessThan(300)
  await d.guest('strip.remove(); document.documentElement.style.overscrollBehaviorX="contain"')
  await gesture(100)
  await d.ready('Italian Gardens')
  await d.guest('document.documentElement.style.overscrollBehaviorX="auto"')
  await gesture(23)
  await d.ready('Italian Gardens')
  await gesture(96)
  await d.ready('Around Rome')
  await gesture(-96)
  await d.ready('Italian Gardens')
  await gesture(96)
  await d.ready('Around Rome')
  await gesture(96)
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
})

test('new links stay in click order under a Today tab including background, nested and foreground links', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  const snapshot = async () => {
    const { items, spaces } = await d.snapshot()
    return spaces[0].today.map((id) => {
      const tab = items[id]
      return tab.kind === 'tab' ? tab.pages[0].url.slice(d.url.length) : ''
    })
  }
  await d.guestClick('#link', [primary])
  await expect.poll(snapshot).toEqual(['', 'next', 'postcard'])
  await d.guestClick('#new', [], undefined, 'middle')
  await expect.poll(snapshot).toEqual(['', 'next', 'elsewhere', 'postcard'])
  const row = (title: string) => d.page.locator('.side-row.tab').filter({ hasText: title }).first()
  await row('Italian Gardens').click()
  await d.ready('Italian Gardens')
  await d.guest("document.querySelector('#link').href='/fr'")
  await d.guestClick('#link', [primary])
  await expect.poll(snapshot).toEqual(['', 'next', 'fr', 'elsewhere', 'postcard'])
  await row('Hotel de Russie').click()
  await d.ready('Hotel de Russie')
  await d.guest("document.querySelector('#new').href='/palette'")
  await d.guestClick('#new')
  await d.ready('Color sample')
  await expect.poll(snapshot).toEqual(['', 'next', 'fr', 'elsewhere', 'palette', 'postcard'])
  await d.guestKey('[', [primary])
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await d.guestClick('#new', [primary])
  await expect.poll(snapshot).toEqual(['next', 'fr', 'elsewhere', 'palette', 'postcard'])
  await d.open(d.url + 'filters')
  await d.ready('Filter test')
  await row('Hotel de Russie').click()
  await d.guestClick('#link', [primary])
  await expect
    .poll(snapshot)
    .toEqual(['next', 'filters', 'next', 'fr', 'elsewhere', 'palette', 'postcard'])
})

test('Command-arrows use history and the opener while text fields, editors and sites keep their arrows', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  // A BrowserWindow key is delivered to the OS first responder. Give the
  // guest focus through the composed webview at the input's actual location.
  const field = await d.guest<{ x: number; y: number }>(
    'document.querySelector("input").getBoundingClientRect().toJSON()',
  )
  const editorKey = await editorArrows(d, { x: field.x + 12, y: field.y + 12 })
  await expect.poll(() => d.guest('document.hasFocus() && document.activeElement.tagName')).toBe('INPUT')
  await d.guest(`
    const field=document.querySelector('input')
    field.setSelectionRange(7,7)
    window.receivedArrows=0
    window.takeArrow=false
    window.addEventListener('keydown', e=>{
      if(e.code.startsWith('Arrow')){
        window.receivedArrows++
        if(window.takeArrow)e.preventDefault()
      }
    },true)
    true`)
  await expect.poll(() => d.guest('document.hasFocus() && document.activeElement.tagName')).toBe('INPUT')
  const selection = () =>
    d.page.evaluate(async () => {
      const fields = await Promise.all(
        [...document.querySelectorAll('webview')].map(async (view) => {
          const el = view as Electron.WebviewTag
          return el.executeJavaScript(`(()=>{
        const input=document.querySelector('input')
        return {title:document.title,received:window.receivedArrows,element:document.activeElement.tagName,start:input?.selectionStart,end:input?.selectionEnd}
      })()`)
        }),
      )
      return { current: document.querySelector('.side-row.current')?.getAttribute('aria-label'), fields }
    })
  const range = (received: number, end: number) =>
    expect.poll(selection).toMatchObject({
      current: 'Italian Gardens',
      fields: expect.arrayContaining([
        expect.objectContaining({ title: 'Italian Gardens', element: 'INPUT', received, start: 0, end }),
      ]),
    })
  await editorKey(false)
  await range(1, 0)
  await editorKey(true)
  await range(2, 7)
  await d.guest(`
    const holder = document.createElement('div')
    document.body.appendChild(holder)
    const edit=document.createElement('div')
    edit.contentEditable='true'
    edit.textContent='Test'
    holder.attachShadow({mode:'open'}).appendChild(edit)
    edit.focus()
    true`)
  await d.guestKey('Left', [primary])
  await expect.poll(() => d.guest('window.receivedArrows')).toBe(3)
  await d.guest('document.activeElement.shadowRoot.activeElement.blur();window.takeArrow=true')
  await d.guestKey('Left', [primary])
  await expect.poll(() => d.guest('window.receivedArrows')).toBe(4)
  await d.guest('window.takeArrow=false')
  await d.guestKey('Left', [primary])
  await d.ready('Around Rome')
  await d.guestKey('Right', [primary])
  await d.ready('Italian Gardens')
  await d.guestKey('Left', [primary])
  await d.ready('Around Rome')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
  await d.guestKey('Left', [primary])
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
})

test('native mouse history commands stay within the current page, even at the opener boundary', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const mouse = (dir: 'forward' | 'backward') =>
    d.app.evaluate(({ BaseWindow }, dir) => {
      const win = BaseWindow.getFocusedWindow()!
      let handled = false
      Reflect.apply(win.emit, win, [
        'app-command',
        {
          preventDefault() {
            handled = true
          },
        },
        'browser-' + dir,
      ])
      return handled
    }, dir)
  await d.guestKey('T', [primary])
  await expect(d.page.locator('.command input')).toBeFocused()
  expect(await mouse('backward')).toBe(true)
  await d.page.keyboard.press('Escape')
  await expect(d.page.locator('.command')).toHaveCount(0)
  await d.ready('Italian Gardens')
  expect(await mouse('backward')).toBe(true)
  await d.ready('Around Rome')
  expect(await mouse('backward')).toBe(true)
  expect(await mouse('forward')).toBe(true)
  await d.ready('Italian Gardens')
  expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('a discrete macOS swipe goes through the child history without crossing into its opener', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#new')
  await d.ready('Around Rome')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const owner = await d.app.browserWindow(d.page)
  try {
    const bounds = (await d.page.locator('.page-frame.active webview').boundingBox())!
    const swipe = (direction: 'right' | 'left') =>
      owner.evaluate(
        (w, gesture) => {
          w.webContents.send('arc:notice:swipe', gesture)
        },
        { direction, x: bounds.x + 104, y: bounds.y + 134 },
      )
    await swipe('right')
    await d.ready('Around Rome')
    await swipe('right')
    await swipe('left')
    await d.ready('Italian Gardens')
    expect((await d.snapshot()).spaces[0].today).toHaveLength(2)
    expect((await d.snapshot()).archive).toHaveLength(0)
    await swipe('right')
    await d.ready('Around Rome')
    await d.guestKey('[', [primary])
    await d.ready('Hotel de Russie')
    expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
  } finally {
    await owner.dispose()
  }
})
