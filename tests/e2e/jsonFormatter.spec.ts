import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'
import { applicationAction } from './nativeMenu'

const source = String.raw`{"name":"Rome 🌿","route":"https://example.test/garden","sample":[{"price":38.50,"id":9007199254740997},{"open":true,"tag":null}],"blank":[],"more":{},"caption":"<button onclick=alert(1)>X</button>","__proto__":{"id":"safe"}}`
async function api(d: Desktop) {
  await d.skip()
  const hits: string[] = []
  const server = createServer((req, res) => {
    const path = req.url ?? ''
    if (path === '/favicon.ico') {
      res.writeHead(204)
      return res.end()
    }
    hits.push((req.method ?? '') + ' ' + path)
    if (path === '/data') res.setHeader('Content-Security-Policy', "default-src 'none'")
    if (path === '/large') {
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify(Array.from({ length: 4200 }, (_, i) => i)))
    }
    res.setHeader(
      'content-type',
      (path === '/plain'
        ? 'text/plain'
        : path === '/html'
          ? 'text/html'
          : path === '/problem'
            ? 'application/problem+json'
            : 'application/json') + '; charset=utf-8',
    )
    return res.end(
      path === '/invalid' ? '{"name":' : path === '/html' ? '<pre>' + source + '</pre>' : source,
    )
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  return {
    url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port,
    hits,
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}

const hasViewer = (d: Desktop) => d.guest('!!document.querySelector("#jsonFormatterParsed")')
const at = (d: Desktop, path: string) =>
  expect.poll(() => d.guest('document.readyState==="complete" && location.pathname')).toBe(path)

test('Developer Mode shows the response tree, original text and console value without requesting the URL again', async ({
  desktop: d,
}, info) => {
  const s = await api(d)
  try {
    await d.open(s.url + '/data')
    await at(d, '/data')
    await expect.poll(() => hasViewer(d)).toBe(true)
    expect(await d.guest("document.querySelector('#jsonFormatterRaw').textContent")).toBe(source)
    expect(await d.guest('window.json?.name')).toBe('Rome 🌿')
    expect(await d.guest('window.json.__proto__.id')).toBe('safe')
    expect(await d.guest("!!document.querySelector('button[onclick]')")).toBe(false)
    expect(await d.guest("document.querySelector('.s a').href")).toBe('https://example.test/garden')
    const parsed = await d.guest<string>("document.querySelector('#jsonFormatterParsed').innerText")
    expect(parsed).toContain('9007199254740997')
    expect(parsed).toContain('38.50')
    expect(await d.guest("getComputedStyle(document.querySelector('.entry')).fontSize")).toBe('13px')
    await d.snap(info.outputPath('json-light.png'))
    await d.guestClick('[aria-label="Collapse sample"]')
    const state = () => d.guest("document.querySelector('.entry.collapsed')?.dataset.size")
    await expect.poll(state).toBe(' // 2 items')
    await d.guestClick('#buttonPlain')
    await expect.poll(() => d.guest("document.querySelector('#jsonFormatterRaw').hidden")).toBe(false)
    await d.snap(info.outputPath('json-raw.png'))
    await d.guestClick('#buttonFormatted')
    await expect.poll(state).toBe(' // 2 items')
    await d.guestClick('[aria-label="Expand sample"]')
    await d.guestClick('[aria-label="Collapse item 1"]', ['meta'])
    await expect.poll(() => d.guest("document.querySelectorAll('.entry.collapsed').length")).toBe(2)
    await d.guestKey('Space')
    await expect.poll(() => d.guest("document.querySelectorAll('.entry.collapsed').length")).toBe(1)
    await applicationAction(d, 'dark')
    await expect
      .poll(() => d.guest('getComputedStyle(document.body).backgroundColor'))
      .toBe('rgb(26, 26, 26)')
    await d.snap(info.outputPath('json-dark.png'))
    await applicationAction(d, 'devMode')
    await expect.poll(() => hasViewer(d)).toBe(false)
    expect(await d.guest("document.querySelector('body>pre').textContent")).toBe(source)
    expect(await d.guest("'json' in window")).toBe(false)
    expect(await d.guest("!!document.querySelector('body>.json-formatter-container')")).toBe(true)
    await applicationAction(d, 'devMode')
    await expect.poll(() => hasViewer(d)).toBe(true)
    expect(s.hits).toEqual(['GET /data'])
  } finally {
    s.close()
  }
})

test('Developer Mode leaves HTML and malformed JSON intact, handles a +json response and plain JSON text, and honors Profile settings', async ({
  desktop: d,
}) => {
  const s = await api(d)
  const p = d.page
  const setting = p.getByRole('combobox', { name: 'JSON Formatter in Developer Mode' })
  try {
    await d.open('arc://settings/system')
    await expect(setting).toHaveValue('device')
    await setting.selectOption('dark')
    for (const path of ['/html', '/invalid', '/problem', '/plain']) {
      await d.open(s.url + path)
      await at(d, path)
      if (path === '/html' || path === '/invalid') {
        expect(await hasViewer(d)).toBe(false)
        expect(await d.guest("!!document.querySelector('pre')")).toBe(true)
      } else {
        await expect.poll(() => hasViewer(d)).toBe(true)
        await expect
          .poll(() => d.guest('getComputedStyle(document.body).backgroundColor'))
          .toBe('rgb(26, 26, 26)')
      }
    }
    const tab = await p.locator('.side-row.current').getAttribute('data-item')
    await d.open('arc://settings/system')
    await setting.selectOption('off')
    await p.locator('.side-row[data-item="' + tab + '"]').click()
    await at(d, '/plain')
    await expect.poll(() => hasViewer(d)).toBe(false)
    expect(await d.guest("document.querySelector('body>pre').textContent")).toBe(source)
    expect(s.hits).toEqual(['GET /html', 'GET /invalid', 'GET /problem', 'GET /plain'])
    await d.restart()
    await d.open('arc://settings/system')
    await expect(d.page.getByRole('combobox', { name: 'JSON Formatter in Developer Mode' })).toHaveValue(
      'off',
    )
  } finally {
    s.close()
  }
})

test('a long response is rendered incrementally while Raw contains every row', async ({
  desktop: d,
}) => {
  const s = await api(d)
  try {
    await d.open(s.url + '/large')
    await at(d, '/large')
    const rows = () => d.guest("document.querySelectorAll('.blockInner>.entry').length")
    await expect.poll(rows).toBe(2000)
    expect(
      await d.guest("JSON.parse(document.querySelector('#jsonFormatterRaw').textContent).length"),
    ).toBe(4200)
    for (const n of [4000, 4200]) {
      await d.guest("document.querySelector('.more').scrollIntoView()")
      await d.guestClick('.more')
      await expect.poll(rows).toBe(n)
    }
    expect(await d.guest("!!document.querySelector('.more')")).toBe(false)
    expect(s.hits).toEqual(['GET /large'])
  } finally {
    s.close()
  }
})
