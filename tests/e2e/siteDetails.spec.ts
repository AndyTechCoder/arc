import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openSiteCard, secureSite, serveSites } from './siteOrigin'
import { createWorkspace, newProfile } from '../../src/shared/workspace'
import { originalBoostEdits } from '../../src/shared/boost'
import { THEMES } from '../../src/shared/themes'
import { test, expect } from './browser'
import { applicationAction, pick } from './nativeMenu'
import { siteSettingsEntry } from '../../src/shared/browserSettings'

test('All Site Settings opens the current origin in a Peek and preserves the page underneath', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await serveSites(d)
  await d.open(secureSite + '?private=example#selection')
  await d.ready('A postcard from Rome')
  await d.guest(
    'document.cookie="session_test=one";localStorage.setItem("sample","saved");window.pageMarker=14',
  )
  const { origin, host } = new URL(secureSite)
  const card = p.locator('.site-card')
  const details = p.locator('.peek .ws-site-details')
  const start = (await d.snapshot()).spaces[0]
  const preferences = async () => (await d.snapshot()).profiles[0].sites[origin]
  await openSiteCard(d)
  await card.locator('.site-preferences h3').hover()
  const more = card.getByRole('button', { name: 'All Site Settings' })
  await expect(more).toHaveCSS('opacity', '1')
  await d.snap(info.outputPath('site-hover-more.png'))
  await more.click()
  await expect(details).toBeVisible()
  await expect(p.locator('.peek .ws-toprow h2')).toHaveText(host)
  await expect(details.getByRole('status')).toHaveText(/^([1-9][\d.]* [KMG]?B · )?1 cookie$/)
  await expect(details).not.toContainText('session_test')
  await expect(details).not.toContainText('private=')
  await d.snap(info.outputPath('site-details.png'))
  expect((await d.snapshot()).spaces[0].today).toEqual(start.today)
  await details.getByLabel('Camera').selectOption('deny')
  await expect.poll(async () => (await preferences())?.permissions?.['media:video']).toBe('deny')
  await p.getByRole('button', { name: 'Close Peek' }).click()
  await expect(details).toHaveCount(0)
  expect(await d.guest('window.pageMarker')).toBe(14)
  await openSiteCard(d)
  await card.getByRole('switch', { name: 'Automatic Picture-In-Picture' }).click()
  await pick(
    d,
    card.getByRole('button', { name: 'More', exact: true }),
    ['All Site Settings…'],
    false,
    'left',
  )
  await expect(details.getByLabel('Camera')).toHaveValue('deny')
  const reset = details.getByRole('button', { name: 'Reset permissions' })
  await reset.click()
  const modal = p.locator('.peek .web-settings').getByRole('dialog')
  await modal.getByText('Cancel').click()
  await expect(details.getByLabel('Camera')).toHaveValue('deny')
  await reset.click()
  await modal.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(details.getByLabel('Camera')).toHaveValue('default')
  await expect.poll(async () => (await preferences())?.pictureInPicture).toBe(false)
  const clear = details.getByRole('button', { name: 'Delete data' })
  await clear.click()
  await modal.getByText('Cancel').click()
  await expect(details.getByRole('status')).toContainText('1 cookie')
  await clear.click()
  await modal.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(details.getByRole('status')).toHaveText('No measured usage')
  await p.getByRole('button', { name: 'Back to All sites' }).click()
  await expect(p.locator('.peek .web-settings')).toHaveAttribute('data-route', 'content/all')
  await p.getByRole('button', { name: 'Close Peek' }).click()
  await expect
    .poll(() => d.guest('[window.pageMarker,document.cookie,localStorage.getItem("sample")]'))
    .toEqual([14, '', null])
  await d.open(siteSettingsEntry(origin).url)
  await expect(p.locator('.page-frame.active .ws-site-details')).toBeVisible()
  await expect(p.locator('.page-frame.active .site-usage').getByRole('status')).toHaveText(
    'No measured usage',
  )
})

