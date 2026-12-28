import { test, expect, mod, type Desktop } from './browser'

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
  await d.open('arc://settings/' + (cookies ? 'privacy' : 'security'))
  const settings = d.page.locator('.web-settings')
  const option = settings.getByRole('switch', {
    name: cookies ? 'Block cookie banners' : 'Block common ads',
    exact: true,
  })
  await expect(option).toHaveAttribute('aria-checked', String(!enabled))
  await option.click()
  await expect
    .poll(async () => (await d.snapshot()).settings[cookies ? 'blockCookieBanners' : 'blockAds'])
    .toBe(enabled)
  await d.page.keyboard.press(mod + '+w')
  await expect(settings).toHaveCount(0)
  await d.ready('Filter test')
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
  await expect(toggle).toHaveAccessibleDescription('The built-in ad blocker is turned on for this site.')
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
  await d.page.locator('.sidebar .address').hover()
  await d.page.locator('.sidebar .site-trigger').click()
  const resume = d.page.getByRole('switch', { name: 'Block Ads & Trackers' })
  await expect(resume).not.toBeChecked()
  await expect(resume).toHaveAccessibleDescription('The built-in ad blocker is disabled for this site.')
  await resume.click()
  await expect.poll(() => status(d).catch(() => null)).toEqual(regular)
  expect((await d.snapshot()).profiles[0].sites[new URL(example(d)).origin]?.blockAds).toBeUndefined()
})

test('Site Control explains why the blocker is unavailable without changing a draft', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(example(d))
  await d.ready('Filter test')
  await d.guest("document.querySelector('#draft').value='keep editing'")
  const prefs = await general(d)
  await prefs.getByRole('button', { name: 'Turn Off All' }).click()
  await expect.poll(() => status(d)).toMatchObject({ ad: true, draft: 'keep editing' })
  await prefs.close()
  const p = d.page
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  const item = p.getByRole('switch', { name: 'Block Ads & Trackers' })
  await expect(item).toBeDisabled()
  await expect(item).not.toBeChecked()
  await item.hover()
  await expect(item).toHaveAttribute(
    'title',
    'The built-in ad blocker is off. You can change this in Settings.',
  )
  await item.click({ force: true })
  expect((await d.snapshot()).profiles[0].sites[new URL(example(d)).origin]?.blockAds).toBeUndefined()
  expect(await status(d)).toMatchObject({ draft: 'keep editing' })
})

test('hiding a late consent banner releases its own scroll lock without making a choice', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(example(d).replace(/filters$/, 'elsewhere'))
  await d.ready('Around Rome')
  await d.guest(`(()=>{
    document.title='Filter test'
    document.body.innerHTML='<main style="min-height:320vh"><input id="draft" value="keep writing"></main>'
    window.decisions=0
    return true
  })()`)
  await preference(d, true, true)
  const status = () =>
    d.guest(`(()=>{
    const body=document.body
    return {visible:!!document.querySelector('[data-notice]')?.getClientRects().length, overflow:getComputedStyle(body).overflowY, consent:window.decisions, draft:document.querySelector('#draft').value }
  })()`)
  const hidden = { visible: false, overflow: 'auto', consent: 0, draft: 'keep writing' }
  await d.guest(`(()=>{
    const sheet=document.createElement('style')
    sheet.textContent="body.didomi-popup-open,body.ot-overflow-hidden,body.payment-open { overflow:hidden!important }"
    document.head.append(sheet)
    document.body.className='didomi-popup-open'
    return true
  })()`)
  expect(await status()).toEqual({ ...hidden, overflow: 'hidden' })
  await d.guest(`(()=>{
    document.body.insertAdjacentHTML('beforeend','<section id="didomi-host"><div id="didomi-notice" data-notice><button>Accept</button></div></section>')
    document.querySelector('[data-notice] button').onclick=()=>window.decisions++
    return true
  })()`)
  await expect.poll(status).toEqual(hidden)
  await d.guestKey('PageDown')
  await expect.poll(() => d.guest('scrollY')).toBeGreaterThan(0)
  await d.guest("document.body.className='payment-open'")
  expect(await status()).toEqual({ ...hidden, overflow: 'hidden' })
  await d.guest("document.body.className='ot-overflow-hidden'")
  expect(await status()).toEqual({ ...hidden, overflow: 'hidden' })
  await d.guest("document.querySelector('[data-notice]').id='onetrust-banner-sdk'")
  await expect.poll(status).toEqual(hidden)
  await d.guest(
    "document.body.insertAdjacentHTML('beforeend','<dialog>Payment</dialog>');document.querySelector('dialog').showModal();true",
  )
  await expect.poll(status).toEqual({ ...hidden, overflow: 'hidden' })
  await d.guest("document.querySelector('dialog').close();true")
  await expect.poll(status).toEqual(hidden)
  await d.guest(
    "document.body.insertAdjacentHTML('beforeend','<section id=onetrust-pc-sdk>Privacy choices</section>');true",
  )
  await expect.poll(status).toEqual({ ...hidden, overflow: 'hidden' })
  await d.guest("document.getElementById('onetrust-pc-sdk').hidden=true")
  await expect.poll(status).toEqual(hidden)
  await preference(d, true, false)
  await expect.poll(status).toEqual({ ...hidden, visible: true, overflow: 'hidden' })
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
    const handle = await d.app.browserWindow(d.page)
    await expect.poll(() => handle.evaluate((w) => w.isVisible() && w.isFocused())).toBe(true)
    await d.enter(example(d))
    await d.ready('Filter test')
    await expect.poll(() => status(d)).toEqual(both)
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

async function general(d: Desktop) {
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'settings', section: 'General' }))
  const p = await next
  await expect(p.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true')
  await p.evaluate(async () => {
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations().map((a) => a.finished))
  })
  return p
}

