import type { Page } from 'playwright'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { addStudioProfile } from './studio'
import { applicationAction, focusNativeWindow } from './nativeMenu'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'

async function install(
  d: Desktop,
  studio = false,
  replacements = false,
  badge?: 'feedback' | 'private' | 'activeTab',
) {
  await d.skip()
  if (studio) await addStudioProfile(d)
  const profileId = (await d.snapshot()).profiles[0].id
  const path = join(d.profile, 'Quiet pages')
  await mkdir(path)
  await writeFile(
    join(path, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Quiet pages',
      version: '1.0',
      permissions: [
        'declarativeNetRequest',
        ...(!badge || badge === 'feedback'
          ? ['declarativeNetRequestFeedback']
          : badge === 'activeTab'
            ? ['activeTab']
            : []),
      ],
      action: badge ? {} : undefined,
      host_permissions: ['http://127.0.0.1/*'],
      web_accessible_resources: replacements
        ? [
            {
              resources: ['examples/static.js', 'examples/static.txt'],
              matches: ['http://127.0.0.1/*'],
            },
            {
              resources: ['examples/dynamic.js', 'examples/dynamic.txt'],
              matches: ['http://127.0.0.1/*'],
              use_dynamic_url: true,
            },
          ]
        : undefined,
      options_ui: { page: 'options.html', open_in_tab: false },
      background: { service_worker: 'worker.js' },
      declarative_net_request: {
        rule_resources: [
          { id: 'base', enabled: true, path: 'list.json' },
          { id: 'extra', enabled: false, path: 'extra.json' },
        ],
      },
    }),
  )
  const block = (id: number, part: string) => ({
    id,
    priority: 1,
    action: { type: 'block' },
    condition: { urlFilter: 'content-sample?' + part, resourceTypes: ['xmlhttprequest'] },
  })
  const extra: unknown[] = []
  if (replacements) {
    await mkdir(join(path, 'examples'))
    for (const [i, name] of ['static', 'dynamic'].entries()) {
      await writeFile(
        join(path, 'examples', name + '.js'),
        'document.body.dataset.key' + i + '="' + name + '"',
      )
      await writeFile(join(path, 'examples', name + '.txt'), name)
      for (const [n, format] of ['js', 'txt'].entries()) {
        const file = name + '.' + format
        extra.push({
          id: 20 + i * 2 + n,
          action: { type: 'redirect', redirect: { extensionPath: '/examples/' + file } },
          condition: {
            urlFilter: '/replacement/' + file,
            resourceTypes: [n ? 'xmlhttprequest' : 'script'],
          },
        })
      }
    }
  }
  await writeFile(
    join(path, 'list.json'),
    JSON.stringify([block(10, 'yellow'), block(11, 'peach'), ...extra]),
  )
  await writeFile(join(path, 'extra.json'), JSON.stringify([block(10, 'brown')]))
  await writeFile(
    join(path, 'worker.js'),
    `chrome.runtime.onMessage.addListener((message,s,r)=>{
    if (message.badge) {
      chrome.declarativeNetRequest.setExtensionActionOptions(message.badge,()=>r(chrome.runtime.lastError?.message || 'done'))
      return true
    }
    chrome.declarativeNetRequest.updateSessionRules({addRules:[message]},()=>r(chrome.runtime.lastError?.message || 'done'))
    return true
  })`,
  )
  await writeFile(
    join(path, 'options.html'),
    '<!doctype html><title>Quiet pages</title><p>Color filters</p>',
  )
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, path)
  const id = await d.page.evaluate(async (profileId) => {
    const list = await window.arc.request('extensions', { op: 'add', profileId })
    return list.find((item) => item.name === 'Quiet pages')!.id
  }, profileId)
  const change = (op: 'options' | 'disable' | 'enable' | 'remove') =>
    d.page.evaluate(
      ({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId, manager: true }),
      { op, id, profileId },
    )
  const options = async () => {
    const opened = d.app.waitForEvent('window')
    await change('options')
    const page = await opened
    await expect(page.getByText('Color filters')).toBeVisible()
    return page
  }
  await d.open()
  await d.ready('Hotel de Russie')
  const fetch = (name: string) =>
    d.guest(
      'fetch("/content-sample?"+' +
        JSON.stringify(name) +
        ',{cache:"no-store"}).then(r=>r.status,()=>0)',
    )
  return { id, change, options, fetch, block }
}