test('site content preferences separate scripts and images, preserve page policy, and leave other sites alone', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const url = d.url + 'content-sample'
  await d.open(url)
  await d.ready('Document rules')
  const read = () =>
    d
      .guest(
        `({
    style:getComputedStyle(document.body).color==='rgb(244, 55, 66)',
    scripts:window.loads??[],
    images:Array.from(document.images,i=>i.naturalWidth),
    ready:document.readyState
  })`,
      )
      .catch(() => null)
  const loaded = { style: false, scripts: ['inline', '/ordinary.js'], images: [1, 1], ready: 'complete' }
  await expect.poll(read).toEqual(loaded)
  const details = p.locator('.peek .ws-site-details')
  const edit = async (choices: Record<string, string>) => {
    await p.getByLabel('Site Settings', { exact: true }).click()
    await p.locator('.site-card .site-preferences h3').hover()
    await p.getByLabel('All Site Settings', { exact: true }).click()
    await expect(details).toBeVisible()
    for (const [label, value] of Object.entries(choices))
      await details.getByLabel(label, { exact: true }).selectOption(value)
    if (choices.JavaScript === 'deny') await d.snap(info.outputPath('site-reload.png'))
    await details.getByRole('button', { name: 'Reload', exact: true }).click()
    await expect(details).toHaveCount(0)
  }
  await edit({ JavaScript: 'deny', 'Pop-ups and redirects': 'deny' })
  await expect.poll(read).toEqual({ ...loaded, scripts: [] })
  await edit({ Images: 'deny', JavaScript: 'allow' })
  await expect.poll(read).toEqual({ ...loaded, images: [0, 0] })
  expect(await d.guest("window.open('/next','new','width=430,height=220')===null")).toBe(true)
  await d.open(url.replace('127.0.0.1', 'localhost'))
  await d.ready('Document rules')
  await expect.poll(read).toEqual(loaded)
  expect((await d.snapshot()).profiles[0].sites[new URL(url).origin].permissions).toMatchObject({
    images: 'deny',
    javascript: 'allow',
    popups: 'deny',
  })
})

