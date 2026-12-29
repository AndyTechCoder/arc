import type { Page } from 'playwright'
import { expect, test } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

async function languages() {
  const preferred = await chrome.i18n.getAcceptLanguages()
  const byCallback = await new Promise<string[]>((resolve) => chrome.i18n.getAcceptLanguages(resolve))
  return {
    preferred,
    byCallback,
    locale: chrome.i18n.getUILanguage(),
    id: chrome.i18n.getMessage('@@extension_id'),
  }
}

test('extension pages and workers follow each Profile’s preferred languages without changing the UI locale', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  const worker =
    'chrome.runtime.onMessage.addListener((message, sender, reply) => { (' +
    languages.toString() +
    ')().then(reply); return true })'
  const personal = await notebook(d, true, worker, [])
  const [a, b] = (await d.snapshot()).profiles
  const id = new URL(personal.url()).hostname
  const initial = await personal.evaluate(languages)
  expect(initial.id).toBe(id)
  expect(initial.preferred.length).toBeGreaterThan(0)
  async function check(page: Page, preferred: string[]) {
    const expected = { ...initial, preferred, byCallback: preferred }
    expect(await page.evaluate(languages)).toEqual(expected)
    expect(await page.evaluate(() => chrome.runtime.sendMessage('languages'))).toEqual(expected)
  }
  async function change(index: number, tags?: string[]) {
    await d.page.evaluate(
      async ({ index, tags }) => {
        const { revision } = await window.arc.request('bootstrap', undefined)
        const path = ['profiles', index, 'webLanguages']
        window.arc.commit(revision, [tags ? { op: 'add', path, value: tags } : { op: 'remove', path }])
      },
      { index, tags },
    )
    await expect.poll(async () => (await d.snapshot()).profiles[index].webLanguages).toEqual(tags)
  }
  await check(personal, initial.preferred)
  const first = ['fr-CA', 'it', 'de-CH']
  const second = ['pt-BR', 'pt-PT', 'ja']
  await change(0, first)
  await check(personal, first)
  await focusNativeWindow(d, d.page)
  await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  const extensions = await d.page.evaluate(
    (profileId) => window.arc.request('extensions', { profileId, op: 'add' }),
    b.id,
  )
  expect(extensions.some((e) => e.id === id)).toBe(true)
  async function options(profileId: string) {
    const opening = d.app.waitForEvent('window')
    await d.page.evaluate(
      ({ profileId, id }) => window.arc.request('extensions', { profileId, id, op: 'options' }),
      { profileId, id },
    )
    const page = await opening
    await expect(page.getByText('Notebook settings')).toBeVisible()
    return page
  }
  const work = await options(b.id)
  await check(work, initial.preferred)
  await change(1, second)
  await check(work, second)
  await check(personal, first)
  await d.restart()
  await check(await options(b.id), second)
  const restored = await options(a.id)
  await check(restored, first)
  await change(0)
  await check(restored, initial.preferred)
})
