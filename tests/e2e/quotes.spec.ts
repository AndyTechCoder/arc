import { test, expect } from './browser'
import { pick } from './nativeMenu'
import { writeFile } from 'node:fs/promises'

test('the address bar writes a quote in three formats and Chromium finds its original passage', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  const button = d.page.locator('.sidebar').getByRole('button', { name: 'Share Quote' })
  await expect(button).toHaveCount(0)
  await d.guest("document.getSelection().selectAllChildren(document.querySelector('#long-quote'))")
  await expect(button).toBeVisible()
  await d.snap(info.outputPath('highlight-quote.png'))
  await button.click()
  const link = d.url + 'postcard#:~:text=Postcard%20from%20Villa%20Borghese'
  await expect.poll(() => d.page.evaluate(() => window.arc.request('clipboard', {}))).toBe(link)
  const clip = await d.app.evaluate(async ({ clipboard, nativeImage }) => {
    const [item] = await clipboard.read()
    const markup = await (await item.getType('text/html')).text()
    const image = nativeImage.createFromBuffer(
      Buffer.from(await (await item.getType('image/png')).arrayBuffer()),
    )
    return {
      html: markup,
      width: image.getSize().width,
      height: image.getSize().height,
      picture: image.toDataURL(),
    }
  })
  expect(clip.html).toContain('Postcard from Villa Borghese')
  expect(clip.width).toBe(1200)
  expect(clip.height).toBe(630)
  await writeFile(info.outputPath('quoted-card.png'), Buffer.from(clip.picture.split(',')[1], 'base64'))
  await d.open(link)
  await expect.poll(() => d.guest<number>('scrollY').catch(() => 0)).toBeGreaterThan(1200)
  await expect(button).toHaveCount(0)
})
test('Shared Quotes skips editable text and the native URL menu can turn it off persistently', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const inputToast = p.getByRole('button', { name: 'Share Quote' })
  await d.guest('document.querySelector("input").select()')
  await d.guest('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))')
  await expect(inputToast).toHaveCount(0)
  const select = () =>
    d.guest(
      'document.activeElement.blur();document.getSelection().selectAllChildren(document.querySelector("h1"))',
    )
  await select()
  await expect(inputToast.first()).toBeVisible()
  await d.guest(`document.getSelection().selectAllChildren(document.body)`)
  await expect(inputToast).toHaveCount(0)
  await select()
  await expect(inputToast.first()).toBeVisible()
  const body = p.locator('.sidebar .address-body')
  await pick(d, body, ['Disable Shared Quotes'])
  await expect(inputToast).toHaveCount(0)
  await pick(d, body, ['Copy URL'])
  await expect.poll(() => p.evaluate(() => window.arc.request('clipboard', {}))).toBe(d.url)
  await pick(d, body, ['Show as Toolbar'])
  await expect(body).toHaveCount(0)
  await d.restart()
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).settings.sharedQuotes).toBe(false)
  await select()
  await expect(d.page.getByRole('button', { name: 'Share Quote' })).toHaveCount(0)
})

test('address menu verbs track the visible toolbar, full URL and Shared Quotes and lead to Portrait and Extensions', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  // Local pages start in Developer Mode. Switch to the ordinary URL bar.
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('switch', { name: 'Developer Mode' }).click()
  await p.keyboard.press('Escape')
  await expect(p.locator('.dev-toolbar')).toHaveCount(0)
  const sidebar = p.locator('.sidebar .address-body')
  await pick(d, sidebar, ['Show as Toolbar'])
  const bar = p.locator('.page-frame.active .toolbar-url')
  await expect(bar).toBeVisible()
  await expect(bar).not.toContainText('/elsewhere')
  await pick(d, bar, ['Show Full URL'])
  await expect(bar).toContainText('/elsewhere')
  await pick(d, bar, ['Hide Full URL'])
  await expect(bar).not.toContainText('/elsewhere')
  await pick(d, bar, ['Disable Shared Quotes'])
  await expect.poll(async () => (await d.snapshot()).settings.sharedQuotes).toBe(false)
  await pick(d, bar, ['Enable Shared Quotes'])
  await expect.poll(async () => (await d.snapshot()).settings.sharedQuotes).toBe(true)
  await pick(d, bar, ['Capture in Portrait Mode'])
  await expect(p.locator('.portrait')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(p.locator('.portrait')).toHaveCount(0)
  await pick(d, bar, ['Hide Toolbar'])
  await expect(bar).toHaveCount(0)
  await pick(d, sidebar, ['Manage Extensions…'])
  await expect(p.locator('.web-extensions')).toBeVisible()
})

test('Shared Quotes leaves nested editors and non-public component text out of the selection', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const share = d.page.getByRole('button', { name: 'Share Quote' })
  const selected = () =>
    d.page
      .locator('.page-frame.active webview')
      .first()
      .evaluate(async (v: Electron.WebviewTag) =>
        window.arc.request('guest', { id: v.getWebContentsId(), op: 'selection' }),
      )
  await d.guest(`document.body.innerHTML='<article></article><aside></aside>'
    const root=document.querySelector('article').attachShadow({mode:'open'})
    root.innerHTML='<p>Public line</p><div role="textbox"></div><section></section><footer></footer>'
    const inner=root.querySelector('div').attachShadow({mode:'open'})
    inner.innerHTML='<span>Draft in editor</span>'
    const editor=root.querySelector('section').attachShadow({mode:'open'})
    editor.innerHTML='<p contenteditable>Draft text</p>'
    const slot=root.querySelector('footer').attachShadow({mode:'open'})
    slot.innerHTML='<div role="textbox"><slot></slot></div>'
    slot.host.textContent='Draft in slot'
    const hidden=document.querySelector('aside').attachShadow({mode:'closed'})
    hidden.innerHTML='<span>Closed component</span>'
    window.pickLine=i=>{const el=[root.querySelector('p'),inner.firstChild,editor.firstChild,slot.host,hidden.firstChild][i]
      const text=el.firstChild
      getSelection().setBaseAndExtent(text,0,text,text.length); return getSelection().toString().length>0}
    pickLine(0)`)
  await expect(share.first()).toBeVisible()
  expect(await selected()).toBe('Public line')
  for (const n of [1, 2, 3, 4]) {
    expect(await d.guest('pickLine(' + n + ')')).toBe(true)
    expect(await selected()).toBe('')
    await expect(share).toHaveCount(0)
  }
})