test('extension rules apply to real page requests and are removed with the package', async ({
  desktop: d,
}) => {
  const { options, fetch, block, change } = await install(d)
  const page = await options()
  const read = (page: Page) =>
    page.evaluate(async () => {
      const a = chrome.declarativeNetRequest
      return Promise.all([
        a.getEnabledRulesets(),
        (
          a as typeof a & { getDisabledRuleIds(input: { rulesetId: string }): Promise<number[]> }
        ).getDisabledRuleIds({ rulesetId: 'base' }),
        a.getDynamicRules(),
        a.getSessionRules(),
      ])
    })
  expect(await read(page)).toEqual([['base'], [], [], []])
  const status = async () => {
    const out = []
    for (const color of ['yellow', 'peach', 'brown', 'red', 'blue', 'other'])
      out.push(await fetch(color))
    return out
  }
  expect(await status()).toEqual([0, 0, 200, 200, 200, 200])
  await page.evaluate(
    async (rule) => {
      const a = chrome.declarativeNetRequest
      await a.updateDynamicRules({ addRules: [rule as chrome.declarativeNetRequest.Rule] })
      await a.updateStaticRules({ rulesetId: 'base', disableRuleIds: [10] })
      await a.updateEnabledRulesets({ enableRulesetIds: ['extra'] })
    },
    block(12, 'red'),
  )
  expect(await page.evaluate((rule) => chrome.runtime.sendMessage(rule), block(11, 'blue'))).toBe('done')
  expect(await read(page)).toEqual([['base', 'extra'], [10], [block(12, 'red')], [block(11, 'blue')]])
  expect(await status()).toEqual([200, 0, 0, 0, 0, 200])
  await d.restart()
  await d.ready('Hotel de Russie')
  expect(await status()).toEqual([200, 0, 0, 0, 200, 200])
  const again = await options()
  expect(await read(again)).toEqual([['base', 'extra'], [10], [block(12, 'red')], []])
  await change('disable')
  expect(await status()).toEqual([200, 200, 200, 200, 200, 200])
  await change('enable')
  expect(await status()).toEqual([200, 0, 0, 0, 200, 200])
  await change('remove')
  expect(await status()).toEqual([200, 200, 200, 200, 200, 200])
})

test('only matching requests in the installed Profile stop before reaching the server', async ({
  desktop: d,
}) => {
  const { options } = await install(d, true)
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' })
    res.end('received')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const fetch = (q: string) =>
      d.guest(
        'fetch(' + JSON.stringify(origin + '/content-sample?' + q) + ').then(r=>r.text(),()=>"blocked")',
      )
    expect(await fetch('yellow')).toBe('blocked')
    expect(await fetch('brown')).toBe('received')
    const page = await options()
    await page.evaluate(async () => {
      const api = chrome.declarativeNetRequest
      await api.updateSessionRules({
        addRules: [
          {
            id: 1,
            priority: 2,
            action: { type: api.RuleActionType.ALLOW },
            condition: { urlFilter: '?yellow-light|', initiatorDomains: ['127.0.0.1'] },
          },
        ],
      })
    })
    expect(await fetch('yellow-light')).toBe('received')
    expect(await fetch('yellow-dark')).toBe('blocked')
    expect(hits).toEqual(['/content-sample?brown', '/content-sample?yellow-light'])
    await focusNativeWindow(d, d.page)
    await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
    await expect(d.page.locator('.space-sliding')).toHaveCount(0)
    await d.open()
    await d.ready('Hotel de Russie')
    expect(await fetch('yellow')).toBe('received')
    await d.page.getByRole('button', { name: 'Switch to Personal', exact: true }).click()
    await expect(d.page.locator('.space-sliding')).toHaveCount(0)
    await d.ready('Hotel de Russie')
    expect(await fetch('yellow')).toBe('blocked')
    expect(hits).toEqual([
      '/content-sample?brown',
      '/content-sample?yellow-light',
      '/content-sample?yellow',
    ])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('rejected rule edits keep the prior list and callbacks wait for actual enforcement', async ({
  desktop: d,
}) => {
  const { options, fetch, block } = await install(d)
  const page = await options()
  const toggle = (enabled: boolean) =>
    page.evaluate(
      (enabled) =>
        new Promise<void>((resolve, reject) => {
          const api = chrome.declarativeNetRequest
          api.updateEnabledRulesets(
            enabled ? { enableRulesetIds: ['base'] } : { disableRulesetIds: ['base'] },
            () =>
              chrome.runtime.lastError ? reject(Error(chrome.runtime.lastError.message)) : resolve(),
          )
        }),
      enabled,
    )
  expect(await fetch('peach')).toBe(0)
  await toggle(false)
  expect(await fetch('peach')).toBe(200)
  await toggle(true)
  expect(await fetch('peach')).toBe(0)
  await page.evaluate(
    (rule) =>
      chrome.declarativeNetRequest.updateDynamicRules({
        addRules: [rule as chrome.declarativeNetRequest.Rule],
      }),
    block(1, 'blue'),
  )
  await expect(
    page.evaluate(
      (rule) =>
        chrome.declarativeNetRequest.updateDynamicRules({
          addRules: [rule as chrome.declarativeNetRequest.Rule],
        }),
      block(1, 'pink'),
    ),
  ).rejects.toThrow()
  expect(await fetch('blue')).toBe(0)
  expect(await fetch('pink')).toBe(200)
  await page.evaluate(() => chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1] }))
  expect(await fetch('blue')).toBe(200)
})

