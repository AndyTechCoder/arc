import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, newProfile, openTab } from '../../src/shared/workspace'
import { emptyTheme } from '../../src/shared/themes'
import { virtualDisplay, windowPixel } from './windowCapture'
import { searchAction } from './searchActions'
import { test, expect, mod, primary, type Desktop } from './browser'

async function studio(d: Desktop) {
  const data = createWorkspace()
  const other = newProfile('Studio')
  other.noteProvider = 'Word Doc'
  data.onboarded = true
  data.profiles.push(other)
  data.spaces[1].profileId = other.id
  data.lastSpaceId = data.spaces[1].id
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await expect(d.page.locator('.space-name').first()).toHaveText('Work')
  return data
}
async function choose(d: Desktop, title: string, fromGuest = false) {
  if (fromGuest) await d.guestKey('T', [primary])
  else await d.page.keyboard.press(mod + '+t')
  const field = d.page.locator('.command input')
  if (fromGuest) await field.pressSequentially('/ ' + title)
  else await field.fill('/ ' + title)
  await expect(d.page.locator('.command .scope')).toHaveText('Actions')
  await expect(d.page.locator('.result.selected strong').first()).toHaveText(title)
  await field.press('Enter')
}

test('direct creation stays in the current Profile and does not change the default note provider', async ({
  desktop: d,
}) => {
  const data = await studio(d)
  await d.app.evaluate(
    ({ session }, profiles) => {
      for (const { id, name } of profiles) {
        session
          .fromPartition('persist:arc-' + id)
          .protocol.handle(
            'https',
            (req) =>
              new Response(
                '<!doctype html><title>' +
                  name +
                  ' ' +
                  new URL(req.url).hostname +
                  '</title><p>Document</p>',
                { headers: { 'content-type': 'text/html' } },
              ),
          )
      }
    },
    data.profiles.map(({ id, name }) => ({ id, name })),
  )
  await choose(d, 'New Google Sheet')
  await d.ready('Studio sheet.new')
  await choose(d, 'New FigJam File', true)
  await d.ready('Studio figjam.new')
  await d.page.evaluate(() => window.arc.request('command', { id: 'newNote' }))
  await d.ready('Studio word.new')
  const after = await d.snapshot()
  expect(after.spaces[1].today.length).toBe(3)
  expect(after.spaces[0].today.length).toBe(0)
  expect(after.profiles[1].noteProvider).toBe('Word Doc')
})

test('Manage Search Settings and Manage Passwords use Arc pages for the current Profile', async ({
  desktop: d,
}, info) => {
  await studio(d)
  const web = d.page.locator('.web-settings:visible')
  await choose(d, 'Manage Search Settings')
  await expect(web).toHaveAttribute('data-route', 'searchEngines')
  await searchAction(
    web.getByRole('button', { name: 'More actions for DuckDuckGo (duckduckgo.com)' }),
    'Make default',
  )
  await expect
    .poll(async () => (await d.snapshot()).profiles.map((p) => p.engine))
    .toEqual(['Google', 'DuckDuckGo'])
  await choose(d, 'Manage Passwords')
  await expect(web).toHaveAttribute('data-route', 'passwords')
  await expect(web.getByText(/^Studio\s*Saved on this device/)).toBeVisible()
  expect(d.app.windows()).toHaveLength(1)
  const data = await d.snapshot()
  const urls = data.spaces[1].today.map((id) => {
    const item = data.items[id]
    return item.kind === 'tab' ? item.pages[0].url : ''
  })
  expect(urls).toEqual(
    expect.arrayContaining(['arc://settings/searchEngines', 'arc://password-manager/passwords']),
  )
  const toggle = web.getByRole('switch', { name: 'Offer to fill usernames and passwords' })
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await d.snap(info.outputPath('profile-passwords.png'))
  const next = d.app.waitForEvent('window')
  await web.getByRole('button', { name: 'Open Password Manager' }).click()
  const manager = await next
  await expect(manager.getByRole('button', { name: 'Add password' })).toBeVisible()
  await expect(manager).toHaveTitle(/Studio/)
  expect(d.app.windows()).toHaveLength(2)
  await manager.close()
  await d.restart()
  await expect(
    d.page
      .locator('.web-settings:visible')
      .getByRole('switch', { name: 'Offer to fill usernames and passwords' }),
  ).not.toBeChecked()
  expect((await d.snapshot()).profiles[0].disabledFill).toBeUndefined()
  expect(d.app.windows()).toHaveLength(1)
})

