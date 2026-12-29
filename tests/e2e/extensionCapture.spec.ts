import type { Page } from 'playwright'
import { test, expect, type Desktop } from './browser'
import { applicationAction, focusNativeWindow, pick } from './nativeMenu'
import { installNotebook, notebook } from './notebook'

async function requestCapture(d: Desktop, panel: Page) {
  await panel.evaluate(() => {
    if (!document.body.dataset.menu) {
      chrome.contextMenus.create({ id: 'take', title: 'Copy this view', contexts: ['link'] })
      document.body.dataset.menu = 'true'
    }
  })
  await focusNativeWindow(d, d.page)
  await pick(d, () => d.guestClick('#link', [], undefined, 'right'), ['Copy this view'])
}

async function prompts(d: Desktop, answers: number[]) {
  await d.app.evaluate(({ dialog }, answers) => {
    const prompts: Electron.MessageBoxOptions[] = []
    Reflect.set(globalThis, 'captureQuestions', prompts)
    dialog.showMessageBox = async (
      owner: Electron.BaseWindow | Electron.MessageBoxOptions,
      options?: Electron.MessageBoxOptions,
    ) => {
      prompts.push(options ?? (owner as Electron.MessageBoxOptions))
      return { response: answers.shift() ?? 0, checkboxChecked: false }
    }
  }, answers)
  return () =>
    d.app.evaluate(() => Reflect.get(globalThis, 'captureQuestions') as Electron.MessageBoxOptions[])
}

test('captureVisibleTab shares the chosen web viewport once and leaves the rest of the window out', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['activeTab', 'contextMenus'])
  const reviews = await prompts(d, [1, 1])
  const api = await panel.evaluate(() => typeof chrome.tabs.captureVisibleTab)
  expect(api).toBe('function')
  const capture = () => panel.evaluate(() => chrome.tabs.captureVisibleTab({ format: 'png' }))
  await expect(capture()).rejects.toThrow(/Choose the extension/)
  await d.guest("document.documentElement.style.background=document.body.style.background='#1672b9'")
  await requestCapture(d, panel)
  const result = await panel.evaluate(async () => {
    const [active] = await chrome.tabs.query({ active: true })
    const data = await chrome.tabs.captureVisibleTab(active.windowId, { format: 'png' })
    const image = new Image()
    image.src = data
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    return {
      prefix: data.slice(0, 22),
      width: image.width,
      height: image.height,
      corner: [...context.getImageData(image.width - 24, image.height - 24, 1, 1).data],
    }
  })
  const { w, h } = await d.guest<{ w: number; h: number }>('({w:innerWidth,h:innerHeight})')
  expect(result.prefix).toBe('data:image/png;base64,')
  expect(result.width).toBeGreaterThanOrEqual(w)
  expect(result.height).toBeGreaterThanOrEqual(h)
  expect(result.width / result.height).toBeCloseTo(w / h, 2)
  expect(result.corner).toEqual([22, 114, 185, 255])
  expect(await reviews()).toHaveLength(1)
  expect((await reviews())[0]).toMatchObject({
    message: expect.stringContaining('Notebook'),
    detail: expect.stringContaining(new URL(d.url).origin),
    cancelId: 0,
    defaultId: 0,
  })
  await expect(capture()).rejects.toThrow(/Choose the extension/)
  await requestCapture(d, panel)
  const callback = () =>
    panel.evaluate(
      () =>
        new Promise<string>((resolve) => {
          chrome.tabs.captureVisibleTab({ quality: 70 }, (data) =>
            resolve(chrome.runtime.lastError?.message ?? data?.slice(0, 23)),
          )
        }),
    )
  expect(await callback()).toBe('data:image/jpeg;base64,')
  expect(await reviews()).toHaveLength(2)
})
test('cancelling a capture consumes its click and a different window cannot use it', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['activeTab', 'contextMenus'])
  const reviews = await prompts(d, [0])
  await requestCapture(d, panel)
  await expect(panel.evaluate(() => chrome.tabs.captureVisibleTab(99999))).rejects.toThrow(
    /Choose the extension/,
  )
  await expect(panel.evaluate(() => chrome.tabs.captureVisibleTab({ format: 'gif' }))).rejects.toThrow(
    /PNG or JPEG/,
  )
  await expect(panel.evaluate(() => chrome.tabs.captureVisibleTab({ quality: 101 }))).rejects.toThrow(
    /PNG or JPEG/,
  )
  expect(await reviews()).toHaveLength(0)
  const response = await panel.evaluate(
    () =>
      new Promise<string | undefined>((resolve) => {
        chrome.tabs.captureVisibleTab((result) =>
          resolve(result ? 'image' : chrome.runtime.lastError?.message),
        )
      }),
  )
  expect(response).toContain('cancelled')
  await expect(panel.evaluate(() => chrome.tabs.captureVisibleTab())).rejects.toThrow(
    /Choose the extension/,
  )
  expect(await reviews()).toHaveLength(1)
})

test('a background extension tab cannot spend a capture click from the front window by default', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['activeTab', 'contextMenus', 'tabs'])
  const reviews = await prompts(d, [0])
  const opening = d.app.waitForEvent('window')
  const other = await panel.evaluate(() => chrome.windows.create({ url: 'start.html' }))
  const otherPage = await opening
  const background = other.tabs![0].id!
  await expect
    .poll(() => panel.evaluate(async (id) => (await chrome.tabs.get(id)).title, background))
    .toBe('Notebook welcome')
  await requestCapture(d, panel)
  for (const windowId of ['', 'chrome.windows.WINDOW_ID_CURRENT']) {
    const reply = await d.app.evaluate(
      ({ webContents }, { background, windowId }) =>
        webContents
          .fromId(background)!
          .executeJavaScript(
            'chrome.tabs.captureVisibleTab(' + windowId + ').then(()=>"image",error=>error.message)',
          ),
      { background, windowId },
    )
    expect(reply).toContain('Choose the extension')
  }
  expect(await reviews()).toHaveLength(0)
  await expect(panel.evaluate(() => chrome.tabs.captureVisibleTab())).rejects.toThrow(/cancelled/)
  expect(await reviews()).toHaveLength(1)
  await panel.evaluate((id) => chrome.windows.remove(id), other.id!)
  await expect.poll(() => otherPage.isClosed()).toBe(true)
})