test('response-only decisions check the headers after a request and never swallow unrelated replies', async ({
  desktop: d,
}) => {
  const { options, change } = await install(d)
  const page = await options()
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
      Server: req.url === '/plain' ? 'ordinary' : 'Recipe/1.1',
    })
    res.end('received')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const fetch = (q: string) =>
      d.guest('fetch(' + JSON.stringify(origin + '/' + q) + ').then(r=>r.text(),()=>"blocked")')
    expect(await fetch('colored')).toBe('received')
    const entry = {
      id: 1,
      action: { type: 'block' },
      condition: {
        resourceTypes: ['xmlhttprequest'],
        urlFilter: '127.0.0.1',
        responseHeaders: [{ header: 'Server', values: ['recipe/*'] }],
      },
    }
    await page.evaluate(
      (rule) =>
        chrome.declarativeNetRequest.updateSessionRules({
          addRules: [rule as chrome.declarativeNetRequest.Rule],
        }),
      entry,
    )
    expect(await fetch('plain')).toBe('received')
    expect(await fetch('colored')).toBe('blocked')
    await change('disable')
    expect(await fetch('colored')).toBe('received')
    expect(hits).toEqual(['/colored', '/plain', '/colored', '/colored'])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('an extension removes matching query fields before the server sees them and preserves the page anchor', async ({
  desktop: d,
}) => {
  const { options, change } = await install(d, false, false, 'feedback')
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
      'Content-Type': 'text/html',
    })
    res.end('<title>Clean links</title>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const fetch = (path: string) =>
      d.guest('fetch(' + JSON.stringify(origin + path) + ').then(r=>r.status,()=>0)')
    const page = await options()
    await showCount(page)
    const tabId = await badgeTab(page)
    await page.evaluate(async () => {
      const api = chrome.declarativeNetRequest
      await api.updateSessionRules({
        addRules: [
          {
            id: 33,
            priority: 2,
            action: {
              type: api.RuleActionType.REDIRECT,
              redirect: { transform: { queryTransform: { removeParams: ['campaign'] } } },
            },
            condition: {
              urlFilter: '/clean-link?',
              resourceTypes: [api.ResourceType.XMLHTTPREQUEST, api.ResourceType.MAIN_FRAME],
            },
          },
          {
            id: 34,
            priority: 2,
            action: { type: api.RuleActionType.REDIRECT, redirect: { transform: { query: '' } } },
            condition: { urlFilter: '/forget-all?' },
          },
          {
            id: 35,
            priority: 2,
            action: { type: api.RuleActionType.ALLOW },
            condition: { urlFilter: 'campaign=essential' },
          },
        ],
      })
    })
    expect(await fetch('/clean-link?a=A%20B&campaign=summer&a=B%2BC&campaign=fall')).toBe(200)
    expect(hits).toEqual(['/clean-link?a=A%20B&a=B%2BC'])
    expect(await fetch('/clean-link?campaign=essential')).toBe(200)
    expect(await fetch('/forget-all?test=123')).toBe(200)
    expect(await fetch('/keep?campaign=fall')).toBe(200)
    expect(hits.slice(1)).toEqual([
      '/clean-link?campaign=essential',
      '/forget-all',
      '/keep?campaign=fall',
    ])
    expect(await readBadge(page, tabId)).toBe('2')
    await focusNativeWindow(d, d.page)
    await d.open(origin + '/clean-link?campaign=spring&item=20#section')
    await d.ready('Clean links')
    expect(await readBadge(page, await badgeTab(page))).toBe('1')
    expect(await d.guest('location.href')).toBe(origin + '/clean-link?item=20#section')
    expect(hits.filter((path) => path.startsWith('/clean-link?') && path.includes('item'))).toEqual([
      '/clean-link?item=20',
    ])
    await change('disable')
    expect(await fetch('/clean-link?campaign=summer')).toBe(200)
    expect(hits).toContain('/clean-link?campaign=summer')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('extension policies can restrict a frame while the site keeps its own policy and an allow exception restores scripts', async ({
  desktop: d,
}) => {
  const { options, change } = await install(d, false, false, 'feedback')
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    res.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/html',
      'Content-Security-Policy': "img-src 'none'",
      'Permissions-Policy': 'microphone=()',
    })
    res.end(
      '<title>Frame policies</title><body><img src="/picture"><script>document.body.dataset.script="ran"</script>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const page = await options()
    await page.evaluate(async () => {
      const api = chrome.declarativeNetRequest
      await api.updateSessionRules({
        addRules: [
          {
            id: 41,
            action: {
              type: api.RuleActionType.MODIFY_HEADERS,
              responseHeaders: [
                {
                  header: 'Content-Security-Policy',
                  operation: api.HeaderOperation.APPEND,
                  value: "script-src 'none'",
                },
                {
                  header: 'Permissions-Policy',
                  operation: api.HeaderOperation.APPEND,
                  value: 'camera=()',
                },
              ],
            },
            condition: { urlFilter: '/policy-demo', resourceTypes: [api.ResourceType.MAIN_FRAME] },
          },
          {
            id: 42,
            action: { type: api.RuleActionType.ALLOW },
            condition: {
              urlFilter: '/policy-demo/exception',
              resourceTypes: [api.ResourceType.MAIN_FRAME],
            },
          },
        ],
      })
    })
    await focusNativeWindow(d, d.page)
    await showCount(page)
    const open = async (path: string) => {
      await d.open(origin + path)
      await d.ready('Frame policies')
      return d.guest(
        `[document.body.dataset.script || 'off', document.featurePolicy.allowsFeature('camera'), document.featurePolicy.allowsFeature('microphone')]`,
      )
    }
    expect(await open('/policy-demo')).toEqual(['off', false, false])
    // Two policy fields from the same matching rule count only once.
    expect(await readBadge(page, await badgeTab(page))).toBe('1')
    expect(await open('/policy-demo/exception')).toEqual(['ran', true, false])
    expect(await readBadge(page, await badgeTab(page))).toBe('')
    await change('disable')
    expect(await open('/policy-demo/disabled')).toEqual(['ran', true, false])
    expect(hits).not.toContain('/picture')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('only packaged public replacements reach a tab and their temporary URLs rotate after a reload', async ({
  desktop: d,
}) => {
  const { options, change } = await install(d, false, true)
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url!)
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain',
    })
    res.end('from server')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    // Chromium can canonicalize the final response URL back to its stable
    // package ID. Inspect the actual redirect target at the network layer.
    const targets = await d.app.evaluateHandle(
      ({ webContents }, { origin, home }) => {
        const guest = webContents.getAllWebContents().find((w) => w.getURL() === home)!
        const redirects: string[] = []
        guest.session.webRequest.onBeforeRedirect({ urls: [origin + '/*'] }, ({ redirectURL }) =>
          redirects.push(redirectURL),
        )
        return redirects
      },
      { origin, home: d.url },
    )
    const fetch = (path: string) =>
      d.guest(
        'fetch(' + JSON.stringify(origin + '/replacement/' + path) + ').then(r=>r.text(),()=>"blocked")',
      )
    const publicURL = async () =>
      (await options()).evaluate(() =>
        ['static.txt', 'dynamic.txt'].map((name) => chrome.runtime.getURL('/examples/' + name)),
      )
    const urls = await publicURL()
    expect(new URL(urls[0]).hostname).not.toBe(new URL(urls[1]).hostname)
    expect(await fetch('static.txt')).toBe('static')
    expect(await fetch('dynamic.txt')).toBe('dynamic')
    expect(await targets.evaluate((a) => a.slice())).toEqual(urls)
    expect(
      await d.guest(`Promise.all(['static','dynamic'].map((name,n)=>new Promise(resolve=>{
      const script=document.createElement('script')
      script.onload=()=>resolve(document.body.dataset['key'+n])
      script.onerror=()=>resolve('blocked')
      script.src='${origin}/replacement/'+name+'.js'
      document.body.appendChild(script)
    })))`),
    ).toEqual(['static', 'dynamic'])
    expect(hits).toEqual([])
    await change('disable')
    expect(await fetch('dynamic.txt')).toBe('from server')
    await change('enable')
    const next = await publicURL()
    expect(next[0]).toBe(urls[0])
    expect(next[1]).not.toBe(urls[1])
    expect(await fetch('dynamic.txt')).toBe('dynamic')
    expect(await targets.evaluate((a) => a.at(-1))).toEqual(next[1])
    await targets.dispose()
    expect(hits).toEqual(['/replacement/dynamic.txt'])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

async function badgeTab(options: Page) {
  return options.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id!)
}
function readBadge(options: Page, tabId?: number) {
  return options.evaluate(
    (tabId) => chrome.action.getBadgeText(tabId === undefined ? {} : { tabId }),
    tabId,
  )
}
function showCount(options: Page, enabled = true) {
  return options.evaluate(
    (displayActionCountAsBadgeText) =>
      chrome.declarativeNetRequest.setExtensionActionOptions({ displayActionCountAsBadgeText }),
    enabled,
  )
}

