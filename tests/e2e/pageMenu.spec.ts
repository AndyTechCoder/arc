import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { expect, mod, primary, test, type Desktop } from './browser'
import { addStudioProfile } from './studio'
import { searchAction } from './searchActions'
import { pick, focusNativeWindow } from './nativeMenu'

async function choose(d: Desktop, target: string, ...path: string[]) {
  await pick(d, () => d.guestClick(target, [], undefined, 'right'), path)
}

async function menuWindow(d: Desktop, before: Desktop['page'][]) {
  // A new shell target can commit its URL before React has mounted or
  // AppKit has ordered the window on screen. Check the same target for
  // both, including when a guest target is announced first.
  const shell = d.page.url()
  let shown: Desktop['page'] | undefined
  await expect
    .poll(
      async () => {
        const candidate = d.app.windows().find((w) => !before.includes(w) && w.url() === shell)
        if (!candidate || !(await candidate.locator('.app').isVisible())) return false
        const window = await d.app.browserWindow(candidate)
        try {
          if (!(await window.evaluate((w) => !w.isDestroyed() && w.isVisible()))) return false
          shown = candidate
          return true
        } finally {
          await window.dispose()
        }
      },
      { timeout: 12_000, message: 'Waiting for the new browser window to appear' },
    )
    .toBe(true)
  return shown!
}

test('real guest link menus open a background tab and a separate private session', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('localStorage.setItem("session","primary")')
  await choose(d, '#link', 'Open Link in New Tab')
  await expect.poll(async () => (await d.snapshot()).spaces[0].today.length).toBe(2)
  const { items, spaces } = await d.snapshot()
  const [source, child] = spaces[0].today
  expect(items[child]).toMatchObject({ referrerId: source, pages: [{ url: d.url + 'next' }] })
  expect(await d.guest('document.title')).toBe('Hotel de Russie')
  await expect(d.page.locator('.side-row').filter({ hasText: 'Italian Gardens' })).toHaveCount(1)
  const before = d.app.windows()
  await choose(d, '#new', 'Open Link in Incognito Window')
  const win = await menuWindow(d, before)
  await expect(win.locator('.private-badge')).toHaveText('Incognito')
  expect(
    await win.evaluate(async () => (await window.arc.request('bootstrap', undefined)).options.mode),
  ).toBe('incognito')
  await expect(win.locator('.page-frame.active.visible webview')).toHaveCount(1)
  await expect
    .poll(() =>
      win
        .locator('.page-frame.active.visible webview')
        .first()
        .evaluate((el) => (el as Electron.WebviewTag).getTitle())
        .catch(() => ''),
    )
    .toBe('Around Rome')
  expect(
    await win
      .locator('.page-frame.active.visible webview')
      .first()
      .evaluate((el) =>
        (el as Electron.WebviewTag).executeJavaScript('localStorage.getItem("session")'),
      ),
  ).toBeNull()
})
test('the native editing and selected-text menus act on the intended element', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await choose(d, 'input', 'Writing direction', 'Right to left')
  await expect.poll(() => d.guest('document.querySelector("input").dir')).toBe('rtl')
  await d.guest(
    'document.activeElement.blur();document.getSelection().selectAllChildren(document.querySelector("h1"))',
  )
  await choose(d, 'h1', 'Copy link to highlight')
  await expect(d.page.locator('.toast')).toHaveText('Link copied to highlight')
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('clipboard', {})))
    .toBe(d.url + '#:~:text=Hotel%20de%20Russie')
})