test('Site Control fits two Boosts and three settings below the same arrow, with press feedback and readable titles', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  data.settings.appearance = 'dark'
  data.settings.sidebarWidth = 264
  data.spaces[0].theme = {
    ...THEMES.Graphite,
    appearance: 'dark',
    material: 'dark',
    colors: ['#323134', '#493d6b'],
    intensity: 1,
  }
  data.boosts = ['Increase width of comments', 'Show pending required approvals'].map((name, i) => ({
    name,
    id: 'boost-' + i,
    profileId: data.profiles[0].id,
    host: new URL(secureSite).hostname,
    enabled: i === 1,
    brightness: 100,
    saturation: 100,
    contrast: 100,
    hue: 0,
    size: 100,
    invert: false,
    font: '',
    case: 'none',
    hidden: [],
    css: '',
    js: '',
    jsEnabled: false,
  }))
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open(await serveSites(d))
  await d.ready('Hotel de Russie')
  await d.guest("document.body.style.backgroundColor='#0d1115'")
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const current = Number(await grip.getAttribute('aria-valuenow'))
  if (current !== 264) {
    const r = (await grip.boundingBox())!
    const x = r.x + r.width / 2
    await p.mouse.move(x, 155)
    await p.mouse.down()
    await p.mouse.move(x + 264 - current, 155, { steps: 4 })
    await p.mouse.up()
  }
  await expect(p.locator('.sidebar')).toHaveCSS('width', '264px')
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  const card = p.locator('.site-card')
  const rows = card.locator('.site-setting')
  await expect(rows).toHaveCount(5)
  await p.mouse.move(810, 380)
  await d.snap(info.outputPath('site-two-boosts.png'))
  const box = (await card.boundingBox())!
  await card.evaluate((card) => {
    const layer = document.createElement('div')
    layer.id = 'zoomed'
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;display:flex'
    const clone = (side:string) => {
      const holder = document.createElement('div')
      holder.className='mac '+side
      holder.style.cssText='padding:16px;flex-shrink:0;zoom:2;background:'+(side==='dark'?'#383839':'#f1f1f2')
      const panel = document.createElement('div')
      panel.className='popover site-card'
      panel.style.cssText='margin:0;padding:10px;width:236px;min-width:236px;max-width:236px;position:relative;inset:0;animation:none'
      for (const q of ['.site-tools','.site-preferences .site-settings','footer']) {
        for(const row of card.querySelectorAll(q)){
          const copy = row.cloneNode(true) as HTMLElement
          copy.style.marginTop='0'
          panel.appendChild(copy)
        }
      }
      holder.appendChild(panel)
      layer.appendChild(holder)
    }
    clone('dark')
    clone('light')
    document.body.appendChild(layer)
    console.log('zoom')
  })
  console.log('site computed',await card.locator('strong,small,.site-lock').evaluateAll(ns=>ns.map(n=>[n.tagName,getComputedStyle(n).fontWeight,getComputedStyle(n).letterSpacing,n.closest('.mac')?.tagName])))
  console.log('zoom rectangles',await p.evaluate(()=>Array.from(document.querySelectorAll('#zoomed .dark :is(.icon-btn,.site-setting>i,footer button,[data-system-symbol])'),el=> {
    const {x,y,width,height}=el.getBoundingClientRect()
    return [el.getAttribute('data-system-symbol')||el.tagName,x,y,width,height]
  })))
  await p.screenshot({path:info.outputPath('site-zoomed.png')})
  await p.evaluate(()=>document.querySelector('#zoomed')?.remove())
  expect(box).toMatchObject({ width: 236, height: 458 })
  const geometry = (selector: string) =>
    card.locator(selector).evaluateAll(
      (elements, box) =>
        elements.map((el) => {
          const rect = el.getBoundingClientRect()
          return [rect.x - box.x, rect.y - box.y, rect.width, rect.height]
        }),
      box,
    )
  expect(await geometry('.site-tools button')).toEqual([10, 66, 122, 178].map((x) => [x, 10, 48, 32]))
  // Compare artwork independently of the 48 × 32 hit targets. New
  // Boost and Full Page keep the same centers at either display scale.
  expect(await geometry('.site-tools :is(button:nth-child(2), button:nth-child(4)) > svg')).toEqual([
    [81, 17, 18, 18],
    [194.5, 17, 15, 18],
  ])
  const nativeTools = await geometry('.site-tools [data-system-symbol]')
  if (nativeTools.length) {
    expect(nativeTools).toEqual([
      [27, 16.75, 14, 17.5],
      [136.25, 18.5, 19.5, 15],
    ])
  }
  expect(await geometry('.site-grid button')).toEqual([[10, 79, 48, 32]])
  expect(await geometry('.site-settings .site-setting')).toEqual(
    [271, 314, 357].map((y) => [10, y, 208, 33]),
  )
  expect(await geometry('.site-setting i')).toEqual(
    [153.5, 196.5, 271.5, 314.5, 357.5].map((y) => [10, y, 32, 32]),
  )
  expect(await geometry('footer button')).toEqual([
    [10, 416, 82, 32],
    [194, 416, 32, 32],
  ])
  // In the recording the pointer crosses all four tools in reverse order.
  // They grow about 0.8 pt around a steady center without tinting the fill.
  const tools = card.locator('.site-tools button')
  for (const i of [3, 2, 1, 0]) {
    const tool = tools.nth(i)
    const rest = (await tool.boundingBox())!
    const paint = await tool.evaluate((element) => getComputedStyle(element).backgroundImage)
    await tool.hover()
    const over = (await tool.boundingBox())!
    expect(over.width).toBeCloseTo(48.8, 1)
    expect(over.height).toBeCloseTo(32 * (48.8 / 48), 1)
    expect(over.x + over.width / 2).toBeCloseTo(rest.x + 24, 2)
    expect(over.y + over.height / 2).toBeCloseTo(rest.y + 16, 2)
    await expect(tool).toHaveCSS('background-image', paint)
    await expect(tool).toHaveCSS('filter', 'none')
    if (i === 2) await d.snap(info.outputPath('site-camera-hover.png'))
  }
  await p.mouse.down()
  expect((await tools.first().boundingBox())!.width).toBeCloseTo(47.2, 1)
  await p.mouse.move(box.x + 82, box.y + 46)
  await p.mouse.up()
  expect(await geometry('.site-tools button')).toEqual([10, 66, 122, 178].map((x) => [x, 10, 48, 32]))
  const title = rows.last().locator('strong')
  await expect(title).toHaveText('Automatic Picture-In-Picture')
  expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  await expect(title).toHaveCSS('text-overflow', 'ellipsis')
  const boost = card.locator('.boost-site-row').first()
  const dots = boost.locator('em')
  const icon = boost.locator('i')
  await expect(icon).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.28)')
  for (const row of [boost, rows.last()]) {
    await expect(row.locator('small')).toHaveCSS('color', 'rgba(255, 255, 255, 0.47)')
  }
  await expect(icon).toHaveCSS('mask-composite', 'subtract, subtract')
  const edge = (await dots.boundingBox())!.x
  const label = boost.locator('strong')
  expect((await label.boundingBox())!.width).toBe(176)
  await boost.locator('.icon-btn').hover()
  await expect(boost.locator('.icon-btn')).toHaveCSS('opacity', '1')
  await expect.poll(async () => (await icon.boundingBox())!.width).toBeCloseTo(32.8, 1)
  await expect.poll(async () => edge - (await dots.boundingBox())!.x).toBeGreaterThan(20)
  await expect(dots).toHaveCSS('transition-duration', '0.1s, 0.1s')
  await d.snap(info.outputPath('site-edit-boost.png'))
  const dev = rows.nth(2)
  await expect(dev.locator('i')).toHaveCSS('mask-composite', 'subtract, subtract')
  const hover = card.getByLabel('All Site Settings')
  await expect(hover).toHaveCSS('opacity', '0')
  await dev.hover()
  await expect(hover).toHaveCSS('opacity', '1')
  await expect.poll(async () => (await dots.boundingBox())!.x).toBeCloseTo(edge, 1)
  await expect.poll(async () => (await dev.locator('i').boundingBox())!.width).toBeCloseTo(32.8, 1)
  const secure = card.getByRole('button', { name: 'Secure', exact: true })
  await secure.hover()
  await expect(secure).toHaveCSS('transition-property', 'background-color')
  await expect(secure).toHaveCSS('transition-duration', '0.1s')
  await expect(hover).toHaveCSS('opacity', '0')
  await expect.poll(async () => (await secure.boundingBox())!.width).toBeCloseTo(83, 1)
  const more = card.getByRole('button', { name: 'More', exact: true })
  await more.hover()
  await expect.poll(async () => (await more.boundingBox())!.width).toBeCloseTo(33, 1)
  await p.mouse.down()
  await expect.poll(async () => (await more.boundingBox())!.width).toBeCloseTo(31, 1)
  await p.mouse.move(box.x + 155, box.y + 435)
  await p.mouse.up()
  await secure.hover()
  const alpha = () =>
    secure.evaluate((el) => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = getComputedStyle(el).backgroundColor
      ctx.fillRect(0, 0, 1, 1)
      return ctx.getImageData(0, 0, 1, 1).data[3] / 255
    })
  expect(await alpha()).toBeCloseTo(0.058, 2)
  await p.mouse.down()
  await expect.poll(async () => (await secure.boundingBox())!.width).toBeCloseTo(81, 1)
  await expect.poll(alpha).toBeCloseTo(0.143, 2)
  await p.mouse.up()
  await expect(card.locator('.site-security')).toContainText('Connection is secure')
  await card.getByLabel('Back to Site Controls').click()
  await expect(card.getByRole('switch', { name: 'Block Ads & Trackers' })).toBeVisible()
  const switches = card.locator('.boost-site-row [role=switch]')
  await expect(switches.nth(1)).toBeChecked()
  await switches.first().click()
  await expect(switches.first()).toBeChecked()
  await expect(switches.nth(1)).not.toBeChecked()
  await expect.poll(async () => (await d.snapshot()).boosts.map((b) => b.enabled)).toEqual([true, false])
  await switches.nth(1).click()
  await expect(switches.first()).not.toBeChecked()
  await expect(switches.nth(1)).toBeChecked()
  await card.getByLabel('Edit Increase width of comments').click()
  await p.getByLabel('Invert lightness').click()
  const designs = async () =>
    (await d.snapshot()).boosts.map(({ enabled, invert }) => ({ enabled, invert }))
  // Previewing the first design must leave the active one enabled.
  await expect.poll(designs).toEqual([
    { enabled: false, invert: true },
    { enabled: true, invert: false },
  ])
  await p.locator('.boost-editor').getByLabel('Undo', { exact: true }).click()
  await expect.poll(designs).toEqual([
    { enabled: false, invert: false },
    { enabled: true, invert: false },
  ])
  await p.keyboard.press('Escape')
  await expect(p.locator('.boost-editor')).toBeHidden()
  await p.evaluate(() => window.arc.request('command', { id: 'boost' }))
  await expect(p.locator('.boost-title')).toContainText('Show pending required approvals')
})

