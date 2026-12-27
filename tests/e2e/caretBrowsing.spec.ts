import { test, expect, type Desktop } from './browser'
import { addStudioProfile } from './studio'
import { nativeCaptureAvailable, windowPixel } from './windowCapture'

type Questions = { caretQuestions: Electron.MessageBoxOptions[] }
function questions(d: Desktop) {
  return d.app.evaluate(() => (globalThis as unknown as Questions).caretQuestions)
}
async function documentId(d: Desktop) {
  return d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
}
function enabled(d: Desktop, id: number) {
  return d.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.isCaretBrowsingEnabled(), id)
}

test('F7 offers a text cursor on the focused page, respects Cancel and remembers only a confirmed choice', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const id = await documentId(d)
  await d.app.evaluate(({ dialog }) => {
    const log: Electron.MessageBoxOptions[] = []
    ;(globalThis as unknown as Questions).caretQuestions = log
    dialog.showMessageBox = async (...args: unknown[]) => {
      log.push(args.at(-1) as Electron.MessageBoxOptions)
      return { response: log.length === 1 ? 1 : 0, checkboxChecked: true }
    }
  })
  await d.guestKey('F7', ['shift'])
  await d.guestKey('F7')
  await expect.poll(() => questions(d)).toHaveLength(1)
  expect((await questions(d))[0]).toMatchObject({
    message: 'Turn On Caret Browsing?',
    checkboxLabel: "Don't ask me again",
    buttons: ['Turn On', 'Cancel'],
    cancelId: 1,
  })
  expect(await enabled(d, id)).toBe(false)
  expect((await d.snapshot()).profiles[0].skipCaretPrompt).toBeUndefined()
  await d.guestKey('F7')
  await expect.poll(() => enabled(d, id)).toBe(true)
  expect((await d.snapshot()).profiles[0].skipCaretPrompt).toBe(true)
  await d.guest(`const title = document.querySelector('h1')
    title.textContent='Rome'
    getSelection().collapse(title.firstChild,0); true`)
  await d.guestKey('Right')
  await expect.poll(() => d.guest('getSelection().focusOffset')).toBe(1)
  await d.guestKey('Right', ['shift'])
  await expect.poll(() => d.guest('getSelection().toString()')).toBe('o')
  await d.guestKey('F7')
  await expect.poll(() => enabled(d, id)).toBe(false)
  await d.guestKey('F7')
  await expect.poll(() => enabled(d, id)).toBe(true)
  expect(await questions(d)).toHaveLength(2)
})

test('the text cursor switch updates open and future documents in one Profile and survives relaunch', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const first = await documentId(d)
  await d.guest('document.body.dataset.unsaved="draft"')
  await d.open('arc://settings/accessibility')
  const control = p.getByRole('switch', { name: 'Navigate pages with a text cursor' })
  await expect(control).not.toBeChecked()
  await control.click()
  await expect(control).toBeChecked()
  await expect.poll(() => enabled(d, first)).toBe(true)
  await d.snap(info.outputPath('accessibility.png'))
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.body.dataset.unsaved')).toBe('draft')
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  const second = await documentId(d)
  await expect.poll(() => enabled(d, second)).toBe(true)
  await d.guestKey('F7')
  await expect.poll(() => enabled(d, first)).toBe(false)
  await expect.poll(() => enabled(d, second)).toBe(false)
  await p.locator('.side-row.tab').filter({ hasText: 'Settings' }).click()
  await expect(control).not.toBeChecked()
  await control.click()
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  const work = await documentId(d)
  await expect.poll(() => enabled(d, work)).toBe(false)
  await d.restart()
  const profiles = (await d.snapshot()).profiles
  expect(profiles[0].caretBrowsing).toBe(true)
  expect(profiles[1].caretBrowsing).toBeUndefined()
})

