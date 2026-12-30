import { test, expect, type Desktop } from './browser'
import { pick } from './nativeMenu'

async function liveFolder(d: Desktop, capture?: string) {
  await d.skip()
  const p = d.page
  await d.app.evaluate(({ net }) => {
    const requests: string[] = []
    Object.assign(globalThis, { testFeed: requests })
    net.fetch = async (resource, options) => {
      const url = new URL(String(resource))
      if (
        url.hostname !== 'api.github.com' ||
        options?.credentials !== 'omit' ||
        options.redirect !== 'error'
      )
        throw Error('Unexpected network request')
      requests.push(url.pathname)
      const respond = (data: unknown) =>
        new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })
      if (url.pathname === '/search/issues') {
        const review = url.searchParams.get('q')?.includes('review-requested:')
        return respond({
          items: [
            {
              html_url: 'https://github.com/rome-travel/maps/pull/' + (review ? 52 : 51),
              state: 'open',
              title: review ? 'Villa Borghese walking paths' : 'New hotel guide',
              comments: review ? 2 : 0,
              updated_at: '2026-12-16T01:30:00Z',
              user: { login: review ? 'james' : 'ada' },
              pull_request: {},
            },
          ],
        })
      }
      if (url.pathname.endsWith('/51/reviews')) {
        const partial = respond([{ user: { login: 'Marina' }, state: 'APPROVED', id: 402 }])
        partial.headers.set('Link', '<https://api.github.com/other?page=2>; rel="next"')
        return partial
      }
      if (url.pathname.endsWith('/' + 'f'.repeat(40) + '/check-runs'))
        return respond({
          total_count: 103,
          check_runs: [{ name: 'Archive', id: 455, status: 'completed', conclusion: 'success' }],
        })
      if (url.pathname.endsWith('/reviews'))
        return respond([
          { user: { login: 'Marina' }, state: 'APPROVED', id: 448 },
          { user: { login: 'JULES' }, state: 'CHANGES_REQUESTED', id: 449 },
          { user: { login: 'marina' }, state: 'COMMENTED', id: 450 },
        ])
      if (url.pathname.endsWith('/check-runs'))
        return respond({
          check_runs: [
            ...['Desktop tests', 'Road closures', 'Elevation map', 'Print layout'].map((name, i) => ({
              name,
              id: 633 + i,
              status: 'completed',
              conclusion: 'failure',
            })),
            { name: 'Docs', status: 'completed', conclusion: 'success' },
            { name: 'Style', status: 'completed', conclusion: 'success' },
            { name: 'Release', status: 'queued' },
          ],
        })
      return respond({
        state: 'open',
        changed_files: 9,
        requested_reviewers: [{ login: 'ada' }],
        mergeable: false,
        comments: 3,
        review_comments: 2,
        additions: 74,
        deletions: 8,
        head: { sha: (url.pathname.endsWith('/51') ? 'f' : 'e').repeat(40) },
      })
    }
  })
  const calls = () => d.app.evaluate(() => Reflect.get(globalThis, 'testFeed'))
  await pick(d, p.locator('.space-heading'), ['Live Folders', 'GitHub'])
  const panel = p.getByRole('dialog', { name: 'GitHub Live Folder' })
  const save = panel.getByRole('button', { name: 'Create Live Folder' })
  await expect(save).toBeDisabled()
  await panel.getByLabel('GitHub username').fill('@ada')
  await panel.getByPlaceholder('owner/repository').fill('Rome-Travel/Maps')
  await expect(save).toBeEnabled()
  expect(await calls()).toEqual([])
  if (capture) await d.snap(capture)
  await save.click()
  const folder = p.locator('.side-row.folder').filter({ hasText: 'Pull Requests' })
  const rows = p.locator('.side-row.pull-item')
  await expect(rows).toHaveCount(2)
  await expect(p.locator('.side-row.pull-row')).toHaveCount(1)
  await expect(p.locator('.side-row.pull-row small')).toHaveText('james')
  await expect(rows.filter({ hasText: 'ada' })).toHaveCount(0)
  return { p, rows, folder, panel, calls }
}

