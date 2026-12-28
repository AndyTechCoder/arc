import { test, expect } from './browser'
import { focusNativeWindow } from './nativeMenu'
import { notebook } from './notebook'

// Use Chromium's own extension API. Return only whether the result is
// valid so the test never records activity or lock state.
const worker = `
chrome.runtime.onMessage.addListener((_message,_sender,send) => {
  if (!chrome.idle?.queryState) { send('absent'); return }
  chrome.idle.queryState(60, state => send(['active','idle','locked'].includes(state)))
  return true
})`

test('a device activity extension explains its permission and uses the native idle API', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, worker, ['idle'])
  expect(
    await options.evaluate(async () =>
      ['active', 'idle', 'locked'].includes(await chrome.idle.queryState(60)),
    ),
  ).toBe(true)
  expect(await options.evaluate(() => chrome.runtime.sendMessage('test'))).toBe(true)
  const id = new URL(options.url()).hostname
  await focusNativeWindow(d, d.page)
  await d.open('arc://extensions/?id=' + id)
  await expect(
    d.page.getByText('idle · Know when this device is active, idle or locked', { exact: true }),
  ).toBeVisible()
})

test('the tabs permission alone does not give a page or worker access to idle detection', async ({
  desktop: d,
}) => {
  const options = await notebook(d, false, worker, ['tabs'])
  expect(await options.evaluate(() => typeof chrome.idle?.queryState)).toBe('undefined')
  expect(await options.evaluate(() => typeof chrome.power?.requestKeepAwake)).toBe('undefined')
  expect(await options.evaluate(() => chrome.runtime.sendMessage('test'))).toBe('absent')
})

test('only an extension that requests power can hold a wake lock in a page and a worker', async ({
  desktop: d,
}) => {
  const options = await notebook(
    d,
    false,
    `
chrome.runtime.onMessage.addListener((message,sender,send)=>{
  if (!chrome.power?.requestKeepAwake){send(false);return}
  try { chrome.power.requestKeepAwake('system');send(true) } finally { chrome.power.releaseKeepAwake() }
})`,
    ['power'],
  )
  expect(
    await options.evaluate(() => {
      if (!chrome.power?.requestKeepAwake) return false
      try {
        chrome.power.requestKeepAwake('display')
        return true
      } finally {
        chrome.power.releaseKeepAwake()
      }
    }),
  ).toBe(true)
  expect(await options.evaluate(() => chrome.runtime.sendMessage('test'))).toBe(true)
})
