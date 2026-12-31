import type { Locator } from '@playwright/test'
import { virtualDisplay } from './windowCapture'
import { virtualPointer } from './virtualPointer'
import { test, expect, mod, type Desktop } from './browser'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { writeFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tabById, createWorkspace, newProfile } from '../../src/shared/workspace'

type Data = { items: { mimeType: string; data: string }[]; files?: string[] }
function links(...urls: string[]): Data {
  return {
    items: [
      { mimeType: 'text/uri-list', data: urls.join('\r\n') },
      { mimeType: 'text/plain', data: 'this caption must not be sent to a search engine' },
    ],
  }
}

async function incoming(d: Desktop, location: Locator, data: Data, height = 0.5) {
  const box = (await location.boundingBox())!
  const session = await d.page.context().newCDPSession(d.page)
  const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height * height) }
  const send = (type: 'dragEnter' | 'dragOver' | 'drop' | 'dragCancel') =>
    session.send('Input.dispatchDragEvent', {
      type,
      ...point,
      data: { ...data, dragOperationsMask: 1 },
    })
  await send('dragEnter')
  await send('dragOver')
  return async (op: 'drop' | 'dragCancel' = 'drop') => {
    // CDP dragCancel releases the source without sending the destination
    // the dragleave delivered by a native session. Send the actual key.
    if (op === 'dragCancel') await d.page.keyboard.press('Escape')
    await send(op)
    await session.detach()
  }
}

test('link drag marks an insertion line, opens in the background in source order and undoes together', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("window.untouched = 'unposted draft'")
  const p = d.page
  const row = p.locator('.today .current')
  const before = await d.snapshot()
  const urls = [d.url + 'next', d.url + 'after']
  const drop = await incoming(d, row, links(...urls), 0.7)
  await expect(row).toHaveClass(/drop-after/)
  await d.snap(info.outputPath('drop-links.png'))
  await drop()
  await expect(p.locator('.today .side-row.tab')).toHaveCount(3)
  const data = await d.snapshot()
  const personal = data.spaces[0]
  expect(personal.today[0]).toBe(before.spaces[0].activeId)
  expect(personal.activeId).toBe(personal.today[0])
  expect(personal.today.slice(1).map((id) => tabById(data, id)?.pages[0].url)).toEqual(urls)
  expect(await d.guest('window.untouched')).toBe('unposted draft')
  await p.keyboard.press(mod + '+z')
  await expect(p.locator('.today .side-row.tab')).toHaveCount(1)
  expect(await d.guest('window.untouched')).toBe('unposted draft')
  await p.keyboard.press(mod + '+Shift+z')
  await expect(p.locator('.today .side-row.tab')).toHaveCount(3)
})

test('hover on a closed folder stays closed and canceling a drag over Favorites clears the preview', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const folder = p.locator('.side-row.folder').filter({ hasText: 'Arc Basics' })
  const id = (await folder.getAttribute('data-item'))!
  const url = d.url + 'next'
  const drop = await incoming(d, folder, links(url))
  await expect(folder).toHaveClass(/drop-into/)
  await drop()
  const data = await d.snapshot()
  const parent = data.items[id]
  if (parent.kind !== 'folder') throw Error('Missing folder')
  expect(parent.open).toBe(false)
  expect(tabById(data, parent.children[0])?.pages[0].home?.url).toBe(url)
  await expect(folder).not.toHaveClass(/drop-into/)
  const favorites = p.locator('.favorites')
  const cancel = await incoming(d, favorites, links(d.url))
  await expect(favorites.locator('.receiving')).toBeVisible()
  await cancel('dragCancel')
  await expect(favorites.locator('.receiving')).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].favorites).toEqual([])
  await (
    await incoming(d, favorites, links(d.url))
  )()
  await expect(p.locator('.favorite')).toHaveCount(1)
  const after = await d.snapshot()
  expect(tabById(after, after.profiles[0].favorites[0])?.pages[0].home?.url).toBe(d.url)
})