test('an opt-in GitHub feed creates sleeping tabs, shows check details and can be disconnected without losing a pin', async ({
  desktop: d,
}, info) => {
  const { p, rows, folder, panel, calls } = await liveFolder(d, info.outputPath('live-settings.png'))
  const data = await d.snapshot()
  const pulled = Object.values(data.items).filter((i) => i.kind === 'tab' && i.pull)
  expect(pulled).toHaveLength(2)
  expect(pulled.every((i) => i.kind === 'tab' && i.sleeping)).toBe(true)
  await expect(p.locator('webview')).toHaveCount(0)
  expect(await p.locator('.space-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await rows.filter({ hasText: 'james' }).hover()
  const card = p.getByRole('dialog', { name: 'Pull request' })
  await expect(card).toContainText('Review requested')
  await expect(card).toContainText('Desktop tests')
  await expect(card).toContainText('9 files')
  expect(await calls()).toHaveLength(5)
  await expect(card).toContainText('Resolve conflicts on GitHub')
  await expect(card.getByRole('button', { name: 'Show comments, 5' })).toBeVisible()
  await expect(card).toContainText('4 failed')
  await expect(card.locator('.pull-checks b')).toHaveText('2/7')
  await expect(card.getByRole('button', { name: /2 of 7 passed.*4 failed/ })).toBeVisible()
  await expect(card.getByText('Print layout')).toHaveCount(0)
  await d.snap(info.outputPath('pull-preview.png'))
  await card.getByRole('button', { name: /Changes requested.*3 reviewers/ }).click()
  await expect(card.locator('.review-list button')).toHaveCount(3)
  await expect(card.locator('.review-list button').last()).toHaveText('MarinaApproved')
  // Measure during the DOM commit, before ResizeObserver's first chance
  // to repair a card that would otherwise run past the window edge.
  await card.evaluate((el) => {
    const observer = new MutationObserver(() => {
      if (el.querySelectorAll('.pull-failure').length !== 4) return
      observer.disconnect()
      el.dataset.bottomInset = String(innerHeight - el.getBoundingClientRect().bottom)
    })
    observer.observe(el, { childList: true, subtree: true })
  })
  await card.getByRole('button', { name: 'Show all 4 failures' }).click()
  await expect(card.locator('.pull-failure')).toHaveCount(4)
  await expect(card.getByText('Print layout')).toBeVisible()
  expect(Number(await card.getAttribute('data-bottom-inset'))).toBeGreaterThanOrEqual(8)
  expect(await card.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight - 8)).toBe(true)
  await d.snap(info.outputPath('pull-expanded.png'))
  await card.getByRole('button', { name: 'Show fewer failures' }).click()
  await expect(card.locator('.pull-failure')).toHaveCount(2)
  await p.mouse.move(103, 545)
  await expect(card).toHaveCount(0)
  await rows.filter({ hasText: 'james' }).hover()
  await expect(card).toContainText('Desktop tests')
  await expect(card.locator('.review-list')).toHaveCount(0)
  expect(await calls()).toHaveLength(5)
  await p.mouse.move(103, 545)
  await expect(card).toHaveCount(0)
  await pick(d, folder, ['Delete Live Folder'])
  const sheet = p.getByRole('dialog', { name: 'Delete your GitHub Live Folder?' })
  await expect(sheet).toContainText(
    'You can restore this folder at any time by right-clicking the sidebar.',
  )
  await d.snap(info.outputPath('delete-live.png'))
  expect(await sheet.boundingBox()).toMatchObject({ width: 450, height: 273 })
  await p.keyboard.press('Escape')
  await expect(rows).toHaveCount(2)
  await pick(d, folder, ['Delete Live Folder'])
  await sheet.getByRole('button', { name: 'Delete Folder' }).click()
  await expect(folder).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].previousGitHub?.feed.login).toBe('ada')
  const requestsBefore = (await calls()).length
  await pick(d, p.locator('.space-heading'), ['Live Folders', 'GitHub'])
  await expect(panel.getByLabel('GitHub username')).toHaveValue('ada')
  await expect(panel.getByPlaceholder('owner/repository')).toHaveValue('Rome-Travel/Maps')
  expect(await calls()).toHaveLength(requestsBefore)
  await panel.getByRole('button', { name: 'Restore Live Folder' }).click()
  await expect(rows).toHaveCount(2)
  expect((await d.snapshot()).spaces[0].previousGitHub).toBeUndefined()
  await pick(d, folder, ['Pull Requests', 'Edit Live Folder…'])
  await panel.getByText('Stop updates and keep tabs').click()
  await expect(rows).toHaveCount(0)
  await expect(p.locator('.side-row').filter({ hasText: 'New hotel guide' })).toHaveCount(1)
  await d.restart()
  await expect(d.page.locator('.side-row').filter({ hasText: 'Villa Borghese' })).toHaveCount(1)
  await expect(d.page.locator('webview')).toHaveCount(0)
})

