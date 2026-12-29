import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { original, third, windowTheme } from '../arcSwitch'
import { otherId, projectId } from '../arcRoutes'
import { test, expect, mod, type Desktop } from './browser'
import { focusNativeWindow, pick } from './nativeMenu'
import { pressControlTab, waitForPreview } from './tabPreview'
import type { TestInfo } from '@playwright/test'

// Follow the same imported window into a browsing session. All titles,
// URLs, local files and the saved Profile below are synthetic.
async function journal(d: Desktop) {
  const root = join(d.profile, 'Arc')
  const user = join(root, 'User Data')
  await mkdir(join(user, 'Default'), { recursive: true })
  await writeFile(
    join(user, 'Local State'),
    JSON.stringify({
      profile: { info_cache: { Default: { name: 'Home' } } },
    }),
  )
  const group = (...childrenIds: string[]) => ({ childrenIds })
  const timeLastActiveAt = Date.now() / 1000 - 978307200
  const tab = (path: string, savedTitle: string, emoji_v2: string) => ({
    data: {
      tab: {
        savedURL: 'https://folio.test/' + path,
        savedTitle,
        timeLastActiveAt,
        customInfo: { iconType: { emoji_v2 } },
      },
    },
  })
  const space = (title: string, emoji_v2: string, ...containerIDs: string[]) => ({
    title,
    profile: original,
    customInfo: { iconType: { emoji_v2 }, windowTheme: title === 'Fieldwork' ? windowTheme : undefined },
    containerIDs,
  })
  const container = {
    spaceIDs: [projectId, otherId, third],
    spaces: [
      projectId,
      space('Fieldwork', '🍊', 'pinned', 'pin', 'unpinned', 'today'),
      otherId,
      space('Studio', '🌵', 'pinned', 'work'),
      third,
      space('Reading', '📚', 'pinned', 'books'),
    ],
    topAppsContainerIDs: [original, 'apps'],
    items: {
      apps: group('mail', 'dates', 'maps', 'camera'),
      mail: tab('post', 'Postcards', '💌'),
      dates: tab('trips', 'Itinerary', '📅'),
      maps: tab('maps', 'Travel maps', '🗺️'),
      camera: tab('contact', 'Contact sheets', '📷'),
      pin: group('folder', 'journal', 'notes'),
      folder: { title: 'Inspiration', data: { list: {} }, ...group('garden', 'architecture', 'island') },
      garden: tab('garden', 'Hidden gardens', '🌱'),
      architecture: tab('atrium', 'Open houses', '🏠'),
      island: tab('island', 'A week at sea', '⛵️'),
      journal: tab('coast', 'The quiet coast', '🌊'),
      notes: tab('notes', 'Packing list', '📝'),
      today: group('portrait', 'surf'),
      portrait: tab('travel', 'A portrait of Lisbon', '🚋'),
      surf: tab('waves', 'Tide tables', '🐚'),
      work: group('folio'),
      folio: tab('gallery', 'Portfolio', '🖼️'),
      books: group('list'),
      list: tab('library', 'Book club', '📔'),
    },
  }
  const sidebar = JSON.stringify({ sidebar: { containers: [{ global: {} }, container] } })
  const source = join(root, 'StorableSidebar.json')
  await writeFile(source, sidebar)
  await d.app.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
  }, root)
  return async () => expect(await readFile(source, 'utf8')).toBe(sidebar)
}

