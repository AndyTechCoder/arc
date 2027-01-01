import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { createServer as httpsServer } from 'node:https'
import { testCertificate, trustLoopbackCertificate } from './certificate'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { test, expect, mod, primary } from './browser'

test('the large-history worker keeps the latest request for each window and drops deleted pages from open bars', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'))
  const url = 'https://gallery.example/fresco'
  try {
    db.prepare(
      `WITH RECURSIVE series(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM series WHERE i<12000)
      INSERT INTO history(profile,url,title,lastVisit,visits)
      SELECT ?, 'https://archive.example/site/'||i, 'Architecture '||i, i, 1 FROM series`,
    ).run(profileId)
    db.prepare('INSERT INTO history(profile,url,title,lastVisit,visits) VALUES(?,?,?,?,?)').run(
      'other',
      'https://private.example/',
      'Fresco in private gallery',
      Date.now(),
      100,
    )
  } finally {
    db.close()
  }
  await p.evaluate(
    ({ profileId, url }) =>
      window.arc.request('visit', { profileId, page: { url, title: 'Fresco in Rome' }, count: true }),
    { profileId, url },
  )

  // Watch actual worker submissions, leaving the read-only connection,
  // query plan and IPC replies untouched.
  await d.app.evaluate(() => {
    const { Worker } = process.getBuiltinModule('node:worker_threads')!
    const post = Worker.prototype.postMessage
    const messages: Array<{ thread: number; query: string }> = []
    Object.assign(globalThis, { searches: messages })
    Worker.prototype.postMessage = function (payload: { args?: { query: string } }, ...rest) {
      if (payload?.args?.query) messages.push({ thread: this.threadId, query: payload.args.query })
      return post.call(this, payload, ...rest)
    }
  })
  const next = d.app.waitForEvent('window')
  await p.keyboard.press(mod + '+n')
  const b = await next
  // A second renderer can be announced before the window has mounted,
  // just like the first renderer in Desktop.launch.
  await b.locator('.app').waitFor({ timeout: 20_000 })
  const field = b.getByRole('combobox').first()
  await expect(field).toBeFocused()
  const [one, two] = await Promise.all(
    [p, b].map((page, i) =>
      page.evaluate(
        async ({ profileId, needle }) => {
          const results = await Promise.all(
            ['unrelated-0', 'unrelated-1', 'unrelated-2', needle].map((query) =>
              window.arc.request('history', { profileId, query, ranked: true, limit: 12 }),
            ),
          )
          return results.pop()!.map((x) => x.title)
        },
        { profileId, needle: i ? 'Architecture 42' : 'Fresco' },
      ),
    ),
  )
  expect(one).toEqual(['Fresco in Rome'])
  expect(two).toHaveLength(12)
  expect(two.every((x) => x.startsWith('Architecture ') && x.includes('42'))).toBeTruthy()
  await field.fill('fresco')
  const visit = b.getByRole('option').filter({ hasText: 'Fresco in Rome' })
  await expect(visit).toBeVisible()
  const messages = await d.app.evaluate(
    () => (globalThis as unknown as { searches: { query: string; thread: number }[] }).searches,
  )
  expect(messages.map((m) => m.query)).toEqual(
    expect.arrayContaining(['Fresco', 'fresco', 'Architecture 42']),
  )
  expect(new Set(messages.map((m) => m.thread)).size).toBe(1)
  await p.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
    profileId,
    url,
  })
  await expect(visit).toHaveCount(0)
  await expect(field).toHaveValue('fresco')
  await expect(b.locator('.result.selected')).toHaveText('fresco')
  await field.fill('architecture 29')
  await expect(b.locator('.result-history').first()).toBeVisible()
  await field.fill('fresco')
  await expect(visit).toHaveCount(0)

  const international = [
    { url: 'https://museum.example/', title: 'БЕЛАЯ РЕКА', term: 'река' },
    { url: 'https://theatre.example/', title: 'Re\u0301cital', term: 'récital' },
    { url: 'https://xn--bcher-kva.example/', title: 'Bookshop', term: 'büch' },
  ]
  await p.evaluate(
    async ({ profileId, pages }) => {
      for (const { url, title } of pages)
        await window.arc.request('visit', { profileId, page: { url, title }, count: true })
    },
    { profileId, pages: international },
  )
  const history = b.getByRole('option').filter({ has: b.locator('.result-history') })
  for (const { title, term } of international) {
    await field.fill(term)
    await expect(history).toHaveCount(1)
    await expect(history).toContainText(title)
    await expect(field).toHaveValue(term)
  }
  await expect(history).toContainText('xn--bcher-kva.example')
  await field.fill('bücher private')
  await expect(b.locator('.result-history')).toHaveCount(0)

  // Same title prefix and one visit each. The ordinary link is newer.
  const typedURL = 'https://notes.example/'
  const counts = await p.evaluate(
    async ({ profileId, typedURL }) => {
      await window.arc.request('visit', {
        profileId,
        page: { url: typedURL, title: 'Botanique Études' },
        count: true,
        transition: 'typed',
      })
      await window.arc.request('visit', {
        profileId,
        page: { url: 'https://papers.example/', title: 'Botanique Étang' },
        count: true,
        transition: 'link',
      })
      const rows = await window.arc.request('history', {
        profileId,
        query: 'botanique ét',
        ranked: true,
      })
      return rows.map(({ url, typedCount }) => [url, typedCount])
    },
    { profileId, typedURL },
  )
  expect(counts).toEqual(
    expect.arrayContaining([
      [typedURL, 1],
      ['https://papers.example/', 0],
    ]),
  )
  await field.fill('botanique')
  await expect(history).toHaveCount(2)
  await expect(history.first()).toContainText('Botanique Études')
  await p.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
    profileId,
    url: typedURL,
  })
  await expect(history).toHaveCount(1)
  await expect(history).toContainText('Botanique Étang')
})

