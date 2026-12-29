import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

const root = 'https://github.com/rome-travel/maps'
const compare = root + '/compare/main...route?expand=1'
async function github(d: Desktop) {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session, net }, profile) => {
    const ses = session.fromPartition('persist:arc-' + profile)
    const requests: string[] = []
    Object.assign(globalThis, { testFeed: requests })
    net.fetch = async (resource, options) => {
      const url = new URL(String(resource))
      if (
        url.hostname !== 'api.github.com' ||
        url.pathname !== '/search/issues' ||
        options?.credentials !== 'omit' ||
        options.redirect !== 'error'
      )
        throw Error('Unexpected public search')
      requests.push(url.searchParams.get('q')!)
      const mine = requests.at(-1)?.includes('author:ada') && !Reflect.get(globalThis, 'missingPull')
      if (mine && Reflect.get(globalThis, 'holdFeed')) {
        await new Promise<void>((ready) => Reflect.set(globalThis, 'releaseFeed', ready))
      }
      return Response.json({
        items: mine
          ? [
              {
                html_url: 'https://github.com/rome-travel/maps/pull/51',
                state: 'open',
                title: 'New hotel guide',
                comments: 0,
                updated_at: '2026-12-16T01:30:00Z',
                user: { login: 'ada' },
                pull_request: {},
              },
            ]
          : [],
      })
    }
    ses.protocol.handle('https', (request) => {
      const url = new URL(request.url)
      if (url.hostname !== 'github.com') return new Response('missing', { status: 404 })
      if (url.pathname === '/rome-travel/maps/pull/create' && request.method === 'POST')
        return Response.redirect(url.origin + '/rome-travel/maps/pull/51', 303)
      const title = url.pathname.includes('/compare/') ? 'Start a pull request' : 'New hotel guide'
      return new Response(
        '<!doctype html><title>' +
          title +
          '</title><form method="post" action="/rome-travel/maps/pull/create"><button>Create pull request</button></form>',
        {
          headers: { 'Content-Type': 'text/html' },
        },
      )
    })
  }, profile)
}

const calls = (d: Desktop) => d.app.evaluate(() => Reflect.get(globalThis, 'testFeed'))
async function create(d: Desktop) {
  await d.open(compare)
  await d.ready('Start a pull request')
  await d.guest('document.querySelector("button").click()').catch(() => undefined)
  await d.ready('New hotel guide')
}

test('creating a pull request offers a public Live Folder and reuses the loaded page after confirmation', async ({
  desktop: d,
}) => {
  await github(d)
  const p = d.page
  await create(d)
  await p.getByRole('button', { name: 'Set Up', exact: true }).click()
  const panel = p.getByRole('dialog', { name: 'GitHub Live Folder' })
  await expect(panel.getByLabel('GitHub username')).toHaveValue('')
  await expect(panel.getByPlaceholder('owner/repository')).toHaveValue('')
  const before = await d.snapshot()
  const id = before.spaces[0].today[0]
  await panel.getByLabel('GitHub username').fill('@ada')
  expect(await calls(d)).toEqual([])
  await panel.getByRole('button', { name: 'Create Live Folder' }).click()
  await expect(p.locator('.side-row.current.pull-item')).toHaveCount(1)
  expect((await calls(d)).sort()).toEqual([
    'is:pr is:open author:ada',
    'is:pr is:open review-requested:ada',
  ])
  const after = await d.snapshot()
  expect(after.spaces[0].today).not.toContain(id)
  expect(after.items[id]).toMatchObject({ kind: 'tab', pull: { number: 51, author: 'ada' } })
  expect(
    Object.values(after.items).filter(
      (item) => item.kind === 'tab' && item.pages.some((pg) => pg.url === root + '/pull/51'),
    ),
  ).toHaveLength(1)
  expect(await d.guest('document.title')).toBe('New hotel guide')
  await d.guest('history.back()').catch(() => undefined)
  await d.ready('Start a pull request')
  await d.guest('history.forward()').catch(() => undefined)
  await d.ready('New hotel guide')
  await expect(p.getByText('Follow your pull requests in a Live Folder?')).toHaveCount(0)
})