test('Site Control grows from the tip and a dismissed copy cannot take focus or a click', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const address = p.locator('.sidebar .address')
  const trigger = address.locator('.site-trigger')
  await address.hover()
  const card = p.locator('.site-card:not(.site-departure)')
  const leaving = p.locator('.site-departure')
  const freeze = async (selector: string) => {
    await p.evaluate((selector) => {
      const observer = new MutationObserver(() => {
        const el = document.querySelector<HTMLElement>(selector)
        if (!el || getComputedStyle(el).visibility !== 'visible') return
        const animations = el.getAnimations({ subtree: true })
        if (!animations.length) return
        observer.disconnect()
        for (const a of animations) {
          a.pause()
          a.currentTime = 0
        }
        el.dataset.sample = 'paused'
      })
      observer.observe(document.querySelector('.app')!, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['style'],
      })
    }, selector)
  }
  await freeze('.site-card:not(.site-departure)')
  await trigger.click()
  await expect(card).toHaveAttribute('data-sample', 'paused')
  const sample = async (t: number) =>
    card.evaluate((el, t) => {
      el.getAnimations({ subtree: true }).forEach((a) => {
        a.currentTime = t
      })
      const r = el.getBoundingClientRect()
      return {
        scale: r.width / 236,
        x: r.x + r.width / 2,
        y: r.y - (r.width / 236) * 11,
        alpha: parseFloat(getComputedStyle(el.querySelector('.site-card-content')!).opacity),
      }
    }, t)
  const first = await sample(75)
  expect(first.scale).toBeCloseTo(0.511, 2)
  expect(first.alpha).toBeCloseTo(0.506, 2)
  const mid = await sample(151)
  expect(mid.scale).toBeCloseTo(0.912, 2)
  expect(mid.x).toBeCloseTo(first.x, 2)
  expect(mid.y).toBeCloseTo(first.y, 2)
  await d.snap(info.outputPath('site-opening.png'))
  const peak = await sample(258)
  expect(peak.scale).toBeCloseTo(1.015, 3)
  await card.evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.finish()))
  await freeze('.site-departure')
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect(leaving).toHaveAttribute('inert', '')
  await expect(leaving).toHaveCSS('pointer-events', 'none')
  await expect(leaving).toHaveAttribute('aria-hidden', 'true')
  expect(
    await leaving.evaluate((el) => {
      el.getAnimations({ subtree: true }).forEach((a) => {
        a.currentTime = 92
      })
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }),
  ).toBe(false)
  await d.snap(info.outputPath('site-departing.png'))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await address.hover()
  await trigger.click()
  await expect(card).toBeVisible()
  await expect(leaving).toHaveCount(0)
  await expect(card).toHaveCSS('transform', 'none')
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect(leaving).toHaveCount(0)
})

