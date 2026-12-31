import { test, expect, mod, type Desktop } from './browser'
import { pick } from './nativeMenu'
import { addStudioProfile } from './studio'

const address = 'https://www.library.test/'
const keyword = 'library.test'
const label = 'Book catalog'
const template = address + 'results?kind=book&term=%s'
const activate = 'Activate ' + label + ' (' + keyword + ')'
const more = 'More actions for ' + label + ' (' + keyword + ')'

async function fixture(d: Desktop, partition: string) {
  await d.app.evaluate(
    async ({ session }, { partition, address }) => {
      const s = session.fromPartition(partition)
      await s.cookies.set({ url: address, name: 'fixture', value: 'synthetic', secure: true })
      const events: { host: string; path: string; referrer: boolean; cookie: boolean }[] = []
      Reflect.set(s, 'searchFixture', events)
      const type = 'application/opensearchdescription+xml'
      s.protocol.handle('https', async (request) => {
        const url = new URL(request.url)
        const host = url.hostname
        const path = url.pathname
        events.push({
          host,
          path,
          referrer: request.headers.has('referer'),
          cookie: request.headers.has('cookie'),
        })
        if (path === '/favicon.ico') return new Response('', { status: 404 })
        if (path === '/engine.xml') {
          if (host === 'slow.test')
            await new Promise<void>((resolve) => Reflect.set(s, 'finishDescription', resolve))
          if (host === 'redirect.test') return Response.redirect('https://elsewhere.test/target.xml')
          const target = host === 'external.test' ? 'https://elsewhere.test' : url.origin
          const large = host === 'large.test' ? ' '.repeat(64 * 1024) : ''
          const headers = {
            'content-type': host === 'type.test' ? 'text/html' : type + '; charset=utf-8',
          }
          return new Response(
            `<?xml version="1.0"?>
          <OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">
            <ShortName>Book catalog</ShortName>
            <Description>Site Search</Description>${large}
            <Image>https://elsewhere.test/logo.png</Image>
            <Url type="application/x-suggestions+json" template="https://elsewhere.test/suggest?q={searchTerms}"/>
            <Url type="text/html" template="${target}/results?kind=book&amp;term={searchTerms}"/>
          </OpenSearchDescription>`,
            { headers },
          )
        }
        const href = host === 'wrong.test' ? 'https://elsewhere.test/engine.xml' : '/engine.xml'
        const link = `<link rel="Search" type="${type}" title="Books" href="${href}">`
        const html =
          path === '/results'
            ? '<title>Matches</title><p>Results</p>'
            : '<title>' +
              host +
              '</title>' +
              (host === 'iframe.test'
                ? '<body><iframe src="https://nested.test/"></iframe>'
                : link + '<body>Browse books')
        return new Response('<!doctype html>' + html, { headers: { 'content-type': 'text/html' } })
      })
    },
    { partition, address },
  )
  return () =>
    d.app.evaluate(
      ({ session }, id) =>
        Reflect.get(session.fromPartition(id), 'searchFixture') as {
          host: string
          path: string
          referrer: boolean
          cookie: boolean
        }[],
      partition,
    )
}

async function start(d: Desktop) {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const partition = 'persist:arc-' + profileId
  const requests = await fixture(d, partition)
  const offers = () =>
    d.page.evaluate((profileId) => window.arc.request('searchOffers', { profileId }), profileId)
  const homepage = async (url = address) => {
    await d.open(url)
    await d.ready(new URL(url).hostname)
  }
  return { offers, requests, profileId, partition, homepage }
}