test('Capture Image lifts a 160 by 100 image, keeping its rendered resolution and the 10 pt menu gap', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(async()=>{
    const image=document.createElement('img')
    image.id="image"
    image.style="position:fixed;top:58px;right:24px;width:160px;height:100px"
    image.src="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="#769ecb"/><circle cx="200" cy="90" r="56" fill="#f7e1be"/><path d="M0 190L125 84L203 149L277 97L320 147V200H0Z" fill="#264736"/></svg>')
    document.body.append(image)
    await image.decode()
  })()`)
  await d.app.evaluate(({ clipboard }) => clipboard.clear())
  await choose(d, '#image', 'Copy Image')
  await expect
    .poll(() =>
      d.app.evaluate(async ({ clipboard }) => (await clipboard.read())[0]?.types.includes('image/png')),
    )
    .toBe(true)
  await expect(d.page.locator('.toast')).toHaveCount(0)
  await choose(d, '#image', 'Capture Image…')
  const p = d.page,
    menu = p.locator('.capture-menu')
  await expect(menu).toBeVisible()
  await d.snap(info.outputPath('capture-image.png'))
  expect((await d.snapshot()).settings.captureHintSeen).toBe(false)
  const rect = (await p.locator('.cap-lens').boundingBox())!
  const field = (await p.locator('.capture-field').boundingBox())!
  const controls = (await menu.boundingBox())!
  expect(rect.width).toBeCloseTo(160, 1)
  expect(rect.height).toBeCloseTo(100, 1)
  expect(rect.x - field.x).toBeCloseTo((field.width - 273 - 160) / 2, 1)
  expect(controls.x - (rect.x + rect.width + 4)).toBeCloseTo(10, 1)
  const scale = await p
    .locator('.cap-dim')
    .evaluate((e: HTMLImageElement) => e.naturalWidth / e.clientWidth)
  expect(
    await p
      .getByAltText('Selected area')
      .evaluate((e: HTMLImageElement) => [e.naturalWidth, e.naturalHeight]),
  ).toEqual([Math.round(160 * scale), Math.round(100 * scale)])
  await menu.getByText('Retake').click()
  await expect(menu).toHaveCount(0)
  await expect(p.locator('.cap-instructions')).toBeVisible()
  await expect(p.locator('.cap-hint')).toContainText('Next time, hold')
  await expect.poll(async () => (await d.snapshot()).settings.captureHintSeen).toBe(true)
})

async function splitState(d: Desktop) {
  const { spaces, items } = await d.snapshot()
  const tab = items[spaces[0].activeId!]
  if (tab?.kind !== 'tab') throw Error('No active tab')
  return {
    urls: tab.pages.map((p) => p.url.slice(d.url.length)),
    axis: tab.axis,
    focus: tab.pages.findIndex((p) => p.id === tab.activePage),
    ids: tab.pages.map((p) => p.id),
  }
}

test('links insert after the clicked split pane, preserve its orientation and stop at four', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`document.querySelector('input').value='Keep this note'
  document.getElementById('new').style='position:fixed;top:0;left:12px;z-index:3'`)
  const [pageID] = (await splitState(d)).ids
  const left = '[data-page-id="' + pageID + '"] webview'
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  const initial = await splitState(d)
  expect(initial).toMatchObject({ urls: ['', 'next'], axis: 'horizontal', focus: 1 })
  await pick(d, () => d.guestClick('#new', [], left, 'right'), ['Open Link in Split View'])
  await d.ready('Around Rome')
  const three = await splitState(d)
  expect(three).toMatchObject({ urls: ['', 'elsewhere', 'next'], axis: 'horizontal', focus: 1 })
  expect(three.ids[2]).toBe(initial.ids[1])
  const p = d.page
  await p.locator('.page-frame.active').getByLabel('Split View Menu').click()
  await p.getByText('Convert to Vertical Split View').click()
  await expect.poll(async () => (await splitState(d)).axis).toBe('vertical')
  await d.guest("document.getElementById('new').href='/postcard'", left)
  await d.guestClick('#new', ['alt'], left)
  await d.ready('A postcard from Rome')
  const four = await splitState(d)
  expect(four).toMatchObject({ urls: ['', 'postcard', 'elsewhere', 'next'], axis: 'vertical', focus: 1 })
  expect(four.ids.slice(2)).toEqual(three.ids.slice(1))
  await d.snap(info.outputPath('links-in-stacked-panes.png'))
  let requests = 0
  const server = createServer((_req, res) => {
    requests++
    res.end('Unexpected fifth pane')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const { port } = server.address() as { port: number }
    await d.guest("document.getElementById('new').href='http://127.0.0.1:" + port + "/fifth'", left)
    await pick(d, () => d.guestClick('#new', [], left, 'right'), ['Open Link in Split View'])
    await expect(p.locator('.toast')).toContainText('Cannot Add New Pane')
    await d.guestClick('#new', ['alt'], left)
    expect((await splitState(d)).ids).toEqual(four.ids)
    expect(await d.guest("document.querySelector('input').value", left)).toBe('Keep this note')
    expect(requests).toBe(0)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

async function labels(d: Desktop, selector: string | (() => Promise<void>)) {
  await d.app.evaluate(({ Menu }) => {
    const native = Menu as typeof Menu & { labels?: string[]; speech?: string[] }
    delete native.speech
    delete native.labels
    const show = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      Menu.prototype.popup = show
      const speech = this.items.find((i) => i.label === 'Speech')
      native.speech = speech?.submenu?.items.map((i) => i.role?.toLowerCase() ?? '')
      native.labels = this.items
        .filter((i) => i.visible)
        .map((i) => (i.type === 'separator' ? '|' : i.label))
      options?.callback?.()
    }
  })
  if (typeof selector === 'string') await d.guestClick(selector, [], undefined, 'right')
  else await selector()
  const read = () => d.app.evaluate(({ Menu }) => (Menu as typeof Menu & { labels?: string[] }).labels)
  await expect.poll(read).toBeDefined()
  return (await read())!
}

test('Chromium uses the Mac language in page menus alongside Arc link commands', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  // Only the language returned by Electron is varied. No change to
  // the test Mac's language or the languages offered to the website.
  await d.app.evaluate(({ app }) => {
    app.getLocale = () => 'ru-RU'
  })
  const link = await labels(d, '#link')
  expect(link.slice(0, 8)).toEqual([
    'Открыть ссылку в новой вкладке',
    'Открыть ссылку в новом окне',
    'Open Link in Split View',
    'Open Link in Little Arc',
    'Открыть ссылку в режиме инкогнито',
    '|',
    'Сохранить ссылку как…',
    'Скопировать адрес ссылки',
  ])
  expect(link).toContain('Найти "Explore the gardens" в Google')
  expect(link.at(-1)).toBe('Просмотреть код')
  await choose(d, '#link', 'Открыть ссылку в новой вкладке')
  await expect(d.page.locator('.side-row').filter({ hasText: 'Italian Gardens' })).toHaveCount(1)
  await d.ready('Hotel de Russie')
  await d.app.evaluate(({ app }) => {
    app.getLocale = () => 'zh-Hant-HK'
  })
  expect((await labels(d, '#link'))[0]).toBe('在新分頁中開啟連結')
  const field = await labels(d, 'input')
  expect(field).toContain('文字方向')
  await choose(d, 'input', '文字方向', '由右至左')
  await expect.poll(() => d.guest('document.querySelector("input").dir')).toBe('rtl')
})

test('native page menus put selected text and link actions in their own order', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const plain = await labels(d, 'h1')
  expect(plain.slice(0, 7)).toEqual(['Back', 'Forward', 'Reload', '|', 'Save As…', 'Print…', 'Cast…'])
  expect(plain[7]).toMatch(/^Translate to /)
  expect(plain.slice(-3)).toEqual(['|', 'View Page Source', 'Inspect'])
  const link = await labels(d, '#link')
  expect(link.slice(0, 12)).toEqual([
    'Open Link in New Tab',
    'Open Link in New Window',
    'Open Link in Split View',
    'Open Link in Little Arc',
    'Open Link in Incognito Window',
    '|',
    'Save Link As…',
    'Copy Link Address',
    '|',
    'Copy',
    'Copy link to highlight',
    'Search Google for "Explore the gardens"',
  ])
  expect(link.slice(-3)).toEqual(['Print…', '|', 'Inspect'])
  await choose(d, '#link', 'Copy')
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('clipboard', {})))
    .toBe('Explore the gardens')
  await choose(d, '#link', 'Copy link to highlight')
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('clipboard', {})))
    .toBe(d.url + '#:~:text=Explore%20the%20gardens')
  await d.guest('document.getSelection().selectAllChildren(document.querySelector("h1"))')
  const text = await labels(d, 'h1')
  expect(
    text.slice(
      text.indexOf('Search Google for "Hotel de Russie"'),
      text.indexOf('Copy link to highlight') + 1,
    ),
  ).toEqual(['Search Google for "Hotel de Russie"', 'Copy', 'Copy link to highlight'])
  expect(text).toContain('Translate Selection to English')
  expect(link).not.toContain('Translate Selection to English')
  await d.guest('document.getSelection().removeAllRanges();document.querySelector("input").select()')
  expect(await labels(d, 'input')).not.toContain('Translate Selection to English')
})

test('native text commands use a live selection and stay out of passwords and ordinary links', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const check = async (target: string, selected: boolean) => {
    const rows = await labels(d, target)
    const speech = await d.app.evaluate(
      ({ Menu }) => (Menu as typeof Menu & { speech?: string[] }).speech,
    )
    if (process.platform === 'darwin' && selected) {
      expect(rows.slice(rows.indexOf('Inspect'), rows.indexOf('Speech') + 1)).toEqual([
        'Inspect',
        '|',
        'Speech',
      ])
      expect(speech).toEqual(['startspeaking', 'stopspeaking'])
      if (process.arch === 'x64') expect(rows).not.toContain('Writing Tools…')
    } else {
      expect(speech).toBeUndefined()
      expect(rows).not.toContain('Writing Tools…')
    }
  }
  await check('#link', false)
  await d.guest('document.getSelection().selectAllChildren(document.querySelector("h1"))')
  await check('h1', true)
  await d.guest(
    `const field=document.querySelector("input");field.focus();field.value="A short message";field.select();true`,
  )
  await check('input', true)
  await d.guest('field.type="password";field.select();true')
  await check('input', false)
})

test('a page in a Peek or Little Arc keeps its own menu without adding a pane to the underlying tab', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['shift'])
  await d.ready('Italian Gardens')
  const expected = [
    'Open Link in New Tab',
    'Open Link in New Window',
    'Open Link in Little Arc',
    'Open Link in Incognito Window',
    '|',
  ]
  expect((await labels(d, '#new')).slice(0, 5)).toEqual(expected)
  await d.guestKey('Escape')
  await d.ready('Hotel de Russie')
  const next = d.app.waitForEvent('window')
  await d.page.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url)
  d.page = await next
  await d.ready('Hotel de Russie')
  expect((await labels(d, '#link')).slice(0, 5)).toEqual(expected)
})

test('native page menu follows the selected anchor policy in tabs and Split View', async ({
  desktop: d,
}) => {
  test.skip(process.env.ARC_NATIVE_PAGES === '0')
  await d.skip()
  await d.open(d.url + 'postcard?from=menu#private')
  await d.ready('A postcard from Rome')
  await d.guest("document.querySelector('#link').referrerPolicy='origin'; void 0")
  await choose(d, '#link', 'Open Link in New Tab')
  await d.page.locator('.today .tab').filter({ hasText: 'Italian Gardens' }).click()
  await d.ready('Italian Gardens')
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url, true])
  await d.guest("document.querySelector('#new').rel='noreferrer'; void 0")
  await choose(d, '#new', 'Open Link in Split View')
  await d.ready('Around Rome')
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual(['', true])
  await expect(d.page.locator('.page-frame.visible.split')).toHaveCount(2)
})

test('Little Arc sends a menu link to a background tab without replacing its own document', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard?selection=cafe#private')
  await d.ready('A postcard from Rome')
  const main = d.page
  const windows = d.app.windows()
  await d.guest("document.querySelector('#link').referrerPolicy='origin'")
  await choose(d, '#link', 'Open Link in Little Arc')
  const little = (d.page = await menuWindow(d, windows))
  await expect(little.locator('.little-toolbar')).toBeVisible()
  await d.ready('Italian Gardens')
  if (process.env.ARC_NATIVE_PAGES !== '0')
    expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url, true])
  await d.guest(
    "document.querySelector('input').value='Leave me here';document.querySelector('#new').referrerPolicy='origin'",
  )
  await choose(d, '#new', 'Open Link in New Tab')
  const child = main.locator('.today .tab').filter({ hasText: 'Around Rome' })
  await expect(child).toHaveCount(1)
  const backgroundId = await child.getAttribute('data-item')
  expect(backgroundId).toBeTruthy()
  await expect(main.locator('.today .tab.current')).toContainText('A postcard from Rome')
  expect(await d.guest('[document.title,document.querySelector("input").value]')).toEqual([
    'Italian Gardens',
    'Leave me here',
  ])
  await d.guest("document.querySelector('#new').rel='noreferrer'")
  const before = d.app.windows()
  await choose(d, '#new', 'Open Link in New Window')
  d.page = await menuWindow(d, before)
  await expect(d.page.locator('.sidebar')).toBeVisible()
  await d.ready('Around Rome')
  expect(await d.guest('[document.referrer,window.opener===null]')).toEqual(['', true])
  d.page = main
  await focusNativeWindow(d, main)
  await main.locator('[data-item="' + backgroundId + '"]').click()
  await d.ready('Around Rome')
  if (process.env.ARC_NATIVE_PAGES !== '0')
    expect(await d.guest('[document.referrer,window.opener===null]')).toEqual([d.url, true])
})

test('a background tab from Little Arc stays in its own Profile while the regular window is in another Space', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const main = d.page
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.guest(
    "localStorage.setItem('test','personal');document.querySelector('input').value='Leave this here'",
  )
  const before = await d.snapshot()
  const profileId = before.spaces[1].profileId
  const created = d.app.waitForEvent('window')
  await main.evaluate(
    ({ url, profileId }) => window.arc.request('openWindow', { mode: 'little', url, profileId }),
    { url: d.url, profileId },
  )
  d.page = await created
  await d.ready('Hotel de Russie')
  await expect(d.page.locator('.little-profile')).toHaveText('Studio')
  expect(await d.guest("localStorage.getItem('test')")).toBeNull()
  await d.guest("localStorage.setItem('test','studio')")
  await choose(d, '#link', 'Open Link in New Tab')
  await expect
    .poll(async () => (await d.snapshot()).spaces[1].today.length)
    .toBe(before.spaces[1].today.length + 1)
  await d.ready('Hotel de Russie')
  d.page = main
  await focusNativeWindow(d, main)
  await d.ready('A postcard from Rome')
  expect(await d.guest("[document.querySelector('input').value,localStorage.getItem('test')]")).toEqual([
    'Leave this here',
    'personal',
  ])
  expect((await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
  await main.keyboard.press(mod + '+Alt+ArrowRight')
  await expect(main.locator('.space-name')).toHaveText('Work')
  await main.locator('.today .tab').filter({ hasText: 'Italian Gardens' }).click()
  await d.ready('Italian Gardens')
  expect(await d.guest("localStorage.getItem('test')")).toBe('studio')
  if (process.env.ARC_NATIVE_PAGES !== '0') expect(await d.guest('document.referrer')).toBe(d.url)
})

test('Little Arc can send a new tab after the last regular window has closed', async ({
  desktop: d,
}) => {
  await d.skip()
  const main = d.page
  const created = d.app.waitForEvent('window')
  await d.page.evaluate(
    (url) => window.arc.request('openWindow', { mode: 'little', url }),
    d.url + 'postcard',
  )
  d.page = await created
  await d.ready('A postcard from Rome')
  const closed = main.waitForEvent('close')
  await main.evaluate(() => window.arc.request('window', 'close')).catch(() => {})
  await closed
  const little = d.page
  const before = d.app.windows()
  await choose(d, '#link', 'Open Link in New Tab')
  d.page = await menuWindow(d, before)
  await expect(d.page.locator('.sidebar')).toBeVisible()
  await d.ready('Italian Gardens')
  if (process.env.ARC_NATIVE_PAGES !== '0')
    expect(await d.guest('document.referrer')).toBe(d.url + 'postcard')
  d.page = little
  await d.ready('A postcard from Rome')
})

test('clipboard confirmations follow the browser setting and never announce a failed copy as successful', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  const log = await d.app.evaluateHandle(({ clipboard }) => {
    const written: string[] = []
    clipboard.writeText = async (text) => {
      if (text.endsWith('/unavailable')) throw Error('Clipboard busy')
      written.push(text)
    }
    return written
  })
  const writes = () => log.evaluate((items) => items)
  await d.open()
  await d.ready('Hotel de Russie')
  const toast = p.locator('.toast')
  await d.guest("document.querySelector('#link').href='https://example.org/export/'")
  await choose(d, '#link', 'Copy Link Address')
  await expect(toast).toHaveText('Link copied')
  expect(await writes()).toEqual(['https://example.org/export/'])
  await d.snap(info.outputPath('copied-link.png'))
  await d.open('arc://settings/accessibility')
  const confirmations = p.getByRole('switch', { name: 'Copied to clipboard confirmations' })
  await expect(confirmations).toBeChecked()
  await confirmations.click()
  await expect(confirmations).not.toBeChecked()
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect(toast).toHaveCount(0)
  await d.guest("document.querySelector('#link').href='https://example.org/notes/'")
  await choose(d, '#link', 'Copy Link Address')
  await expect.poll(writes).toEqual(['https://example.org/export/', 'https://example.org/notes/'])
  await d.snap(info.outputPath('silent-copy.png'))
  await expect(toast).toHaveCount(0)
  await d.guest("document.querySelector('#link').href='https://example.org/unavailable'")
  await choose(d, '#link', 'Copy Link Address')
  await expect(toast).toHaveText('Couldn’t copy to the clipboard.')
  expect(await writes()).toHaveLength(2)
  await log.dispose()
})

test('Save Image As and Save Link As each keep their chooser when a redirected link finishes first', async ({
  desktop: d,
}) => {
  await d.skip()
  const directory = d.profile
  await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), directory)
  let sendPoster: (() => void) | undefined
  let loaded = false
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/poster.svg') {
      const send = () => {
        res.setHeader('Content-Type', 'image/svg+xml')
        res.end(
          '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="96"><rect width="100" height="96" fill="#7950dd"/></svg>',
        )
      }
      if (loaded && !sendPoster) sendPoster = send
      else {
        loaded = true
        send()
      }
    } else if (req.url === '/next') {
      res.writeHead(302, { Location: '/report' })
      res.end()
    } else if (req.url === '/report') {
      res.writeHead(200, {
        'Content-Type': 'text/plain',
        'Content-Disposition': 'attachment; filename="Report.txt"',
      })
      res.end('A short report')
    } else {
      res.setHeader('Content-Type', 'text/html')
      res.end(
        '<!doctype html><title>Two choices</title><img id="image" src="/poster.svg"><p><a id="link" href="/next#start">Report</a></p><p><a id="normal" download href="/poster.svg">Download poster</a></p>',
      )
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const { port } = server.address() as { port: number }
    const root = 'http://127.0.0.1:' + port
    await d.open(root + '/')
    await d.ready('Two choices')
    await d.guest("document.querySelector('#image').decode().then(()=>true)")
    const id = await d.page
      .locator('.page-frame.active webview')
      .evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
    type Choice = { file: string; suggested?: string; automatic: string; from: string }
    type Probe = Electron.Session & { menuSave?: Choice[] }
    // Observe the actual native download object after the application
    // configures it. Supply the test directory instead of opening a sheet.
    await d.app.evaluate(
      ({ webContents }, { id, directory }) => {
        const s = webContents.fromId(id)!.session as Probe
        const choices: Choice[] = []
        s.menuSave = choices
        s.on('will-download', (_event, item, guest) => {
          if (guest.id !== id) return
          choices.push({
            file: item.getFilename(),
            suggested: item.getSaveDialogOptions().defaultPath,
            automatic: item.getSavePath(),
            from: item.getInitiatorOrigin(),
          })
          if (!item.getSavePath()) item.setSavePath(directory + '/menu-file-' + choices.length)
        })
      },
      { id, directory },
    )
    const offers = () =>
      d.app.evaluate(({ webContents }, id) => (webContents.fromId(id)!.session as Probe).menuSave!, id)
    await choose(d, '#image', 'Save Image As…')
    await expect.poll(() => !!sendPoster).toBe(true)
    // Even the same URL in the same page must not take the menu's chooser.
    await d.guestClick('#normal')
    await expect.poll(offers).toHaveLength(1)
    await choose(d, '#link', 'Save Link As…')
    await expect.poll(offers).toHaveLength(2)
    sendPoster!()
    await expect.poll(offers).toHaveLength(3)
    const [normal, report, poster] = await offers()
    expect(normal.from).toBe(root)
    // Chromium writes the automatic transfer into a private directory.
    // The user's destination is published only once the bytes are complete.
    expect(relative(directory, normal.automatic)).toMatch(/^\.arc-download-[^/]+\/poster\.svg$/)
    expect(report).toMatchObject({
      file: 'Report.txt',
      suggested: join(directory, 'Report.txt'),
      automatic: '',
      from: root,
    })
    expect(poster).toMatchObject({
      file: 'poster.svg',
      suggested: join(directory, 'poster (1).svg'),
      automatic: '',
      from: root,
    })
    await expect(d.page.locator('.permission')).toHaveCount(0)
    await expect
      .poll(async () =>
        d.page.evaluate(async () =>
          (await window.arc.request('bootstrap', undefined)).downloads
            .filter((d) => d.state === 'completed')
            .map((d) => d.source)
            .sort(),
        ),
      )
      .toEqual([root + '/poster.svg', root + '/poster.svg', root + '/report#start'])
    const completed = await d.page.evaluate(async () =>
      (await window.arc.request('bootstrap', undefined)).downloads.map((entry) => entry.path).sort(),
    )
    expect(completed).toEqual(
      ['menu-file-2', 'menu-file-3', 'poster.svg'].map((file) => join(directory, file)),
    )
    const bytes = await readFile(join(directory, 'poster.svg'), 'utf8')
    expect(bytes).toContain('#7950dd')
    expect(await readFile(join(directory, 'menu-file-3'), 'utf8')).toBe(bytes)
    expect(await readFile(join(directory, 'menu-file-2'), 'utf8')).toBe('A short report')
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
test('Copy Email Address keeps literal plus signs and leaves the message and hidden recipients behind', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const mailto =
    'mailto:local%2Bfield%40example.test,desk+tag@example.test?bcc=hidden@example.test&body=Do%20not%20copy%0AThanks&subject=Field%20notes'
  await d.guest('document.querySelector("#link").href=' + JSON.stringify(mailto))
  const menu = await labels(d, '#link')
  expect(menu).toContain('Copy Email Address')
  expect(menu).not.toContain('Copy Link Address')
  expect(menu).not.toContain('Copy Link Text')
  await choose(d, '#link', 'Copy Email Address')
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('clipboard', {})))
    .toBe('local+field@example.test,desk+tag@example.test')
  await d.ready('Hotel de Russie')
  await d.guest(
    'document.querySelector("#link").href="mailto:one%40example.test%0Abcc:other@example.test"',
  )
  expect(await labels(d, '#link')).not.toContain('Copy Email Address')
  await d.guest('document.querySelector("#link").href="mailto:hello@example.test"')
  await d.app.evaluate(({ app }) => {
    app.getLocale = () => 'ru-RU'
  })
  expect(await labels(d, '#link')).toContain('Скопировать адрес электронной почты')
})

test('View Frame Source and Reload Frame target the clicked child while the top-level draft stays put', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`document.querySelector('input').value = 'Notes for today'
    window.frameCount=0
    const garden = document.createElement('iframe')
    garden.id = 'garden'
    garden.style = 'position:fixed;inset:30px auto auto 50px;width:460px;height:370px;border:0;z-index:10'
    garden.src = '/next'
    garden.onload = () => window.frameCount++
    document.body.append(garden)`)
  const count = () => d.guest('window.frameCount')
  await expect.poll(count).toBe(1)
  await d.guest(
    `document.querySelector('#garden').contentDocument.body.innerHTML='<p>Temporary text</p>'`,
  )
  expect((await labels(d, '#garden')).slice(-4)).toEqual([
    '|',
    'View Frame Source',
    'Reload Frame',
    'Inspect',
  ])
  await choose(d, '#garden', 'Reload Frame')
  await expect.poll(count).toBe(2)
  await expect
    .poll(() => d.guest("document.querySelector('#garden').contentDocument.body.innerText"))
    .toContain('Italian Gardens')
  expect(await d.guest("document.querySelector('input').value")).toBe('Notes for today')
  await d.guest(
    "document.querySelector('#garden').contentDocument.body.innerHTML='<p>Temporary text</p>'",
  )
  await choose(d, '#garden', 'View Frame Source')
  await expect
    .poll(() => d.guest<string>('document.body.innerText').catch(() => ''))
    .toContain('<title>Italian Gardens</title>')
  const data = await d.snapshot()
  expect(data.items[data.spaces[0].activeId!]).toMatchObject({
    kind: 'tab',
    pages: [{ url: 'view-source:' + d.url + 'next' }],
  })
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Notes for today')
})
test('a replaced or opaque frame cannot redirect a pending native frame command to the page', async ({
  desktop: d,
}) => {
  const server = createServer((_, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<!doctype html><title>Garden overview</title><p>Garden overview</p>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    const { port } = server.address() as { port: number }
    const src = 'http://127.0.0.1:' + port + '/garden'
    await d.guest(`window.frameCount=0
      const garden = document.createElement('iframe')
      garden.id = 'garden'
      garden.style = 'position:fixed;inset:30px auto auto 50px;width:460px;height:370px;border:0;z-index:10'
      garden.src = ${JSON.stringify(src)}
      garden.onload = () => window.frameCount++
      document.body.append(garden)`)
    const count = () => d.guest('window.frameCount')
    await expect.poll(count).toBe(1)
    await choose(d, '#garden', 'Reload Frame')
    await expect.poll(count).toBe(2)
    type Held = typeof Electron.Menu & { held?: Electron.MenuItem[] }
    await d.app.evaluate(({ Menu }) => {
      const original = Menu.prototype.popup
      Menu.prototype.popup = function (options) {
        Menu.prototype.popup = original
        ;(Menu as Held).held = this.items.filter(
          (item) => item.label === 'View Frame Source' || item.label === 'Reload Frame',
        )
        options?.callback?.()
      }
    })
    await d.guestClick('#garden', [], undefined, 'right')
    await expect.poll(() => d.app.evaluate(({ Menu }) => (Menu as Held).held?.length)).toBe(2)
    const before = (await d.snapshot()).spaces[0].today
    await d.guest("document.querySelector('#garden').src='/elsewhere'")
    await expect.poll(count).toBe(3)
    await d.app.evaluate(({ Menu }) => {
      for (const action of (Menu as Held).held!)
        Reflect.apply(action.click, action, [{}, null, undefined])
      delete (Menu as Held).held
    })
    // Wait for a second real menu on the replacement. Both retained
    // actions must be inert even after the original host has gone away.
    expect(await labels(d, '#garden')).toContain('View Frame Source')
    expect(await count()).toBe(3)
    expect((await d.snapshot()).spaces[0].today).toEqual(before)
    await d.guest("document.querySelector('#garden').srcdoc='<p>Inline document</p>'")
    await expect.poll(count).toBe(4)
    expect((await labels(d, '#garden')).slice(-2)).toEqual(['|', 'Inspect'])
    await d.guest(`const inline = document.querySelector('#garden')
        inline.setAttribute('sandbox','')
        inline.removeAttribute('srcdoc')`)
    await expect.poll(count).toBe(5)
    // An opaque document can run in another renderer. Route a real
    // press through Chromium's hit testing. WebContents.sendInputEvent
    // would send it directly to the top frame's renderer.
    const id = await d.page
      .locator('.page-frame.active webview')
      .evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
    const point = await d.guest<{ x: number; y: number }>(`(()=>{
      const r = document.querySelector('#garden').getBoundingClientRect()
      return {x:r.x+r.width/2, y:r.y+r.height/2}
    })()`)
    const rightClick = () =>
      d.app.evaluate(
        async ({ webContents }, { id, point }) => {
          const guest = webContents.fromId(id)!
          guest.focus()
          const protocol = guest.debugger
          const attach = !protocol.isAttached()
          if (attach) protocol.attach()
          try {
            for (const type of ['mousePressed', 'mouseReleased'])
              await protocol.sendCommand('Input.dispatchMouseEvent', {
                type,
                ...point,
                button: 'right',
                clickCount: 1,
              })
          } finally {
            if (attach) protocol.detach()
          }
        },
        { id, point },
      )
    expect((await labels(d, rightClick)).slice(-2)).toEqual(['|', 'Inspect'])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('Copy Link Text is a touch-only choice distinct from Copy Link Address', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((el: Electron.WebviewTag) => el.getWebContentsId())
  expect(await labels(d, '#link')).not.toContain('Copy Link Text')
  // Playwright's secondary click is a mouse gesture. Exercise the
  // touch branch with the rest of Chromium's actual hit test intact.
  await d.app.evaluate(({ webContents }, id) => {
    webContents
      .fromId(id)!
      .prependOnceListener('context-menu', (_, params: Electron.ContextMenuParams) => {
        params.menuSourceType = 'touch'
      })
  }, id)
  await choose(d, '#link', 'Copy Link Text')
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('clipboard', {})))
    .toBe('Explore the gardens')
})

test('Go to opens the complete selected address and omits a duplicate action on the same link', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const target = d.url + 'next#' + 'a'.repeat(68)
  const shortened = d.url + 'next#…'
  await d.guest(`{
    const h=document.querySelector('h1'),a=document.querySelector('#link')
    h.textContent=${JSON.stringify(target)}
    h.style.cssText='font-size:12px;overflow-wrap:anywhere'
    a.textContent=a.href
    document.getSelection().selectAllChildren(h)
  }`)
  const text = await labels(d, 'h1')
  expect(text).toContain('Go to ' + shortened)
  expect(text.some((item) => item.startsWith('Search Google for'))).toBe(false)
  await choose(d, 'h1', 'Go to ' + shortened)
  await d.ready('Italian Gardens')
  expect(await d.guest('location.href')).toBe(target)
  await d.page.locator('.side-row').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  await d.guest('document.getSelection().removeAllRanges()')
  const link = await labels(d, '#link')
  expect(link).toContain('Open Link in New Tab')
  expect(link.some((item) => /^(Go to |Search Google for)/.test(item))).toBe(false)
})

test('image search follows the built-in provider even after two engines trade names', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0]
  await d.app.evaluate(({ session }, id) => {
    session
      .fromPartition('persist:arc-' + id)
      .protocol.handle('https', (req) =>
        req.url.endsWith('/image.svg')
          ? new Response(
              '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="green"/></svg>',
              { headers: { 'content-type': 'image/svg+xml' } },
            )
          : new Response(
              '<!doctype html><title>Garden picture</title><img id="image" src="/image.svg">',
              { headers: { 'content-type': 'text/html' } },
            ),
      )
  }, profile.id)
  const web = d.page.locator('.web-settings:visible')
  const rename = async (key: string, next: string) => {
    await web.getByRole('button', { name: 'Edit ' + key, exact: true }).click()
    const dialog = web.getByRole('dialog')
    await dialog.getByLabel('Name', { exact: true }).fill(next)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  }
  async function imageMenu() {
    await d.open('https://pictures.example/gardens')
    await d.ready('Garden picture')
    await d.guest("document.querySelector('#image').decode().then(()=>true)")
    const menu = await labels(d, '#image')
    expect(menu).toContain('Copy Image Address')
    return menu.filter((s) => s.includes('for Image'))
  }
  await d.open('arc://settings/searchEngines')
  await rename('Google (google.com)', 'Mountain')
  await rename('Bing (bing.com)', 'Google')
  expect(await imageMenu()).toEqual(['Search Google for Image'])
  await d.open('arc://settings/searchEngines')
  await searchAction(
    web.getByRole('button', { name: 'More actions for Google (bing.com)' }),
    'Make default',
  )
  await expect.poll(async () => (await d.snapshot()).profiles[0].engine).toBe('Bing')
  expect(await imageMenu()).toEqual([])
})

test('Capture Image keeps all four painted edges at fractional page zoom', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const scale = await p.evaluate(() => devicePixelRatio)
  await d.guestKey('-', [primary])
  await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(scale * 0.9, 3)
  await d.guest(`(async()=>{
    document.body.innerHTML='<img id="image" style="position:fixed;left:125.94px;top:93px;width:128.19px;height:31.86px">'
    const image=document.getElementById('image')
    image.src="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="130" height="32" preserveAspectRatio="none" viewBox="0 0 130 32"><rect width="130" height="32" fill="#ff006c"/></svg>')
    await image.decode()
  })()`)
  await expect(d.page.locator('.toast')).toHaveCount(0)
  await choose(d, '#image', 'Capture Image…')
  await expect(p.locator('.capture-menu')).toBeVisible()
  await d.snap(info.outputPath('image-at-90.png'))
  const check = (selector: string) =>
    p.locator(selector).evaluate(async (image: HTMLImageElement) => {
      await image.decode()
      const c = document.createElement('canvas').getContext('2d')!
      const width = (c.canvas.width = image.naturalWidth)
      const height = (c.canvas.height = image.naturalHeight)
      c.drawImage(image, 0, 0)
      const rgba = c.getImageData(0, 0, width, height).data
      let ink = 0,
        x = width,
        y = height,
        right = 0,
        bottom = 0
      for (let i = 0; i < height * width; i++) {
        if (rgba[4 * i] < 236 || rgba[4 * i + 1] > 28 || rgba[4 * i + 2] > 130 || rgba[4 * i + 2] < 85)
          continue
        x = Math.min(x, i % width)
        y = Math.min(y, Math.floor(i / width))
        right = Math.max(right, (i % width) + 1)
        bottom = Math.max(bottom, Math.floor(i / width) + 1)
        ink++
      }
      return { width, height, ink, w: right - x, h: bottom - y }
    })
  const original = await check('.cap-dim')
  const crop = await check('img[alt="Selected area"]')
  expect(original.ink).toBeGreaterThan(3000)
  expect(crop).toMatchObject({ width: original.w, height: original.h, ink: original.ink })
})

// The page has a scaled, cropped view of a PNG served from a different
// origin. Copy Image should offer the original transparent picture.
test('Copy Image stays silent and preserves a cross-origin PNG outside the visible crop at page zoom', async ({
  desktop: d,
}) => {
  const { Resvg } = await import('@resvg/resvg-js')
  const bytes = new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="272" height="170"><rect x="14" y="12" width="244" height="146" fill="#d14830"/></svg>',
  )
    .render()
    .asPng()
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'image/png')
    res.end(bytes)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing local server')
    await d.skip()
    await d.open()
    await d.ready('Hotel de Russie')
    await d.guest(`(async()=>{
      const i=document.createElement('img')
      i.id="stamp"
      i.style.cssText="position:fixed;left:260px;top:82px;width:86px;height:54px;clip-path:inset(15%);background:lime;z-index:40"
      i.src="http://127.0.0.1:${address.port}/picture.png"
      document.body.appendChild(i)
      await i.decode()
    })()`)
    const copy = async () => {
      await d.app.evaluate(({ clipboard }) => clipboard.clear())
      await choose(d, '#stamp', 'Copy Image')
      await expect
        .poll(() =>
          d.app.evaluate(async ({ clipboard, nativeImage }) => {
            const item = (await clipboard.read())[0]
            if (!item?.types.includes('image/png')) return
            const png = await (await item.getType('image/png')).arrayBuffer()
            const image = nativeImage.createFromBuffer(Buffer.from(png))
            const size = image.getSize()
            const pixels = image.toBitmap()
            const middle = 4 * (Math.floor(size.width / 2) + size.width * Math.floor(size.height / 2))
            return {
              ...size,
              corner: pixels[3],
              inside: pixels[middle + 3],
              red: pixels[middle + 2] > pixels[middle + 1] + 65,
            }
          }),
        )
        .toEqual({ width: 272, height: 170, corner: 0, inside: 255, red: true })
      await d.page.evaluate(
        () =>
          new Promise<void>((ready) =>
            requestAnimationFrame(() => requestAnimationFrame(() => ready())),
          ),
      )
      await expect(d.page.locator('.toast')).toHaveCount(0)
    }
    await copy()
    await d.guestKey('=', [primary])
    await expect
      .poll(() =>
        d.page
          .locator('.page-frame.active webview')
          .first()
          .evaluate((v) => (v as Electron.WebviewTag).getZoomFactor()),
      )
      .toBeCloseTo(1.1, 2)
    await copy()
    if (process.env.ARC_NATIVE_PAGES !== '0') {
      await d.guestPinch(1.38, 315, 120)
      await expect.poll(() => d.guest<number>('visualViewport.scale')).toBeGreaterThan(1.25)
      await copy()
    }
  } finally {
    server.close()
  }
})

// Menu callbacks can arrive after the website has replaced its picture.
test('Copy Image ignores a moved target, keeps an SVG as PNG and reports clipboard write failures', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(async()=>{
    const img = document.createElement('img')
    img.style.cssText='position:fixed;left:100px;top:76px;width:144px;height:80px;z-index:90'
    img.id='menu-picture'
    img.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="180"><rect width="360" height="180" fill="#4890ad"/></svg>')
    document.body.append(img)
    await img.decode()
  })()`)
  const picture = '#menu-picture'
  await d.app.evaluate(({ clipboard }) => clipboard.clear())
  await choose(d, picture, 'Copy Image')
  await expect
    .poll(() =>
      d.app.evaluate(async ({ clipboard, nativeImage }) => {
        const item = (await clipboard.read())[0]
        if (!item?.types.includes('image/png')) return
        const png = await (await item.getType('image/png')).arrayBuffer()
        return nativeImage.createFromBuffer(Buffer.from(png)).getSize()
      }),
    )
    .toEqual({ width: 360, height: 180 })
  const toast = d.page.locator('.toast')
  await expect(toast).toHaveCount(0)
  type Held = typeof Electron.Menu & { image?: Electron.MenuItem }
  await d.app.evaluate(async ({ clipboard, Menu }) => {
    await clipboard.writeText('Keep me')
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      Menu.prototype.popup = popup
      ;(Menu as Held).image = this.items.find((i) => i.label === 'Copy Image')
      options?.callback?.()
    }
  })
  await d.guestClick(picture, [], undefined, 'right')
  await expect.poll(() => d.app.evaluate(({ Menu }) => !!(Menu as Held).image)).toBe(true)
  await d.guest("document.querySelector('#menu-picture').style.left='410px'")
  await d.app.evaluate(({ Menu }) => {
    const item = (Menu as Held).image!
    Reflect.apply(item.click, item, [{}, null, undefined])
    delete (Menu as Held).image
  })
  await expect(toast).toHaveText('This action isn’t available for that element.')
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Keep me')
  await d.app.evaluate(({ clipboard }) => {
    clipboard.write = async () => {
      throw Error('Clipboard busy')
    }
  })
  await choose(d, picture, 'Copy Image')
  await expect(toast).toHaveText('Couldn’t copy to the clipboard.')
  expect(await d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Keep me')
})