test('Apps on device and Local network keep separate defaults and exact origin exceptions', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const origin = 'https://studio.example:8443'
  const web = d.page.locator('.web-settings')
  await d.open('arc://settings/content/loopbackNetwork')
  await expect(web.getByRole('heading', { name: 'Apps on device' })).toBeVisible()
  await web
    .getByRole('radio', { name: "Don't allow sites to access other apps and services on this device" })
    .check()
  await web.getByRole('button', { name: 'Add blocked site' }).click()
  const form = web.locator('form')
  await form.getByLabel('Site').fill(origin)
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(web.getByLabel('Permission for ' + origin)).toHaveAccessibleDescription(
    /^Not allowed to /,
  )
  await d.snap(info.outputPath('apps-on-device.png'))
  await d.open('arc://settings/content/localNetwork')
  await expect(
    web.getByRole('radio', { name: 'Sites can ask to access other devices on your local network' }),
  ).toBeChecked()
  await expect(web.getByLabel('Permission for ' + origin)).toHaveCount(0)
  await d.open(siteSettingsEntry(origin).url)
  const choices = d.page.locator('.ws-site-details')
  await expect(choices.getByLabel('Apps on device')).toHaveValue('deny')
  await expect(choices.getByLabel('Local network')).toHaveValue('default')
  await choices.getByLabel('Apps on device').selectOption('default')
  await choices.getByLabel('Local network').selectOption('deny')
  const profile = (await d.snapshot()).profiles[0]
  expect(profile.blockedPermissions).toEqual(['loopback-network'])
  expect(profile.sites[origin]?.permissions).toEqual({ 'local-network': 'deny' })
})