// The articles are served inside this disposable Profile only. Block
// other HTTPS requests here, including speculative loads of the Favorites.
async function articles(d: Desktop, profile: string) {
  const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">
    <rect width="16" height="16" rx="4" fill="#212e29"/>
    <path fill="#f8f6ef" fill-rule="evenodd" transform="skewX(-11)" d="M10 2.3a5.4 5.7 0 1 0 0 11.4a5.4 5.7 0 1 0 0-11.4Zm0 1a2.45 4.7 0 1 0 0 9.4a2.45 4.7 0 1 0 0-9.4Z"/>
    </svg>`
  const story = async (title: string, photo: string, index: string, link: string, next: string) => {
    const data = await readFile('src/ui/setup/preview/' + photo + '.jpg', 'base64')
    return `<!doctype html><meta charset="utf-8"><title>${title}</title>
    <link rel="icon" href="data:image/svg+xml,${encodeURIComponent(mark)}">
    <style>
    body{margin:0 6vw;background:#f8f6ef;color:#212e29;font:12px Arial,sans-serif}
    header,footer{display:flex;align-items:center;justify-content:space-between}
    header{justify-content:flex-start;gap:22px;height:11vh;border-bottom:1px solid #c7cac1}
    header b{font:italic 600 30px Georgia,serif;letter-spacing:-.06em}
    small{letter-spacing:.16em;font-size:10px;text-transform:uppercase}
    h1{font:normal 8.4vw/1 Georgia,serif;letter-spacing:-.055em;margin:5vh 0 4vh}
    img{display:block;width:100%;height:54vh;object-fit:cover}
    footer{margin-top:3vh}
    a{color:inherit;text-underline-offset:4px;font-size:14px}
    </style>
    <header><b>Offset</b><small>Field notes &nbsp; / &nbsp; ${index}</small></header>
    <h1>${title}</h1>
    <img alt="${title}" src="data:image/jpeg;base64,${data}">
    <footer><a id="link" href="/${link}">${next} &nbsp; →</a><small>Photo essay</small></footer>`
  }
  const pages: Record<string, string> = {
    '/atrium': await story('Open houses', 'atrium', '03', 'coast', 'The quiet coast'),
    '/island': await story('A week at sea', 'sky', '04', 'garden', 'Hidden gardens'),
    '/contact': await story('Contact sheets', 'plates', '05', 'atrium', 'Open houses'),
    '/coast': await story('The quiet coast', 'beach', '01', 'garden', 'Hidden gardens'),
    '/garden': await story('Hidden gardens', 'hedge', '02', 'coast', 'The quiet coast'),
  }
  await d.app.evaluate(
    ({ session }, { profile, pages }) => {
      session.fromPartition('persist:arc-' + profile).protocol.handle('https', (request) => {
        const target = new URL(request.url)
        if (target.origin !== 'https://folio.test' || !Object.hasOwn(pages, target.pathname))
          return new Response('', { status: 404 })
        return new Response(pages[target.pathname], {
          headers: { 'content-type': 'text/html;charset=utf-8' },
        })
      })
    },
    { profile, pages },
  )
}

async function openJournal(d: Desktop, info: TestInfo) {
  const p = d.page
  const verifySource = await journal(d)
  await d.beginSetup()
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  const modal = p.getByRole('dialog', { name: 'Switch from Arc' })
  const button = (name: string) => modal.getByRole('button', { name, exact: true })
  await button('Choose Arc Folder…').click()
  await expect(modal.locator('.switch-space')).toHaveCount(3)
  await button('Continue').click()
  await button('Start Switch').click()
  await button('Done').click()
  await expect(modal).toHaveCount(0)
  const data = await d.snapshot()
  const [field, studio, books] = data.spaces
  expect(data.spaces.map((s) => s.name)).toEqual(['Fieldwork', 'Studio', 'Reading'])
  expect([studio.profileId, books.profileId]).toEqual([field.profileId, field.profileId])
  expect(field.theme).toMatchObject({ grain: 0.21, intensity: 0.72, colors: ['#f7a342', '#69b3de'] })
  expect(field.theme.darkFill?.extended).toHaveLength(2)
  expect(field.pinned).toHaveLength(3)
  expect(field.today).toHaveLength(2)
  await articles(d, field.profileId)
  if (process.platform === 'darwin') await focusNativeWindow(d, p)
  const favorites = p.locator('.sidebar .favorite')
  await expect(favorites).toHaveCount(4)
  const read = async (title: string) => {
    await d.ready(title)
    expect(
      await d.guest('document.images[0].decode().then(()=>document.images[0].naturalWidth)'),
    ).toBeGreaterThan(0)
  }
  const snap = (name: string) => d.snap(info.outputPath('journal-' + name + '.png'))
  return { p, verifySource, read, snap, field, favorites }
}

test('an imported journal keeps its live page, Favorites and theme through Peek and a Space switch', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const { p, verifySource, read, snap, field, favorites } = await openJournal(d, info)
  await p.locator('.side-row').filter({ hasText: 'The quiet coast' }).click()
  await read('The quiet coast')
  await d.guest("window.unsaved = 'Walk the beach at dawn'")
  await p.mouse.move(640, 354)
  await snap('coast')
  await d.guestClick('#link', ['shift'])
  await expect(p.locator('.page-frame.visible.peek')).toBeVisible()
  await read('Hidden gardens')
  const pin = p.locator('.side-row').filter({ hasText: 'The quiet coast' })
  await expect(pin.locator('.peek-badge img.favicon')).toHaveAttribute('src', /^data:image\/png;base64,/)
  await expect(pin.locator('.row-icon .item-emoji')).toHaveText('🌊')
  await p.mouse.move(655, 356)
  await snap('peek')
  await p.getByLabel('Close Peek', { exact: true }).click()
  await read('The quiet coast')
  await expect(pin.locator('.peek-badge')).toHaveCount(0)
  await expect(pin.locator('.row-icon .item-emoji')).toHaveText('🌊')
  const note = () => d.guest('window.unsaved')
  expect(await note()).toBe('Walk the beach at dawn')
  const folder = p.getByRole('button', { name: 'Inspiration', exact: true })
  const card = p.getByRole('dialog', { name: 'Preview Folder' })
  const search = card.getByRole('combobox', { name: 'Search folder' })
  await folder.hover()
  await expect(search).toBeFocused()
  await expect(card.getByRole('option')).toHaveCount(3)
  await snap('folder')
  await search.fill('sea')
  await expect(card.getByRole('option')).toHaveAttribute('title', 'A week at sea')
  await search.press('Escape')
  await p.mouse.move(650, 300)
  await expect(card).toHaveCount(0)
  await p.keyboard.press(mod + '+t')
  const bar = p.getByRole('combobox', { name: /Search or Enter URL/ })
  await expect(bar).toBeFocused()
  await snap('command')
  await bar.press('Escape')
  await p.getByRole('button', { name: 'Switch to Studio', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Studio')
  await expect(favorites).toHaveCount(4)
  await p.getByRole('button', { name: 'Switch to Fieldwork', exact: true }).click()
  await read('The quiet coast')
  expect(await note()).toBe('Walk the beach at dawn')
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.getByRole('dialog', { name: 'Boost Editor' })
  await expect(panel).toBeVisible()
  const paper = () => d.guest('getComputedStyle(document.body).backgroundColor')
  const originalPaper = await paper()
  await panel.getByLabel('Boost color wheel').click({ position: { x: 73, y: 20 } })
  await p.mouse.move(540, 373)
  await expect.poll(paper).not.toBe(originalPaper)
  expect(await d.guest('getComputedStyle(document.images[0]).filter')).toBe('none')
  await snap('boost')
  await panel.getByLabel('Done').click()
  await expect(panel).toHaveCount(0)
  expect(await note()).toBe('Walk the beach at dawn')
  expect((await d.snapshot()).spaces[0].theme).toEqual(field.theme)
  await verifySource()
})

test('an imported two-color theme survives the editor and recent tabs switch between a folder and a Favorite', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const { p, verifySource, read, snap, field, favorites } = await openJournal(d, info)
  const coast = p.locator('.side-row').filter({ hasText: 'The quiet coast' })
  await coast.click()
  await read('The quiet coast')
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  await expect(p.locator('.theme-editor .pad-knob')).toHaveCount(2)
  await p.mouse.move(819, 360)
  await snap('theme')
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  expect((await d.snapshot()).spaces[0].theme).toEqual(field.theme)
  const folder = p.getByRole('button', { name: 'Inspiration', exact: true })
  await folder.click()
  for (const name of ['Open houses', 'A week at sea', 'Hidden gardens']) {
    await p.locator('.side-row').filter({ hasText: name }).click()
    await read(name)
    await waitForPreview(d)
  }
  await folder.click()
  await favorites.last().click()
  await read('Contact sheets')
  await waitForPreview(d)
  await d.guest("window.favoriteDraft='Keep these frames'")
  await coast.click()
  await read('The quiet coast')
  await waitForPreview(d)
  await p.mouse.move(802, 582)
  await pressControlTab(d)
  const panel = p.locator('.switcher')
  const rows = panel.getByRole('option')
  await expect(rows).toHaveCount(5)
  const titles = ['The quiet coast', 'Contact sheets', 'Hidden gardens', 'A week at sea', 'Open houses']
  for (const [index, name] of titles.entries()) await expect(rows.nth(index)).toHaveAccessibleName(name)
  await expect(panel.locator('.preview-pane img')).toHaveCount(5)
  await expect(panel.locator('.picked')).toHaveAccessibleName('Contact sheets')
  await snap('switcher')
  await p.keyboard.up('Control')
  await expect(panel).toHaveCount(0)
  await read('Contact sheets')
  expect(await d.guest('window.favoriteDraft')).toBe('Keep these frames')
  await verifySource()
})