test('Copy PR number on a sleeping Live Folder item leaves the tab asleep', async ({ desktop: d }) => {
  const { p, rows } = await liveFolder(d)
  const row = rows.filter({ hasText: 'New hotel guide' })
  await pick(d, row, ['Copy PR #51'])
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('51')
  await expect(p.locator('.toast')).toContainText('Copied PR #51')
  await expect(p.locator('webview')).toHaveCount(0)
  expect(
    Object.values((await d.snapshot()).items).filter((i) => i.kind === 'tab' && i.pull && i.sleeping),
  ).toHaveLength(2)
})

test('a pull card opens the selected public destination and does not promote partial results', async ({
  desktop: d,
}) => {
  const { p, rows, calls } = await liveFolder(d)
  await d.app.evaluate(
    ({ session }, profileId) => {
      session.fromPartition('persist:arc-' + profileId).protocol.handle('https', (req) => {
        const url = new URL(req.url)
        if (url.hostname !== 'github.com') return new Response('', { status: 404 })
        return new Response('<!doctype html><title>Project page</title><h1>Public fixture</h1>', {
          headers: { 'Content-Type': 'text/html' },
        })
      })
    },
    (await d.snapshot()).profiles[0].id,
  )
  const card = p.getByRole('dialog', { name: 'Pull request' })
  await rows.filter({ hasText: 'New hotel guide' }).hover()
  await expect(card).toContainText('View all reviews on GitHub')
  await expect(card).toContainText('More checks')
  await expect(card.locator('.pull-checks b')).toHaveCount(0)
  await expect(card).not.toContainText(/Checks passed|Approved/)
  expect(await calls()).toHaveLength(5)
  const root = 'https://github.com/rome-travel/maps'
  const url = root + '/pull/52'
  const entry = rows.filter({ hasText: 'james' })
  for (const [button, destination] of [
    [/9 files/, url + '/files'],
    [/Show comments/, url + '#discussion_bucket'],
    [/4 failed.*View Checks/, url + '/checks'],
    [/Print layout/, root + '/runs/636'],
    [/Marina.*Approved/, url + '#pullrequestreview-448'],
    [/Resolve conflicts/, url + '/conflicts'],
  ] as const) {
    await entry.hover()
    await expect(card).toContainText('Desktop tests')
    if (destination.includes('/runs/'))
      await card.getByRole('button', { name: 'Show all 4 failures' }).click()
    if (destination.includes('#pullrequestreview'))
      await card.getByRole('button', { name: /3 reviewers/ }).click()
    await card.getByRole('button', { name: button }).click()
    await expect(card).toHaveCount(0)
    await expect.poll(() => d.guest('location.href')).toBe(destination)
  }
  expect(await calls()).toHaveLength(8)
})

