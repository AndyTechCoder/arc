import { test, expect, type Desktop } from './browser'

const example = (d: Desktop, sub = 'news') => d.url.replace('127.0.0.1', sub + '.localhost') + 'filters'
const status = (d: Desktop, selector?: string) =>
  d.guest(
    `(()=>{
  const shown=key=>document.querySelector(key)?.offsetHeight>0
  return {
    ad:shown('.ad--300x250'), cookie:shown('#onetrust-banner-sdk'),
    news:shown('main'), consent:!!window.consent,
    loaded:window.loads, draft:document.querySelector('#draft')?.value
  }
})()`,
    selector,
  )
const regular = {
  ad: false,
  cookie: true,
  news: true,
  consent: false,
  loaded: ['/cookie-notice-demo.js', '/ordinary.js'],
  draft: 'draft',
}
const unblocked = { ...regular, ad: true, loaded: ['/ads/cbr.js', '/_lib/ga.js', ...regular.loaded] }

async function preference(d: Desktop, cookies: boolean, enabled: boolean) {
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('command', { id: 'settings' }))
  const prefs = await next
  await prefs.getByRole('tab', { name: cookies ? 'General' : 'Advanced' }).click()
  const option = prefs.getByRole('switch', {
    name: cookies ? 'Block Cookie Banners' : 'Block common ads and trackers',
  })
  await expect(option).toHaveAttribute('aria-checked', String(!enabled))
  await option.click()
  await expect
    .poll(async () => (await d.snapshot()).settings[cookies ? 'blockCookieBanners' : 'blockAds'])
    .toBe(enabled)
  const handle = await d.app.browserWindow(prefs)
  await handle.evaluate((w) => w.close())
  await handle.dispose()
}

test('EasyList and EasyPrivacy apply to requests, dynamic elements, and individual site exceptions', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(example(d))
  await d.ready('Filter test')
  await expect.poll(() => status(d)).toEqual(regular)
  await d.guest(
    `document.body.insertAdjacentHTML('beforeend','<div id="late" class="ad--leaderboard">Late</div>')`,
  )
  await expect
    .poll(() => d.guest("getComputedStyle(document.querySelector('#late')).display"))
    .toBe('none')
  expect(await d.guest("document.querySelectorAll('style').length")).toBe(0)
  const p = d.page
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  const toggle = p.getByRole('switch', { name: 'Block Ads & Trackers' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  await expect.poll(() => status(d).catch(() => null)).toEqual(unblocked)
  await p.keyboard.press('Escape')
  await d.open(example(d, 'other'))
  await d.ready('Filter test')
  await expect.poll(() => status(d)).toEqual(regular)
  await d.restart()
  await d.open(example(d))
  await d.ready('Filter test')
  await expect.poll(() => status(d)).toEqual(unblocked)
})

test('Block Cookie Banners applies without accepting consent or reloading a draft and follows Peek, Little Arc and private pages', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(example(d))
  await d.ready('Filter test')
  await expect.poll(() => status(d)).toEqual(regular)
  const secondNotice = () => d.guest("document.querySelector('.coksima-consent-wrapper').offsetHeight>0")
  expect(await secondNotice()).toBe(true)
  await d.guest("document.querySelector('input').value='keep it'")
  await preference(d, true, true)
  await expect.poll(() => status(d)).toEqual({ ...regular, cookie: false, draft: 'keep it' })
  await expect.poll(secondNotice).toBe(false)
  const both = { ...regular, cookie: false, loaded: ['/ordinary.js'] }
  await d.guestClick('#link', ['shift'])
  const peek = '.page-frame.visible.peek webview'
  await expect.poll(() => status(d, peek).catch(() => null)).toEqual(both)
  await d.guestKey('Escape', [], peek)
  await expect(d.page.locator(peek)).toHaveCount(0)
  const main = d.page
  for (const mode of ['little', 'incognito'] as const) {
    const next = d.app.waitForEvent('window')
    await main.evaluate((mode) => window.arc.request('openWindow', { mode }), mode)
    d.page = await next
    await d.enter(example(d))
    await d.ready('Filter test')
    await expect.poll(() => status(d)).toEqual(both)
    const handle = await d.app.browserWindow(d.page)
    await handle.evaluate((w) => w.close())
    await handle.dispose()
    d.page = main
  }
  await preference(d, false, false)
  await expect.poll(() => status(d)).toEqual({ ...regular, cookie: false, ad: true, draft: 'keep it' })
  expect(await secondNotice()).toBe(false)
  await preference(d, true, false)
  await expect.poll(secondNotice).toBe(true)
  await expect.poll(() => status(d)).toEqual({ ...regular, ad: true, draft: 'keep it' })
})

test('bare IP addresses skip element hiding', async ({ desktop: d }) => {
  await d.skip()
  await d.open(d.url + 'filters')
  await d.ready('Filter test')
  await expect.poll(() => status(d)).toEqual({ ...regular, ad: true })
})