test('Profile Preferences selects the active Profile in a new and an existing Settings window', async ({
  desktop: d,
}) => {
  await studio(d)
  const opened = d.app.waitForEvent('window')
  await choose(d, 'Open Profile Preferences')
  const settings = await opened
  const selected = settings.locator('.profile-list [aria-pressed=true]')
  await expect(selected).toHaveAttribute('aria-label', /^Studio /)
  await settings.locator('.profile-list button[aria-pressed=false]').first().click()
  await expect(selected).toHaveAttribute('aria-label', /^Default /)
  const main = await d.app.browserWindow(d.page)
  await main.evaluate((w) => {
    w.show()
    w.focus()
  })
  await main.dispose()
  await d.waitForWindowFocus(d.page)
  await choose(d, 'Open Profile Preferences')
  await expect(selected).toHaveAttribute('aria-label', /^Studio /)
})

test('Favorite Tab and Unfavorite Tab keep the same guest and saved home', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const before = await d.snapshot()
  const id = before.spaces[0].activeId!
  await d.guest('document.querySelector("input").value="Trastevere"')
  await choose(d, 'Favorite Tab', true)
  await expect.poll(async () => (await d.snapshot()).profiles[0].favorites).toContain(id)
  await d.ready('Hotel de Russie')
  await choose(d, 'Unfavorite Tab', true)
  await expect.poll(async () => (await d.snapshot()).spaces[0].pinned).toContain(id)
  const after = await d.snapshot()
  expect(after.profiles[0].favorites).not.toContain(id)
  expect(after.spaces[0].activeId).toBe(id)
  expect(after.items[id]).toMatchObject({ kind: 'tab', pages: [{ home: { url: d.url } }] })
  expect(await d.guest('document.querySelector("input").value')).toBe('Trastevere')
})

test('the split conversion command names the resulting layout', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('=', ['control', 'shift'])
  await d.enter(d.url + 'next')
  await d.ready('Italian Gardens')
  const currentAxis = async () => {
    const data = await d.snapshot()
    const item = data.items[data.spaces[0].activeId!]
    return item.kind === 'tab' ? item.axis : undefined
  }
  await choose(d, 'Convert to Vertical Split View', true)
  await expect.poll(currentAxis).toBe('vertical')
  await choose(d, 'Convert to Horizontal Split View', true)
  await expect.poll(currentAxis).toBe('horizontal')
})

test('the Actions scope puts a more recent command first after reopening the browser', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  // History is earlier than Downloads in the menu. Use each once.
  await d.page.evaluate(
    (profileId) =>
      window.arc.request('recordPick', {
        profileId,
        query: 'View History',
        choice: 'action:history',
      }),
    profileId,
  )
  await choose(d, 'View Downloads…')
  await expect
    .poll(() =>
      d.page.evaluate(async (profileId) => {
        const memory = await window.arc.request('commandMemory', { profileId, query: '' })
        return memory.usage
      }, profileId),
    )
    .toEqual({ history: 1, downloads: 1 })
  await d.restart()
  await d.page.keyboard.press(mod + '+t')
  await d.page.locator('.command input').press('Tab')
  await expect(d.page.locator('.command .scope')).toHaveText('Actions')
  await expect(d.page.locator('.result.selected strong').first()).toHaveText('View Downloads…')
  await expect(d.page.locator('.result-main strong').nth(1)).toHaveText('View History')
})