test('Request counts follow the document, yield to explicit badges and survive a restart as a preference only', async ({
  desktop: d,
}) => {
  const { options, fetch } = await install(d, false, false, 'feedback')
  const page = await options()
  const tabId = await badgeTab(page)
  expect(tabId).toBeGreaterThan(0)
  await page.evaluate(() => chrome.action.setBadgeText({ text: 'off' }))
  expect(await fetch('yellow')).toBe(0)
  expect(await fetch('peach')).toBe(0)
  expect(await fetch('olive')).toBe(200)
  expect(await readBadge(page, tabId)).toBe('off')
  await showCount(page)
  expect(await readBadge(page, tabId)).toBe('2')
  expect(await readBadge(page)).toBe('off')
  const text = (value: string | null) =>
    page.evaluate(({ tabId, value }) => chrome.action.setBadgeText({ tabId, text: value as string }), {
      tabId,
      value,
    })
  await text('OK')
  expect(await fetch('yellow')).toBe(0)
  expect(await readBadge(page, tabId)).toBe('OK')
  await text('')
  expect(await readBadge(page, tabId)).toBe('')
  await text(null)
  expect(await readBadge(page, tabId)).toBe('3')
  const change = (increment: number) =>
    page.evaluate(
      ({ tabId, increment }) =>
        chrome.runtime.sendMessage({ badge: { tabUpdate: { tabId, increment } } }),
      { tabId, increment },
    )
  expect(await change(1.5)).toMatch(/Invalid badge/)
  expect(await change(2147483648)).toMatch(/Invalid badge/)
  expect(await readBadge(page, tabId)).toBe('3')
  expect(await change(-9)).toBe('done')
  expect(await readBadge(page, tabId)).toBe('off')
  expect(await change(14)).toBe('done')
  expect(await readBadge(page, tabId)).toBe('14')
  await d.guest("history.pushState(null,'','#section')")
  expect(await readBadge(page, tabId)).toBe('14')
  await showCount(page, false)
  expect(await readBadge(page, tabId)).toBe('off')
  expect(await change(1)).toMatch(/unless displaying action count/)
  await showCount(page)
  expect(await readBadge(page, tabId)).toBe('14')
  await d.guest("location.assign('/next')")
  await d.ready('Italian Gardens')
  expect(await readBadge(page, tabId)).toBe('off')
  expect(await fetch('yellow')).toBe(0)
  expect(await readBadge(page, tabId)).toBe('1')
  await d.restart()
  await d.ready('Italian Gardens')
  const next = await options()
  const id = await badgeTab(next)
  expect(await readBadge(next, id)).toBe('')
  expect(await fetch('peach')).toBe(0)
  expect(await readBadge(next, id)).toBe('1')
})

