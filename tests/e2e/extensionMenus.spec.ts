import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow, pick } from './nativeMenu'
import { installNotebook } from './notebook'

async function extension(d: Desktop, name: string, worker?: string) {
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const manifest = {
    manifest_version: 3,
    name,
    version: '1.0',
    permissions: ['contextMenus'],
    options_ui: { page: 'options.html', open_in_tab: false },
    background: worker ? { service_worker: 'worker.js' } : undefined,
  }
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  if (worker) await writeFile(join(dir, 'worker.js'), worker)
  await writeFile(join(dir, 'options.html'), '<!doctype html><title>Place</title><p>Menu settings</p>')
  await d.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, dir)
  const profileId = (await d.snapshot()).profiles[0].id
  const id = await d.page.evaluate(
    async ({ name, profileId }) => {
      const installed = await window.arc.request('extensions', { op: 'add', profileId })
      const id = installed.find((item) => item.name === name)!.id
      await window.arc.request('extensions', { op: 'options', profileId, id })
      return id
    },
    { name, profileId },
  )
  const options = () =>
    d.app.windows().find((p) => p.url() === 'chrome-extension://' + id + '/options.html')
  await expect.poll(() => !!options()).toBe(true)
  await expect(options()!.getByText('Menu settings')).toBeVisible()
  await focusNativeWindow(d, d.page)
  return options()!
}

const click = (d: Desktop, selector: string, labels: string[]) =>
  pick(d, () => d.guestClick(selector, [], undefined, 'right'), labels)

test('page context updates rename and move a nested command, report check state and retire removed clicks', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const options = await extension(d, 'Clips')
  await options.evaluate(async () => {
    const api = chrome.contextMenus
    const entries: unknown[] = []
    api.onClicked.addListener((info, tab) => {
      entries.push({ info, id: tab?.id, url: tab?.url })
      document.body.dataset.events = JSON.stringify(entries)
    })
    api.create({ id: 'group', title: 'Save', contexts: ['link'] })
    api.create({ id: 'list', title: 'Skip', type: 'checkbox', contexts: ['link'], visible: false })
    await api.update('list', {
      title: 'Add to Journal',
      visible: true,
      parentId: 'group',
      targetUrlPatterns: ['http://127.0.0.1/next'],
    })
  })
  const events = () => options.evaluate(() => JSON.parse(document.body.dataset.events ?? '[]'))
  await click(d, '#link', ['Save', 'Add to Journal'])
  await expect.poll(events).toHaveLength(1)
  expect((await events())[0]).toMatchObject({
    id: expect.any(Number),
    info: {
      menuItemId: 'list',
      parentMenuItemId: 'group',
      frameId: 0,
      pageUrl: d.url,
      linkUrl: d.url + 'next',
      wasChecked: false,
      checked: true,
      editable: false,
    },
  })
  // No tabs or host grant in this extension. The click supplies the
  // chosen link, without disclosing unrelated Tab metadata.
  expect((await events())[0]).not.toHaveProperty('url')
  await options.evaluate(
    () =>
      new Promise<void>((resolve) => {
        chrome.contextMenus.update(
          'list',
          {
            title: 'Remove from Journal',
            onclick: (info: chrome.contextMenus.OnClickData) => {
              document.body.dataset.handled = String(info.wasChecked)
            },
          },
          resolve,
        )
      }),
  )
  await click(d, '#link', ['Save', 'Remove from Journal'])
  await expect.poll(events).toHaveLength(2)
  expect((await events())[1].info).toMatchObject({ wasChecked: true, checked: false })
  await expect(options.locator('body')).toHaveAttribute('data-handled', 'true')
  expect(
    await options.evaluate(async () => {
      await chrome.contextMenus.remove('group')
      try {
        await chrome.contextMenus.update('list', { enabled: true })
        return false
      } catch {
        return true
      }
    }),
  ).toBe(true)
  const failure = await options.evaluate(async () => {
    const message = await new Promise<string | undefined>((resolve) =>
      chrome.contextMenus.update('list', { enabled: true }, () =>
        resolve(chrome.runtime.lastError?.message),
      ),
    )
    return { message, later: chrome.runtime.lastError?.message }
  })
  expect(failure.message).toMatch(/Menu item does not exist/)
  expect(failure.later).toBeUndefined()
  await options.evaluate(() => {
    chrome.contextMenus.create({ id: 'list', title: 'Open trail', contexts: ['link'] })
  })
  await click(d, '#link', ['Open trail'])
  await expect.poll(events).toHaveLength(3)
  await expect(options.locator('body')).toHaveAttribute('data-handled', 'true')
})