test('General keeps advertising, tracking and cookie filters independent without discarding an edit', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(example(d))
  await d.ready('Filter test')
  await expect.poll(() => status(d)).toEqual(regular)
  await d.guest("document.querySelector('#draft').value='keep my work'")
  const p = await general(d)
  const card = p.locator('.blocker-card')
  expect(await card.boundingBox()).toEqual({ x: 64, y: 287, width: 556, height: 200 })
  const ads = card.getByRole('switch', { name: 'Block Ads' })
  const trackers = card.getByRole('switch', { name: 'Block Trackers' })
  const cookies = card.getByRole('switch', { name: 'Block Cookie Banners' })
  expect(await ads.boundingBox()).toEqual({ x: 574, y: 342, width: 36, height: 16 })
  expect(await trackers.boundingBox()).toMatchObject({ y: 379 })
  expect(await cookies.boundingBox()).toMatchObject({ y: 416 })
  await expect(ads).toBeChecked()
  await expect(trackers).toBeChecked()
  await expect(cookies).not.toBeChecked()
  await card.getByRole('button', { name: 'About blocking cookie banners' }).click()
  await expect(p.getByRole('dialog')).toContainText('may cause pages to load incorrectly')
  await p.keyboard.press('Escape')
  await ads.click()
  await expect.poll(() => status(d)).toEqual({ ...regular, ad: true, draft: 'keep my work' })
  const resources = async () =>
    d.guest(`(async()=>{
    const requests = ['/ads/cbr.js','/_lib/ga.js','/cookie-notice-demo.js','/ordinary.js']
    return Promise.all(requests.map(async path=>{
      const script=document.createElement('script')
      return new Promise(resolve=>{
        script.onload=()=>resolve(true)
        script.onerror=()=>resolve(false)
        script.src=path
        document.body.appendChild(script)
      })
    }))
  })()`)
  expect(await resources()).toEqual([true, false, true, true])
  await ads.click()
  await trackers.click()
  await cookies.click()
  await expect
    .poll(() => status(d))
    .toMatchObject({ ad: false, cookie: false, draft: 'keep my work', consent: false })
  expect(await resources()).toEqual([false, true, false, true])
  await card.getByRole('button', { name: 'Turn Off All' }).click()
  await expect.poll(() => status(d)).toMatchObject({ ad: true, cookie: true, draft: 'keep my work' })
  expect(await resources()).toEqual([true, true, true, true])
  await card.getByRole('button', { name: 'Turn On All' }).click()
  await expect.poll(() => status(d)).toMatchObject({ ad: false, cookie: false, draft: 'keep my work' })
  expect(await resources()).toEqual([false, false, false, true])
  await p.screenshot({ path: info.outputPath('all-filters.png') })
  await p.getByRole('button', { name: 'Ad Block Settings…' }).click()
  const dialog = p.getByRole('dialog', { name: 'Advanced Ad Block Settings' })
  await expect(dialog.getByRole('checkbox')).toHaveCount(45)
  await p.screenshot({ path: info.outputPath('ad-block-settings.png'), animations: 'disabled' })
  await dialog.getByRole('checkbox', { name: 'AdGuard – Cookie Notices', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'CookieMonster by Fanboy' }).click()
  await dialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(cookies).not.toBeChecked()
  await expect.poll(() => status(d)).toMatchObject({ ad: false, cookie: true, draft: 'keep my work' })
  await cookies.click()
  await expect.poll(() => status(d)).toMatchObject({ ad: false, cookie: false, draft: 'keep my work' })
  await p.close()
  await d.restart()
  await d.open(example(d))
  await d.ready('Filter test')
  await expect.poll(() => status(d)).toEqual({ ...regular, cookie: false, loaded: ['/ordinary.js'] })
})