test('Actions scrolls to the end of the command list and alternate menu names run the matching command', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  await d.guestKey('T', [primary])
  const field = p.locator('.command input')
  await field.press('Tab')
  await expect(p.locator('.command .scope')).toHaveText('Actions')
  const list = p.getByRole('listbox')
  const names = await list.locator('.result-main strong').allTextContents()
  expect(names).toEqual(
    expect.arrayContaining(['Close Window', 'Next Tab', 'New Easel', 'Contact the Team']),
  )
  expect(names.length).toBeGreaterThan(70)
  const last = list.getByRole('option').last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  expect(await list.evaluate((node) => node.scrollTop)).toBeGreaterThan(1000)
  await field.fill('CLEAR TABS')
  const first = list.locator('.result.selected strong').first()
  await expect(first).toHaveText('Clear Today')
  await expect(first).toBeInViewport()
  await field.fill('mini window')
  await expect(first).toHaveText('New Little Arc Window')
  await field.fill('paste without formatting')
  await expect(first).toHaveText('Paste and Match Style')
  await field.fill('quit app')
  await expect(first).toHaveText('Quit Arc')
  await field.fill('view spaces')
  await expect(first).toHaveText('Manage Spaces…')
  await d.snap(info.outputPath('actions-spaces.png'))
  await field.press('Enter')
  await expect(p.locator('.library-spaces .manager')).toBeVisible()
  expect((await d.snapshot()).spaces[0].today).toHaveLength(1)
})