test('an MV3 worker changes its own radio menu and receives the actual subframe behind the pointer', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const options = await extension(
    d,
    'Trails',
    [
      'const api=chrome.contextMenus, clicks=[]',
      "api.create({id:'day',type:'radio',title:'Day',contexts:['frame']})",
      "api.create({id:'night',type:'radio',title:'Night',contexts:['frame']})",
      'api.onClicked.addListener(async (info,tab)=>{',
      "  await api.update(info.menuItemId,{title:'Chosen '+info.menuItemId})",
      '  clicks.push(info)',
      '})',
      'chrome.runtime.onMessage.addListener((_,sender,respond)=>{respond(clicks)})',
    ].join('\n'),
  )
  await d.guest(`new Promise(resolve=>{
    const frame=document.createElement('iframe')
    frame.id='trail'
    frame.style='position:fixed;left:40px;top:80px;width:340px;height:80px'
    frame.onload=()=>resolve(true)
    frame.src='/next'
    document.body.append(frame)
  })`)
  const events = () => options.evaluate(() => chrome.runtime.sendMessage('list'))
  await expect.poll(() => events().catch(() => undefined)).toEqual([])
  await click(d, '#trail', ['Trails', 'Night'])
  await expect.poll(events).toHaveLength(1)
  const [first] = await events()
  expect(first).toMatchObject({
    menuItemId: 'night',
    frameUrl: d.url + 'next',
    pageUrl: d.url,
    wasChecked: false,
    checked: true,
  })
  expect(first.frameId).toBeGreaterThan(0)
  await click(d, '#trail', ['Trails', 'Chosen night'])
  await expect.poll(events).toHaveLength(2)
  expect((await events())[1]).toMatchObject({ menuItemId: 'night', wasChecked: true, checked: true })
  await click(d, '#trail', ['Trails', 'Day'])
  await expect.poll(events).toHaveLength(3)
  expect((await events())[2]).toMatchObject({ menuItemId: 'day', wasChecked: false, checked: true })
})

test('two loaded extensions can use the same command IDs and clear only their own items', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const one = await extension(d, 'Guide')
  const two = await extension(d, 'Atlas')
  for (const [page, name] of [
    [one, 'Guide'],
    [two, 'Atlas'],
  ] as const) {
    await page.evaluate(async (name) => {
      await new Promise<void>((resolve) =>
        chrome.contextMenus.create(
          {
            id: 'map',
            title: 'Map',
            contexts: ['page'],
            onclick: () => {
              document.body.dataset.chosen = name
            },
          },
          resolve,
        ),
      )
      await chrome.contextMenus.update('map', { title: 'Map in ' + name })
    }, name)
  }
  await click(d, 'h1', ['Map in Atlas'])
  await expect(two.locator('body')).toHaveAttribute('data-chosen', 'Atlas')
  expect(await one.locator('body').getAttribute('data-chosen')).toBeNull()
  await two.evaluate(() => chrome.contextMenus.removeAll())
  await click(d, 'h1', ['Map in Guide'])
  await expect(one.locator('body')).toHaveAttribute('data-chosen', 'Guide')
})

test('a worker menu survives a quick restart with its hierarchy and checked state, then disappears on removal', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const name = 'Keep'
  const first = await extension(
    d,
    name,
    [
      'const clicks=[]',
      'chrome.contextMenus.onClicked.addListener(info=>clicks.push(info))',
      'chrome.runtime.onMessage.addListener((_,sender,respond)=>respond(clicks))',
    ].join('\n'),
  )
  const id = new URL(first.url()).hostname
  const profileId = (await d.snapshot()).profiles[0].id
  await first.evaluate(async () => {
    const api = chrome.contextMenus
    api.create({ id: 'group', title: 'Save' })
    api.create({ id: 'check', type: 'checkbox', title: 'Keep a copy', parentId: 'group' })
    api.create({ id: 'all', title: 'Tools' })
    await api.update('group', { parentId: 'all' })
  })
  const messages = (page: typeof first) =>
    page.evaluate(() => chrome.runtime.sendMessage('list')).catch(() => null)
  await expect.poll(() => messages(first)).toEqual([])
  const pickItem = () => click(d, 'h1', ['Tools', 'Save', 'Keep a copy'])
  await pickItem()
  await expect
    .poll(() => messages(first))
    .toMatchObject([{ menuItemId: 'check', checked: true, wasChecked: false }])
  await d.restart()
  await d.ready('Hotel de Russie')
  const op = (op: 'options' | 'remove') =>
    d.page.evaluate(({ op, id, profileId }) => window.arc.request('extensions', { op, id, profileId }), {
      op,
      id,
      profileId,
    })
  await op('options')
  const settings = () =>
    d.app.windows().find((p) => p.url() === 'chrome-extension://' + id + '/options.html')
  await expect.poll(() => !!settings()).toBe(true)
  const restored = settings()!
  await expect.poll(() => messages(restored)).toEqual([])
  await focusNativeWindow(d, d.page)
  await pickItem()
  await expect
    .poll(() => messages(restored))
    .toMatchObject([{ parentMenuItemId: 'group', checked: false, wasChecked: true }])
  await op('remove')
  const again = await extension(d, name, 'chrome.contextMenus.onClicked.addListener(()=>{})')
  expect(new URL(again.url()).hostname).toBe(id)
  await expect(
    again.evaluate(() => chrome.contextMenus.update('check', { checked: false })),
  ).rejects.toThrow(/Menu item does not exist/)
})