test('visiting a search homepage creates one inactive shortcut without sending credentials', async ({
  desktop: d,
}, info) => {
  const { offers, requests, homepage } = await start(d)
  await homepage()
  await expect.poll(offers).toMatchObject([{ name: label, keyword, template, inactive: true }])
  await homepage()
  const endpoints = (await requests()).filter(
    (r) => r.path.endsWith('.xml') || r.host === 'elsewhere.test',
  )
  expect(endpoints).toEqual([
    { host: 'www.library.test', path: '/engine.xml', referrer: false, cookie: false },
  ])
  const p = d.page
  const profile = (await d.snapshot()).profiles[0]
  expect(profile.searches.some((s) => s.keyword === keyword)).toBe(false)
  await d.open('arc://settings/searchEngines')
  const web = p.locator('.web-settings')
  const inactive = web.getByRole('table', { name: 'Inactive shortcuts' })
  const button = inactive.getByRole('button', { name: activate })
  await expect(inactive.getByRole('cell', { name: template, exact: true })).toBeVisible()
  await button.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('site-discovery.png'))
  const field = p.locator('.command input')
  await p.keyboard.press(mod + '+t')
  await field.fill(keyword)
  await expect(p.locator('.site-hint')).toHaveCount(0)
  await field.press('Escape')
  await button.click()
  await expect(inactive).toHaveCount(0)
  const saved = (await d.snapshot()).profiles[0]
  expect(saved.defaultSearchId).toBe(profile.defaultSearchId)
  expect(saved.engine).toBe(profile.engine)
  expect(saved.searches.at(-1)).toMatchObject({ name: label, keyword, template })
  expect(saved.searches.at(-1)?.inactive).toBeUndefined()
  await p.keyboard.press(mod + '+t')
  await field.fill(keyword)
  await expect(p.locator('.site-hint')).toContainText(label)
  await field.press('Tab')
  await field.fill('shade plants')
  await field.press('Enter')
  await d.ready('Matches')
  expect(await d.guest('location.href')).toBe(template.replace('%s', 'shade%20plants'))
})

test('ineligible pages, nested offers and invalid responses never become shortcut rows', async ({
  desktop: d,
}) => {
  const { offers, requests, homepage } = await start(d)
  for (const path of [
    'deep.test/books',
    'wrong.test',
    'iframe.test',
    'external.test',
    'type.test',
    'redirect.test',
    'large.test',
  ])
    await homepage('https://' + path)
  await homepage()
  await expect.poll(offers).toMatchObject([{ keyword }])
  const records = await requests()
  expect(records.some((r) => r.host === 'elsewhere.test')).toBe(false)
  expect(records.some((r) => r.host === 'nested.test')).toBe(true)
  expect(
    records
      .filter((r) => r.path === '/engine.xml')
      .map((r) => r.host)
      .sort(),
  ).toEqual(['external.test', 'large.test', 'redirect.test', 'type.test', 'www.library.test'])
})

test('only an explicitly activated offer survives clearing history, in both Settings windows', async ({
  desktop: d,
}) => {
  const { offers, profileId, homepage } = await start(d)
  await homepage()
  await expect.poll(offers).toHaveLength(1)
  await homepage('https://catalog.test/')
  await expect.poll(offers).toHaveLength(2)
  await d.open('arc://settings/searchEngines')
  await d.restart()
  const main = d.page
  const inactive = main.getByRole('table', { name: 'Inactive shortcuts' })
  await expect(inactive.getByRole('button', { name: activate })).toBeVisible()
  expect(await offers()).toHaveLength(2)
  const opening = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+Comma')
  const settings = await opening
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  await settings.getByRole('button', { name: 'Search Settings…' }).click()
  await settings.getByRole('button', { name: activate }).click()
  await expect(inactive.getByRole('button', { name: activate })).toHaveCount(0)
  const edit = settings.getByRole('button', { name: 'Edit ' + label, exact: true })
  await expect(edit).toBeVisible()
  const other = settings.getByRole('button', { name: 'Activate Book catalog (catalog.test)' })
  await expect(other).toBeVisible()
  const stale = (await offers())[0]
  await main.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profileId,
  )
  await expect(inactive).toHaveCount(0)
  await expect(other).toHaveCount(0)
  expect(
    await main.evaluate((input) => window.arc.request('reviewSearchOffer', input), {
      profileId,
      id: stale.id,
      op: 'activate' as const,
    }),
  ).toBe(false)
  await expect(edit).toBeVisible()
  expect((await d.snapshot()).profiles[0].searches.at(-1)).toMatchObject({
    name: label,
    keyword,
    template,
  })
})