test('Actions shows the pinned tab commands with the search glass, native artwork and one five-row viewport', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.onboarded = true
  data.settings.appearance = 'dark'
  data.settings.devLocalhost = false
  data.settings.animations = false
  space.theme = {
    ...emptyTheme,
    colors: ['#715a48'],
    appearance: 'dark',
    intensity: 1,
    accent: '#715a48',
  }
  openTab(data, d.url, { spaceId: space.id, zone: 'pinned' })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  const labels = [
    'Unpin Tab',
    'Reset all tabs in this Space',
    'Close Tab',
    'Next Tab',
    'New Google Sheet',
  ]
  await p.evaluate(
    async ({ profileId, labels }) => {
      const ids = ['pin', 'resetSpace', 'close', 'nextTab', 'create:Google Sheet']
      for (let i = ids.length - 1; i >= 0; i--)
        for (let j = 0; j < ids.length - i; j++)
          await window.arc.request('recordPick', {
            profileId,
            query: labels[i],
            choice: 'action:' + ids[i],
          })
    },
    { profileId: space.profileId, labels },
  )
  await d.guestKey('T', [primary])
  const field = p.locator('.command input')
  await field.press('Tab')
  await expect(field).toHaveAttribute('placeholder', 'Search…')
  const box = p.getByRole('listbox')
  const rows = box.getByRole('option')
  await expect
    .poll(async () => (await box.locator('.result-main strong').allTextContents()).slice(0, 5))
    .toEqual(labels)
  await expect(p.locator('.command-leading')).toBeVisible()
  const keycap = (name: string) =>
    rows.filter({ has: p.getByText(name, { exact: true }) }).locator('kbd')
  await expect(keycap('Settings')).toHaveCount(0)
  await expect(keycap('Open General Preferences')).toHaveText(
    process.platform === 'darwin' ? '⌘,' : 'Ctrl+,',
  )
  if (process.platform === 'darwin') {
    await expect(keycap('Set as Default Browser')).toHaveText('⌘♡')
    await expect(keycap('Next Tab')).toHaveText('⌥⌘↓')
    if (await p.evaluate(() => devicePixelRatio === 1)) {
      // Measure the snapped edges. The right edge stays fixed as a
      // second modifier adds room to the left of the shortcut.
      const bounds = await Promise.all(
        ['Close Tab', 'Next Tab'].map(async (name) => {
          const { x, width } = (await keycap(name).boundingBox())!
          return [Math.round(x + width), Math.round(x + width) - Math.round(x)]
        }),
      )
      expect(bounds[1][0]).toBe(bounds[0][0])
      expect(bounds.map(([, width]) => width)).toEqual([38, 51])
    }
    await expect(keycap('New Folder…')).toHaveCount(0)
    await expect(keycap('Reveal Current Tab')).toHaveText('⌃␣')
    await expect(keycap('Reveal Current Tab')).toHaveAttribute('aria-label', '⌃Space')
  }
  await expect(box).toHaveCSS('height', '264px')
  await expect(rows.nth(4)).toBeInViewport({ ratio: 1 })
  await expect(rows.nth(5)).not.toBeInViewport({ ratio: 0.2 })
  // The next row has eight visible points. With the list halfway through
  // a pitch, hit testing works on either side of the old clip.
  const edges = await box.evaluate((el) => {
    const { left, top, bottom } = el.getBoundingClientRect()
    const hit = (y: number) => document.elementFromPoint(left + 48, y)?.closest('.result')?.id
    const sixth = el.querySelector('#result-5')!.getBoundingClientRect()
    el.scrollTop = 25
    const result = [bottom - sixth.top, hit(top + 2), hit(bottom - 2)]
    el.scrollTop = 0
    return result
  })
  expect(edges).toEqual([8, 'result-0', 'result-5'])
  if (process.platform === 'darwin') {
    await expect(p.locator('.command-leading [data-system-symbol="commandGlass"]')).toBeVisible()
    for (const [index, name] of [
      'commandPin',
      'commandReset',
      'commandArchive',
      'commandNext',
      'commandFile',
    ].entries()) {
      await expect(rows.nth(index).locator('[data-system-symbol="' + name + '"]')).toBeVisible()
    }
    await expect(box.getByText('Hide Other Windows', { exact: true })).toHaveCount(1)
    // The long tail of Actions uses the same native tile treatment
    // as the five results visible before scrolling. Include commands
    // from every part of the list, including direct creation actions.
    const drawings = await rows.evaluateAll((items) =>
      Object.fromEntries(
        items.map((item) => [
          item.querySelector('.result-main strong')?.textContent,
          item.querySelector('.result-icon [data-system-symbol]')?.getAttribute('data-system-symbol'),
        ]),
      ),
    )
    expect(drawings).toMatchObject({
      'New Folder…': 'commandPlus',
      'Add Right Split': 'commandSplit',
      'Add Bottom Split': 'commandVertical',
      'Close Window': 'commandClose',
      'Manage Extensions…': 'commandExtensions',
      'New Incognito Window': 'commandWindows',
      'Rename Current Tab…': 'commandRename',
      'New Google Meet': 'commandVideo',
      'New Google Doc': 'commandFile',
      'Edit Keyboard Shortcuts': 'commandGear',
      'New Space…': 'commandNewSpace',
      'Copy URL': 'commandCopy',
      'Manage Passwords': 'commandKey',
      'Open File…': 'commandFold',
      'Find Next': 'commandNext',
      'Switch to Automatic Appearance': 'commandSparkles',
      'Cycle Tab Backward': 'commandPrevious',
      'Open Picture in Picture': 'commandPiP',
      'New Profile': 'commandProfile',
      'Site Control Center': 'commandSliders',
      'Copy URL as Quote': 'commandQuote',
      'Clear Browsing Data…': 'commandTrash',
      'Manage Search Settings': 'commandGear',
      'More Settings…': 'commandGear',
      'New Note': 'commandNote',
      'New Note in Split View': 'commandNote',
      'Release Notes': 'commandClock',
      'Manage Spaces…': 'commandSpaces',
      'Edit Theme…': 'commandTheme',
      'Restore Data': 'commandRestore',
      'Add Extension…': 'commandPlus',
      'View Library': 'commandArchive',
      'Capture Full Page': 'commandNewspaper',
      'Toggle Developer Mode': 'commandHammer',
    })
  }
  // On macOS, WindowServer can still be displaying the unscoped New
  // Tab frame here. Wait for the brown Actions pill to reach the screen.
  const pill = (await p.locator('.scope[data-actions]').boundingBox())!
  await expect
    .poll(async () => {
      const [red, , blue] = await windowPixel(
        d,
        Math.round(pill.x + 5),
        Math.round(pill.y + pill.height / 2),
      )
      return red - blue
    })
    .toBeGreaterThan(12)
  await d.snap(info.outputPath('actions-pinned.png'))
  for (let n = 0; n < 5; n++) await field.press('ArrowDown')
  await expect(rows.nth(5)).toBeInViewport({ ratio: 1 })
  await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBe(50)
  await field.fill('Privacy Policy')
  await expect(box.locator('.result.selected strong').first()).toHaveText('Privacy Policy')
  await field.fill('Settings')
  await expect(box.locator('.result.selected strong').first()).toHaveText('Settings')
  const settings = d.app.waitForEvent('window')
  await field.press('Enter')
  await expect((await settings).locator('.settings-window')).toBeVisible()
})