test('Request counts are visible on the tile and pin without exposing them to a package without feedback access', async ({
  desktop: d,
}, info) => {
  const { options, fetch } = await install(d, false, false, 'private')
  const page = await options()
  const tabId = await badgeTab(page)
  const hidden = '<<declarativeNetRequestActionCount>>'
  await showCount(page)
  expect(await readBadge(page, tabId)).toBe(hidden)
  expect(await fetch('yellow')).toBe(0)
  expect(await readBadge(page, tabId)).toBe(hidden)
  await focusNativeWindow(d, d.page)
  const field = d.page.locator('.sidebar .address')
  await field.hover()
  await field.locator('.site-trigger').click()
  const tile = d.page.locator('.site-ext .action-badge')
  await expect(tile).toHaveText('1')
  await d.page.locator('.site-ext .icon-btn').hover()
  await d.page.getByRole('button', { name: 'Pin Quiet pages' }).click()
  await d.page.keyboard.press('Escape')
  const pin = field.locator('.extension-pin .action-badge')
  await field.hover()
  await expect(pin).toHaveText('1')
  await d.guest(
    "Promise.all(Array.from({length:11},()=>fetch('/content-sample?yellow',{cache:'no-store'}).then(()=>1,()=>0)))",
  )
  await expect(pin).toHaveText('12')
  await d.snap(info.outputPath('request-count.png'))
  expect(await readBadge(page, tabId)).toBe(hidden)
  await page.evaluate((tabId) => chrome.action.setBadgeText({ tabId, text: 'Mine' }), tabId)
  expect(await readBadge(page, tabId)).toBe('Mine')
  await expect(pin).toHaveText('Mine')
  await page.evaluate(
    (tabId) => chrome.action.setBadgeText({ tabId, text: null as unknown as string }),
    tabId,
  )
  await expect(pin).toHaveText('12')
  await showCount(page, false)
  await expect(pin).toHaveCount(0)
  expect(await readBadge(page, tabId)).toBe('')
})