test('HTTP error documents stay out of autocomplete until a successful visit to that address', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  let response = 404
  const server = createServer((req, res) => {
    if (req.url?.startsWith('/redirect')) {
      res.writeHead(302, { Location: '/fountain-arrival' })
      res.end()
      return
    }
    const status = req.url === '/fountain-arrival' ? 200 : response
    res.writeHead(status, { 'Content-Type': 'text/html' })
    res.end('<!doctype html><title>Fountain ' + status + '</title><p>Travel journal</p>')
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const address = origin + '/fountain'
  const suggestions = () =>
    p.evaluate(
      async (profileId) =>
        (await window.arc.request('history', { profileId, query: 'fountain', ranked: true })).map(
          ({ url }) => url,
        ),
      profileId,
    )
  const entries = () =>
    p.evaluate(
      async (profileId) =>
        (await window.arc.request('visits', { profileId, query: 'fountain' })).entries.map(
          ({ url }) => url,
        ),
      profileId,
    )
  const visit = async (url: string, title: string) => {
    await d.guestKey('L', [primary])
    const field = p.locator('.command input')
    await field.fill(url)
    await field.press('Enter')
    await expect(field).toHaveCount(0)
    await d.ready(title)
  }
  try {
    await d.open(address)
    await d.ready('Fountain 404')
    expect(await entries()).toEqual([])
    expect(await suggestions()).toEqual([])
    await d.guest("history.pushState({}, '', '/fountain-missing')")
    await expect.poll(() => d.guest('location.pathname')).toBe('/fountain-missing')
    response = 503
    await visit(origin + '/fountain-unavailable', 'Fountain 503')
    await visit(origin + '/redirect?q=fountain', 'Fountain 200')
    const arrival = origin + '/fountain-arrival'
    const counts = () =>
      p.evaluate(
        async (profileId) =>
          (await window.arc.request('history', { profileId, query: 'fountain', ranked: true })).map(
            ({ url, typedCount }) => [url, typedCount],
          ),
        profileId,
      )
    await expect.poll(suggestions).toEqual([arrival])
    expect(await counts()).toEqual([[arrival, 0]])
    expect(await entries()).toEqual([arrival, origin + '/fountain-unavailable'])
    await d.guestKey('T', [primary])
    const field = p.locator('.command input')
    await field.fill('fountain')
    await expect(p.getByRole('option').filter({ hasText: 'Fountain 200' })).toBeVisible()
    await expect(
      p.getByRole('option').filter({ hasText: /Fountain (404|503)|redirect\?q=/ }),
    ).toHaveCount(0)
    await field.press('Escape')
    response = 200
    await visit(address, 'Fountain 200')
    await expect.poll(suggestions).toContain(address)
    expect(await counts()).toContainEqual([address, 1])
    response = 410
    await d.guestKey('R', [primary])
    await d.ready('Fountain 410')
    expect(await suggestions()).toContain(address)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('rewriting the state of a single page keeps one visit until the address changes', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(`<!doctype html><title>Sketching</title><p>Sketchbook</p>
      <script>
        for (let i = 0; i < 9; i++) history.replaceState({i}, '', location.href)
        history.pushState({i: 9}, '', location.href)
        history.pushState({i: 10}, '', '#ink')
        history.replaceState({i: 11}, '', '#ink')
        document.title = 'Ink drawing'
      </script>`)
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/sketchbook'
  const counts = () =>
    d.page.evaluate(
      async (profileId) =>
        Object.fromEntries(
          (await window.arc.request('history', { profileId, query: 'sketchbook' })).map(
            ({ url, visits }) => [url, visits],
          ),
        ),
      profileId,
    )
  try {
    await d.open(url)
    await d.ready('Ink drawing')
    await expect.poll(counts, { timeout: 5000 }).toEqual({ [url]: 1, [url + '#ink']: 1 })
    await d.guest('history.back()')
    await expect.poll(counts).toEqual({ [url]: 2, [url + '#ink']: 1 })
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('only the first redirect can transfer typed credit through an HTTPS upgrade', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const tls = await testCertificate(d.profile)
  await trustLoopbackCertificate(d, profileId, tls.cert)
  const destination = httpsServer(tls, (req, res) => {
    const label = req.url === '/terrace-chain' ? 'terrace-chain' : 'terrace-direct'
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>' + label + '</title>')
  })
  await new Promise<void>((ok) => destination.listen(0, '127.0.0.1', ok))
  const secure = 'https://127.0.0.1:' + (destination.address() as AddressInfo).port
  // The HTTP entry and its final HTTPS upgrade have identical host and
  // path. The second fixture visits another address between the two.
  const server = createServer((req, res) => {
    const target =
      req.url === '/terrace-chain'
        ? '/intermediate?step=terrace'
        : req.url === '/intermediate?step=terrace'
          ? secure + '/terrace-chain'
          : secure + '/terrace-direct'
    res.writeHead(302, { Location: target }).end()
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const counts = () =>
      d.page.evaluate(
        async (profileId) =>
          (await window.arc.request('history', { profileId, query: 'terrace', ranked: true }))
            .map(({ url, typedCount }) => [url, typedCount])
            .sort(),
        profileId,
      )
    for (const suffix of ['direct', 'chain']) {
      const label = 'terrace-' + suffix
      await d.open(origin + '/' + label)
      await d.ready(label)
    }
    await expect.poll(counts).toEqual([
      [secure + '/terrace-chain', 0],
      [secure + '/terrace-direct', 1],
    ])
  } finally {
    server.close()
    server.closeAllConnections()
    destination.close()
    destination.closeAllConnections()
    await d.app.evaluate(
      ({ session }, id) => session.fromPartition('persist:arc-' + id).setCertificateVerifyProc(null),
      profileId,
    )
  }
})

test('the Command Bar breaks close history ties using this Profile’s most visited addresses and forgets deletions', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  const pages = [
    { url: 'https://guide.test/regular', title: 'Arboretum Guide' },
    { url: 'https://guide.test/revised', title: 'Arboretum Index' },
  ]
  await p.evaluate(
    async ({ profileId, pages }) => {
      for (const [index, page] of pages.entries()) {
        await window.arc.request('visit', {
          profileId,
          page,
          count: true,
          transition: index === 0 ? 'auto_bookmark' : 'link',
        })
      }
    },
    { profileId, pages },
  )
  // A slow 90-day scan must not hold up typing. Keep the actual reader
  // and SQL, pausing just its message until a result is already selected.
  const scan = await d.app.evaluateHandle(() => {
    const { Worker } = process.getBuiltinModule('node:worker_threads')!
    const post = Worker.prototype.postMessage
    let release: (() => void) | undefined
    let requests = 0
    Worker.prototype.postMessage = function (payload: { args?: { op?: string } }, ...rest) {
      if (payload?.args?.op === 'topSites') {
        requests++
        if (!release) {
          release = () => post.call(this, payload, ...rest)
          return
        }
      }
      return post.call(this, payload, ...rest)
    }
    return {
      requests: () => requests,
      resume: () => {
        Worker.prototype.postMessage = post
        release?.()
      },
    }
  })
  await p.keyboard.press(mod + '+t')
  const field = p.getByRole('combobox').first()
  await field.fill('arboretum')
  const rows = p.getByRole('option').filter({ has: p.locator('.result-history') })
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Arboretum Index')
  await field.fill('arboretu')
  await expect(rows).toHaveCount(2)
  for (let n = 0; n < 6; n++) {
    await field.press('ArrowDown')
    if ((await rows.first().getAttribute('aria-selected')) === 'true') break
  }
  await expect(rows.first()).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => scan.evaluate((s) => s.requests())).toBe(1)
  await scan.evaluate((s) => s.resume())
  await scan.dispose()
  await expect(rows.first()).toContainText('Arboretum Guide')
  await expect(rows.last()).toHaveAttribute('aria-selected', 'true')
  await expect(rows.last()).toContainText('Arboretum Index')
  await field.fill('arboretum')
  await expect(rows.first()).toContainText('Arboretum Guide')
  await p.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
    profileId,
    url: pages[0].url,
  })
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Arboretum Index')
  await expect(field).toHaveValue('arboretum')
})

test('History uses known site order only for close matches and yields to a typed destination', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  // Synthetic visits only. Keep the listed site, an ordinary page and a
  // lookalike equally relevant, with the listed site the oldest of them.
  const pages = [
    { url: 'https://www.github.com/treehouse/field-guide', title: 'Botanica plans' },
    { url: 'https://github.com.local.test/treehouse/field-guide', title: 'Botanica ideas' },
    { url: 'https://notes.test/treehouse/field-guide', title: 'Botanica diary' },
  ]
  await p.evaluate(
    async ({ profileId, pages }) => {
      for (const page of pages)
        await window.arc.request('visit', { profileId, page, count: true, transition: 'link' })
    },
    { profileId, pages },
  )
  await p.keyboard.press(mod + '+t')
  const field = p.getByRole('combobox').first()
  await field.fill('botanica')
  const matches = p.getByRole('option').filter({ has: p.locator('.result-history') })
  await expect(matches).toHaveCount(3)
  await expect(matches.first()).toContainText(pages[0].title)
  await field.press('Escape')
  // Revisit the personal destination via the address field. It now
  // carries personal signals that outweigh global popularity.
  await p.evaluate(
    ({ profileId, page }) =>
      window.arc.request('visit', { profileId, page, count: true, transition: 'typed' }),
    { profileId, page: pages[2] },
  )
  await p.keyboard.press(mod + '+t')
  await field.fill('botanica')
  await expect(matches.first()).toContainText(pages[2].title)
  await expect(matches.nth(1)).toContainText(pages[0].title)
  await p.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
    profileId,
    url: pages[0].url,
  })
  await expect(matches).toHaveCount(2)
  await expect(matches.last()).toContainText(pages[1].title)
})

