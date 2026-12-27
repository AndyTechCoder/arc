import { test, expect, type Desktop } from './browser'
import { addStudioProfile } from './studio'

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
