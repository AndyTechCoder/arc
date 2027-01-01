import { test, expect, primary, mod, type Desktop } from './browser'
import { activePage, tabById } from '../../src/shared/workspace'
import { pick } from './nativeMenu'

async function command(d: Desktop, id: string) {
  await d.page.evaluate((id) => window.arc.request('command', { id }), id)
}

test('reopening an unloaded pin restores its previous navigation before earlier archive entries', async ({
  desktop: d,
}) => {
  test.setTimeout(60_000)
  const p = d.page
  const started = Date.now()
  const t = () => Date.now()-started
  let draws = 0, top = 0, renderer = 0, main = 0, lastRenderer = 0, lastMain = 0
  const stats:number[][]=[]
  const pulse=setInterval(()=>{
    if (renderer===0){
      renderer=t()
      void p.evaluate(()=>[Number(document.timeline.currentTime), Number(document.hidden),
        Number(!!document.querySelector('.command input')), Number(!!document.querySelector('.side-row.new-tab'))])
        .then(s=>{lastRenderer=t()-renderer;renderer=0;draws++;stats.push([t(),lastRenderer,...s])}).catch(()=>undefined)
    }
    if(!main){
      main=t()
      void d.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>Number(w.isFocused())))
       .then(()=>{lastMain=t()-main;main=0;top++}).catch(()=>undefined)
    }
    if(t()>4000&&t()<15000) console.log('pending',t(),draws,top,renderer?t()-renderer:lastRenderer,main?t()-main:lastMain,stats.at(-1)?.slice(-3))
  },700)
  await p.evaluate(()=>{
     const record = (e:Event)=>console.log('tickTest',Date.now(),e.type,(e.target as HTMLElement)?.classList?.[0])
     for(const name of ['pointermove','pointerdown','mousedown','mouseup','click','focusin'])
       window.addEventListener(name,record,true)
  })
  p.on('console',m=>{if(m.text().startsWith('tickTest')) console.log('Event',t(),m.text().slice(0,68))})
  try{
    await d.skip()
    console.log('skip',t(),Date.now())
    const button=p.locator('button.new-tab,.side-row.new-tab').first()
    const b=(await button.boundingBox())!
    const h=await d.app.browserWindow(p)
    console.log("readyNative",t(),Math.round(b.x+12),Math.round(b.y+12))
    const timings=await h.evaluate(async(win,box)=>{
      const x=Math.floor(box.x+12),y=Math.floor(box.y+12)
      const wc=win.webContents
      const times=[Date.now()]
      wc.sendInputEvent({type:'mouseMove',x,y})
      times.push(Date.now())
      await new Promise(resolve=>setImmediate(resolve))
      wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1})
      times.push(Date.now())
      wc.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1})
      times.push(Date.now())
      return times
    },b)
    await h.dispose()
    console.log("sentNative",t(),timings)
    await p.locator('.command input').waitFor({timeout:22000})
    console.log('clicked',t())
    await d.enter(d.url+'elsewhere')
  }finally{
    clearInterval(pulse)
    console.log('start sequence',t(),JSON.stringify(stats).slice(0,1010))
  }
  await d.ready('Around Rome')
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  const id = (await d.page.locator('.side-row.current').getAttribute('data-item'))!
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await pick(d, d.page.locator('.today .side-row.tab'), ['Archive Tab'])
  const pin = async () => tabById(await d.snapshot(), id)!
  await d.guestKey('W', [primary])
  await expect.poll(pin).toMatchObject({ sleeping: true })
  expect(activePage(await pin()).url).toBe(d.url)
  expect((await d.snapshot()).archive).toHaveLength(1)
  await command(d, 'reopen')
  await d.ready('Italian Gardens')
  expect((await d.snapshot()).archive).toHaveLength(1)
  await d.page.getByRole('button', { name: 'Back', exact: true }).first().click()
  await d.ready('Hotel de Russie')
  await command(d, 'reopen')
  await d.ready('Around Rome')
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('archive restores go to the top but the undo-close shortcut keeps the previous index', async ({
  desktop: d,
}) => {
  await d.skip()
  for (const suffix of ['', 'next', 'elsewhere']) await d.open(d.url + suffix)
  await d.ready('Around Rome')
  const rows = d.page.locator('.today .side-row.tab')
  const original = await rows.nth(1).getAttribute('data-item')
  await rows.nth(1).click()
  await d.ready('Italian Gardens')
  await d.guestKey('W', [primary])
  // The upper neighbour is also the last tab shown in this window.
  await d.ready('Around Rome')
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.guestKey('T', [primary, 'shift'])
  await d.ready('Italian Gardens')
  await expect(rows.nth(1)).toHaveAttribute('data-item', original!)
  await d.guestKey('W', [primary])
  await expect(rows).toHaveCount(3)
  await d.page.getByLabel('Library', { exact: true }).click()
  await d.page.locator('.library-row').hover()
  await d.page.getByRole('button', { name: 'Restore Tab' }).click()
  await expect(d.page.locator('.library')).toHaveCount(1)
  await d.page.getByRole('button', { name: 'Tab restored to Personal. Click to view.' }).click()
  await d.ready('Italian Gardens')
  await expect(rows.nth(0)).toHaveAttribute('data-item', original!)
})

