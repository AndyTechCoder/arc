import { test, expect, mod } from './browser'

test('pasting spaces in a path or query keeps a web address out of search and preserves escapes', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [{ op: 'add', path: ['profiles', 0, 'suggest'], value: true }])
  })
  await d.restart()
  await expect(d.page.locator('.side-row.current')).toContainText('Getting Started')
  const p = d.page
  await d.app.evaluate(({ session }, id) => {
    const ses = session.fromPartition('persist:arc-' + id)
    const posted: string[] = []
    Object.assign(ses, { posted })
    ses.protocol.handle('https', (req) => {
      const address = new URL(req.url)
      if (address.host === 'suggestqueries.google.com') {
        const query = address.searchParams.get('q')!
        posted.push(query)
        return Response.json([query, [query + ' trips']])
      }
      return new Response('<!doctype html><title>Look up</title><p>Results</p>', {
        headers: { 'content-type': 'text/html' },
      })
    })
  }, profile)
  const posted = () =>
    d.app.evaluate(
      ({ session }, id) => Reflect.get(session.fromPartition('persist:arc-' + id), 'posted') as string[],
      profile,
    )
  const field = p.locator('.command input')
  await p.keyboard.press(mod + '+t')
  await field.fill('something ordinary')
  await expect.poll(posted).toEqual(['something ordinary'])
  await field.press(mod + '+a')
  for (const [text, href] of [
    [
      'https://pages.test/w/index.php?search=hello world',
      'https://pages.test/w/index.php?search=hello%20world',
    ],
    [
      'pages.test/An album/One%20Photo?q=Blue sky&filter=a+b#Part Two',
      'https://pages.test/An%20album/One%20Photo?q=Blue%20sky&filter=a+b#Part%20Two',
    ],
  ]) {
    await d.app.evaluate(({ clipboard }, text) => clipboard.writeText(text), text)
    await p.keyboard.press(mod + '+v')
    await expect(field).toHaveValue(text)
    await expect(p.locator('.result.selected')).toContainText('Go to URL')
    // Keep the address in the field beyond the 175 ms suggestions delay.
    await p.waitForTimeout(300)
    await field.press('Enter')
    await expect.poll(() => d.guest('location.href')).toBe(href)
    expect(await posted()).toEqual(['something ordinary'])
    await p.keyboard.press(mod + '+l')
    await expect(field).toBeFocused()
    await field.press(mod + '+a')
  }
  await field.press('Escape')
})