test('deleting a discovery suppresses it across relaunch until its history is cleared', async ({
  desktop: d,
}) => {
  const { offers, profileId, partition, homepage } = await start(d)
  await homepage()
  await expect.poll(offers).toHaveLength(1)
  await d.open('arc://settings/searchEngines')
  const web = d.page.locator('.web-settings')
  await pick(d, web.getByRole('button', { name: more }), ['Delete'], false, 'left')
  await web.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect.poll(offers).toHaveLength(0)
  await d.restart()
  const requests = await fixture(d, partition)
  await homepage()
  await homepage('https://other.test/')
  await expect.poll(offers).toMatchObject([{ keyword: 'other.test' }])
  expect((await requests()).filter((r) => r.path === '/engine.xml')).toHaveLength(1)
  await d.page.evaluate((args) => window.arc.request('forget', args), { profileId, url: address })
  // Selecting the existing tab does not commit a new document.
  await homepage(address + '?view=recent')
  await expect.poll(offers).toHaveLength(2)
  await d.open('arc://settings/searchEngines')
  await pick(d, d.page.getByRole('button', { name: more }), ['Make default'], false, 'left')
  await expect(d.page.getByText('Book catalog (Default)')).toBeVisible()
  const profile = (await d.snapshot()).profiles[0]
  expect(profile.searches.find((s) => s.id === profile.defaultSearchId)).toMatchObject({
    name: label,
    keyword,
    template,
  })
})

test('a late description cannot repopulate history or move from a departed document', async ({
  desktop: d,
}) => {
  const { offers, profileId, partition, homepage } = await start(d)
  const pending = () =>
    d.app.evaluate(
      ({ session }, id) =>
        typeof Reflect.get(session.fromPartition(id), 'finishDescription') === 'function',
      partition,
    )
  const resolve = () =>
    d.app.evaluate(({ session }, id) => {
      const s = session.fromPartition(id)
      Reflect.get(s, 'finishDescription')()
      Reflect.deleteProperty(s, 'finishDescription')
    }, partition)
  await homepage('https://slow.test/')
  await expect.poll(pending).toBe(true)
  await d.page.evaluate(
    (profileId) => window.arc.request('clear', { profileId, kinds: ['history'] }),
    profileId,
  )
  await d.app.evaluate(({ webContents, session }, partition) => {
    const s = session.fromPartition(partition)
    const page = webContents
      .getAllWebContents()
      .find((w) => w.session === s && w.getURL() === 'https://slow.test/')
    if (!page) throw Error('Missing fixture')
    page.ipc.once('arc:search-description', () => Reflect.set(s, 'descriptionDone', true))
  }, partition)
  await resolve()
  await expect
    .poll(() =>
      d.app.evaluate(
        ({ session }, id) => Reflect.get(session.fromPartition(id), 'descriptionDone'),
        partition,
      ),
    )
    .toBe(true)
  expect(await offers()).toHaveLength(0)
  await d.page.keyboard.press(mod + '+r')
  await expect.poll(pending).toBe(true)
  await d.page.keyboard.press(mod + '+l')
  await d.enter(address)
  await d.ready('www.library.test')
  await resolve()
  await expect.poll(offers).toMatchObject([{ keyword }])
})

test('search discovery ignores Incognito and keeps regular Profiles separate', async ({
  desktop: d,
}) => {
  const { offers, profileId } = await start(d)
  await addStudioProfile(d)
  const studio = (await d.snapshot()).profiles[1].id
  const main = d.page
  const opening = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+Shift+n')
  const incognito = await opening
  d.page = incognito
  const privateId = (await d.snapshot()).profiles[0].id
  const requests = await fixture(d, 'private-' + privateId)
  await d.enter(address)
  await d.ready('www.library.test')
  expect(await offers()).toHaveLength(0)
  await d.page.keyboard.press(mod + '+l')
  await d.enter('https://other.test/')
  await d.ready('other.test')
  expect((await requests()).some((r) => r.path === '/engine.xml')).toBe(false)
  await incognito.close()
  d.page = main
  await main.bringToFront()
  await fixture(d, 'persist:arc-' + profileId)
  await d.open(address)
  await d.ready('www.library.test')
  await expect.poll(offers).toHaveLength(1)
  const offer = (await offers())[0]
  expect(
    await d.page.evaluate((profileId) => window.arc.request('searchOffers', { profileId }), studio),
  ).toHaveLength(0)
  expect(
    await d.page.evaluate((input) => window.arc.request('reviewSearchOffer', input), {
      profileId: studio,
      id: offer.id,
      op: 'activate' as const,
    }),
  ).toBe(false)
})
