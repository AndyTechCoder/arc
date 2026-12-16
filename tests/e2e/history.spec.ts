import { test, expect, primary } from './browser'

test('restores the exact Back and Forward index for repeated URLs, including after Archive', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const step = async (action: 'Back' | 'Forward', title: string) => {
    const button = d.page.getByRole('button', { name: action, exact: true }).first()
    await expect(button).toBeEnabled()
    await button.click()
    await d.ready(title)
  }
  const visit = async (path: string, title: string) => {
    await d.guest('location.assign(' + JSON.stringify(path) + ')')
    await d.ready(title)
  }
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await visit('/elsewhere', 'Around Rome')
  await visit('/next', 'Italian Gardens')
  await step('Back', 'Around Rome')
  await step('Back', 'Italian Gardens')
  const stack = () =>
    d.page.locator('.page-frame.active webview').evaluate(async (el) =>
      window.arc.request('guest', {
        id: (el as Electron.WebviewTag).getWebContentsId(),
        op: 'history',
      }),
    )
  await expect.poll(stack).toMatchObject({
    index: 1,
    entries: [
      { url: d.url },
      { url: d.url + 'next' },
      { url: d.url + 'elsewhere' },
      { url: d.url + 'next' },
    ],
  })
  await d.restart()
  await d.ready('Italian Gardens')
  await expect.poll(stack).toMatchObject({
    index: 1,
    entries: [
      { url: d.url },
      { url: d.url + 'next' },
      { url: d.url + 'elsewhere' },
      { url: d.url + 'next' },
    ],
  })
  await step('Forward', 'Around Rome')
  await step('Forward', 'Italian Gardens')
  await d.guestKey('W', [primary])
  await expect.poll(async () => (await d.snapshot()).archive.length).toBe(1)
  await d.page.keyboard.press((primary === 'meta' ? 'Meta' : 'Control') + '+Shift+t')
  await d.ready('Italian Gardens')
  await step('Back', 'Around Rome')
  await step('Back', 'Italian Gardens')
  const profileId = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profileId,
  )
  await expect.poll(stack).toMatchObject({ index: 0, entries: [{ url: d.url + 'next' }] })
  await d.restart()
  await d.ready('Italian Gardens')
  await expect.poll(stack).toMatchObject({ index: 0, entries: [{ url: d.url + 'next' }] })
})

test('resumes a long page at its scroll offset without replaying the prior form', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.guest(`new Promise(resolve=>{
    document.querySelector('input').value='not stored'
    document.addEventListener('scrollend',()=>resolve(scrollY),{once:true})
    scrollTo(0,704)
  })`)
  expect(await d.guest('scrollY')).toEqual(704)
  await d.restart()
  await d.ready('A postcard from Rome')
  await expect.poll(() => d.guest('scrollY')).toBe(704)
  expect(await d.guest('document.querySelector("input").value')).toBe('Testing')
})

test('Duplicate keeps the original active and copies its navigation history independently', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const active = await d.page.locator('.page-frame.active .web-container').getAttribute('data-page-id')
  await d.page.evaluate(() => window.arc.request('command', { id: 'duplicate' }))
  const rows = d.page.locator('.today .side-row.tab')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toHaveClass(/current/)
  await expect(d.page.locator('.page-frame.active .web-container')).toHaveAttribute(
    'data-page-id',
    active!,
  )
  await rows.nth(1).click()
  await expect(d.page.locator('.page-frame.active .web-container')).not.toHaveAttribute(
    'data-page-id',
    active!,
  )
  await d.ready('Italian Gardens')
  const back = d.page.getByRole('button', { name: 'Back', exact: true }).first()
  await back.click()
  await d.ready('Hotel de Russie')
  expect(await d.guest('document.title', '[data-page-id="' + active + '"] webview')).toBe(
    'Italian Gardens',
  )
})