test('a quick focus highlight follows the keyboard, lets a click through and fades without moving the field', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/accessibility')
  const control = p.getByRole('switch', { name: 'Show a quick highlight on the focused object' })
  await expect(control).not.toBeChecked()
  await control.click()
  await expect(control).toBeChecked()
  await d.snap(info.outputPath('focus-settings.png'))
  await d.open()
  await d.ready('Hotel de Russie')
  const frame = (await p.locator('.page-frame.active webview').boundingBox())!
  const strip = async (above: number) => {
    const pixel = await windowPixel(d, Math.round(frame.x + 216), Math.round(frame.y + above))
    return Math.min(...pixel) > 125
  }
  // An AppKit mark lives outside Chromium's renderer. Only the hosted
  // Mac runner can inspect the complete window-server composition.
  const nativeMac = process.platform === 'darwin' && process.env.ARC_NATIVE_PAGES !== '0'
  const canSample = !nativeMac || nativeCaptureAvailable
  await d.guest(`document.body.style.background='#262626'
    document.body.innerHTML='<input id="one"><input id="two">'
    for(const input of document.querySelectorAll('input')){
      input.style='position:fixed;box-sizing:border-box;left:140px;width:160px;height:40px;padding:0;border:0;border-radius:4px;outline:none;background:white'
      input.style.top=input.id==='one'?'140px':'240px'
    }
    window.hits=0;document.querySelector('#one').onclick=()=>window.hits++; true`)
  await d.guestClick('#one')
  await expect.poll(() => d.guest('document.activeElement.id')).toBe('one')
  if (canSample) await expect.poll(() => strip(130)).toBe(true)
  await d.guestKey('Tab')
  await expect.poll(() => d.guest('document.activeElement.id')).toBe('two')
  if (canSample) {
    await expect.poll(() => strip(230)).toBe(true)
    expect(await strip(130)).toBe(false)
  }
  await d.snap(info.outputPath('focus-ring.png'))
  await p.mouse.click(frame.x + 212, frame.y + 156)
  await expect.poll(() => d.guest('window.hits')).toBe(2)
  await expect.poll(() => d.guest('document.activeElement.id')).toBe('one')
  if (canSample) {
    await expect.poll(() => strip(130)).toBe(true)
    await expect.poll(() => strip(130)).toBe(false)
  }
  expect(
    await d.guest('Array.from(document.querySelectorAll("input"), e=>e.getBoundingClientRect().y)'),
  ).toEqual([140, 240])
  expect(await d.guest('getSelection().toString()')).toBe('')
})

test('a same-origin frame receives the highlight at its inset and switching it off leaves no page edits', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('arc://settings/accessibility')
  const control = p.getByRole('switch', { name: 'Show a quick highlight on the focused object' })
  await control.click()
  await expect(control).toBeChecked()
  await d.open()
  await d.ready('Hotel de Russie')
  const frame = (await p.locator('.page-frame.active webview').boundingBox())!
  const ring = async () => {
    const pixel = await windowPixel(d, Math.round(frame.x + 216), Math.round(frame.y + 174))
    return Math.min(...pixel) > 125
  }
  const sample =
    process.platform !== 'darwin' || process.env.ARC_NATIVE_PAGES === '0' || nativeCaptureAvailable
  await d.guest(`new Promise(resolve=>{
    document.body.style.background='#262626'
    document.body.innerHTML=''
    const card=document.createElement('iframe')
    card.style='position:fixed;left:62px;top:100px;width:300px;height:200px;border:4px solid #e4a032'
    card.onload=()=>resolve(true)
    card.srcdoc='<body style="background:#262626"><input style="position:fixed;left:70px;top:80px;width:160px;height:40px;padding:0;border:0;outline:none;border-radius:4px"></body>'
    document.body.append(card)
  })`)
  const select = 'document.querySelector("iframe").contentDocument'
  const original = await d.guest(select + '.body.innerHTML')
  const click = async () => {
    await p.mouse.click(frame.x + 216, frame.y + 204)
    await expect.poll(() => d.guest(select + '.activeElement.tagName')).toBe('INPUT')
  }
  await click()
  if (sample) await expect.poll(ring).toBe(true)
  await d.snap(info.outputPath('focus-frame.png'))
  expect(await d.guest(select + '.body.innerHTML')).toBe(original)
  await p.locator('.side-row.tab').filter({ hasText: 'Settings' }).click()
  await control.click()
  await expect(control).not.toBeChecked()
  await p.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await d.guest(select + '.activeElement.blur()')
  await click()
  await d.snap(info.outputPath('focus-disabled.png'))
  if (sample) expect(await ring()).toBe(false)
  expect(await d.guest(select + '.body.innerHTML')).toBe(original)
})

test('the Mac accessibility rows open only the two matching System Settings panes', async ({
  desktop: d,
}) => {
  test.skip(process.platform !== 'darwin', 'Mac System Settings')
  await d.skip()
  const opened = await d.app.evaluateHandle(({ shell }) => {
    const urls: string[] = []
    shell.openExternal = async (url) => {
      urls.push(url)
    }
    return urls
  })
  await d.open('arc://settings/accessibility')
  const p = d.page
  await p.getByRole('button', { name: 'Caption preferences' }).click()
  await p.getByRole('button', { name: 'Swipe between pages' }).click()
  await p.evaluate(() => window.arc.request('systemAccessibility', 'file:///example' as 'captions'))
  await expect
    .poll(() => opened.evaluate((v) => v))
    .toEqual([
      'x-apple.systempreferences:com.apple.Accessibility-Settings.extension?Captioning',
      'x-apple.systempreferences:com.apple.Trackpad-Settings.extension',
    ])
  await opened.dispose()
})