test('revoking optional commands clears the menu, previous click targets and page callbacks', async ({
  desktop: d,
}) => {
  await d.skip()
  const page = await installNotebook(d, {
    search: [],
    optional: ['contextMenus'],
    openPage: true,
    worker: `
      const clicks = []
      const menus = chrome.contextMenus
      menus.onClicked.addListener(info => clicks.push([info.menuItemId, info.linkUrl]))
      chrome.runtime.onMessage.addListener((op, sender, send) => {
        if (op === 'events') return send(clicks)
        menus.create({ id: 'walk', title: 'Add to walk', contexts: ['link'] },
          () => send(chrome.runtime.lastError?.message || 'created'))
        return true
      })
    `,
  })
  await focusNativeWindow(d, d.page)
  const grant = { permissions: ['contextMenus'] }
  const ask = async () => {
    const pending = page.evaluate((p) => chrome.permissions.request(p), grant)
    const sheet = d.page.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })
    await expect(sheet).toContainText('commands that can receive the link or text you select')
    await sheet.getByRole('button', { name: 'Allow', exact: true }).click()
    expect(await pending).toBe(true)
  }
  const register = () => page.evaluate(() => chrome.runtime.sendMessage('create'))
  const events = () => page.evaluate(() => chrome.runtime.sendMessage('events'))
  expect(await register()).toContain('contextMenus')
  await ask()
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        chrome.contextMenus.create(
          {
            id: 'walk',
            title: 'Add to walk',
            contexts: ['link'],
            onclick: () => {
              document.body.dataset.earlier = 'yes'
            },
          },
          () => (chrome.runtime.lastError ? reject(Error(chrome.runtime.lastError.message)) : resolve()),
        )
      }),
  )
  const choose = () => click(d, '#link', ['Add to walk'])
  await choose()
  const links = [['walk', d.url + 'next']]
  await expect.poll(events).toEqual(links)
  const body = page.locator('body')
  await expect(body).toHaveAttribute('data-earlier', 'yes')
  await body.evaluate((el) => el.removeAttribute('data-earlier'))

  // Save the native menu item without closing its owning document.
  // macOS can deliver the click after a different window revokes access.
  type Held = typeof import('electron').Menu & { previous?: () => void; hasItem?: boolean }
  const inspect = async () => {
    await d.app.evaluate(({ Menu }) => {
      const probe = Menu as Held
      delete probe.hasItem
      const original = Menu.prototype.popup
      Menu.prototype.popup = function (options) {
        Menu.prototype.popup = original
        const command = this.items.find((row) => row.label === 'Add to walk')
        probe.hasItem = !!command
        if (command) probe.previous = () => Reflect.apply(command.click, command, [{}, options?.window])
        options?.callback?.()
      }
    })
    await d.guestClick('#link', [], undefined, 'right')
    const visible = () => d.app.evaluate(({ Menu }) => (Menu as Held).hasItem)
    await expect.poll(visible).toBeDefined()
    return visible()
  }
  expect(await inspect()).toBe(true)
  expect(await page.evaluate((p) => chrome.permissions.remove(p), grant)).toBe(true)
  expect(await inspect()).toBe(false)
  expect(await register()).toContain('contextMenus')
  await ask()
  expect(await inspect()).toBe(false)
  expect(await register()).toBe('created')
  await d.app.evaluate(({ Menu }) => (Menu as Held).previous!())
  await choose()
  await expect.poll(events).toEqual([...links, ...links])
  await expect(body).not.toHaveAttribute('data-earlier')
  // Revoking from Details must also retire a worker-created command.
  const id = new URL(page.url()).hostname
  const profileId = (await d.snapshot()).profiles[0].id
  await d.page.evaluate(
    ({ profileId, id }) =>
      window.arc.request('extensions', {
        op: 'revokeOptional',
        id,
        profileId,
        permission: 'contextMenus',
      }),
    { id, profileId },
  )
  expect(await inspect()).toBe(false)
  expect(await events()).toHaveLength(2)
})
