import { test, expect } from './browser'
import { pick } from './nativeMenu'
import { siteSettingsEntry } from '../../src/shared/browserSettings'

test('All Site Settings opens the current origin in a Peek and preserves the page underneath', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open(d.url + '?private=example#selection')
  await d.ready('A postcard from Rome')
  await d.guest(
    'document.cookie="session_test=one";localStorage.setItem("sample","saved");window.pageMarker=14',
  )
  const { origin, host } = new URL(d.url)
  const card = p.locator('.site-card')
  const details = p.locator('.peek .ws-site-details')
  const start = (await d.snapshot()).spaces[0]
  const preferences = async () => (await d.snapshot()).profiles[0].sites[origin]
  await p.getByLabel('Site Settings', { exact: true }).click()
  await card.locator('.site-preferences h3').hover()
  const more = card.getByRole('button', { name: 'All Site Settings' })
  await expect(more).toHaveCSS('opacity', '1')
  await d.snap(info.outputPath('site-hover-more.png'))
  await more.click()
  await expect(details).toBeVisible()
  await expect(p.locator('.peek .ws-toprow h2')).toHaveText(host)
  await expect(details.getByRole('status')).toHaveText(/^[\d.]+ [KMG]?B · 1 cookie$/)
  await expect(details).not.toContainText('session_test')
  await expect(details).not.toContainText('private=')
  await d.snap(info.outputPath('site-details.png'))
  expect((await d.snapshot()).spaces[0].today).toEqual(start.today)
  await details.getByLabel('Camera').selectOption('deny')
  await expect.poll(async () => (await preferences())?.permissions?.['media:video']).toBe('deny')
  await p.getByRole('button', { name: 'Close Peek' }).click()
  await expect(details).toHaveCount(0)
  expect(await d.guest('window.pageMarker')).toBe(14)
  await p.getByLabel('Site Settings', { exact: true }).click()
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
  const modal = details.getByRole('dialog')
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
  await expect(details.getByRole('status')).toContainText('0 cookies')
  await p.getByRole('button', { name: 'Back to All sites' }).click()
  await expect(p.locator('.peek .web-settings')).toHaveAttribute('data-route', 'content/all')
  await p.getByRole('button', { name: 'Close Peek' }).click()
  await expect
    .poll(() => d.guest('[window.pageMarker,document.cookie,localStorage.getItem("sample")]'))
    .toEqual([14, '', null])
  await d.open(siteSettingsEntry(origin).url)
  await expect(p.locator('.page-frame.active .ws-site-details')).toBeVisible()
  await expect(p.locator('.page-frame.active .site-usage')).toContainText('0 cookies')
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
  await edit({ JavaScript: 'deny', 'Pop-ups': 'deny' })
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