test('Close in a Today split archives just the focused page, Close in a pinned split sleeps the pair', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guestKey('W', [primary])
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(1)
  expect((await d.snapshot()).archive[0].tab.pages[0].url).toBe(d.url + 'next')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guestKey('D', [primary])
  await expect(d.page.locator('.pinned .split-tab')).toHaveCount(1)
  await d.guestKey('W', [primary])
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(0)
  await expect(d.page.locator('.empty-page')).toBeVisible()
  await expect(d.page.locator('.pinned .split-tab')).toHaveCount(1)
  expect((await d.snapshot()).archive).toHaveLength(1)
  await command(d, 'reopen')
  await d.ready('Around Rome')
  await expect(d.page.locator('.page-frame.visible')).toHaveCount(2)
})

test('editing an address stays inside a pin on the same host, but another host opens in Today', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  // Cmd-L opens a second address field above the resting toolbar input.
  // Wait for that editor before sending a replacement URL.
  const input = d.page.locator('.command').getByRole('combobox', { name: 'Developer URL' })
  await d.guestKey('L', [primary])
  await expect(input).toBeFocused()
  await input.fill(d.url + 'next')
  await input.press('Enter')
  await d.ready('Italian Gardens')
  const rows = d.page.locator('.today .side-row.tab')
  await expect(rows).toHaveCount(0)
  await d.guestKey('L', [primary])
  await expect(input).toBeFocused()
  await input.fill(d.url.replace('127.0.0.1', 'localhost') + 'elsewhere')
  await input.press('Enter')
  await d.ready('Around Rome')
  await expect(rows).toHaveCount(1)
  await d.guestKey('W', [primary])
  await d.ready('Italian Gardens')
})

test('the pin reset target swaps its subtitle with the modifier and separates the live page without losing a draft', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guest("document.querySelector('input').value='Open draft';window.token=crypto.randomUUID()")
  const token = await d.guest('window.token')
  const pin = p.locator('.side-row.current.away')
  const icon = pin.locator('.return-pin')
  await icon.hover()
  await expect(pin.locator('.pin-subtitle')).toHaveText('Back to Pinned URL')
  await expect(pin.locator('.row-close')).toBeHidden()
  // Measure the settled row. The arrival spring briefly overshoots its
  // final size by a fraction of a point on fast navigations.
  await d.snap(info.outputPath('reset-pin.png'))
  const a = (await pin.boundingBox())!
  expect(await icon.boundingBox()).toMatchObject({ x: a.x, y: a.y, width: 36, height: 36 })
  const guestId = await p
    .locator('.page-frame.active webview')
    .evaluate((webview) => (webview as Electron.WebviewTag).getWebContentsId())
  const key = async (type: 'keyDown' | 'keyUp') =>
    d.app.evaluate(
      ({ webContents }, { id, type, mod, primary }) => {
        webContents.fromId(id)?.sendInputEvent({
          type,
          keyCode: mod,
          modifiers: type === 'keyDown' ? [primary === 'meta' ? 'meta' : 'control'] : [],
        })
      },
      { id: guestId, type, mod, primary },
    )
  await key('keyDown')
  await expect(pin.locator('.pin-subtitle')).toHaveText('Separate From Pinned Tab')
  await key('keyUp')
  await expect(pin.locator('.pin-subtitle')).toHaveText('Back to Pinned URL')
  await icon.click({ modifiers: [mod] })
  await d.ready('Hotel de Russie')
  const row = p.locator('.today .side-row.tab')
  await expect(row).toHaveCount(1)
  await row.click()
  await d.ready('Italian Gardens')
  expect(await d.guest("[window.token,document.querySelector('input').value]")).toEqual([
    token,
    'Open draft',
  ])
  await d.page.getByRole('button', { name: 'Back', exact: true }).first().click()
  await d.ready('Hotel de Russie')
})

