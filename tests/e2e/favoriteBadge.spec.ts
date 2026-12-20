import { test, expect, type Desktop } from './browser'
import { pick, applicationAction } from './nativeMenu'

const gmail = 'https://mail.google.com/mail/u/2/#inbox'
async function setup(d: Desktop) {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const requests: string[] = []
    Object.assign(ses, { unreadRequests: requests })
    ses.protocol.handle('https', (req) => {
      const host = new URL(req.url).hostname
      requests.push(req.url)
      const title =
        host === 'x.com' ? '(7) Home / X' : host === 'web.whatsapp.com' ? '(5) WhatsApp' : 'Inbox'
      return new Response('<!doctype html><title>' + title + '</title><h1>Mailbox</h1>', {
        headers: { 'Content-Type': 'text/html' },
      })
    })
  }, profileId)
  const favorite = async (url: string, title: string) => {
    await d.open(url)
    await d.ready(title)
    await d.page.evaluate(() => window.arc.request('command', { id: 'favorite' }))
    const tile = d.page.locator('.favorite.current')
    await expect(tile).toBeVisible()
    const id = await tile.getAttribute('data-item')
    return d.page.locator('.favorite[data-item="' + id + '"]')
  }
  return {
    favorite,
    requests: () =>
      d.app.evaluate(
        ({ session }, id) =>
          Reflect.get(session.fromPartition('persist:arc-' + id), 'unreadRequests') as string[],
        profileId,
      ),
  }
}

test('counting inbox titles fade a dot into the lower corner even behind the active tab', async ({
  desktop: d,
}, info) => {
  const { favorite, requests } = await setup(d)
  const p = d.page
  const tile = await favorite(gmail, 'Inbox')
  const dot = tile.locator('.favorite-unread')
  await expect(dot).toHaveCSS('opacity', '0')
  await p.evaluate(() => {
    const start = Element.prototype.animate
    Element.prototype.animate = function (keyframes, timing) {
      const player = start.call(this, keyframes, timing)
      if (player.id === 'favorite-unread') {
        player.pause()
        player.currentTime = 120
      }
      return player
    }
  })
  const setTitle = (title: string, selector?: string) =>
    d.guest('document.title=' + JSON.stringify(title), selector)
  const motion = () =>
    dot.evaluate((el) => {
      const a = el.getAnimations().find((a) => a.id === 'favorite-unread')
      if (!a) return
      const effect = a.effect as KeyframeEffect
      return {
        duration: effect.getTiming().duration,
        easing: effect.getTiming().easing,
        opacity: parseFloat(getComputedStyle(el).opacity),
        from: Number(effect.getKeyframes()[0].opacity),
      }
    })
  await setTitle('Inbox (1,234) - Studio - Gmail')
  await expect(tile).toHaveAttribute('aria-description', 'Unread messages')
  await expect.poll(motion).toMatchObject({ duration: 300, easing: 'ease-out', from: 0 })
  const entered = (await motion())!
  expect(entered.opacity).toBeGreaterThan(0.55)
  expect(entered.opacity).toBeLessThan(0.61)
  await setTitle('Inbox')
  await expect(tile).not.toHaveAttribute('aria-description', 'Unread messages')
  await expect.poll(async () => (await motion())?.from).toBeCloseTo(entered.opacity, 3)
  await dot.evaluate((el) => el.getAnimations().forEach((a) => a.finish()))
  await expect(dot).toHaveCSS('opacity', '0')
  await p.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
  await expect(tile).not.toHaveClass(/current/)
  const hidden = '.page-frame.sleep webview'
  await setTitle('Inbox (3) - Studio - Gmail', hidden)
  await expect(dot).toHaveAttribute('data-visible', 'true')
  await dot.evaluate((el) => el.getAnimations().forEach((a) => a.finish()))
  await expect(dot).toHaveCSS('opacity', '1')
  await expect(dot).toHaveCSS('background-color', 'rgb(234, 67, 53)')
  const rect = (await tile.boundingBox())!,
    b = (await dot.boundingBox())!
  expect(b).toMatchObject({ width: 5, height: 5 })
  expect(rect.x + rect.width - b.x - b.width / 2).toBeCloseTo(10.5, 2)
  expect(rect.y + rect.height - b.y - b.height / 2).toBeCloseTo(10.5, 2)
  await d.snap(info.outputPath('favorite-unread.png'))
  await setTitle('Proposal (2) to review - Studio - Gmail', hidden)
  await expect(dot).not.toHaveAttribute('data-visible', 'true')
  expect((await requests()).some((url) => url.includes('feed/atom'))).toBe(false)
})

test('native Show Unread Badge applies to the host across Favorites, follows appearance and survives restart', async ({
  desktop: d,
}, info) => {
  const { favorite } = await setup(d)
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await applicationAction(d, 'light')
  const x = await favorite('https://x.com/home', '(7) Home / X')
  const wa = await favorite('https://web.whatsapp.com/', '(5) WhatsApp')
  const other = await favorite('https://x.com/notifications', '(7) Home / X')
  const marks = p.locator('.favorite-unread[data-visible]')
  const dot = x.locator('.favorite-unread')
  await expect(marks).toHaveCount(3)
  await expect(dot).toHaveCSS('background-color', 'rgb(68, 68, 68)')
  await applicationAction(d, 'dark')
  await expect(dot).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(wa.locator('.favorite-unread')).toHaveCSS('background-color', 'rgb(234, 67, 53)')
  await d.snap(info.outputPath('favorite-unread-dark.png'))
  await pick(d, x, ['Show Unread Badge'])
  await expect(marks).toHaveCount(1)
  await expect(dot).toHaveCSS('opacity', '0')
  expect(await dot.evaluate((el) => el.getAnimations().length)).toBe(0)
  await expect(wa.locator('.favorite-unread')).toHaveCSS('opacity', '1')
  expect((await d.snapshot()).profiles[0].badgingDisabledHosts).toEqual(['x.com'])
  await pick(d, other, ['Show Unread Badge'])
  await expect(marks).toHaveCount(3)
  await pick(d, wa, ['Show Unread Badge'])
  await expect(marks).toHaveCount(2)
  await p.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
  await d.restart()
  expect((await d.snapshot()).profiles[0].badgingDisabledHosts).toEqual(['web.whatsapp.com'])
  await expect(d.page.locator('.favorite-unread[data-visible]')).toHaveCount(2)
})