test('downloaded rules require a choice, survive failed updates and restart, and can be removed locally', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(example(d))
  await d.ready('Filter test')
  const marker = "document.querySelector('.postcard-sponsor')?.offsetHeight"
  const addSponsor = () =>
    d.guest(
      `document.body.insertAdjacentHTML('beforeend','<aside class="postcard-sponsor">Offer</aside>')`,
    )
  await addSponsor()
  await expect.poll(() => d.guest<number>(marker)).toBeGreaterThan(0)
  await d.app.evaluate(({ net }) => {
    const calls: { url: string; credentials?: string; redirect?: string }[] = []
    Object.assign(net, { filterCalls: calls })
    const list =
      '[Adblock Plus 2.0]\n##.postcard-sponsor\n/ordinary.js$script\nnews.localhost##+js(set, bad, true)'
    const handler: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), credentials: init?.credentials, redirect: init?.redirect })
      return calls.length === 1
        ? new Response(list)
        : new Response('<html>Publisher unavailable</html>', { status: 503 })
    }
    Object.assign(net, { fetch: handler })
    globalThis.fetch = handler
  })
  const calls = () => d.app.evaluate(({ net }) => Reflect.get(net, 'filterCalls'))
  const p = await general(d)
  await p.getByRole('button', { name: 'Ad Block Settings…' }).click()
  const dialog = p.getByRole('dialog', { name: 'Advanced Ad Block Settings' })
  const check = dialog.getByRole('checkbox', { name: 'EasyList Germany', exact: true })
  await check.click()
  await expect(dialog).toContainText('easylist.to')
  await p.screenshot({ path: info.outputPath('list-consent.png'), animations: 'disabled' })
  expect(await calls()).toEqual([])
  await dialog.getByRole('button', { name: 'Back to lists' }).click()
  await expect(check).not.toBeChecked()
  await check.click()
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  await expect(check).toBeChecked({ timeout: 12000 })
  expect(await calls()).toEqual([
    {
      url: 'https://easylist.to/easylistgermany/easylistgermany.txt',
      credentials: 'omit',
      redirect: 'error',
    },
  ])
  await expect.poll(() => d.guest(marker)).toBe(0)
  await dialog.getByRole('button', { name: 'Update EasyList Germany' }).click()
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('existing rules')
  expect(await d.guest(marker)).toBe(0)
  await p.close()
  await d.restart()
  await d.open(example(d))
  await d.ready('Filter test')
  await addSponsor()
  await expect.poll(() => d.guest(marker)).toBe(0)
  await expect.poll(() => status(d)).toEqual({ ...regular, loaded: ['/cookie-notice-demo.js'] })
  expect(await d.guest('!!window.bad')).toBe(false)
  const next = await general(d)
  await next.getByRole('button', { name: 'Ad Block Settings…' }).click()
  const saved = next.getByRole('checkbox', { name: 'EasyList Germany', exact: true })
  await expect(saved).toBeChecked()
  await saved.click()
  await expect.poll(() => d.guest<number>(marker)).toBeGreaterThan(0)
  await next.getByRole('button', { name: 'Remove download for EasyList Germany' }).click()
  await expect(next.getByRole('button', { name: 'Download EasyList Germany' })).toBeVisible()
  await expect
    .poll(() => next.evaluate(() => window.arc.request('filterStorage', { op: 'list' })))
    .toEqual({})
})