test('hovering over a Space while dragging selected text uses its search engine and Profile', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  const profile = newProfile('Studio')
  profile.engine = 'DuckDuckGo'
  data.profiles.push(profile)
  data.spaces[1].profileId = profile.id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.app.evaluate(({ session }, profiles) => {
    for (const { id, name } of profiles)
      session.fromPartition('persist:arc-' + id).protocol.handle(
        'https',
        (req) =>
          new Response('<title>' + name + ' ' + new URL(req.url).hostname + '</title><p>Results</p>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      )
  }, data.profiles)
  const p = d.page
  const work = p.getByLabel('Switch to Work')
  const text = { items: [{ mimeType: 'text/plain', data: '  Garden layouts\n in Paris  ' }] }
  const cancel = await incoming(d, work, text)
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await cancel('dragCancel')
  await expect(p.getByLabel('Switch to Personal')).toHaveAttribute('aria-pressed', 'true')
  const drop = await incoming(d, work, text)
  await expect(work).toHaveAttribute('aria-pressed', 'true')
  await drop()
  await d.ready('Studio duckduckgo.com')
  const after = await d.snapshot()
  expect(after.spaces[1].pinned).toHaveLength(1)
  const tab = tabById(after, after.spaces[1].pinned[0])
  expect(tab?.pages[0].url).toBe('https://duckduckgo.com/?q=Garden%20layouts%20in%20Paris')
  expect(after.spaces[0].pinned).toEqual(data.spaces[0].pinned)
  expect(after.spaces[0].today).toEqual([])
})

test('Finder documents keep their names, order and opaque access when dropped into Today', async ({
  desktop: d,
}) => {
  await d.skip()
  const files = ['One #.txt', 'Deux 2.txt'].map((name) => join(d.profile, 'Downloads', name))
  await Promise.all(files.map((file, i) => writeFile(file, 'Test file ' + i)))
  const target = d.page.locator('.side-row.new-tab')
  await (
    await incoming(d, target, { files, items: [] })
  )()
  const rows = d.page.locator('.today .side-row.tab')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('One #.txt')
  await expect(rows.last()).toContainText('Deux 2.txt')
  const data = await d.snapshot()
  expect(JSON.stringify(data)).not.toContain(d.profile)
  await rows.last().click()
  await expect
    .poll(() => d.guest('document.body.innerText').catch(() => undefined))
    .toContain('Test file 1')
})

test('synthetic drag events and unsafe URLs cannot turn a caption into a new tab', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const target = p.locator('.side-row.new-tab')
  const before = await d.snapshot()
  await target.evaluate((row, url) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.setData('text/uri-list', url)
    for (const type of ['dragenter', 'dragover', 'drop'])
      row.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
  }, d.url)
  const drop = await incoming(d, target, links('file:///private.txt'))
  await drop()
  expect((await d.snapshot()).spaces[0].today).toEqual(before.spaces[0].today)
  await expect(p.locator('.today.drop-zone')).toHaveCount(0)
})

test('dragging a web address offers clean text and a link, while clicks edit and split handles still move panes', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const link = d.url + '?list=a%2Bb&list=b&utm_source=toolbar#part'
  const href = d.url + '?list=a%2Bb&list=b#part'
  await d.open(link)
  await d.ready('A postcard from Rome')
  async function check(address: Locator) {
    await expect(address).toHaveAttribute('draggable', 'true')
    expect(
      await address.evaluate((button) => {
        const data = new DataTransfer()
        button.dispatchEvent(
          new DragEvent('dragstart', { dataTransfer: data, bubbles: true, cancelable: true }),
        )
        return Object.fromEntries(data.types.map((type) => [type, data.getData(type)]))
      }),
    ).toEqual({ 'text/uri-list': href, 'text/plain': href })
    await address.click()
    await expect(p.locator('.command input')).toHaveValue(link)
    await p.keyboard.press('Escape')
    await expect(p.locator('.command input')).toHaveCount(0)
  }
  await check(p.locator('.address-body'))
  await p.evaluate(() => window.arc.request('command', { id: 'devMode' }))
  await expect(p.locator('.page-frame.active .page-toolbar')).toHaveCount(0)
  await p.evaluate(() => window.arc.request('command', { id: 'toolbar' }))
  await check(p.locator('.page-frame.active .toolbar-url'))
  await p.evaluate(() => window.arc.request('command', { id: 'splitRight' }))
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const panes = p.locator('.page-frame.visible .toolbar-url')
  await expect(panes).toHaveCount(2)
  for (const button of await panes.all()) await expect(button).toHaveAttribute('draggable', 'false')
})

test('a mixed document drop adds web shortcuts as links and commits grants only if every item is supported', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const files = ['Itinerary.txt', 'Gardens.webloc'].map((name) => join(d.profile, 'Downloads', name))
  await writeFile(files[0], 'Leave at 10')
  await writeFile(
    files[1],
    '<plist><dict><key>URL</key><string>file:///folder/private.txt</string></dict></plist>',
  )
  const count = () => {
    const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
    try {
      return db.prepare('select count(*) as count from documents').get()?.count
    } finally {
      db.close()
    }
  }
  expect(count()).toBe(0)
  const target = p.locator('.side-row.new-tab')
  await (
    await incoming(d, target, { files, items: [] })
  )()
  await expect(p.getByText('No files added. One or more files could not be opened.')).toBeVisible()
  expect(count()).toBe(0)
  await expect(p.locator('.today .side-row.tab')).toHaveCount(0)
  await writeFile(
    files[1],
    '<plist><dict><key>URL</key><string>' + d.url + 'next</string></dict></plist>',
  )
  await (
    await incoming(d, target, { files, items: [] })
  )()
  const rows = p.locator('.today .side-row.tab')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Itinerary.txt')
  expect(count()).toBe(1)
  await rows.last().click()
  await d.ready('Italian Gardens')
  const data = await d.snapshot()
  expect(tabById(data, data.spaces[0].today[1])?.pages[0].url).toBe(d.url + 'next')
  expect(JSON.stringify(data)).not.toContain('Gardens.webloc')
})