test('forgetting an address before a ranking reaches the Command Bar discards that reply', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  const site = { url: 'https://guide.test/retired', title: 'Retired' }
  const keep = { url: 'https://guide.test/current', title: 'Current' }
  await p.evaluate(
    async ({ profileId, pages }) => {
      for (const page of pages)
        await window.arc.request('visit', { profileId, page, count: true, transition: 'typed' })
    },
    { profileId, pages: [site, keep] },
  )

  // Let the real worker finish its SQL before deletion. Hold only the
  // reply, as if Chromium were busy dispatching input from another window.
  const gate = await d.app.evaluateHandle((_, url) => {
    const { Worker } = process.getBuiltinModule('node:worker_threads')!
    const emit = Worker.prototype.emit
    let release: (() => void) | undefined
    Object.assign(Worker.prototype, {
      emit(this: InstanceType<typeof Worker>, name: string | symbol, ...args: unknown[]) {
        const send = () => Reflect.apply(emit, this, [name, ...args])
        if (name === 'message' && !release) {
          const reply = args[0] as { api?: boolean; entries?: { url: string }[] } | undefined
          if (
            reply?.api &&
            Array.isArray(reply.entries) &&
            reply.entries.some((entry) => entry.url === url)
          ) {
            release = send
            return true
          }
        }
        return send()
      },
    })
    return {
      ready: () => !!release,
      resume: () => {
        Worker.prototype.emit = emit
        release?.()
      },
    }
  }, site.url)
  const read = () => p.evaluate((id) => window.arc.request('commandSites', id), profileId)
  const before = read()
  try {
    await expect.poll(() => gate.evaluate((g) => g.ready())).toBe(true)
    await p.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
      profileId,
      url: site.url,
    })
  } finally {
    await gate.evaluate((g) => g.resume())
    await gate.dispose()
  }
  expect(await before).toEqual([])
  expect(await read()).toEqual([keep.url])
})