test('a site pattern blocks an entire host family and an exact site can opt back in', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const web = p.locator('.web-settings')
  const url = d.url.replace('127.0.0.1', 'localhost') + 'content-sample'
  const origin = new URL(url).origin
  const setting = 'arc://settings/content/javascript'
  const pattern = 'http://[*.]localhost:*'
  await d.open(setting)
  await web.getByRole('button', { name: 'Add blocked site' }).click()
  const form = web.locator('form')
  await form.getByLabel('Site').fill('http://[*.]localhost/one')
  await expect(form.getByRole('button', { name: 'Add' })).toBeDisabled()
  await expect(form.getByRole('alert')).toContainText('pattern')
  await form.getByLabel('Site').fill('http://[*.]localhost')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(
    web.getByRole('button', { name: 'More actions for ' + pattern, exact: true }),
  ).toBeVisible()
  expect((await d.snapshot()).profiles[0].blockedSitePatterns).toEqual({ [pattern]: ['javascript'] })
  await web.getByRole('button', { name: 'Add allowed site' }).click()
  await form.getByLabel('Site').fill(pattern)
  await expect(form.getByRole('button', { name: 'Add' })).toBeDisabled()
  await expect(form.getByRole('alert')).toContainText('single site')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await d.snap(info.outputPath('site-pattern.png'))
  await d.open('arc://settings/content/all')
  await web.getByRole('searchbox', { name: 'Filter sites on page' }).fill('localhost')
  await web.getByRole('button', { name: pattern, exact: true }).click()
  await expect(web.getByRole('button', { name: 'Remove block for JavaScript' })).toBeVisible()
  const check = async (target: string, allowed: boolean) => {
    await d.open(target)
    await d.ready('Document rules')
    // Opening the exact URL again can select the previous, still live
    // tab. Its document policy lasts until the next navigation.
    if (allowed) await d.guest('location.reload()')
    await expect
      .poll(() =>
        d.guest('document.readyState === "complete" && (window.loads ?? [])').catch(() => null),
      )
      .toEqual(allowed ? ['inline', '/ordinary.js'] : [])
  }
  await check(url, false)
  await check(d.url + 'content-sample', true)
  const details = p.locator('.ws-site-details')
  await d.open(siteSettingsEntry(origin).url)
  await expect(details.getByText('Blocked by ' + pattern)).toBeVisible()
  const js = details.getByLabel('JavaScript', { exact: true })
  await expect(js).toHaveValue('default')
  await expect(js.locator('option:checked')).toHaveText('Block (site rule)')
  await js.selectOption('allow')
  await expect(details.getByText('Blocked by ' + pattern)).toHaveCount(0)
  await check(url, true)
  await d.open(siteSettingsEntry(origin).url)
  await js.selectOption('default')
  await expect(details.getByText('Blocked by ' + pattern)).toBeVisible()
  await d.open(setting)
  await web.getByRole('button', { name: 'More actions for ' + pattern, exact: true }).click()
  await web.getByRole('menuitem', { name: 'Remove' }).click()
  await expect(
    web.getByRole('button', { name: 'More actions for ' + pattern, exact: true }),
  ).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].blockedSitePatterns).toBeUndefined()
  await check(url, true)
})

test('Site Control follows Peek Boosts, previews a disabled design and returns to the underlying host', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const profileId = data.profiles[0].id
  data.boosts = ['Hotel reader', 'Studio print', 'Studio reading'].map((name, i) => ({
    ...originalBoostEdits(),
    id: 'design-' + i,
    profileId,
    host: i ? 'studio.example' : 'hotel.example',
    enabled: i !== 2,
    name,
    css: 'body { --my-design: ' + i + ' !important }',
  }))
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open(await serveSites(d))
  await d.ready('Hotel de Russie')
  const p = d.page
  const design = (target = '.page-frame.active webview') =>
    d.guest("getComputedStyle(document.body).getPropertyValue('--my-design').trim()", target)
  await expect.poll(() => design()).toBe('0')
  await d.guest(
    `document.body.insertAdjacentHTML('beforeend','<a id="studio" href="https://studio.example/?preview">Preview Studio</a>');true`,
  )
  await d.guestClick('#studio', ['shift'])
  await d.ready('A postcard from Rome')
  const preview = p.locator('.page-frame.peek')
  await expect(preview).toBeVisible()
  await expect.poll(() => design()).toBe('1')
  await openSiteCard(d)
  const card = p.locator('.site-card:not(.site-departure)')
  const studio = card.locator('.boost-site-row')
  await expect(studio.locator('strong span')).toHaveText(['Studio print', 'Studio reading'])
  await expect(p.locator('.sidebar .boosted-site')).toBeVisible()
  await d.snap(info.outputPath('site-boost-peek.png'))
  await studio.first().getByRole('switch').click()
  await expect.poll(() => design()).toBe('')
  await expect(p.locator('.sidebar .boosted-site')).toHaveCount(0)
  await studio.first().getByRole('switch').click()
  await expect.poll(() => design()).toBe('1')
  await studio.last().hover()
  await card.getByLabel('Edit Studio reading').click()
  await expect(p.locator('.boost-title')).toContainText('Studio reading')
  const tools = p.locator('.peek-tools')
  const column = (await tools.boundingBox())!
  const editor = p.locator('.boost-editor')
  const position = (await editor.boundingBox())!
  expect(position.x + position.width).toBeLessThan(column.x - 8)
  await expect(editor.getByRole('button', { name: 'Code', exact: true })).toBeInViewport({ ratio: 1 })
  for (const button of await tools.getByRole('button').all()) await button.click({ trial: true })
  await expect.poll(() => design()).toBe('2')
  await expect.poll(() => design('.page-frame:not(.peek).visible webview')).toBe('0')
  await d.snap(info.outputPath('studio-preview-boost.png'))
  await editor.getByLabel('Advanced color controls').click()
  await expect(editor.locator('.advanced-colors')).toBeInViewport({ ratio: 1 })
  await p.keyboard.press('Escape')
  await expect(editor.locator('.advanced-colors')).toBeHidden()
  await p.keyboard.press('Escape')
  await expect(p.locator('.boost-editor')).toBeHidden()
  await expect.poll(() => design()).toBe('1')
  await p.keyboard.press('Escape')
  await d.ready('Hotel de Russie')
  await expect.poll(() => design()).toBe('0')
  await openSiteCard(d)
  await expect(studio.locator('strong span')).toHaveText(['Hotel reader'])
  expect((await d.snapshot()).boosts.map((b) => b.enabled)).toEqual([true, true, false])
})