test('opening an existing pull or opting out of setup suggestions keeps the Space unchanged', async ({
  desktop: d,
}) => {
  await github(d)
  const p = d.page
  const pins = (await d.snapshot()).spaces[0].pinned
  const prompt = p.getByText('Follow your pull requests in a Live Folder?')
  await d.open(root + '/pull/51')
  await d.ready('New hotel guide')
  await expect(prompt).toHaveCount(0)
  await d.open('arc://settings/system')
  const toggle = p.getByRole('switch', { name: 'Suggest GitHub Live Folders' })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await create(d)
  await expect(prompt).toHaveCount(0)
  expect(await calls(d)).toEqual([])
  expect((await d.snapshot()).spaces[0].pinned).toEqual(pins)
})

async function waitingFolder(d: Desktop) {
  await github(d)
  const p = d.page
  await d.app.evaluate(() => Reflect.set(globalThis, 'holdFeed', true))
  await pick(d, p.locator('.space-heading'), ['Live Folders', 'GitHub'])
  const panel = p.getByRole('dialog', { name: 'GitHub Live Folder' })
  await panel.getByLabel('GitHub username').fill('ada')
  await panel.getByRole('button', { name: 'Create Live Folder' }).click()
  await expect.poll(() => calls(d)).toEqual(['is:pr is:open author:ada'])
  await create(d)
  await expect(p.getByText('Follow your pull requests in a Live Folder?')).toHaveCount(0)
  return (await d.snapshot()).spaces[0].today[0]
}

test('the first authorized feed refresh can claim a new pull without making a second request', async ({
  desktop: d,
}) => {
  const id = await waitingFolder(d)
  await d.app.evaluate(() => Reflect.get(globalThis, 'releaseFeed')())
  await expect(d.page.locator('.side-row.current.pull-item')).toHaveCount(1)
  expect((await d.snapshot()).items[id]).toMatchObject({ kind: 'tab', pull: { number: 51 } })
  expect((await calls(d)).sort()).toEqual([
    'is:pr is:open author:ada',
    'is:pr is:open review-requested:ada',
  ])
})

test('a late Live Folder result leaves the tab in Today if the user has moved on', async ({
  desktop: d,
}) => {
  const id = await waitingFolder(d)
  await d.open('https://github.com/rome-travel/maps/pull/52')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today[0]).not.toBe(id)
  await d.app.evaluate(() => Reflect.get(globalThis, 'releaseFeed')())
  await expect(d.page.locator('.side-row.pull-item')).toHaveCount(1)
  await expect(d.page.locator('.side-row.current.pull-item')).toHaveCount(0)
  const after = await d.snapshot()
  expect(after.spaces[0].today).toContain(id)
  expect(after.items[id]).not.toHaveProperty('pull')
})

test('a recent cached feed is rechecked once after a pull is created in the foreground', async ({
  desktop: d,
}) => {
  await github(d)
  const p = d.page
  await d.app.evaluate(() => Reflect.set(globalThis, 'missingPull', true))
  await pick(d, p.locator('.space-heading'), ['Live Folders', 'GitHub'])
  const panel = p.getByRole('dialog', { name: 'GitHub Live Folder' })
  await panel.getByLabel('GitHub username').fill('ada')
  await panel.getByRole('button', { name: 'Create Live Folder' }).click()
  await expect(p.locator('.toast')).toContainText('No open pull requests')
  await d.app.evaluate(() => Reflect.set(globalThis, 'missingPull', false))
  await create(d)
  const id = (await d.snapshot()).spaces[0].today[0]
  await expect(p.locator('.side-row.current.pull-item')).toHaveCount(1, { timeout: 21000 })
  const queries = ['is:pr is:open author:ada', 'is:pr is:open review-requested:ada']
  expect(await calls(d)).toEqual([...queries, ...queries])
  expect((await d.snapshot()).items[id]).toMatchObject({ kind: 'tab', pull: { number: 51 } })
})
