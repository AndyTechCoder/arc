import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { expect, type Desktop } from './browser'
import { buildFixture } from './macFixture'
import { focusNativeWindow } from './nativeMenu'
import { nativeCaptureAvailable } from './windowCapture'

type Question = {
  labels: string[]
  panel: boolean
  field: boolean
  cancel: boolean
  repeat: boolean
  checked: boolean
  focused: boolean
  key: boolean
  selection: number[]
  value: string
  height: number
  screenHeight: number
  window: number
}

const cleanup = new WeakMap<Desktop, () => Promise<unknown>>()

export async function dismissTestPrompt(d: Desktop) {
  await cleanup.get(d)?.()
  cleanup.delete(d)
}

export async function pageQuestion(d: Desktop) {
  const fixture = process.platform === 'darwin' ? buildFixture(d) : undefined
  const p = d.page
  // Playwright otherwise cancels the real JavaScript dialog immediately
  // via DevTools. Exercise the browser's own sheet and reply instead.
  p.context().on('dialog', () => {})
  if (fixture) await focusNativeWindow(d, p)
  const dialog = p.locator('dialog.prompt')
  const input = dialog.getByRole('textbox', { name: 'Your response' })
  async function native(op = 'read', text = ''): Promise<Question | null> {
    if (!fixture) throw Error('This fixture requires AppKit')
    const owner = await d.app.browserWindow(p)
    try {
      return await owner.evaluate(
        (win, { fixture, op, text }) => {
          const req = process.getBuiltinModule('node:module')!.createRequire(fixture)
          const sample = req(fixture).pageQuestion(op, text, win.getNativeWindowHandle())
          return sample ? JSON.parse(sample) : null
        },
        { fixture, op, text },
      )
    } finally {
      await owner.dispose()
    }
  }
  if (fixture) cleanup.set(d, () => native('cancel'))
  return {
    async usesPanel() {
      return (await native())?.panel
    },
    async check(message: string, initial: string, repeat = false, url = d.url) {
      const title = new URL(url).origin + ' says'
      if (fixture) {
        await expect
          .poll(() => native())
          .toMatchObject({
            labels: expect.arrayContaining([title, message]),
            field: true,
            cancel: true,
            focused: true,
            key: true,
            repeat,
            checked: false,
            selection: [0, initial.length],
            value: initial,
          })
        const sample = (await native())!
        expect(sample.height).toBeLessThan(sample.screenHeight)
        await expect(dialog).toHaveCount(0)
        return
      }
      await expect(p.getByRole('dialog', { name: title })).toBeVisible()
      await expect(dialog.locator('p')).toHaveText(message)
      await expect(dialog.locator('img')).toHaveCount(0)
      await expect(input).toHaveValue(initial)
      await expect(input).toBeFocused()
      expect(
        await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]),
      ).toEqual([0, initial.length])
      await expect(dialog.getByRole('button', { name: 'OK' })).toBeEnabled()
      const quiet = dialog.getByRole('checkbox')
      await expect(quiet).toHaveCount(repeat ? 1 : 0)
      if (repeat) await expect(quiet).not.toBeChecked()
    },
    async notice(message: string, mode: 'confirm' | 'alert', repeat = false, url = d.url) {
      const title = new URL(url).origin + ' says'
      const cancel = mode === 'confirm'
      if (fixture) {
        await expect
          .poll(() => native())
          .toMatchObject({
            labels: expect.arrayContaining([title, message]),
            key: true,
            field: false,
            cancel,
            repeat,
            checked: false,
          })
        const sample = (await native())!
        expect(sample.height).toBeLessThan(sample.screenHeight)
        await expect(dialog).toHaveCount(0)
        return
      }
      await expect(p.getByRole('dialog', { name: title })).toBeVisible()
      await expect(dialog.locator('p')).toHaveText(message)
      await expect(dialog.locator('img, input[type="text"]')).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: 'OK' })).toBeEnabled()
      await expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveCount(cancel ? 1 : 0)
      await expect(dialog.getByRole('checkbox')).toHaveCount(repeat ? 1 : 0)
    },
    async snapshot(file: string) {
      if (!fixture) return d.snap(file)
      if (!nativeCaptureAvailable) return
      const id = (await native())?.window
      if (!id || !Number.isSafeInteger(id) || id < 1) throw Error('Missing prompt sheet')
      await promisify(execFile)('screencapture', ['-x', '-o', '-l', String(id), file])
    },
    async type(text: string) {
      if (fixture) {
        await native('type', text)
        await expect.poll(async () => (await native())?.value).toBe(text)
      } else {
        await p.keyboard.type(text)
        await expect(input).toHaveValue(text)
      }
    },
    async suppress() {
      if (fixture) {
        await native('quiet')
        await expect.poll(async () => (await native())?.checked).toBe(true)
      } else await dialog.getByRole('checkbox').check()
    },
    async act(action: 'accept' | 'cancel' | 'enter' | 'escape') {
      if (fixture) {
        if (!(await native(action))) throw Error('No active prompt sheet')
      } else if (action === 'enter' || action === 'escape')
        await p.keyboard.press(action === 'enter' ? 'Enter' : 'Escape')
      else await dialog.getByRole('button', { name: action === 'accept' ? 'OK' : 'Cancel' }).click()
    },
    async hidden() {
      if (fixture) await expect.poll(() => native()).toBeNull()
      await expect(dialog).toHaveCount(0)
    },
  }
}