test('Site Details can measure quota after closing the site and restarting without opening it', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const origin = new URL(d.url).origin
  await d.guest(`(async()=>{
    const cache=await caches.open('trip')
    await cache.put('/entry',new Response(new Uint8Array(64*1024)))
    return true
  })()`)
  await applicationAction(d, 'close')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(0)
  await d.restart()
  const targets = () =>
    d.app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .map((w) => w.id)
        .sort(),
    )
  const visits = await d.app.evaluateHandle(({ app }) => {
    const urls: string[] = []
    app.on('web-contents-created', (_, wc) => {
      wc.on('did-start-navigation', ({ url }) => {
        if (/^https?:/.test(url)) urls.push(url)
      })
    })
    return urls
  })
  const before = await targets()
  await d.open(siteSettingsEntry(origin).url)
  const details = d.page.locator('.page-frame.active .ws-site-details')
  await expect(details.getByRole('status')).toHaveText(/^[1-9][\d.]* KB$/)
  await d.snap(info.outputPath('site-storage-closed.png'))
  await expect.poll(targets).toEqual(before)
  await details.getByRole('button', { name: 'Delete data' }).click()
  await d.page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(details.getByRole('status')).toHaveText('No measured usage')
  await expect.poll(targets).toEqual(before)
  expect(await visits.jsonValue()).toEqual([])
  await visits.dispose()

  // Keep the Settings page alive in the background. Coming back to that
  // tab should refresh its totals even if the window never lost focus.
  const tabs = d.page.locator('.side-row.tab')
  await tabs.filter({ hasText: 'Getting Started' }).click()
  await expect(details).toHaveCount(0)
  const profileId = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(
    ({ session }, { profileId, origin }) =>
      session
        .fromPartition('persist:arc-' + profileId)
        .cookies.set({ url: origin, name: 'return', value: 'sample' }),
    { profileId, origin },
  )
  await tabs.filter({ hasText: new URL(origin).host }).click()
  await expect(details.getByRole('status')).toHaveText('1 cookie')
})

test('Site Details respects the selected Profile while the original tab is under inspection', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const studio = newProfile('Studio')
  data.profiles.push(studio)
  data.spaces[1].profileId = studio.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.open()
  await d.ready('Hotel de Russie')
  const origin = new URL(d.url).origin
  await d.guest("document.cookie='studio=no'")
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((node) => (node as Electron.WebviewTag).getWebContentsId())
  await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.debugger.attach(), id)
  try {
    await openSiteCard(d)
    const card = d.page.locator('.site-card')
    await card.locator('.site-preferences h3').hover()
    await card.getByRole('button', { name: 'All Site Settings' }).click()
    await expect(d.page.locator('.peek .ws-site-details').getByRole('status')).toHaveText('1 cookie')
    const usage = await d.page.evaluate((args) => window.arc.request('siteUsage', args), {
      profileId: studio.id,
      origin,
    })
    expect(usage).toEqual({ cookies: 0, bytes: 0 })
    expect(
      await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.debugger.isAttached(), id),
    ).toBe(true)
  } finally {
    await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)?.debugger.detach(), id)
  }
})

