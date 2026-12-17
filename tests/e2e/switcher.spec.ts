import { test, expect, primary, type Desktop } from './browser'

async function pressControlTab(d: Desktop) {
  await d.page.keyboard.down('Control')
  await d.guestKey('Tab', ['control'])
  await expect(d.page.getByRole('listbox', { name: 'Recent Tabs' })).toBeVisible()
}
async function command(d: Desktop, id: string) {
  await d.page.evaluate((id) => window.arc.request('command', { id }), id)
}
async function waitForPreview(d: Desktop) {
  await expect
    .poll(() =>
      d.page.evaluate(async () => {
        const id = document.querySelector<HTMLElement>('.page-frame.active.visible')?.dataset.page
        if (!id) return false
        const images = await window.arc.request('previews', { ids: [id] })
        return images[id]?.startsWith('data:image/jpeg') ?? false
      }),
    )
    .toBe(true)
}

test('recent tab previews match the live page, arrows wrap, Escape cancels and releasing Control switches Spaces', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  for (const [path, title] of [
    ['', 'Hotel de Russie'],
    ['next', 'Italian Gardens'],
    ['elsewhere', 'Around Rome'],
  ]) {
    await d.open(d.url + path)
    await d.ready(title)
    await waitForPreview(d)
  }
  await command(d, 'space:1')
  await expect(p.locator('.side-row.current')).toContainText('Around Rome')
  await d.guestKey('Right', [primary, 'alt'])
  await expect
    .poll(async () => (await d.snapshot()).lastSpaceId)
    .toEqual((await d.snapshot()).spaces[1].id)
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await pressControlTab(d)
  const panel = p.locator('.switcher')
  const cards = panel.getByRole('option')
  await expect(cards).toHaveCount(5)
  await expect(panel.locator('.preview-pane img')).toHaveCount(4)
  const selected = panel.locator('.picked')
  await expect(selected).toHaveAccessibleName('Around Rome')
  expect(await panel.boundingBox()).toMatchObject({ x: 42, y: 225, width: 941, height: 190 })
  expect(await selected.boundingBox()).toMatchObject({ x: 240.5, y: 241, width: 180, height: 158 })
  expect(await selected.locator('.preview-screen').boundingBox()).toMatchObject({
    x: 252,
    y: 253,
    width: 158,
    height: 105,
  })
  await d.snap(info.outputPath('tab-switcher.png'))
  await p.keyboard.press('ArrowLeft')
  await expect(selected).toHaveAccessibleName('A postcard from Rome')
  await p.keyboard.press('Shift+Tab')
  await expect(cards.last()).toHaveAttribute('aria-selected', 'true')
  await p.keyboard.press('ArrowRight')
  await expect(cards.first()).toHaveAttribute('aria-selected', 'true')
  await cards.nth(2).hover()
  await expect(selected).toHaveAccessibleName('Italian Gardens')
  await p.keyboard.press('Escape')
  // The panel must disappear on Escape. Waiting for Control-up would
  // commit whichever preview happened to be under the pointer.
  await expect(panel).toHaveCount(0)
  await p.keyboard.up('Control')
  await d.ready('A postcard from Rome')
  await pressControlTab(d)
  await d.guestKey('Escape', ['control', 'shift'])
  await expect(panel).toHaveCount(0)
  await p.keyboard.up('Control')
  await d.ready('A postcard from Rome')
  await pressControlTab(d)
  await p.keyboard.up('Control')
  await expect(panel).toHaveCount(0)
  await d.ready('Around Rome')
  expect((await d.snapshot()).lastSpaceId).toBe((await d.snapshot()).spaces[0].id)
})

test('a split has one thumbnail and two icons, and closing a switcher card keeps the other tabs', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  await waitForPreview(d)
  await d.guestClick('#new', [primary])
  await expect(p.locator('.side-row.tab').filter({ hasText: 'Around Rome' })).toHaveCount(1)
  await pressControlTab(d)
  const first = p.locator('.preview-card').first()
  await expect(first.locator('.preview-screen.multiple')).toHaveCount(1)
  await expect(first.locator('.preview-pane img')).toHaveCount(2)
  await expect(first.locator('.preview-icons > *')).toHaveCount(2)
  await expect(first.locator('.preview-title')).toHaveCount(0)
  await expect(p.locator('.preview-card.picked')).toHaveAccessibleName('Around Rome')
  await d.snap(info.outputPath('switcher-split.png'))
  await p.keyboard.up('Control')
  await d.ready('Around Rome')
  await pressControlTab(d)
  await p.keyboard.press('ArrowLeft')
  await expect(p.locator('.preview-card.picked')).toHaveAccessibleName('Around Rome')
  // Use the close action dispatched by the Mac menu, independent of the
  // modifier still held down by the switcher.
  await command(d, 'close')
  await expect(p.locator('.preview-card.picked')).not.toHaveAccessibleName('Around Rome')
  await expect(p.locator('.preview-card.picked')).toContainText('')
  await p.keyboard.up('Control')
  await expect(p.locator('.page-frame.visible')).toHaveCount(2)
  expect((await d.snapshot()).archive[0].tab.pages[0].title).toBe('Around Rome')
})

test('a quick Control-Tab switches without flashing the panel', async ({ desktop: d }) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await p.evaluate(() => {
    document.body.dataset.showed = 'no'
    new MutationObserver(() => {
      if (document.querySelector('.switcher')) document.body.dataset.showed = 'yes'
    }).observe(document.body, { subtree: true, childList: true })
  })
  // Tab goes to the guest. Once browser chrome takes keyboard focus the
  // operating system sends the modifier release to the outer window.
  await p.keyboard.down('Control')
  await d.guestKey('Tab', ['control'])
  await p.waitForFunction(() => document.activeElement?.classList.contains('switcher-layer'))
  await p.keyboard.up('Control')
  await d.ready('Hotel de Russie')
  await expect(p.locator('body')).toHaveAttribute('data-showed', 'no')
})

test('an empty first compositor surface and a transient capture error still produce a preview', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.app.evaluate(({ app, nativeImage }) => {
    app.on('web-contents-created', (_, guest) => {
      if (guest.getType() !== 'webview') return
      const capture = guest.capturePage.bind(guest)
      let attempt = 0
      guest.capturePage = async (...args) => {
        attempt++
        if (attempt === 1) return nativeImage.createEmpty()
        if (attempt === 2) throw new Error('UnknownVizError')
        return capture(...args)
      }
    })
  })
  await d.open()
  await d.ready('Hotel de Russie')
  await waitForPreview(d)
})