if (virtualDisplay) {
  test('two desktop file drags from the tray reach the live site, including under the copy notice', async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.app.evaluate(({ app }, profile) => app.setPath('downloads', profile), d.profile)
    await d.open()
    await d.ready('Hotel de Russie')
    const p = d.page
    const win = await d.app.browserWindow(p)
    const area = await win.evaluate((w) => w.getContentBounds())
    await win.dispose()
    const original = await d.app.evaluate(({ screen }) => screen.getCursorScreenPoint())
    const pointer = virtualPointer(area)
    const center = async (item: Locator) => {
      const box = (await item.boundingBox())!
      return { x: box.x + box.width * 0.42, y: box.y + box.height * 0.52 }
    }
    await d.guest(`window.received = []
      for (const name of ['dragenter','dragover','drop']) addEventListener(name, async e=>{
        e.preventDefault()
        e.dataTransfer.dropEffect='copy'
        if(name==='drop' && e.isTrusted)
          for(const f of e.dataTransfer.files) window.received.push([f.name,await f.text()])
      })
      document.querySelector('#file').click()
      true`)
    await expect(p.locator('.download-bin')).toHaveAttribute('data-file', 'Rome.txt', { timeout: 25000 })
    const trigger = p.getByRole('button', { name: 'Library', exact: true })
    const row = p.locator('.recent-download .file-label')
    const guest = p.locator('.page-frame.active webview')
    const files: string[][] = []
    try {
      for (const notice of [false, true]) {
        pointer(await center(trigger))
        await expect(row).toBeVisible()
        const source = await center(row)
        pointer(source)
        await expect(row).toHaveJSProperty('draggable', true)
        const dest = await center(guest)
        if (notice) {
          await p.evaluate(() => window.arc.request('command', { id: 'copy' }))
          await expect(p.locator('.toast')).toBeVisible()
          dest.y = (await guest.boundingBox())!.y + 10
        }
        pointer(source, dest)
        files.push(['Rome.txt', 'Travel journal'])
        await expect.poll(() => d.guest('window.received')).toEqual(files)
        await expect(p.locator('.today .side-row.tab')).toHaveCount(1)
        await expect(p.locator('.sidebar .drop-zone')).toHaveCount(0)
      }
    } finally {
      pointer({ x: original.x - area.x, y: original.y - area.y })
    }
  })
}

async function pageLink(d: Desktop, url: string) {
  const id = await d.page
    .locator('.page-frame.active webview')
    .evaluate((v) => (v as Electron.WebviewTag).getWebContentsId())
  await d.app.evaluate(
    async ({ webContents }, { id, data }) => {
      const guest = webContents.fromId(id)!
      guest.debugger.attach()
      try {
        for (const type of ['dragEnter', 'dragOver', 'drop']) {
          await guest.debugger.sendCommand('Input.dispatchDragEvent', {
            type,
            x: 148,
            y: 190,
            data: { ...data, dragOperationsMask: 1 },
          })
        }
      } finally {
        guest.debugger.detach()
      }
    },
    { id, data: links(url) },
  )
}

test('a dropped link activates an empty window, then Peeks over the page without taking focus', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'nextSpace' }))
  const empty = p.locator('.panes .empty-page')
  await expect(empty).toBeVisible()
  const invalid = await incoming(d, empty, links('file:///not-an-import'))
  await invalid()
  await expect(empty).toBeVisible()
  const win = await d.app.browserWindow(p)
  const other = await d.app.evaluate(({ BrowserWindow }) => {
    const w = new BrowserWindow({ show: false, width: 240, height: 128 })
    return w.id
  })
  const focusOther = async () => {
    await d.app.evaluate(({ BrowserWindow }, id) => {
      const w = BrowserWindow.fromId(id)!
      w.show()
      w.focus()
    }, other)
    await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(false)
  }
  try {
    await focusOther()
    await (
      await incoming(d, empty, links(d.url))
    )()
    await d.ready('Hotel de Russie')
    await expect.poll(() => win.evaluate((w) => w.isFocused())).toBe(true)
    await d.guest("window.originalDraft = 'Paris'")
    await focusOther()
    await pageLink(d, d.url + 'next')
    await expect(p.locator('.page-frame.visible.peek')).toBeVisible()
    await d.ready('Italian Gardens')
    expect(await win.evaluate((w) => w.isFocused())).toBe(false)
    expect(await d.guest('window.originalDraft', '.page-frame.visible:not(.peek) webview')).toBe('Paris')
    await expect(p.locator('.today .side-row.tab')).toHaveCount(1)
  } finally {
    await d.app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.destroy(), other)
    await win.dispose()
  }
})