test('tabs metadata and a context menu do not grant any capture permission', async ({ desktop: d }) => {
  const panel = await notebook(d, false, undefined, ['tabs', 'contextMenus'])
  const reviews = await prompts(d, [1])
  await requestCapture(d, panel)
  await expect(panel.evaluate(() => chrome.tabs.captureVisibleTab())).rejects.toThrow(
    /Choose the extension/,
  )
  expect(await reviews()).toHaveLength(0)
})

test('a same-origin navigation invalidates a native capture question before it can return an image', async ({
  desktop: d,
}) => {
  const panel = await notebook(d, false, undefined, ['activeTab', 'contextMenus'])
  await requestCapture(d, panel)
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () =>
      new Promise((resolve) => {
        Reflect.set(globalThis, 'answerCapture', () => resolve({ response: 1, checkboxChecked: false }))
      })
  })
  await panel.evaluate(() => {
    void chrome.tabs.captureVisibleTab().then(
      () => {
        document.body.dataset.reply = 'image'
      },
      (error) => {
        document.body.dataset.reply = String(error)
      },
    )
  })
  await expect
    .poll(() => d.app.evaluate(() => typeof Reflect.get(globalThis, 'answerCapture')))
    .toBe('function')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await d.app.evaluate(() => Reflect.get(globalThis, 'answerCapture')())
  await expect(panel.locator('body')).toHaveAttribute('data-reply', /visible tab changed/)
  await expect(panel.evaluate(() => chrome.tabs.captureVisibleTab())).rejects.toThrow(
    /Choose the extension/,
  )
})
test('a Manifest V3 worker receives only the selected half of a Split View', async ({ desktop: d }) => {
  const panel = await notebook(
    d,
    false,
    `chrome.runtime.onMessage.addListener((_,sender,respond)=>{
    chrome.tabs.captureVisibleTab({format:'png'}).then(data=>respond({data}),error=>respond({error:String(error)}))
    return true
  })`,
    ['activeTab', 'contextMenus'],
  )
  const reviews = await prompts(d, [1])
  await focusNativeWindow(d, d.page)
  await d.guest("document.documentElement.style.background=document.body.style.background='#ab1424'")
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest("document.documentElement.style.background=document.body.style.background='#148962'")
  await requestCapture(d, panel)
  const { w, h } = await d.guest<{ w: number; h: number }>('({w:innerWidth,h:innerHeight})')
  const result = await panel.evaluate(async () => {
    const { data, error } = await chrome.runtime.sendMessage('take')
    if (error) throw Error(error)
    const image = new Image()
    image.src = data
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const point = (x: number) => [...context.getImageData(x, image.height - 24, 1, 1).data]
    return { width: image.width, height: image.height, left: point(24), right: point(image.width - 24) }
  })
  expect(result.width / result.height).toBeCloseTo(w / h, 2)
  expect(result.left).toEqual([20, 137, 98, 255])
  expect(result.right).toEqual(result.left)
  expect(await reviews()).toHaveLength(1)
})

test('an extension popup can ask after a toolbar click but cannot grant itself access by opening', async ({
  desktop: d,
}) => {
  await d.skip()
  const options = await installNotebook(d, { openPage: true, popup: true, search: ['activeTab'] })
  const reviews = await prompts(d, [1])
  const id = await options.evaluate(() => chrome.runtime.id)
  const opening = d.app.waitForEvent('window')
  await options.evaluate(() => chrome.action.openPopup())
  const automatic = await opening
  await expect(automatic.getByText('Notebook settings')).toBeVisible()
  await expect(automatic.evaluate(() => chrome.tabs.captureVisibleTab())).rejects.toThrow(
    /Choose the extension/,
  )
  await automatic.close()
  expect(await reviews()).toHaveLength(0)
  await focusNativeWindow(d, d.page)
  const next = d.app.waitForEvent('window')
  await applicationAction(d, 'extension:' + id)
  const popup = await next
  await expect(popup.getByText('Notebook settings')).toBeVisible()
  await d.waitForWindowFocus(popup)
  const data = await popup.evaluate(async () => (await chrome.tabs.captureVisibleTab()).slice(0, 23))
  expect(data).toBe('data:image/jpeg;base64,')
  expect(await reviews()).toHaveLength(1)
})
test('all sites access still needs a fresh action after switching away and back', async ({
  desktop: d,
}) => {
  await d.skip()
  const panel = await installNotebook(d, {
    openPage: true,
    hosts: ['<all_urls>'],
    search: ['contextMenus'],
  })
  const reviews = await prompts(d, [1])
  const capture = () => panel.evaluate(async () => (await chrome.tabs.captureVisibleTab()).slice(0, 23))
  await expect(capture()).rejects.toThrow(/Choose the extension/)
  await requestCapture(d, panel)
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await expect(capture()).rejects.toThrow(/Choose the extension/)
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await expect(capture()).rejects.toThrow(/Choose the extension/)
  expect(await reviews()).toHaveLength(0)
  await requestCapture(d, panel)
  expect(await capture()).toBe('data:image/jpeg;base64,')
  expect(await reviews()).toHaveLength(1)
})