test('a Command Bar ranking survives page icons and unrelated title changes but refreshes for a bookmark', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const scans = await d.app.evaluateHandle(() => {
    const { Worker } = process.getBuiltinModule('node:worker_threads')!
    const post = Worker.prototype.postMessage
    let requests = 0
    Worker.prototype.postMessage = function (payload: { args?: { op?: string } }, ...rest) {
      if (payload?.args?.op === 'topSites') requests++
      return post.call(this, payload, ...rest)
    }
    return {
      count: () => requests,
      restore: () => {
        Worker.prototype.postMessage = post
      },
    }
  })
  try {
    const before = await d.page.evaluate(async (profileId) => {
      const page = { url: 'https://guide.test/regular', title: 'Arboretum Guide' }
      const extra = { url: 'https://guide.test/extra', title: 'Nursery' }
      const rank = () => window.arc.request('commandSites', profileId)
      await window.arc.request('visit', { profileId, page, count: true, transition: 'typed' })
      const first = await rank()
      await window.arc.request('visit', { profileId, page: extra, count: true, transition: 'link' })
      const afterLink = await rank()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 16
      const favicon = canvas.toDataURL()
      for (let i = 0; i < 16; i++) {
        await window.arc.request('visit', { profileId, page: { ...page, favicon }, count: false })
        await window.arc.request('visit', {
          profileId,
          page: { ...extra, title: 'Nursery ' + i },
          count: false,
        })
        await rank()
      }
      return { first, afterLink, last: await rank() }
    }, profileId)
    const addresses = ['https://guide.test/regular']
    expect(before).toEqual({ first: addresses, afterLink: addresses, last: addresses })
    expect(await scans.evaluate((s) => s.count())).toBe(1)
    const next = await d.page.evaluate(async (profileId) => {
      const page = { url: 'https://guide.test/book', title: 'Arboretum Book' }
      await window.arc.request('visit', { profileId, page, count: true, transition: 'auto_bookmark' })
      return window.arc.request('commandSites', profileId)
    }, profileId)
    expect(next).toContain('https://guide.test/book')
    expect(await scans.evaluate((s) => s.count())).toBe(2)
  } finally {
    await scans.evaluate((s) => s.restore())
    await scans.dispose()
  }
})
