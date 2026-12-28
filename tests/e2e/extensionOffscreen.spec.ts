import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

// Chrome's own offscreen document runs in a separate extension context.
// Ask the service worker for an actual DOM result, not just an API name.
const worker = `
chrome.runtime.onMessage.addListener((what, _sender, reply) => {
  if (what !== 'parse' && what !== 'status' && what !== 'close') return
  const run = async () => {
    if (!chrome.offscreen) return 'unavailable'
    if (what === 'parse') {
      await chrome.offscreen.createDocument({
        url: 'hidden.html', reasons: ['DOM_PARSER'], justification: 'Read an article title'
      })
      return chrome.runtime.sendMessage('article')
    }
    if (what === 'close') await chrome.offscreen.closeDocument()
    const matches = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})
    return { open: await chrome.offscreen.hasDocument(), count: matches.length }
  }
  run().then(reply, e => reply(String(e)))
  return true
})`

test('a hidden extension document parses HTML and cannot outlive a disable and re-enable', async ({
  desktop: d,
}) => {
  const page = await notebook(d, false, worker, ['offscreen'])
  const folder = join(d.profile, 'Notebook')
  await writeFile(
    join(folder, 'hidden.html'),
    '<html><head><script src="parser.js"></script></head></html>',
  )
  await writeFile(
    join(folder, 'parser.js'),
    `chrome.runtime.onMessage.addListener((what,_source,reply)=>{
    if (what === 'article') {
      const doc = new DOMParser().parseFromString('<title>A day in Rome</title>','text/html')
      reply(doc.title)
    }
  })`,
  )
  const id = new URL(page.url()).hostname
  const profileId = (await d.snapshot()).profiles[0].id
  const closed = { open: false, count: 0 }
  expect(await page.evaluate(() => chrome.runtime.sendMessage('status'))).toEqual(closed)
  expect(await page.evaluate(() => chrome.runtime.sendMessage('parse'))).toBe('A day in Rome')
  expect(await page.evaluate(() => chrome.runtime.sendMessage('status'))).toEqual({
    open: true,
    count: 1,
  })
  await focusNativeWindow(d, d.page)
  await d.open('arc://extensions/?id=' + id)
  await expect(
    d.page.getByText('offscreen · Run a hidden extension page in the background', { exact: true }),
  ).toBeVisible()
  const action = (op: 'options' | 'disable' | 'enable') =>
    d.page.evaluate((args) => window.arc.request('extensions', args), { op, profileId, id })
  await action('disable')
  await expect.poll(() => page.isClosed()).toBe(true)
  await action('enable')
  const opening = d.app.waitForEvent('window')
  await action('options')
  const reopened = await opening
  await expect(reopened.getByText('Notebook settings')).toBeVisible()
  expect(await reopened.evaluate(() => chrome.runtime.sendMessage('status'))).toEqual(closed)
  expect(await reopened.evaluate(() => chrome.runtime.sendMessage('parse'))).toBe('A day in Rome')
  expect(await reopened.evaluate(() => chrome.runtime.sendMessage('close'))).toEqual(closed)
})

test('the tabs permission alone does not grant hidden document access', async ({ desktop: d }) => {
  const page = await notebook(d, false, worker, ['tabs'])
  expect(await page.evaluate(() => typeof chrome.offscreen?.createDocument)).toBe('undefined')
  expect(await page.evaluate(() => chrome.runtime.sendMessage('status'))).toBe('unavailable')
})