test('window actions keep shortcut hints on the right rows and Quit goes through the browser warning', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.warnBeforeQuit = true
  data.settings.devLocalhost = false
  data.settings.shortcuts = {
    ...data.settings.shortcuts,
    sidebar: 'Mod+Alt+S',
    reveal: 'Mod+Alt+K',
    newFolder: 'Mod+Alt+Y',
  }
  const space = data.spaces[0]
  openTab(data, d.url, { spaceId: space.id, zone: 'today' })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('Hotel de Russie')
  const p = d.page
  try {
    const side = p.locator('.sidebar')
    await d.guestKey('T', [primary])
    const field = p.locator('.command input')
    await field.press('Tab')
    await expect(p.locator('.command .scope')).toHaveText('Actions')
    const row = (title: string) =>
      p.getByRole('option').filter({ has: p.getByText(title, { exact: true }) })
    const mac = process.platform === 'darwin'
    await expect(row('Minimize Window').locator('kbd')).toHaveText(mac ? '⌘M' : 'Ctrl+M')
    await expect(row('New Folder…').locator('kbd')).toHaveText(mac ? '⌥⌘Y' : 'Ctrl+Alt+Y')
    await expect(row('Hide Arc')).toHaveCount(mac ? 1 : 0)
    await expect(row('Toggle Sidebar').locator('kbd')).toHaveText(mac ? '⌥⌘S' : 'Ctrl+Alt+S')
    await expect(row('Reveal Current Tab').locator('kbd')).toHaveText(mac ? '⌥⌘K' : 'Ctrl+Alt+K')
    await expect(row('Reveal Tab in Sidebar').locator('kbd')).toHaveCount(0)
    await expect(row('Hide Sidebar').locator('kbd')).toHaveText(mac ? '⌥⌘S' : 'Ctrl+Alt+S')
    await field.fill('Toggle Sidebar')
    await field.press('Enter')
    await expect(field).toBeHidden()
    await expect(p.locator('.app')).toHaveClass(/sidebar-hidden/)
    await choose(d, 'Toggle Sidebar')
    await expect(p.locator('.app')).not.toHaveClass(/sidebar-hidden/)
    await expect(side.first()).toBeVisible()
    await d.guestKey('T', [primary])
    await field.fill('/ Quit Arc')
    await expect(p.locator('.result.selected strong').first()).toHaveText('Quit Arc')
    if (mac) await expect(row('Quit Arc').locator('kbd')).toHaveText('⌘Q')
    await d.snap(info.outputPath('actions-quit.png'))
    await field.press('Enter')
    const card = p.getByRole('dialog', { name: 'Quit Arc?' })
    await expect(card).toBeVisible()
    await p.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
    await d.ready('Hotel de Russie')
    await expect.poll(async () => (await d.snapshot()).settings.warnBeforeQuit).toBe(true)
  } finally {
    // The test harness also shuts down via the normal Quit path.
    if (d.running) {
      await p.keyboard.press('Escape').catch(() => {})
      await p.evaluate(async () => {
        const { revision } = await window.arc.request('bootstrap', undefined)
        window.arc.commit(revision, [
          { op: 'replace', path: ['settings', 'warnBeforeQuit'], value: false },
        ])
      })
      await expect.poll(async () => (await d.snapshot()).settings.warnBeforeQuit).toBe(false)
    }
  }
})

const isolatedClipboard =
  virtualDisplay ||
  (process.platform === 'darwin' &&
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.RUNNER_ENVIRONMENT === 'github-hosted')