test('Live Folder check progress separates an all-clear from a run in progress', async ({
  desktop: d,
}) => {
  const { p, rows } = await liveFolder(d)
  await d.app.evaluate(({ net }) => {
    const original = net.fetch
    net.fetch = async (resource, options) => {
      const url = new URL(String(resource))
      if (!url.pathname.endsWith('/check-runs')) return original(resource, options)
      const pending = url.pathname.includes('/' + 'f'.repeat(40) + '/')
      return Response.json({
        check_runs: [
          { name: 'Docs', status: 'completed', conclusion: 'success' },
          pending
            ? { name: 'Release', status: 'in_progress' }
            : { name: 'Release', status: 'completed', conclusion: 'success' },
        ],
      })
    }
  })
  const checks = p.getByRole('dialog', { name: 'Pull request' }).locator('.pull-checks')
  await rows.filter({ hasText: 'New hotel guide' }).hover()
  await expect(checks.locator('b')).toHaveText('1/2')
  await expect(checks).toContainText('Checks running')
  await rows.filter({ hasText: 'james' }).hover()
  await expect(checks.locator('b')).toHaveText('2/2')
  await expect(checks).toContainText('Checks passed')
  expect(await checks.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('disconnecting a Live Folder while its preview loads cancels the remaining GitHub requests', async ({
  desktop: d,
}) => {
  const { p, folder, rows, calls } = await liveFolder(d)
  const row = rows.filter({ hasText: 'james' })
  const id = (await row.getAttribute('data-item'))!
  await d.app.evaluate(({ net }) => {
    const start = net.fetch
    net.fetch = async (resource, options) => {
      const response = await start(resource, options)
      if (String(resource).endsWith('/pulls/52'))
        await new Promise<void>((done) => Reflect.set(globalThis, 'releasePreview', done))
      return response
    }
  })
  await row.hover()
  await expect
    .poll(() => d.app.evaluate(() => typeof Reflect.get(globalThis, 'releasePreview')))
    .toBe('function')
  // Join the in-flight lookup so the assertion below waits for the reply.
  await p.evaluate((id) => {
    Reflect.set(window, 'queuedCard', window.arc.request('pullDetails', id))
  }, id)
  await p.mouse.move(75, 553)
  await expect(p.getByRole('dialog', { name: 'Pull request' })).toHaveCount(0)
  await pick(d, folder, ['Pull Requests', 'Edit Live Folder…'])
  await p.getByText('Stop updates and keep tabs').click()
  await expect(rows).toHaveCount(0)
  await expect
    .poll(async () => {
      const item = (await d.snapshot()).items[id]
      return item?.kind === 'tab' && !item.pull
    })
    .toBe(true)
  await d.app.evaluate(() => Reflect.get(globalThis, 'releasePreview')())
  expect(await p.evaluate(() => Reflect.get(window, 'queuedCard'))).toBeNull()
  expect(await calls()).toEqual(['/search/issues', '/search/issues', '/repos/rome-travel/maps/pulls/52'])
})

test('changing a Live Folder stops unfinished searches for the previous team', async ({
  desktop: d,
}) => {
  const { p, folder, rows, panel, calls } = await liveFolder(d)
  const id = (await folder.getAttribute('data-item'))!
  await d.app.evaluate(({ net }) => {
    const start = net.fetch
    net.fetch = async (resource, options) => {
      const response = await start(resource, options)
      if (new URL(String(resource)).searchParams.get('q')?.includes(' author:ada '))
        await new Promise<void>((done) => Reflect.set(globalThis, 'releaseSearch', done))
      return response
    }
  })
  await pick(d, folder, ['Pull Requests', 'Edit Live Folder…'])
  await panel.getByRole('checkbox', { name: 'Team Review Requests' }).check()
  await expect(panel.getByRole('button', { name: 'Save' })).toBeDisabled()
  await panel.getByPlaceholder('organization/team').fill('Rome-Travel/maps')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect
    .poll(() => d.app.evaluate(() => typeof Reflect.get(globalThis, 'releaseSearch')))
    .toBe('function')
  await p.evaluate((id) => {
    Reflect.set(window, 'queuedSearch', window.arc.request('pulls', { id }))
  }, id)
  await pick(d, folder, ['Pull Requests', 'Edit Live Folder…'])
  await panel.getByText('Stop updates and keep tabs').click()
  await expect(rows).toHaveCount(0)
  await expect
    .poll(async () => {
      const item = (await d.snapshot()).items[id]
      return item?.kind === 'folder' && !item.github
    })
    .toBe(true)
  await d.app.evaluate(() => Reflect.get(globalThis, 'releaseSearch')())
  expect(await p.evaluate(() => Reflect.get(window, 'queuedSearch'))).toEqual({
    pulls: [],
    error: 'Live Folder settings changed.',
  })
  expect(await calls()).toEqual(['/search/issues', '/search/issues', '/search/issues'])
})

test('the repository menu filters and restores live rows offline without changing the public search', async ({
  desktop: d,
}) => {
  const { p, rows, folder, calls } = await liveFolder(d)
  const before = await calls()
  expect(before).toHaveLength(2)
  const ordered = await rows.allTextContents()
  const data = await d.snapshot()
  const group = Object.values(data.items).find((row) => row.kind === 'folder' && row.github)
  if (group?.kind !== 'folder') throw Error('Missing Live Folder')
  const read = async () => {
    const row = (await d.snapshot()).items[group.id]
    if (row?.kind !== 'folder') throw Error('Missing Live Folder')
    return row
  }
  await pick(d, folder, ['Pull Requests', 'Repositories', 'rome-travel/maps'])
  await expect(rows).toHaveCount(0)
  expect((await read()).hiddenRepositories).toEqual(['rome-travel/maps'])
  expect((await read()).filteredPulls).toHaveLength(2)
  expect(await calls()).toEqual(before)
  await pick(d, folder, ['Pull Requests', 'Repositories', 'Show All Repositories'])
  await expect(rows).toHaveCount(2)
  expect(await rows.allTextContents()).toEqual(ordered)
  expect((await read()).hiddenRepositories).toBeUndefined()
  expect((await read()).filteredPulls).toBeUndefined()
  expect(await calls()).toEqual(before)
  await pick(d, folder, ['Pull Requests', 'Repositories', 'rome-travel/maps'])
  await expect(rows).toHaveCount(0)
  await p.mouse.move(655, 300)
  // Replace the public API before the focused window's initial refresh
  // so re-enabling a repository must work with just the saved results.
  await d.restart()
  await d.app.evaluate(({ net }) => {
    net.fetch = async () => {
      throw Error('Offline')
    }
  })
  const live = d.page.locator('.side-row.folder').filter({ hasText: 'Pull Requests' })
  await expect(live).toBeVisible()
  expect((await read()).hiddenRepositories).toEqual(['rome-travel/maps'])
  await pick(d, live, ['Pull Requests', 'Repositories', 'rome-travel/maps'])
  await expect(d.page.locator('.side-row.pull-item')).toHaveCount(2)
  expect((await d.snapshot()).archive).toEqual(data.archive)
  expect((await read()).github).toEqual(group.github)
})

test('the Live Folder menu shows the fetch time and a failed refresh keeps the last good rows', async ({
  desktop: d,
}) => {
  const { p, folder, panel, rows } = await liveFolder(d)
  const status = async () => {
    await d.app.evaluate(({ Menu }) => {
      Reflect.deleteProperty(Menu, 'observedPullStatus')
      const original = Menu.prototype.popup
      Menu.prototype.popup = function (options) {
        Menu.prototype.popup = original
        const group = this.items.find((item) => item.label === 'Pull Requests')
        const items = group?.submenu?.items
        const update = items?.find((item) => item.label === 'Refresh')
        Reflect.set(Menu, 'observedPullStatus', [items?.[1].label, items?.[1].enabled, update?.enabled])
        options?.callback?.()
      }
    })
    await folder.click({ button: 'right' })
    const read = () => d.app.evaluate(({ Menu }) => Reflect.get(Menu, 'observedPullStatus'))
    await expect.poll(read).toBeTruthy()
    return read()
  }
  expect(await status()).toEqual(['Last fetched just now', false, true])
  const displayed = await rows.allTextContents()
  await d.app.evaluate(({ net }) => {
    net.fetch = async () => {
      await new Promise<void>((ready) => Reflect.set(globalThis, 'finishOfflineRefresh', ready))
      return new Response('Unavailable', { status: 503 })
    }
  })
  await pick(d, folder, ['Pull Requests', 'Edit Live Folder…'])
  await panel.getByPlaceholder('owner/repository').fill('')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect
    .poll(() => d.app.evaluate(() => typeof Reflect.get(globalThis, 'finishOfflineRefresh')))
    .toBe('function')
  expect(await status()).toEqual(['Updating…', false, false])
  await d.app.evaluate(() => Reflect.get(globalThis, 'finishOfflineRefresh')())
  await expect(p.locator('.toast')).toContainText('The last list has been kept')
  expect(await status()).toEqual(['Failed to update', false, true])
  expect(await rows.allTextContents()).toEqual(displayed)
  const retry = folder.getByRole('button', { name: 'Retry GitHub update' })
  await p.mouse.move(580, 450)
  await expect(retry).toBeVisible()
  expect(await retry.boundingBox()).toMatchObject({ width: 26, height: 26 })
  await retry.hover()
  await expect(retry).toBeVisible()
  await d.app.evaluate(({ net }) => {
    net.fetch = async () =>
      new Response('{"items":[]}', { headers: { 'Content-Type': 'application/json' } })
  })
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(rows).toHaveCount(0)
  expect(await status()).toEqual(['Last fetched just now', false, true])
})

test('native Pull Requests filters refresh only selected searches and wait for team setup', async ({
  desktop: d,
}) => {
  const { folder, rows, panel, calls } = await liveFolder(d)
  const initial = await calls()
  await pick(d, folder, ['Pull Requests', 'Team Review Requests'])
  await expect(panel.getByRole('checkbox', { name: 'Team Review Requests' })).toBeChecked()
  await expect(panel.getByPlaceholder('organization/team')).toBeFocused()
  expect(await calls()).toEqual(initial)
  await panel.getByRole('button', { name: 'Cancel' }).click()
  await pick(d, folder, ['Pull Requests', 'Created by Me'])
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('james')
  await expect.poll(calls).toHaveLength(3)
  await pick(d, folder, ['Pull Requests', 'Created by Me'])
  await expect(rows).toHaveCount(2)
  // Returning to the original two filters reuses the recent good list.
  expect(await calls()).toHaveLength(3)
  await pick(d, folder, ['Pull Requests', 'Review Requests'])
  await expect(rows).toHaveCount(1)
  await expect(rows.locator('small')).toHaveCount(0)
  await expect.poll(calls).toHaveLength(4)
})

test('a removed review stays out after refresh and restart until Show Hidden Pull Requests', async ({
  desktop: d,
}) => {
  const { folder, rows } = await liveFolder(d)
  const review = rows.filter({ hasText: 'james' })
  await expect(review.locator('.tab-unread')).toHaveCount(1)
  await pick(d, review, ['Remove Pin'])
  await expect(rows).toHaveCount(1)
  await pick(d, folder, ['Pull Requests', 'Refresh'])
  await expect(rows).toHaveCount(1)
  const summary = async () => {
    const data = await d.snapshot()
    const folder = Object.values(data.items).find((i) => i.kind === 'folder' && i.github)
    return folder?.kind === 'folder' ? folder.hiddenPulls : undefined
  }
  expect(await summary()).toEqual(['https://github.com/rome-travel/maps/pull/52'])
  await d.restart()
  await d.app.evaluate(({ net }) => {
    net.fetch = async () => {
      throw Error('Offline')
    }
  })
  const group = d.page.locator('.side-row.folder').filter({ hasText: 'Pull Requests' })
  await expect(d.page.locator('.side-row.pull-item')).toHaveCount(1)
  expect(await summary()).toEqual(['https://github.com/rome-travel/maps/pull/52'])
  await pick(d, group, ['Pull Requests', 'Show Hidden Pull Requests'])
  await expect(d.page.locator('.side-row.pull-item')).toHaveCount(2)
  expect(await summary()).toBeUndefined()
})