test('deleting site data clears origin-private files and leaves other sites and cookies-only refresh alone', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const visit = async (url: string) => {
    await d.open(url)
    await d.ready('Hotel de Russie')
    await d.guest(`(async()=>{
      const home = await navigator.storage.getDirectory()
      const doc = await home.getFileHandle('notes.txt',{create:true})
      const writer = await doc.createWritable()
      await writer.write(new Uint8Array(8*1024))
      await writer.close()
      return true
    })()`)
  }
  const neighbor = d.url.replace('127.0.0.1', 'localhost')
  await visit(neighbor)
  await visit(d.url)
  const origin = new URL(d.url).origin
  const saved = `(async()=>{
    const handle = await navigator.storage.getDirectory()
    return handle.getFileHandle('notes.txt').then(async h=>(await h.getFile()).size,e=>e.name)
  })()`
  await d.page.evaluate((args) => window.arc.request('clear', { ...args, kinds: ['cookiesOnly'] }), {
    profileId,
    origin,
  })
  expect(await d.guest(saved)).toBe(8192)
  await d.page.evaluate((args) => window.arc.request('clear', { ...args, kinds: ['cookies'] }), {
    profileId,
    origin,
  })
  expect(await d.guest(saved)).toBe('NotFoundError')
  await applicationAction(d, 'close')
  await d.ready('Hotel de Russie')
  expect(await d.guest(saved)).toBe(8192)
})

test('timed site blocks expire on wake, update the open page and leave later decisions intact', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const p = data.profiles[0]
  const pattern = 'http://[*.]localhost:*'
  const url = d.url.replace('127.0.0.1', 'localhost') + 'content-sample'
  const origin = new URL(url).origin
  const until = Date.now() + 900_000
  p.timedSiteBlocks = {
    [pattern]: { javascript: until, notifications: until + 3600_000 },
    [origin]: { images: until + 3600_000, sound: Date.now() - 1 },
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const profile = async () => (await d.snapshot()).profiles[0]
  await expect
    .poll(async () => (await profile()).timedSiteBlocks?.[origin])
    .toEqual({ images: until + 3600_000 })
  await d.open(url)
  await d.ready('Document rules')
  const scripts = () =>
    d.guest('document.readyState === "complete" && (window.loads ?? [])').catch(() => null)
  await expect.poll(scripts).toEqual([])
  await d.open(siteSettingsEntry(origin).url)
  const web = d.page.locator('.web-settings:visible')
  const js = web.getByLabel('JavaScript', { exact: true })
  const image = web.getByLabel('Images', { exact: true })
  await expect(js.locator('option:checked')).toHaveText('Block (site rule)')
  await expect(web.getByText('Blocked by ' + origin + ' · Expires', { exact: false })).toBeVisible()
  await image.selectOption('deny')
  await expect.poll(async () => (await profile()).timedSiteBlocks?.[origin]).toBeUndefined()
  await d.open('arc://settings/content/javascript')
  const row = web.getByRole('button', { name: 'Remove ' + pattern, exact: true })
  await expect(row).toBeVisible()
  await expect(web.getByText(/Includes subdomains.*Expires/)).toBeVisible()
  await d.snap(info.outputPath('settings-timed-site-block.png'))
  // Move only the isolated test app's wall clock across the first
  // deadline. The original 15-minute timeout hasn't had time to fire.
  await d.app.evaluate(async ({ powerMonitor }, until) => {
    const original = Date.now
    try {
      Date.now = () => until + 1
      powerMonitor.emit('resume')
      await new Promise((resolve) => setTimeout(resolve, 30))
    } finally {
      Date.now = original
      powerMonitor.emit('resume')
    }
  }, until)
  await expect(row).toHaveCount(0)
  expect((await profile()).timedSiteBlocks).toEqual({ [pattern]: { notifications: until + 3600_000 } })
  await d.open(url)
  await d.ready('Document rules')
  await d.guest('location.reload()')
  await expect.poll(scripts).toEqual(['inline', '/ordinary.js'])
  await d.open('arc://settings/content/notifications')
  await row.click()
  await expect.poll(async () => (await profile()).timedSiteBlocks).toBeUndefined()
  await d.restart()
  expect((await profile()).timedSiteBlocks).toBeUndefined()
  expect((await profile()).sites[origin].permissions).toEqual({ images: 'deny' })
})