test('Actions edits the original document and rejects paste after navigation or a frame change', async ({
  desktop: d,
}) => {
  test.skip(!isolatedClipboard, 'Requires an isolated clipboard')
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const field = p.locator('.command input')
  const selected = () =>
    d.guest(
      '(() => {const a = document.querySelector("input");return a.value.slice(a.selectionStart,a.selectionEnd)})()',
    )
  await d.guest(
    '(() => {const a = document.querySelector("input");a.value="Trastevere";a.focus();a.setSelectionRange(3,3)})()',
  )
  await choose(d, 'Select All', true)
  await expect(field).toBeHidden()
  await expect.poll(selected).toBe('Trastevere')
  await d.app.evaluate(({ clipboard }) => clipboard.clear())
  await choose(d, 'Copy', true)
  await expect(field).toBeHidden()
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Trastevere')
  await d.app.evaluate(({ clipboard, ClipboardItem }) =>
    clipboard.write([
      new ClipboardItem({
        'text/html': new Blob(['<i>Formatted</i>'], { type: 'text/html' }),
        'text/plain': new Blob(['Piazza Navona'], { type: 'text/plain' }),
      }),
    ]),
  )
  await d.guest(
    '(() => { const el = document.createElement("div");el.id="note";el.contentEditable="true";document.body.prepend(el);el.focus() })()',
  )
  await choose(d, 'Paste and Match Style', true)
  await expect(field).toBeHidden()
  await expect.poll(() => d.guest('document.getElementById("note").innerHTML')).toBe('Piazza Navona')
  const begin = async () => {
    await d.guest('document.getElementById("note").focus()')
    await d.guestKey('T', [primary])
    await field.fill('/ Paste and Match Style')
    const row = p.locator('.command .result.selected').first()
    await expect(row.locator('strong')).toHaveText('Paste and Match Style')
    await expect(row.locator('kbd')).toHaveText(process.platform === 'darwin' ? '⇧⌘V' : 'Ctrl+Shift+V')
  }
  const rejection = p.getByText('Reopen Actions on the page you want to edit.')
  const rejected = async () => {
    await expect(rejection).toBeHidden()
    await field.press('Enter')
    await expect(field).toBeHidden()
    await expect(rejection).toBeVisible()
    await expect.poll(() => d.guest('document.getElementById("note").innerHTML')).toBe('Piazza Navona')
  }
  await begin()
  // Back at the original address, checking only getURL would be insufficient.
  await d.guest(
    '(() => { const url=location.href; history.pushState(null,"","?changed");history.replaceState(null,"",url) })()',
  )
  await rejected()
  await expect(rejection).toBeHidden()
  await begin()
  await d.guest('document.querySelector("input").focus()')
  await rejected()
  expect(await d.guest('document.querySelector("input").value')).toBe('Trastevere')
  await expect(rejection).toBeHidden()
  await d.guest(
    '(() => {const f=document.createElement("iframe");document.body.prepend(f);f.contentDocument.body.innerHTML="<textarea></textarea>"})()',
  )
  await begin()
  await d.guest('document.querySelector("iframe").contentDocument.querySelector("textarea").focus()')
  expect(await d.guest('document.activeElement === document.querySelector("iframe")')).toBe(true)
  await rejected()
  expect(
    await d.guest('document.querySelector("iframe").contentDocument.querySelector("textarea").value'),
  ).toBe('')
})