test('links dropped on a site target, inside an editor or by a synthetic event do not launch Peek', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const peek = d.page.locator('.page-frame.peek')
  const url = d.url + 'next'
  await d.guest(`{
    const zone = document.createElement('div')
    zone.style.cssText = 'position:fixed;inset:0;z-index:5000;background:white'
    document.body.append(zone)
    window.received = []
    zone.addEventListener('dragover', (e) => e.preventDefault(), { once: true })
    zone.addEventListener('drop', (e) => {
      e.preventDefault()
      received.push(e.dataTransfer.getData('text/uri-list'))
      zone.contentEditable = 'true'
    }, { once: true })
    window.zone = zone
  }`)
  await pageLink(d, url)
  await expect.poll(() => d.guest('window.received')).toEqual([url])
  await expect(peek).toHaveCount(0)
  await pageLink(d, url)
  await expect.poll(() => d.guest('zone.innerText')).not.toBe('')
  await d.guest(`{
    zone.contentEditable = 'false'
    const dataTransfer = new DataTransfer()
    dataTransfer.setData('text/uri-list', ${JSON.stringify(url)})
    for(const type of ['dragover','drop'])
      zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
  }`)
  await expect(peek).toHaveCount(0)
  await d.ready('Hotel de Russie')
})

test('Finder file references follow a rename before a drop, keep grants atomic and resolve Open With shortcuts', async ({
  desktop: d,
}) => {
  test.skip(process.platform !== 'darwin', 'Finder file references require macOS')
  test.slow()
  await d.skip()
  const ref = join(d.profile, 'file-reference')
  execFileSync('xcrun', [
    'clang',
    '-fobjc-arc',
    '-framework',
    'Foundation',
    'tests/mac/fileReference.m',
    '-o',
    ref,
  ])
  const folder = join(d.profile, 'Downloads')
  const document = join(folder, 'Morning.txt')
  const renamed = join(folder, 'Morning #2.html')
  const link = join(folder, 'Map.webloc')
  const missing = join(folder, 'Removed.txt')
  await writeFile(document, '<!doctype html><title>Rome postcard</title><p>Only here</p>')
  await writeFile(link, '<plist><dict><key>URL</key><string>' + d.url + 'next</string></dict></plist>')
  await writeFile(missing, 'Unavailable')
  const [fileRef, linkRef, removedRef] = execFileSync(ref, [document, link, missing], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
  for (const reference of [fileRef, linkRef, removedRef])
    expect(reference).toMatch(/^file:\/\/(?:localhost)?\/\.file\/id=\d+\.\d+$/)
  await rename(document, renamed)
  await unlink(missing)
  const target = d.page.locator('.side-row.new-tab')
  const drag = async (...refs: string[]) =>
    (await incoming(d, target, { files: refs.map((r) => new URL(r).pathname), items: [] }))()
  await drag(fileRef, removedRef)
  await expect(d.page.getByText('No files added. One or more files could not be opened.')).toBeVisible()
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
  try {
    expect(db.prepare('SELECT count(*) AS n FROM documents').get()?.n).toBe(0)
    await drag(fileRef, linkRef)
    const rows = d.page.locator('.today .side-row.tab')
    await expect(rows).toHaveCount(2)
    await expect(rows.first()).toContainText('Morning #2.html')
    await rows.first().click()
    await expect
      .poll(() => d.guest('document.body.innerText').catch(() => undefined))
      .toContain('Only here')
    expect(db.prepare('SELECT count(*) AS n FROM documents').get()?.n).toBe(1)
    const snapshot = JSON.stringify(await d.snapshot())
    expect(snapshot).not.toContain('/.file/')
    expect(snapshot).not.toContain(d.profile)
    await rows.last().click()
    await d.ready('Italian Gardens')
    await writeFile(
      link,
      '<plist><dict><key>URL</key><string>' + d.url + 'next?item=one</string></dict></plist>',
    )
    const opened = d.app.waitForEvent('window')
    await d.app.evaluate(
      ({ app }, reference) => app.emit('open-file', { preventDefault() {} }, reference),
      linkRef,
    )
    d.page = await opened
    await expect(d.page.locator('.little-toolbar')).toBeVisible()
    await d.ready('A postcard from Rome')
  } finally {
    db.close()
  }
})