test('Reading a count with activeTab needs a click on this origin and cannot cross Profiles', async ({
  desktop: d,
}) => {
  const { id, options, fetch } = await install(d, true, false, 'activeTab')
  const page = await options()
  const tabId = await badgeTab(page)
  const hidden = '<<declarativeNetRequestActionCount>>'
  await showCount(page)
  expect(await fetch('yellow')).toBe(0)
  expect(await readBadge(page, tabId)).toBe(hidden)
  await focusNativeWindow(d, d.page)
  await applicationAction(d, 'extension:' + id)
  await expect.poll(() => readBadge(page, tabId)).toBe('1')
  await d.guest("location.assign('/next')")
  await d.ready('Italian Gardens')
  expect(await readBadge(page, tabId)).toBe('')
  expect(await fetch('peach')).toBe(0)
  expect(await readBadge(page, tabId)).toBe('1')

  const server = createServer((_req, res) => res.end('<title>Another site</title>'))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    await d.guest('location.assign(' + JSON.stringify(origin) + ')')
    await d.ready('Another site')
    expect(await fetch('yellow')).toBe(0)
    expect(await readBadge(page, tabId)).toBe(hidden)
    await d.page.getByRole('button', { name: 'Switch to Work', exact: true }).click()
    await expect(d.page.locator('.space-sliding')).toHaveCount(0)
    await d.open()
    await d.ready('Hotel de Russie')
    const workId = await d.page
      .locator('.page-frame.active webview')
      .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
    expect(await fetch('yellow')).toBe(200)
    await expect(readBadge(page, workId)).rejects.toThrow(/No such tab in this Profile/)
    expect(
      await page.evaluate(
        (tabId) => chrome.runtime.sendMessage({ badge: { tabUpdate: { tabId, increment: 1 } } }),
        workId,
      ),
    ).toMatch(/No such tab in this Profile/)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