test('Actions cuts a selection and pastes rich text only into the captured editor', async ({
  desktop: d,
}) => {
  test.skip(!isolatedClipboard, 'Requires an isolated clipboard')
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const field = p.locator('.command input')
  const selected = p.locator('.command .result.selected').first()
  const mac = process.platform === 'darwin'
  const edit = async (label: 'Cut' | 'Paste') => {
    await d.guestKey('T', [primary])
    await field.fill('/ ' + label)
    await expect(selected.locator('strong')).toHaveText(label)
    await expect(selected.locator('kbd')).toHaveText(
      (mac ? '⌘' : 'Ctrl+') + (label === 'Cut' ? 'X' : 'V'),
    )
  }
  await d.app.evaluate(({ clipboard }) => clipboard.clear())
  const value = () => d.guest('document.querySelector("input").value')
  await d.guest(
    '(() => {const a=document.querySelector("input");a.value="Piazza Navona";a.focus();a.setSelectionRange(7,13)})()',
  )
  await edit('Cut')
  await field.press('Enter')
  await expect(field).toBeHidden()
  await expect.poll(value).toBe('Piazza ')
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Navona')
  await edit('Paste')
  await field.press('Enter')
  await expect(field).toBeHidden()
  await expect.poll(value).toBe('Piazza Navona')

  await d.guest('document.querySelector("input").setSelectionRange(0,6)')
  await edit('Cut')
  await d.guest('document.querySelector("input").setSelectionRange(7,13)')
  await field.press('Enter')
  await expect(field).toBeHidden()
  const rejection = p.getByText('Reopen Actions on the page you want to edit.')
  await expect(rejection).toBeVisible()
  expect(await value()).toBe('Piazza Navona')
  await expect(rejection).toBeHidden()

  await d.guest('document.querySelector("input").focus()')
  await edit('Paste')
  await d.guest('document.querySelector("input").readOnly=true')
  await field.press('Enter')
  await expect(field).toBeHidden()
  await expect(rejection).toBeVisible()
  expect(await value()).toBe('Piazza Navona')

  await d.app.evaluate(({ clipboard, ClipboardItem }) =>
    clipboard.write([
      new ClipboardItem({
        'text/html': new Blob(['<i>Formatted</i>'], { type: 'text/html' }),
        'text/plain': new Blob(['Plain'], { type: 'text/plain' }),
      }),
    ]),
  )
  await d.guest(
    '(() => { const host=document.createElement("section");document.body.prepend(host);const root=host.attachShadow({mode:"open"});root.innerHTML="<div contenteditable=true></div>";root.firstChild.focus() })()',
  )
  await edit('Paste')
  await field.press('Enter')
  await expect(field).toBeHidden()
  await expect
    .poll(() => d.guest('document.querySelector("section").shadowRoot.firstChild.innerText'))
    .toBe('Formatted')
  expect(
    await d.guest(
      'getComputedStyle(document.querySelector("section").shadowRoot.firstChild.firstElementChild).fontStyle',
    ),
  ).toBe('italic')
  await d.guest(
    '(() => {const a=document.querySelector("section").shadowRoot.firstChild;const r=document.createRange();r.selectNodeContents(a);const s=document.getSelection();s.removeAllRanges();s.addRange(r)})()',
  )
  await edit('Cut')
  await field.press('Enter')
  await expect(field).toBeHidden()
  await expect
    .poll(() => d.guest('document.querySelector("section").shadowRoot.firstChild.innerText.trim()'))
    .toBe('')
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Formatted')
})

test('Back and Forward resolve to page navigation in Actions when a visit is available', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const field = d.page.locator('.command input')
  const selected = d.page.locator('.result.selected strong').first()
  const original = await d.guest('location.href')
  await d.guest('history.pushState(null,"","#where")')
  const travel = async (direction: 'Back' | 'Forward', expected: string) => {
    await d.guestKey('T', [primary])
    await field.fill('/ ' + direction)
    await expect(selected).toHaveText('Go ' + direction)
    await field.press('Enter')
    await expect(field).toBeHidden()
    await expect.poll(() => d.guest('location.href')).toBe(expected)
  }
  await travel('Back', String(original))
  await travel('Forward', original + '#where')
})

test('Actions opens a single Note and the floating guide from exact menu keywords', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const field = p.locator('.command input')
  const picked = p.locator('.result.selected strong').first()
  await p.keyboard.press(mod + '+t')
  await field.press('Tab')
  await expect(p.locator('.command .scope')).toHaveText('Actions')
  await field.fill('Note')
  await expect(picked).toHaveText('New Note')
  await field.press('Enter')
  await expect(p.getByLabel('Note title')).toBeVisible()
  await p.getByLabel('Note title').fill('Walking routes')
  await expect
    .poll(async () => {
      const data = await d.snapshot()
      const space = data.spaces.find((s) => s.id === data.lastSpaceId)
      const tab = space?.activeId && data.items[space.activeId]
      return tab && tab.kind === 'tab' ? tab.pages.length : 0
    })
    .toBe(1)
  await p.keyboard.press(mod + '+t')
  await field.fill('/ keyboard')
  await expect(p.locator('.command .scope')).toHaveText('Actions')
  await expect(picked).toHaveText('Essential Keyboard Shortcuts')
  const show = d.app.waitForEvent('window')
  await field.press('Enter')
  const guide = await show
  await expect(guide.getByRole('heading', { name: 'Essential Keyboard Shortcuts' })).toBeVisible()
  await expect(p.getByLabel('Note title')).toHaveValue('Walking routes')
  const panel = await d.app.browserWindow(guide)
  expect(await panel.evaluate((w) => w.isAlwaysOnTop())).toBe(true)
  await panel.dispose()
})