test('pin close, Archive this tab, and per-pane close have distinct pointer actions', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  const id = await p.locator('.side-row.current').getAttribute('data-item')
  const row = p.locator('[data-item="' + id + '"]')
  await row.hover()
  await expect(row.locator('.row-close')).toHaveAttribute('data-tip', 'Close and Keep Pinned')
  // Wait for the row's entry spring to finish before measuring its hit area.
  await expect.poll(() => row.boundingBox()).toMatchObject({ x: 8, width: 212 })
  await expect
    .poll(() => row.locator('.row-close').boundingBox())
    .toMatchObject({
      width: 24,
      height: 24,
      x: 190,
    })
  await row.locator('.row-close').click()
  await expect(row).not.toHaveClass(/current/)
  expect((await d.snapshot()).archive).toHaveLength(0)
  await expect(row.locator('.row-close')).toHaveAttribute('data-tip', 'Archive this tab')
  // Re-enter after the native page beneath the pin was removed. The
  // virtual input device and the desktop cursor can differ in CI.
  await row.hover()
  await row.locator('.row-close').click()
  await expect(row).toHaveCount(0)
  expect((await d.snapshot()).archive[0].tab.id).toBe(id)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const split = p.locator('.side-row.split-tab')
  await split.hover()
  await expect(split.locator('.pane-archive:visible')).toHaveCount(2)
  const button = split.locator('.pane-archive').first()
  await button.hover()
  await d.snap(info.outputPath('split-pane-close.png'))
  const bounds = (await button.boundingBox())!
  const parent = (await split.locator('.pane-chip').first().boundingBox())!
  expect(bounds).toMatchObject({ width: 24, height: 24 })
  expect(parent.x + parent.width - bounds.x - bounds.width).toBe(2)
  expect(bounds.y - parent.y).toBe(2)
  await expect(split.locator('.pane-chip').first()).toHaveCSS('border-radius', '8px')
  // The glyph fades on the button. The separately masked backing
  // changes color on its own layer. Both use the same timing.
  const transitions = await button.evaluate((element) =>
    [null, '::before'].map((part) => {
      const css = getComputedStyle(element, part)
      return [css.transitionProperty, css.transitionDuration, css.transitionTimingFunction]
    }),
  )
  expect(transitions).toEqual([
    ['opacity', '0.1s', 'ease-out'],
    ['background-color', '0.1s', 'ease-out'],
  ])
  await button.click()
  await expect(p.locator('.page-frame.visible')).toHaveCount(1)
  await d.ready('Italian Gardens')
  expect((await d.snapshot()).archive[0].tab.pages[0].url).toBe(d.url)
})

test('clearing Profile history drops the in-memory closed pin too', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.guestKey('W', [primary])
  await expect(d.page.locator('.side-row.current')).toContainText('Getting Started')
  const profileId = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profileId,
  )
  await command(d, 'reopen')
  await expect(d.page.getByText('No recently archived tabs.')).toBeVisible()
  await expect(d.page.locator('.side-row.current')).toContainText('Getting Started')
})
