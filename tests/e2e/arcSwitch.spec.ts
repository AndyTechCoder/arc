import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { desktopKey } from './desktopKey'
import { hostedMac, virtualDisplay } from './windowCapture'
import { localDay, membership } from '../../src/shared/membership'
import { wave } from './sound'
import { movieFixture } from './movieFixture'
import { postcardPDF } from './pdfFixture'
import { askSiteAccess } from './sitePermission'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdir, readFile, readdir, realpath, rename, utimes, writeFile } from 'node:fs/promises'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { zipSync, strToU8 } from 'fflate'
import { Resvg } from '@resvg/resvg-js'
import { reportWorker, watchWorkers } from './reportWorker'
import { signedExtension } from '../../src/main/crx'
import { readNoteFiles } from '../../src/main/arcSwitch/noteExport'
import { publisherID } from '../../src/main/verifyExtension'
import {
  arcMarkdown,
  addWebsiteIcons,
  addLocalFileLinks,
  addBookmarkManagerPages,
  addBrowserPages,
  addExtensionPages,
  addExtensionOptions,
  addOlderDownloads,
  addLiveFixture,
  addSavedPulls,
  addWindowSidebars,
  addWindowVisits,
  littleSnapshot,
  blankSnapshot,
  blankWithGroup,
  business,
  addLocalAddressBook,
  addDocumentFixture,
  addArchivedDocuments,
  addScratchpad,
  multipleLayouts,
  contentLayouts,
  arcAddon,
  writeArcFolder,
  addTabVisits,
  addPinVisits,
  addReadingPins,
  addRecentSwitches,
  addActionUsage,
  addCalendarFixture,
  pixel,
} from '../arcSwitch'
import { localShare } from '../arcShared'
import { boostFolder } from '../arcBoostCache'
import { addFormatter } from '../arcFormatter'
import { addReadingLists } from '../arcReadingList'
import { base, chromiumTime, garden } from '../chromiumHistory'
import { applicationAction, focusNativeWindow, pick } from './nativeMenu'
import { test, expect, mod, primary, type Desktop } from './browser'
import { withSyntheticLocation } from './locationFixture'
import { fieldLabels, mockForms } from './formFixture'

export async function folderPicker(d: Desktop, path: string) {
  await d.app.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: !root, filePaths: root ? [root] : [] })
  }, path)
}
// A change in the DOM can precede the composed frame on a busy GPU.
async function afterPaint(d: Desktop) {
  await d.page.evaluate(
    () =>
      new Promise<void>((ready) => requestAnimationFrame(() => requestAnimationFrame(() => ready()))),
  )
}

function modal(d: Desktop) {
  return d.page.getByRole('dialog', { name: 'Switch from Arc' })
}
function button(d: Desktop, name: string) {
  return modal(d).getByRole('button', { name, exact: true })
}

test('Switch from Arc during setup keeps the source, quiet Spaces, isolated Profiles, receipt and history across a restart', async ({
  desktop: d,
}, info) => {
  // Two full launches, import, native captures and a second scan.
  test.setTimeout(75_000)
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addRecentSwitches(root)
  const otherHistory = new DatabaseSync(join(root, 'User Data/Profile 2/History'))
  try {
    otherHistory.exec(`
      CREATE TABLE urls(id INTEGER PRIMARY KEY,url TEXT,title TEXT,hidden INTEGER);
      CREATE TABLE visits(id INTEGER PRIMARY KEY,url INTEGER,visit_time INTEGER,transition INTEGER);
      INSERT INTO urls VALUES(1,'https://work.example/search?q=arc+design','Studio results',0);
      INSERT INTO urls VALUES(2,'https://work.example/search?q=link','Just a link',0);
    `)
    const insert = otherHistory.prepare('INSERT INTO visits(url,visit_time,transition) VALUES (?,?,?)')
    insert.run(1, chromiumTime(base + 10), 9)
    insert.run(2, chromiumTime(base + 30), 0)
  } finally {
    otherHistory.close()
  }
  const preferences = join(root, 'User Data/Profile 2/Preferences')
  const former = JSON.parse(await readFile(preferences, 'utf8'))
  const blockUntil = Date.now() + 3600_000
  former.profile.content_settings.exceptions.notifications = {
    'https://work.example:443,*': {
      setting: 2,
      expiration: String(chromiumTime(blockUntil)),
      lifetime: '86400000000',
    },
    'https://granted.example:443,*': { setting: 1, expiration: String(chromiumTime(blockUntil)) },
  }
  former.browser.clear_data = { time_period: 6, download_history: true }
  former.webrtc = { ip_handling_policy: 'default_public_interface_only' }
  former.partition.default_zoom_level.x417070 = 2
  former.partition.per_host_zoom_levels.x['reading.example'] = 0
  former.net = { network_prediction_options: 3 }
  former.partition.per_host_zoom_levels.x417070 = { 'work.example': 2, 'embedded.example': -1 }
  former.profile.per_host_zoom_levels = { 'work.example': -1 }
  await writeFile(preferences, JSON.stringify(former))
  const { historyIcon, saved } = addWebsiteIcons(root)
  const sidebar = join(root, 'StorableSidebar.json')
  const source = JSON.parse(await readFile(sidebar, 'utf8'))
  const container = source.sidebar.containers[1]
  container.spaces[3].customInfo = { iconType: { symbol: { _0: 'book.closed.fill' } } }
  container.items.folder.customInfo = { iconType: { symbol: 'briefcase.fill' } }
  Object.assign(container.items.parent.data.tab, {
    savedMuteStatus: { mute: {} },
    savedFaviconPNGData: historyIcon.split(',')[1],
  })
  await writeFile(sidebar, JSON.stringify(source))
  const original = await readFile(sidebar)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.snap(info.outputPath('switch-setup.png'))
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await expect(modal(d)).toBeVisible()
  await d.snap(info.outputPath('switch-start.png'))
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await expect(dialog.getByText('Choose your Profiles')).toHaveCSS('font-size', '21px')
  await expect(dialog.getByText('Choose your Profiles')).toBeInViewport({ ratio: 1 })
  await expect(dialog.locator('.switch-space')).toHaveCount(3)
  await expect(dialog.getByRole('checkbox', { name: /Studio/ })).toBeChecked()
  await d.snap(info.outputPath('switch-profiles.png'))
  expect((await d.snapshot()).onboarded).toBe(false)
  await button(d, 'Continue').click()
  await expect(dialog.getByRole('checkbox', { name: /Reopen active/ })).not.toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: /Recent tab switches/ })).toBeChecked()
  await expect(dialog.getByText('Home · Auto-archive Today tabs after 7 days')).toBeVisible()
  await expect(dialog.getByText('Studio · Auto-archive Today tabs after 30 days')).toBeVisible()
  await expect(dialog.getByText(/Studio .*WebRTC · Public interface only/)).toBeVisible()
  await d.snap(info.outputPath('switch-options.png'))
  const preload = dialog.getByRole('checkbox', { name: /Use Extended preloading in Studio/ })
  await expect(preload).not.toBeChecked()
  await preload.click()
  await expect(preload).toBeChecked()
  const archived = dialog.getByRole('checkbox', { name: /Archived tabs/ })
  const included = archived.locator('b')
  await expect(included).toHaveText('2 of 3')
  const little = dialog.getByLabel('Archive destination for Little Arc')
  await archived.press('Tab')
  await expect(little).toBeFocused({ timeout: 2000 })
  await expect(little).toBeInViewport({ ratio: 1 })
  await little.selectOption({ label: 'Reading · Home' })
  await expect(included).toHaveText('3 of 3')
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog.getByText('Auto-archive Today tabs after 30 days')).toBeVisible()
  await d.snap(info.outputPath('switch-finished.png'))
  await expect(dialog.getByLabel('Destination Profile')).toHaveValue((await d.snapshot()).profiles[1].id)
  await dialog.locator('summary').filter({ hasText: 'Extensions (2)' }).click()
  await expect(dialog.getByRole('button', { name: 'Review…' })).toHaveCount(1)
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  const data = await d.snapshot()
  expect(data.spaces.map((s) => s.name)).toEqual(['Fieldwork', 'Client work', 'Reading'])
  expect(data.archive).toHaveLength(3)
  const parent = data.items[data.spaces[0].today[1]]
  expect(parent).toMatchObject({
    kind: 'tab',
    pages: [{ muted: true, favicon: historyIcon }],
    sleeping: true,
    lastActive: Date.UTC(2025, 1, 1, 12, 0, 17, 500),
  })
  expect(JSON.stringify(data)).not.toContain(String(Date.UTC(2025, 1, 1, 12, 0, 6)))
  expect(data.archive[0].from.spaceId).toBe(data.spaces[2].id)
  expect(data.spaces.every((s) => s.activeId === null)).toBe(true)
  expect(data.spaces[0].theme.colors).toEqual(['#f7a342', '#69b3de'])
  expect(data.profiles.map((p) => p.name)).toEqual(['Home', 'Studio'])
  expect(data.profiles[0].translation).toBeUndefined()
  expect(data.profiles[1].webLanguages).toEqual(['de-CH', 'fr-CA', 'it'])
  expect(data.profiles[1].doNotTrack).toBe(true)
  expect(data.profiles[0].doNotTrack).toBeUndefined()
  expect(data.profiles[1].preloadPages).toBe('extended')
  expect(data.profiles[1].rtcPolicy).toBe('default_public_interface_only')
  expect(data.profiles[0].rtcPolicy).toBeUndefined()
  expect(data.profiles[0].preloadPages).toBeUndefined()
  expect(data.profiles[1].globalPrivacyControl).toBe(true)
  expect(data.profiles[0].globalPrivacyControl).toBeUndefined()
  expect(data.profiles[1].spellcheck).toBe(false)
  expect(data.profiles[1].caretBrowsing).toBe(true)
  expect(data.profiles[1].skipCaretPrompt).toBe(true)
  expect(data.profiles[0].caretBrowsing).toBeUndefined()
  expect(data.profiles[1].focusHighlight).toBe(true)
  expect(data.profiles[0].focusHighlight).toBeUndefined()
  expect(data.profiles[0].spellcheck).toBeUndefined()
  expect(data.profiles[1].httpsFirst).toBe('balanced')
  expect(data.profiles[1].httpsPrivate).toBe(true)
  expect(data.profiles[0].httpsFirst).toBeUndefined()
  expect(data.profiles[1].blockedPermissions).toEqual(['automatic-downloads', 'usb'])
  expect(data.profiles[0].timedSiteBlocks).toBeUndefined()
  expect(data.profiles[1].timedSiteBlocks).toEqual({
    'https://work.example': { notifications: blockUntil },
  })
  expect(data.profiles[0].blockedSitePatterns).toBeUndefined()
  expect(data.profiles[1].blockedSitePatterns).toEqual({
    'https://[*.]studio.example:*': ['javascript', 'images'],
  })
  expect(data.profiles[1].sites['https://work.example'].permissions).toMatchObject({
    sensors: 'deny',
    'local-fonts': 'deny',
    'loopback-network': 'deny',
  })
  expect(data.profiles[1].sites['https://work.example'].permissions?.['local-network']).toBeUndefined()
  expect(data.profiles[0].blockedPermissions).toBeUndefined()
  expect(data.profiles[1].translation).toEqual({
    target: 'de',
    never: ['de', 'it'],
    sites: ['studio.example'],
    suggestions: { fr: 'de' },
  })
  const search = (profileId: string) =>
    d.page.evaluate(
      (profileId) => window.arc.request('history', { profileId, query: 'Botanico', ranked: true }),
      profileId,
    )
  expect(await search(data.profiles[0].id)).toMatchObject([
    { url: garden, visits: 2, favicon: historyIcon, typedCount: 1 },
  ])
  expect(await search(data.profiles[1].id)).toEqual([])
  const shortcut = data.profiles[1].searches.find((site) => site.keyword === 'work')!
  const terms = (profileId: string) =>
    d.page.evaluate((args) => window.arc.request('siteSearchHistory', args), {
      profileId,
      id: shortcut.id,
      template: shortcut.template,
    })
  expect(data.profiles[1].dataTimePeriod).toBe(6)
  expect(await terms(data.profiles[1].id)).toMatchObject([
    { term: 'arc design', title: 'Studio results' },
  ])
  expect(await terms(data.profiles[0].id)).toEqual([])
  const [home, studio] = data.profiles.map((p) => data.items[p.favorites[0]])
  expect(home).toMatchObject({ kind: 'tab', pages: [{ favicon: saved, home: { favicon: saved } }] })
  expect(studio.kind === 'tab' && studio.pages[0].favicon).toBeUndefined()
  expect(await readFile(join(root, 'StorableSidebar.json'))).toEqual(original)
  const reading = () => d.page.locator('.dock-glyph [data-mac-symbol="book.closed.fill"]')
  const checkIcon = async () => {
    await expect(reading()).toBeVisible()
    if (process.platform === 'darwin')
      await expect(reading()).toHaveCSS('mask-image', /data:image\/png;base64,/)
    await expect(reading()).toHaveText('')
  }
  expect(data.spaces[2].icon).toBe('symbol:sf:book.closed.fill')
  expect(data.items[data.spaces[0].pinned[0]]).toMatchObject({
    kind: 'folder',
    icon: 'symbol:sf:briefcase.fill',
  })
  await checkIcon()
  await d.snap(info.outputPath('switch-result.png'))
  await d.restart()
  const restored = await d.snapshot()
  expect(restored.profiles[1].defaultZoom).toBe(0.9)
  expect(restored.profiles[1].sites['https://work.example'].zoom).toBe(1.2)
  expect(restored.profiles[1].sites['https://reading.example'].zoom).toBe(1)
  expect(restored.profiles[1].sites['https://embedded.example']).toBeUndefined()
  expect(restored.profiles[0].defaultZoom).toBeUndefined()
  expect(restored.items[parent.id]).toMatchObject({
    pages: [{ muted: true, favicon: historyIcon }],
  })
  await checkIcon()
  expect((await d.snapshot()).spaces.map((s) => s.id)).toEqual(data.spaces.map((s) => s.id))
  expect(await search(data.profiles[0].id)).toMatchObject([
    { url: garden, visits: 2, favicon: historyIcon, typedCount: 1 },
  ])
  expect(await terms(data.profiles[1].id)).toMatchObject([
    { term: 'arc design', title: 'Studio results' },
  ])
  // The destination of the 302 in the source is visible, without the
  // typed credit that belonged to the intermediate address.
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('history', { profileId, query: 'Rome', ranked: true }),
      data.profiles[0].id,
    ),
  ).toMatchObject([{ url: 'https://journals.example/rome', visits: 2, typedCount: 0 }])
  await applicationAction(d, 'switchArc')
  await button(d, 'View last switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await expect(modal(d).getByText(/A previous switch included this name and folder/)).toHaveCount(2)
  await expect(button(d, 'Continue')).toBeDisabled()
  await d.page.keyboard.press('Escape')
  await expect(modal(d)).toHaveCount(0)
})

test('an optional partial switch can be cancelled, retried and added to an existing browser without applying global settings', async ({
  desktop: d,
}) => {
  await d.skip()
  const data = await d.snapshot()
  const root = join(d.profile, 'Arc Copy')
  writeArcFolder(root)
  await folderPicker(d, '')
  await applicationAction(d, 'import')
  await d.page.getByRole('button', { name: /Switch from Arc…/ }).click()
  await button(d, 'Choose Arc Folder…').click()
  await expect(button(d, 'Choose Arc Folder…')).toBeVisible()
  await folderPicker(d, root)
  await button(d, 'Choose Arc Folder…').click()
  await expect(modal(d).getByText('Choose your Profiles')).toBeVisible()
  await d.page.keyboard.press('Escape')
  await expect(modal(d)).toHaveCount(0)
  expect((await d.snapshot()).spaces.map((s) => s.id)).toEqual(data.spaces.map((s) => s.id))
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await modal(d)
    .getByRole('checkbox', { name: /Studio/ })
    .click()
  await button(d, 'Continue').click()
  await expect(modal(d).getByRole('checkbox', { name: /Window and Sidebar/ })).not.toBeChecked()
  await modal(d)
    .getByRole('checkbox', { name: /Browsing history/ })
    .click()
  await button(d, 'Back').click()
  await expect(modal(d).getByRole('checkbox', { name: /Studio/ })).not.toBeChecked()
  await button(d, 'Continue').click()
  await expect(modal(d).getByRole('checkbox', { name: /Browsing history/ })).not.toBeChecked()
  await rename(join(root, 'StorableSidebar.json'), join(root, 'Original'))
  await writeFile(join(root, 'StorableSidebar.json'), '{}')
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  const now = await d.snapshot()
  expect(now.profiles.length).toBe(data.profiles.length + 1)
  expect(now.spaces.slice(-2).map((s) => s.name)).toEqual(['Fieldwork', 'Reading'])
  expect(now.spaces.slice(0, -2).map((s) => s.id)).toEqual(data.spaces.map((s) => s.id))
  expect(now.settings.sidebarWidth).toBe(data.settings.sidebarWidth)
  expect(now.settings.routes).toEqual(data.settings.routes)
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('history', { profileId, query: 'Botanico' }),
      now.profiles.at(-1)!.id,
    ),
  ).toEqual([])
})

test('Switch restores a sleeping Favorite from a single local site icon without sharing it with another Profile', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const { saved } = addWebsiteIcons(root)
  const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
  try {
    db.exec(`
      ALTER TABLE icon_mapping ADD COLUMN page_url_type INTEGER DEFAULT 0;
      INSERT INTO icon_mapping VALUES('https://study.example/reader',2,0);
      INSERT INTO icon_mapping VALUES('https://study.example/login',1,1);
    `)
  } finally {
    db.close()
  }
  const sidebar = join(root, 'StorableSidebar.json')
  const source = JSON.parse(await readFile(sidebar, 'utf8'))
  const items = source.sidebar.containers[1].items
  const destination = 'https://study.example/not-opened'
  items.favorite.data.tab.savedURL = destination
  items.studio.data.tab.savedURL = destination
  await writeFile(sidebar, JSON.stringify(source))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const p = d.page
  const show = async (space: string) => {
    const button = p.getByRole('button', { name: 'Switch to ' + space, exact: true })
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  }
  await show('Fieldwork')
  const mark = p.locator('.favorite .favorite-icon')
  await expect(mark.locator('img.favicon')).toHaveAttribute('src', saved)
  await expect
    .poll(() => mark.locator('img.favicon').evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBe(32)
  await d.snap(info.outputPath('switch-favorite-icon.png'))
  await show('Client work')
  await expect(mark.locator('.favicon-placeholder')).toHaveCount(1)
  await expect(mark.locator('img')).toHaveCount(0)
  const data = await d.snapshot()
  for (const profile of data.profiles)
    expect(data.items[profile.favorites[0]]).toMatchObject({
      kind: 'tab',
      sleeping: true,
      pages: [{ url: destination }],
    })
})

test('the switch receipt opens only the selected Profile’s protected CSV importer and exposes no entries to the browser', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const report = modal(d)
  await expect(report.getByText('Your Spaces are ready')).toBeVisible()
  await report.getByLabel('Destination Profile').selectOption({ label: 'Studio · Profile 2' })
  const path = join(root, 'Demo export.csv')
  const phrase = 'Synthetic passphrase for one temporary Profile'
  const sample = 'Temporary fixture from CSV only'
  const name = 'mock-982@example.org'
  const data =
    'name,url,username,password,note\r\nDemo,https://example.test/sign-in,' +
    name +
    ',' +
    sample +
    ',Example\r\nOther,http://unsupported.test/,,,\r\n'
  await writeFile(path, data)
  await folderPicker(d, path)
  const opened = d.app.waitForEvent('window')
  await report.getByRole('button', { name: /Import Passwords/ }).click()
  const manager = await opened
  await expect(manager.getByRole('dialog')).toContainText('Save to Studio')
  expect(await manager.evaluate(() => [typeof window.arc, typeof window.require])).toEqual([
    'undefined',
    'undefined',
  ])
  await d.waitForWindowFocus(manager)
  await manager.getByRole('button', { name: 'Choose CSV…' }).click()
  await manager.getByLabel('New passphrase').fill(phrase)
  await manager.getByLabel('Confirm passphrase').fill(phrase)
  await manager.getByRole('button', { name: 'Continue' }).click()
  const preview = manager.getByRole('dialog', { name: 'Review passwords' })
  await expect(preview).toContainText('1 login ready to import')
  await expect(preview).not.toContainText(sample)
  await expect(preview).not.toContainText(name)
  await manager.screenshot({ path: info.outputPath('csv-review.png'), animations: 'disabled' })
  await preview.getByRole('button', { name: 'Cancel' }).click()
  await expect(manager.getByText(name)).toHaveCount(0)
  await manager.getByRole('button', { name: 'Import CSV…' }).click()
  await manager.getByRole('button', { name: 'Choose CSV…' }).click()
  const unlock = manager.getByRole('dialog', { name: 'Unlock saved data' })
  await expect(unlock).toBeVisible()
  await d.waitForWindowFocus(manager)
  await unlock.getByLabel('Passphrase', { exact: true }).fill(phrase)
  await d.waitForWindowFocus(manager)
  await unlock.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(preview).toContainText('1 login ready to import')
  await preview.getByRole('button', { name: 'Import Passwords' }).click()
  const done = manager.getByRole('dialog', { name: 'Passwords imported' })
  await expect(done).toContainText('Added 1 login to Studio')
  await done.getByRole('button', { name: 'Done' }).click()
  await expect(manager.getByText(name)).toBeVisible()
  await expect(manager.locator('body')).not.toContainText(sample)
  await manager.close()
  expect(await readFile(path, 'utf8')).toBe(data)
  for (const file of ['Sidebar.json', 'Sidebar.json.bak', 'Library.sqlite', 'Library.sqlite-wal']) {
    const content = await readFile(join(d.profile, file)).catch(() => undefined)
    if (!content) continue
    for (const secret of [phrase, sample, name]) {
      expect(content.includes(secret)).toBe(false)
      expect(content.includes(Buffer.from(secret, 'utf16le'))).toBe(false)
    }
  }
  const serialized = JSON.stringify(
    await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' })),
  )
  for (const secret of [phrase, sample, name]) expect(serialized.includes(secret)).toBe(false)
  await report.getByLabel('Destination Profile').selectOption({ label: 'Home · Default' })
  const newWindow = d.app.waitForEvent('window')
  await report.getByRole('button', { name: /Import Passwords/ }).click()
  const second = await newWindow
  await expect(second.getByRole('dialog')).toContainText('Save to Home')
  await second.getByRole('button', { name: 'Choose CSV…' }).click()
  await expect(second.getByLabel('New passphrase')).toBeVisible()
  await second.close()
})

test('only an explicitly approved publisher-matched store package is installed, with permissions, Profile and pins preserved', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const id = publisherID(key.publicKey.export({ type: 'spki', format: 'der' }))
  addExtensionPages(root, id)
  addExtensionOptions(root, id)
  for (const file of ['Preferences', 'Secure Preferences']) {
    const path = join(root, 'User Data', 'Profile 2', file)
    const source = JSON.parse((await readFile(path, 'utf8')).replaceAll(arcAddon, id))
    if (file === 'Secure Preferences') {
      const row = source.extensions.settings[id]
      row.path = id + '/1.0_1'
      row.commands = {
        annotate: { suggested_key: 'Alt+Shift+7', was_assigned: true },
        older: { suggested_key: 'Alt+Shift+8', was_assigned: true },
      }
      Object.assign(row.manifest, {
        name: '__MSG_SavedName__',
        current_locale: 'en_US',
        default_locale: 'en',
      })
    }
    await writeFile(path, JSON.stringify(source))
  }
  for (const [copy, title] of ['Previous Copy', 'Design Clipper'].entries()) {
    const locale = join(
      root,
      'User Data',
      'Profile 2',
      'Extensions',
      id,
      '1.0_' + copy,
      '_locales',
      'en',
    )
    await mkdir(locale, { recursive: true })
    await writeFile(join(locale, 'messages.json'), JSON.stringify({ savedname: { message: title } }))
  }
  const logo = await d.page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const c = canvas.getContext('2d')!
    c.fillStyle = '#7755ee'
    c.roundRect(16, 16, 96, 96, 20)
    c.fill()
    c.fillStyle = '#fff'
    for (const y of [42, 60, 78]) c.fillRect(40, y, y === 78 ? 32 : 48, 8)
    return canvas.toDataURL()
  })
  const response = signedExtension(
    zipSync({
      'notebook.png': Buffer.from(logo.split(',')[1], 'base64'),
      'manifest.json': strToU8(
        JSON.stringify({
          manifest_version: 3,
          icons: { 128: 'notebook.png' },
          default_locale: 'en',
          name: '__MSG_label__',
          version: '2.0.1',
          action: {},
          commands: {
            _execute_action: { suggested_key: { default: 'Ctrl+Shift+8' } },
            global: { description: 'Quick note' },
            clip: { description: 'Clip the page', suggested_key: { default: 'Alt+Shift+J' } },
            annotate: { description: 'Annotate', suggested_key: { default: 'Alt+Shift+7' } },
            newCommand: { description: 'Write note', suggested_key: { default: 'Alt+Shift+9' } },
          },
          options_page: 'options.html#restore',
          permissions: ['storage', 'notifications'],
          host_permissions: Array.from(
            { length: 175 },
            (_, i) => 'https://scope-' + String(i).padStart(3, '0') + '.example/*',
          ),
          content_scripts: [{ matches: ['https://example.test/*'], js: ['marker.js'] }],
        }),
      ),
      '_locales/en/messages.json': strToU8(JSON.stringify({ label: { message: 'Verified Notebook' } })),
      'marker.js': strToU8('document.body.dataset.notebook="2"'),
      'options.html': strToU8('<title>Notebook settings</title><h1>Import backup</h1>'),
    }),
    key.privateKey,
  ).toString('base64')
  type Runtime = typeof globalThis & {
    switchTest: { valid: boolean; urls: string[]; dialogs: string[] }
  }
  await d.app.evaluate(({ dialog }, body) => {
    const state = ((globalThis as Runtime).switchTest = {
      valid: false,
      urls: [] as string[],
      dialogs: [] as string[],
    })
    const previous = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      if (url.hostname !== 'clients2.google.com') return previous(input, init)
      state.urls.push(url.href)
      return new Response(state.valid ? Buffer.from(body, 'base64') : Buffer.from('invalid'))
    }
    dialog.showMessageBox = async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.MessageBoxOptions
      state.dialogs.push(options.message + ' ' + options.detail)
      return { response: 0, checkboxChecked: false }
    }
  }, response)
  const calls = () => d.app.evaluate(() => (globalThis as Runtime).switchTest)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const keys = modal(d).getByRole('checkbox', { name: /Extension shortcuts/ })
  await expect(keys).not.toBeChecked()
  const globalHints = modal(d).getByRole('checkbox', { name: /Global shortcut reminders/ })
  await expect(globalHints).not.toBeChecked()
  await globalHints.click()
  await keys.click()
  await button(d, 'Start Switch').click()
  const report = modal(d)
  await expect(report.getByText('Your Spaces are ready')).toBeVisible()
  await report.getByLabel('Destination Profile').selectOption({ label: 'Studio · Profile 2' })
  await report.locator('summary').filter({ hasText: 'Extensions (2)' }).click()
  await expect(report.getByRole('button', { name: 'Review…' })).toHaveCount(1)
  await expect(
    report.locator('.switch-extension-row strong').filter({ hasText: 'Design Clipper' }),
  ).toBeVisible()
  await expect(report).not.toContainText('Previous Copy')
  const studio = (await d.snapshot()).profiles.find((p) => p.name === 'Studio')!
  expect(studio.pinnedExtensions).toEqual([id])
  expect(studio.importedGlobalShortcuts).toEqual({ [id + ':global']: 'Mod+Shift+6' })
  expect(studio.extensionShortcuts).toEqual({
    [id]: 'Mod+Shift+9',
    [id + ':clip']: 'Alt+Shift+K',
    [id + ':annotate']: '',
    [id + ':older']: '',
  })
  const list = () =>
    d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
      studio.id,
    )
  expect(await list()).toHaveLength(0)
  await button(d, 'Done').click()
  await expect(report).toHaveCount(0)
  await d.page.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  await d.page.locator('.side-row').filter({ hasText: 'Clipper permissions' }).click()
  const details = d.page.locator('.web-extensions:visible')
  await details.getByRole('button', { name: 'View in saved switch' }).click()
  await expect(report.locator('[data-extension-target]')).toBeFocused()
  expect((await calls()).urls).toEqual([])
  await button(d, 'Review…').click()
  await expect(report.getByRole('alert')).toContainText('download and verify')
  expect((await calls()).dialogs).toEqual([])
  await d.app.evaluate(() => {
    ;(globalThis as Runtime).switchTest.valid = true
  })
  await button(d, 'Review…').click()
  const prompt = d.page.getByRole('dialog', { name: 'Add the “Verified Notebook” extension to Arc?' })
  const add = prompt.getByRole('button', { name: 'Add Extension' })
  await expect(prompt).toBeVisible()
  await expect(add).toBeDisabled()
  for (const name of [
    'Studio',
    'Profile 2',
    '2.0.1',
    'storage · Save extension data in this Profile',
    'https://example.test/*',
    'Saved Mac shortcuts',
    '1 shortcut will stay unassigned',
    'Global in Arc · ⇧⌘6',
    id,
  ])
    await expect(prompt).toContainText(name)
  await expect(prompt).not.toContainText(/Previous Copy|Design Clipper|__MSG_/)
  const art = prompt.locator('.sheet-art img').last()
  await expect.poll(() => art.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(128)
  const grants = prompt.getByRole('listitem')
  await expect(grants).toHaveCount(178)
  await expect(grants.last()).toHaveText('https://scope-174.example/*')
  await expect(add).toBeEnabled()
  await d.snap(info.outputPath('switch-extension-full-review.png'))
  const scroll = prompt.getByLabel('Requested permissions')
  await scroll.focus()
  await scroll.press('End')
  await expect(grants.last()).toBeInViewport({ ratio: 1 })
  await expect(add).toBeInViewport({ ratio: 1 })
  await d.snap(info.outputPath('switch-extension-final-site.png'))
  await d.page.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)
  await expect(button(d, 'Review…')).toBeEnabled()
  expect(await list()).toHaveLength(0)
  await button(d, 'Review…').click()
  await expect(prompt).toBeVisible()
  await expect(prompt).not.toContainText(/Previous Copy|Design Clipper|__MSG_/)
  // The installation response and the manager's refresh are independent.
  // Let the confirmation paint before adding the version and options link.
  const reviewWindow = await d.app.browserWindow(d.page)
  await reviewWindow.evaluate((win) => {
    const target: Electron.WebContents = win.webContents
    const send = target.send.bind(target)
    target.send = (name, ...args) => {
      if (name !== 'arc:notice:extensionsChanged') send(name, ...args)
    }
    Reflect.set(target, 'resumeManager', (profile: string) => {
      target.send = send
      send('arc:notice:extensionsChanged', profile)
    })
  })
  await add.click()
  await expect(report.getByRole('status')).toContainText('Verified Notebook is installed')
  // A review opened at the bottom of a short receipt has no space for
  // extra lines of details until the updated row is brought into view.
  await report
    .getByRole('status')
    .evaluate((node) => node.closest('.switch-extension-row')!.scrollIntoView({ block: 'end' }))
  await afterPaint(d)
  await expect(report.getByRole('status')).toBeInViewport({ ratio: 0.95 })
  await expect(report.getByRole('button', { name: 'Options for Verified Notebook' })).toHaveCount(0)
  await reviewWindow.evaluate(
    (win, profile) => Reflect.get(win.webContents, 'resumeManager')(profile),
    studio.id,
  )
  expect(await list()).toMatchObject([{ id, version: '2.0.1' }])
  expect((await calls()).urls.every((v) => v.includes(id))).toBe(true)
  expect((await calls()).dialogs).toHaveLength(0)
  const options = report.getByRole('button', { name: 'Options for Verified Notebook' })
  await expect(options).toBeEnabled()
  const installed = report
    .locator('.switch-extension-row')
    .filter({ has: d.page.getByLabel('Installed', { exact: true }) })
  await expect(installed.locator('strong')).toHaveText('Verified Notebook')
  await expect(installed).toContainText('In Arc · Design Clipper')
  await expect(installed).toContainText('2.0.1')
  await expect(options).toBeInViewport({ ratio: 0.95 })
  await expect(report.getByRole('status')).toBeInViewport({ ratio: 0.95 })
  await d.snap(info.outputPath('switch-extensions.png'))
  const settings = () =>
    d.app.windows().filter((w) => w.url() === 'chrome-extension://' + id + '/options.html#restore')
  expect(settings()).toHaveLength(0)
  await expect(report).toContainText('Notifications off in Arc')
  await d.app.evaluate(({ Notification }) => {
    Notification.isSupported = () => true
  })
  await options.click()
  await expect.poll(() => settings().length).toBe(1)
  await expect
    .poll(() =>
      settings()[0].evaluate(
        () => new Promise((resolve) => chrome.notifications.getPermissionLevel(resolve)),
      ),
    )
    .toBe('denied')
  await expect(settings()[0].getByRole('heading', { name: 'Import backup' })).toBeVisible()
  const mac = process.platform === 'darwin'
  const bindings = () =>
    settings()[0].evaluate(async () =>
      Object.fromEntries((await chrome.commands.getAll()).map((cmd) => [cmd.name, cmd.shortcut])),
    )
  await expect.poll(bindings).toMatchObject({
    _execute_action: mac ? '⇧⌘9' : 'Ctrl+Shift+9',
    clip: mac ? '⌥⇧K' : 'Alt+Shift+K',
    global: '',
    annotate: '',
    newCommand: mac ? '⌥⇧9' : 'Alt+Shift+9',
  })
  expect(
    await d.app.evaluate(
      ({ BrowserWindow, session }, { id, profile }) => {
        const win = BrowserWindow.getAllWindows().find((w) =>
          w.webContents.getURL().startsWith('chrome-extension://' + id + '/options.html'),
        )
        return win?.webContents.session === session.fromPartition('persist:arc-' + profile)
      },
      { id, profile: studio.id },
    ),
  ).toBe(true)
  await settings()[0].close()
  await expect(report).toBeVisible()
  await expect(options).toBeEnabled()
  await button(d, 'Done').click()
  await expect(report).toHaveCount(0)
  await expect(details.locator('.ex-detail-title')).toContainText('Verified Notebook')
  await expect(details.locator('[data-section="Permissions"]')).toBeInViewport({ ratio: 0.95 })
  await expect(details.getByRole('button', { name: 'View in saved switch' })).toHaveCount(0)
  await d.snap(info.outputPath('switch-addon-installed.png'))
  await d.page.locator('.side-row').filter({ hasText: 'Clipper options' }).click()
  const restored = details.getByRole('button', { name: 'Extension options' })
  await expect(restored).toBeInViewport({ ratio: 0.98 })
  await expect(restored).toHaveAttribute('aria-current', 'location')
  expect(settings()).toHaveLength(0)
  expect(JSON.stringify(await d.snapshot())).not.toMatch(
    /legacy\.html|old-section|old-mode|private-word|dashboard\.html/,
  )
  await d.snap(info.outputPath('switch-addon-options.png'))
  await restored.click()
  await d.ready('Notebook settings')
  expect(await d.guest('location.href')).toBe('chrome-extension://' + id + '/options.html#restore')
  await d.restart()
  expect(await list()).toMatchObject([{ id, version: '2.0.1' }])
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list', manager: true }),
      studio.id,
    ),
  ).toMatchObject([{ id, notificationAccess: false }])
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
      (await d.snapshot()).profiles.find((p) => p.name === 'Home')!.id,
    ),
  ).toHaveLength(0)
  // Open the command in the same Profile that owns the package. A
  // reminder alone never sets a key or enables the Global scope.
  const owner = (await d.snapshot()).spaces.find((s) => s.profileId === studio.id)!
  const dot = d.page.locator('.sidebar .space-dot[data-space="' + owner.id + '"]')
  await dot.click()
  await expect(dot).toHaveAttribute('aria-pressed', 'true')
  await d.open('arc://extensions/shortcuts')
  const web = d.page.locator('.web-extensions')
  const field = web.getByLabel('Shortcut for Verified Notebook Quick note', { exact: true })
  const scope = web.getByLabel('Scope of Quick note for Verified Notebook')
  await expect(field).toHaveValue('Not set')
  await expect(scope).toBeDisabled()
  await expect(scope).toHaveValue('in')
  const use = web.getByRole('button', { name: 'Use saved shortcut for Verified Notebook Quick note' })
  await use.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-global-shortcut.png'))
  await use.click()
  await expect(scope).toBeEnabled()
  await expect(scope).toHaveValue('in')
  await expect(field).toHaveValue(mac ? '⇧⌘6' : 'Ctrl + Shift + 6')
  await expect(web.getByText('Choose Global and confirm', { exact: false })).toBeVisible()
  await web.getByLabel('Dismiss shortcut reminder for Verified Notebook Quick note').click()
  await expect(web.locator('.ex-global-hint')).toHaveCount(0)
  const updated = (await d.snapshot()).profiles.find((p) => p.id === studio.id)!
  expect(updated.importedGlobalShortcuts?.[id + ':global']).toBeUndefined()
  expect(updated.extensionShortcuts?.[id + ':global']).toBe('Mod+Shift+6')
  await expect(scope).toHaveValue('in')
})

test('the names and icons of switched panes remain searchable after a restart and separation', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(await readFile(file, 'utf8'))
  const items = raw.sidebar.containers[1].items
  items.inner.childrenIds = []
  items.pin.childrenIds.push('duo')
  delete items.duo.title
  items.left.title = 'Outward'
  items.left.data.tab.customInfo = { iconType: { emoji_v2: '🛫' } }
  items.left.data.tab.savedURL = d.url + 'one'
  items.right.title = 'Homeward'
  items.right.data.tab.customInfo = { iconType: { emoji_v2: '🛬' } }
  items.right.data.tab.savedURL = d.url + 'two'
  await writeFile(file, JSON.stringify(raw))
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  const chips = () => d.page.locator('.side-row.tab .pane-chip')
  await expect(chips().locator('.truncate')).toHaveText(['Outward', 'Homeward'])
  await expect(chips().locator('.item-emoji')).toHaveText(['🛫', '🛬'])
  await d.restart()
  const p = d.page
  await expect(chips()).toHaveCount(2)
  // Check Arc's saved page titles before the first visit replaces
  // them with live document titles. The pane labels are independent.
  const stored = Object.values((await d.snapshot()).items).find(
    (t) => t.kind === 'tab' && t.pages.some((page) => page.pane?.name === 'Homeward'),
  )
  expect(stored?.kind === 'tab' && stored.pages.map((page) => page.home?.title)).toEqual([
    'Journal a',
    'Journal b',
  ])
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('Homeward')
  const result = p.locator('.result').filter({ hasText: 'Switch to Split View' }).first()
  await expect(result).toContainText('Homeward')
  await expect(result.locator('.item-emoji')).toHaveText('🛬')
  await d.snap(info.outputPath('switch-pane-labels.png'))
  await result.click()
  await expect(chips().last()).toHaveClass(/active/)
  await p.evaluate(() => window.arc.request('command', { id: 'unsplit' }))
  await expect(chips()).toHaveCount(0)
  const rows = p.locator('.side-row.tab')
  await expect(rows.filter({ hasText: 'Outward' }).locator('.item-emoji')).toHaveText('🛫')
  await expect(rows.filter({ hasText: 'Homeward' }).locator('.item-emoji')).toHaveText('🛬')
  await expect
    .poll(async () => {
      const data = await d.snapshot()
      const tab = Object.values(data.items).find((t) => t.kind === 'tab' && t.name === 'Homeward')
      return tab?.kind === 'tab' && tab.pages[0].home
    })
    .toMatchObject({ url: d.url + 'two', title: 'A postcard from Rome' })
})

test('Back after switching returns to the pane that opened the page even after a restart and separation', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(await readFile(file, 'utf8'))
  const items = raw.sidebar.containers[1].items
  items.inner.childrenIds = []
  items.today.childrenIds = ['duo', 'child']
  delete items.duo.title
  items.duo.data.splitView.focusItemID = 'left'
  items.left.title = 'Garden map'
  items.left.data.tab.savedURL = d.url
  items.right.title = 'Garden route'
  items.right.data.tab.savedURL = d.url + 'next'
  items.right.data.tab.referrerID = { rawValue: 'left' }
  items.child.title = 'Garden postcard'
  items.child.data.tab.savedURL = d.url + 'postcard'
  items.child.referrerID = 'right'
  await writeFile(file, JSON.stringify(raw))
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const p = d.page
  const chips = p.locator('.side-row.tab .pane-chip')
  const back = p.getByRole('button', { name: 'Back', exact: true })
  await chips.first().click()
  await d.ready('Hotel de Russie')
  await p.locator('.side-row.tab').filter({ hasText: 'Garden postcard' }).click()
  await d.ready('A postcard from Rome')
  await back.click()
  await expect(chips.last()).toHaveClass(/active/)
  await d.ready('Italian Gardens')
  await expect(back).toBeDisabled()
  await p.evaluate(() => window.arc.request('command', { id: 'unsplit' }))
  await expect(chips).toHaveCount(0)
  await expect(back).toBeEnabled()
  await back.click()
  await d.ready('Hotel de Russie')
  await expect(p.locator('.side-row.tab').filter({ hasText: 'Garden route' })).toHaveCount(0)
  await expect(back).toBeDisabled()
})

test('the official collection picker reconnects board positions and imports a separate Markdown Note on request', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  const sidebar = join(root, 'StorableSidebar.json')
  const saved = JSON.parse(await readFile(sidebar, 'utf8'))
  saved.sidebar.containers[1].items.cloud.data.arcDocument.customInfo = { iconType: { emoji_v2: '🌊' } }
  await writeFile(sidebar, JSON.stringify(saved))
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const report = modal(d)
  await expect(report.getByText('Your Spaces are ready')).toBeVisible()
  const zip = join(d.profile, 'Arc Easels.zip')
  await writeFile(
    zip,
    zipSync({
      'My export/Board/easel.json': strToU8(
        JSON.stringify({ title: 'Moodboard', easelID: 'sample-board', objects: [] }),
      ),
      'My export/Calendar/index.html': strToU8(
        '<script id="easel-data" type="application/json">{"title":"Work plan","objects":[]}</script>',
      ),
    }),
  )
  await folderPicker(d, zip)
  await report.getByRole('button', { name: /Import Easels/ }).click()
  await expect(report.locator('.switch-easel').filter({ hasText: 'Work plan' })).toContainText(
    'From HTML',
  )
  await expect(report.locator('.switch-easel').filter({ hasText: 'Moodboard' })).not.toContainText(
    'From HTML',
  )
  const select = report.getByLabel('Profile for Moodboard')
  await expect(select).toHaveValue('')
  await select.selectOption({ label: 'Home · Default' })
  await report.getByLabel('Profile for Work plan').selectOption({ label: 'Studio · Profile 2' })
  await d.snap(info.outputPath('switch-easels.png'))
  const home = (await d.snapshot()).profiles.find((p) => p.name === 'Home')!
  const id = Object.entries(home.pendingDocuments!).find(([, v]) => v.type === 'easel')![0]
  await button(d, 'Import 2 Easels').click()
  await expect(report.getByRole('status')).toContainText('1 reconnected')
  await button(d, 'Done').click()
  const data = await d.snapshot()
  expect(data.docs[id]).toMatchObject({ title: 'Moodboard', profileId: home.id })
  expect(Object.values(data.docs).find((v) => v.title === 'Work plan')?.profileId).toBe(
    data.profiles.find((p) => p.name === 'Studio')!.id,
  )
  expect(Object.values(data.docs).find((v) => v.title === 'Local draft')).toMatchObject({
    body: 'First line\nSecond line',
  })
  const noteIcon = () =>
    d.page.locator('.side-row.tab').filter({ hasText: 'Travel notes' }).locator('.row-icon .item-emoji')
  await expect(noteIcon()).toHaveText('🌊')
  await d.page.getByText('Travel notes', { exact: true }).first().click()
  const note = join(d.profile, 'Draft.md')
  await writeFile(note, '# Packing list\n- Camera')
  await folderPicker(d, note)
  const target = d.page.locator('.reconnect-document')
  await expect(target).toContainText('Travel notes')
  await d.snap(info.outputPath('switch-note.png'))
  await target.getByRole('button', { name: 'Import Note…' }).click()
  await expect(d.page.locator('.note-editor textarea')).toHaveValue('# Packing list\n- Camera')
  await d.restart()
  await expect(noteIcon()).toHaveText('🌊')
  expect(Object.values((await d.snapshot()).docs).find((v) => v.title === 'Travel notes')).toMatchObject(
    { body: '# Packing list\n- Camera' },
  )
})

test('the Notes ZIP preview reconnects pins, leaves duplicates out and saves only reviewed text across a restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const dialog = modal(d)
  const profiles = dialog.getByLabel('Destination Profile')
  await profiles.selectOption({ label: 'Studio · Profile 2' })
  const before = await d.snapshot()
  const home = before.profiles.find((p) => p.name === 'Home')!
  const studio = before.profiles.find((p) => p.name === 'Studio')!
  const id = Object.entries(home.pendingDocuments!).find(([, v]) => v.type === 'note')![0]
  const file = join(d.profile, 'Arc-Notes-Export-1.zip')
  const bytes = zipSync({
    'Notes/Packing.md': strToU8('# Travel notes\n\nA waterproof camera'),
    'Notes/Local draft.md': strToU8('First line\nSecond line'),
    'Notes/Studio.txt': strToU8('Unpublished text'),
    'Notes/Photo.jpg': new Uint8Array(32),
  })
  const open = dialog.getByRole('button', { name: /Import Notes…/ })
  await folderPicker(d, file)
  await writeFile(file, bytes.slice(0, -4))
  await open.click()
  await expect(dialog.getByRole('alert')).toContainText('ZIP')
  await writeFile(file, bytes)
  await open.click()
  const row = (name: string) => dialog.getByLabel('Destination for Notes/' + name)
  await expect(row('Packing.md')).toHaveValue(id)
  await expect(row('Local draft.md')).toHaveValue('')
  await expect(row('Studio.txt')).toHaveValue(studio.id)
  await expect(dialog).toContainText('One file couldn’t be read as a Note')
  await expect(dialog).not.toContainText('Unpublished text')
  await d.snap(info.outputPath('switch-note-import.png'))
  await d.page.keyboard.press('Escape')
  await expect(profiles).toHaveValue(studio.id)
  expect((await d.snapshot()).docs).toEqual(before.docs)
  expect(new Uint8Array(await readFile(file))).toEqual(bytes)
  await open.click()
  await row('Studio.txt').selectOption({ label: 'Home · Default' })
  await row('Local draft.md').selectOption({ label: 'Home · Default' })
  // Even a changed file can never substitute new content after review.
  await writeFile(file, zipSync({ 'Counterfeit.md': strToU8('unreviewed') }))
  await button(d, 'Import 3 Notes').click()
  await expect(dialog.getByRole('status')).toHaveText(
    '2 Notes imported. 1 link reconnected. 1 duplicate skipped.',
  )
  await expect(profiles).toHaveValue(studio.id)
  const after = await d.snapshot()
  expect(after.docs[id]).toMatchObject({
    title: 'Travel notes',
    body: 'A waterproof camera',
    profileId: home.id,
  })
  expect(after.profiles.find((p) => p.id === home.id)?.pendingDocuments?.[id]).toBeUndefined()
  expect(Object.values(after.docs).find((v) => v.title === 'Studio')).toMatchObject({
    profileId: home.id,
    body: 'Unpublished text',
  })
  expect(Object.keys(after.docs).length).toBe(Object.keys(before.docs).length + 2)
  expect(after.spaces.map((s) => s.activeId)).toEqual(before.spaces.map((s) => s.activeId))
  expect(JSON.stringify(after)).not.toContain('unreviewed')
  await writeFile(file, bytes)
  await open.click()
  await expect(button(d, 'Import 0 Notes')).toBeDisabled()
  await button(d, 'Back').click()
  await button(d, 'Done').click()
  await d.restart()
  expect((await d.snapshot()).docs).toEqual(after.docs)
})

test('a Notes selection stays private to its preview until confirmed once in the receiving window', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  const text = 'PRIVATE BODY'
  const first = join(d.profile, 'Brief.txt')
  const second = join(d.profile, 'Agenda.md')
  await writeFile(first, text)
  await writeFile(second, '# Today\n\nDraft')
  await d.app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: paths })
    },
    [first, second],
  )
  const receipt = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
  if (receipt.stage !== 'done') throw Error('Missing receipt')
  const profileId = receipt.report.profiles[0].id
  const choose = (owner = profileId) =>
    d.page.evaluate((args) => window.arc.request('switchArc', { op: 'reviewNotes', ...args }), {
      ticket: receipt.report.id,
      profileId: owner,
    })
  const save = (ticket: string, targets = [profileId, profileId]) =>
    d.page.evaluate((args) => window.arc.request('switchArc', { op: 'importNotes', ...args }), {
      ticket,
      targets,
    })
  expect(await choose('other-profile')).toMatchObject({ stage: 'error' })
  const review = await choose()
  if (review.stage !== 'notes') throw Error('Missing preview')
  const summary = JSON.stringify(review)
  expect(summary).not.toContain(text)
  expect(summary).not.toContain(first)
  expect(review.preview.items.map((item) => item.title)).toEqual(['Brief', 'Today'])
  const prior = review.preview.ticket
  expect(await save(receipt.report.id)).toMatchObject({ stage: 'error' })
  const next = await choose()
  if (next.stage !== 'notes') throw Error('Missing replacement preview')
  const ticket = next.preview.ticket
  expect(await save(prior)).toMatchObject({ stage: 'error' })
  expect(await save(ticket, [profileId, 'elsewhere'])).toMatchObject({ stage: 'error' })
  expect(JSON.stringify((await d.snapshot()).docs)).not.toContain(text)
  await d.page.evaluate(
    (ticket) => window.arc.request('switchArc', { op: 'cancelNotes', ticket }),
    ticket,
  )
  expect(await save(ticket)).toMatchObject({ stage: 'error' })
  const last = await choose()
  if (last.stage !== 'notes') throw Error('Missing final preview')
  expect(await save(last.preview.ticket)).toMatchObject({ stage: 'notesImported', added: 2 })
  expect(await save(last.preview.ticket)).toMatchObject({ stage: 'error' })
  expect(JSON.stringify((await d.snapshot()).docs)).toContain(text)
})

// Restored pages also appear as Playwright windows. The first event can
// belong to a page that finished loading before its owning browser.
async function restoredBrowser(d: Desktop) {
  const front = d.page
  const others = () => d.app.windows().filter((w) => w !== front && w.url() === front.url())
  await expect.poll(() => others().length).toBe(1)
  return others()[0]
}

test('a switch can open additional regular windows with the same Space and different folder state', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  multipleLayouts(root)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const restore = modal(d).getByRole('checkbox', { name: /Restore other windows/ })
  await expect(restore).not.toBeChecked()
  await restore.click()
  await button(d, 'Start Switch').click()
  const other = await restoredBrowser(d)
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  const folder = (p: typeof d.page) => p.getByRole('button', { name: 'Collection', exact: true })
  await expect(folder(d.page)).toHaveAttribute('aria-expanded', 'true')
  await expect(folder(other)).toHaveAttribute('aria-expanded', 'false')
  await expect(d.page.locator('.app')).toHaveCSS('--sidebar-width', '235px')
  await expect(other.locator('.app')).toHaveCSS('--sidebar-width', '310px')
  expect((await d.snapshot()).spaces.every((s) => s.activeId === null)).toBe(true)
  expect(d.app.windows().filter((w) => w.url() === d.page.url()).length).toBe(2)
})

test('Switch restores each window’s focused pane of one shared split Favorite', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(await readFile(file, 'utf8'))
  const container = raw.sidebar.containers[1]
  const [first, , reading] = container.spaceIDs
  const items = container.items
  items.apps.childrenIds = ['duo']
  items.inner.childrenIds = ['favorite']
  items.left.data.tab.savedURL = d.url
  items.right.data.tab.savedURL = d.url + 'next'
  await writeFile(file, JSON.stringify(raw))
  const frame = (windowID: string, focusedSpaceID: string, focusedContentID: string) => ({
    windowID,
    focusedSpaceID,
    windowContentsState: {
      splitViewState: { windowContentIDs: ['one', 'two'], focusedContentID },
      windowContentSidebarItemMap: { keysToValues: ['one', 'left', 'two', 'right'] },
    },
  })
  await writeFile(
    join(root, 'StorableWindows.json'),
    JSON.stringify({
      lastFocusedSpaceID: reading,
      windows: [frame('back', first, 'two'), frame('front', reading, 'one')],
    }),
  )
  await folderPicker(d, root)
  await d.beginSetup()
  const front = d.page
  await front.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  await dialog.getByRole('checkbox', { name: /Restore other windows/ }).check()
  await dialog.getByRole('checkbox', { name: /Reopen active/ }).check()
  await button(d, 'Start Switch').click()
  const back = await restoredBrowser(d)
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  const row = '.favorite.split.current .favorite-panes button'
  const active = '.page-frame.active.visible'
  for (const [page, space, index, title] of [
    [front, 'Reading', 0, 'Hotel de Russie'],
    [back, 'Fieldwork', 1, 'Italian Gardens'],
    [front, 'Reading', 0, 'Hotel de Russie'],
  ] as const) {
    await focusNativeWindow(d, page)
    d.page = page
    await expect(page.locator('.space-name').first()).toHaveText(space)
    await expect(page.locator(row)).toHaveCount(2)
    const pane = await page.locator(row).nth(index).getAttribute('data-part')
    await expect(page.locator(active)).toHaveAttribute('data-page', pane!)
    await d.ready(title)
    await expect(page.locator('.page-frame.visible webview')).toHaveCount(2)
  }
})

test('Switch resolves content IDs and older window bindings to different active pages in a shared Space', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  contentLayouts(root, d.url)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  await dialog.getByRole('checkbox', { name: /Browsing history/ }).uncheck()
  await dialog.getByRole('checkbox', { name: /Restore other windows/ }).check()
  await dialog.getByRole('checkbox', { name: /Reopen active/ }).check()
  await button(d, 'Start Switch').click()
  const back = await restoredBrowser(d)
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await expect(d.page.locator('.app')).toHaveCSS('--sidebar-width', '246px')
  await expect(back.locator('.app')).toHaveCSS('--sidebar-width', '315px')
  await expect(d.page.locator('.app')).toContainClass('sidebar-hidden')
  await expect(back.locator('.app')).not.toContainClass('sidebar-hidden')
  await d.ready('Hotel de Russie')
  const front = d.page
  d.page = back
  await d.ready('Italian Gardens')
  d.page = front
  await d.ready('Hotel de Russie')
  const tops = async () => {
    const windows = d.app.windows().filter((w) => w.url() === front.url())
    return (
      await Promise.all(
        windows.map(async (page) => {
          const win = await d.app.browserWindow(page)
          try {
            const width = await page
              .locator('.app')
              .evaluate((el) => getComputedStyle(el).getPropertyValue('--sidebar-width').trim())
            const hidden = await page
              .locator('.app')
              .evaluate((el) => el.classList.contains('sidebar-hidden'))
            return width + ':' + (await win.evaluate((w) => w.isAlwaysOnTop())) + ':' + hidden
          } finally {
            await win.dispose()
          }
        }),
      )
    ).sort()
  }
  const before = ['246px:true:true', '315px:false:false']
  await expect.poll(tops).toEqual(before)
  await d.restart()
  await expect.poll(tops).toEqual(before)
})

async function startAddressSwitch(d: Desktop) {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const path = addLocalAddressBook(root)
  const original = await readFile(path)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  return { root, path, original }
}

async function openStudioAddresses(d: Desktop) {
  const report = modal(d)
  await expect(report.getByText('Your Spaces are ready')).toBeVisible()
  await report.getByLabel('Destination Profile').selectOption({ label: 'Studio · Profile 2' })
  const opened = d.app.waitForEvent('window')
  await report.getByRole('button', { name: /Import Addresses/ }).click()
  const manager = await opened
  await expect(manager.getByRole('dialog')).toContainText('Save to Studio')
  await d.waitForWindowFocus(manager)
  return manager
}

test('a separate address review protects local contact data and ignores other Profiles and account records', async ({
  desktop: d,
}, info) => {
  const { root, path, original } = await startAddressSwitch(d)
  const phrase = 'Synthetic passphrase for one temporary Profile'
  const manager = await openStudioAddresses(d)
  const recent = manager.getByRole('button', { name: 'Use Switch Copy' })
  await expect(recent).toBeVisible()
  await expect(manager.getByRole('dialog')).toContainText('Profile 2 → Web Data')
  await expect(manager.getByRole('dialog')).not.toContainText(root)
  await d.waitForWindowFocus(manager)
  await manager.screenshot({
    path: info.outputPath('switch-address-source.png'),
    animations: 'disabled',
  })
  await folderPicker(d, join(root, 'User Data', 'Default', 'Web Data'))
  await manager.getByRole('button', { name: 'Choose Web Data…' }).click()
  await expect(manager.getByRole('alert')).toContainText('matching Profile')
  await d.app.evaluate(
    ({ dialog }, path) => {
      dialog.showOpenDialog = async (...args: unknown[]) => {
        const options = args.at(-1) as { defaultPath?: string }
        if (options.defaultPath !== path)
          throw Error('The system picker should start in the selected backup.')
        return { canceled: false, filePaths: [path] }
      }
    },
    await realpath(path),
  )
  const chooseAgain = manager.getByRole('button', { name: 'Choose Web Data…' })
  await chooseAgain.click()
  await manager.getByLabel('New passphrase').fill(phrase)
  await d.app.evaluate(({ powerMonitor }) => {
    powerMonitor.emit('lock-screen')
    powerMonitor.emit('suspend')
  })
  const restart = manager.getByRole('dialog', { name: 'Import addresses' })
  await expect(restart).toContainText('Save to Studio')
  await expect(restart.getByRole('alert')).toContainText('Choose Web Data again')
  await expect(manager.locator('input[type="password"]')).toHaveCount(0)
  await d.waitForWindowFocus(manager)
  await d.app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = async () => {
      throw Error('The previous choice needs no new file picker')
    }
  })
  await recent.click()
  await expect(manager.getByLabel('New passphrase')).toHaveValue('')
  await manager.getByLabel('New passphrase').fill(phrase)
  await manager.getByLabel('Confirm passphrase').fill(phrase)
  await manager.getByRole('button', { name: 'Continue' }).click()
  const preview = manager.getByRole('dialog', { name: 'Review addresses' })
  await expect(preview).toContainText('1 address ready to import')
  await expect(preview).not.toContainText('Demo Contact')
  await preview.getByRole('button', { name: 'Import Addresses' }).click()
  const done = manager.getByRole('dialog', { name: 'Addresses imported' })
  await expect(done).toContainText('Added 1 address to Studio')
  await done.getByRole('button', { name: 'Done' }).click()
  await expect(manager.locator('.entry')).toHaveCount(1)
  await manager.locator('.entry').click()
  await expect(manager.getByLabel('Full name')).toHaveValue('Demo Contact')
  await expect(manager.getByLabel('Address line 2')).toHaveValue('Suite A')
  await manager.getByLabel('City').fill('Revised City')
  await manager.screenshot({ path: info.outputPath('address-review.png'), animations: 'disabled' })
  await manager.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(manager.locator('.entry')).toContainText('Revised City')
  await manager.close()
  expect((await readFile(path)).equals(original)).toBe(true)
  for (const file of ['Sidebar.json', 'Sidebar.json.bak', 'Library.sqlite', 'Library.sqlite-wal']) {
    const content = await readFile(join(d.profile, file)).catch(() => undefined)
    if (content)
      expect(content.toString()).not.toMatch(
        /Demo Contact|Revised City|10 Test Lane|address-042|Account only/,
      )
  }
})

test('a replaced address book needs a new choice if it changes before unlock', async ({
  desktop: d,
}, info) => {
  const { path, original } = await startAddressSwitch(d)
  const manager = await openStudioAddresses(d)
  const recent = manager.getByRole('button', { name: 'Use Switch Copy' })
  const choose = manager.getByRole('button', { name: 'Choose Web Data…' })
  const phrase = 'Synthetic passphrase for one temporary Profile'
  const native = await d.app.browserWindow(manager)
  await native.evaluate((w) => w.setSize(490, 460))
  await expect(recent).toBeInViewport({ ratio: 1 })
  const dialog = manager.getByRole('dialog')
  await expect.poll(() => dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await manager.screenshot({
    path: info.outputPath('switch-source-minimum.png'),
    animations: 'disabled',
  })
  await recent.click()
  await manager.getByLabel('New passphrase').fill(phrase)
  await manager.getByLabel('Confirm passphrase').fill(phrase)
  // Replacing a file with the same bytes must still require the picker.
  await rename(path, path + '.original')
  await writeFile(path, original)
  await manager.getByRole('button', { name: 'Continue' }).click()
  await expect(manager.getByRole('alert')).toContainText('selection expired or the file changed')
  await expect(manager.getByRole('dialog', { name: 'Review addresses' })).toHaveCount(0)
  await expect(recent).toHaveCount(0)
  await folderPicker(d, path)
  await d.waitForWindowFocus(manager)
  await choose.click()
  await manager.getByLabel('Passphrase', { exact: true }).fill(phrase)
  await manager.getByRole('button', { name: 'Unlock', exact: true }).click()
  const review = manager.getByRole('dialog', { name: 'Review addresses' })
  await expect(review).toContainText('1 address ready to import')
  await review.getByRole('button', { name: 'Cancel' }).click()
  await expect(manager.locator('.entry')).toHaveCount(0)
  await manager.close()
  await d.waitForWindowFocus(d.page)
  const reopened = await openStudioAddresses(d)
  await expect(reopened.getByRole('button', { name: 'Use Switch Copy' })).toHaveCount(0)
  await expect(reopened.getByRole('button', { name: 'Choose Web Data…' })).toBeVisible()
  await reopened.close()
})

test('the address shortcut declines new pending changes before asking for a passphrase', async ({
  desktop: d,
}) => {
  const { path } = await startAddressSwitch(d)
  const manager = await openStudioAddresses(d)
  const recent = manager.getByRole('button', { name: 'Use Switch Copy' })
  await expect(recent).toBeVisible()
  await writeFile(path + '-wal', 'synthetic pending changes')
  await recent.click()
  await expect(manager.getByRole('alert')).toContainText('original Web Data file changed')
  await expect(manager.locator('input[type="password"]')).toHaveCount(0)
  await expect(manager.getByRole('button', { name: 'Choose Web Data…' })).toBeVisible()
  await expect(recent).toHaveCount(0)
  await manager.close()
})

test('the address shortcut follows only the most recent switch in this app session', async ({
  desktop: d,
}) => {
  const { root } = await startAddressSwitch(d)
  const manager = await openStudioAddresses(d)
  await expect(manager.getByRole('button', { name: 'Use Switch Copy' })).toBeVisible()
  await manager.close()
  await d.waitForWindowFocus(d.page)
  await button(d, 'Done').click()
  await d.restart()
  await applicationAction(d, 'switchArc')
  await button(d, 'View last switch').click()
  const reopened = await openStudioAddresses(d)
  await expect(reopened.getByRole('button', { name: 'Use Switch Copy' })).toHaveCount(0)
  await expect(reopened.getByRole('button', { name: 'Choose Web Data…' })).toBeVisible()
  await expect(reopened.getByRole('dialog')).not.toContainText(root)
  await reopened.close()
})

test('only reconnecting a GitHub Live Folder starts public searches and the original links stay in place', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addLiveFixture(root)
  await d.app.evaluate(({ net }) => {
    const incoming: string[] = []
    Object.assign(globalThis, { incoming })
    net.fetch = async (resource, opts) => {
      const url = new URL(String(resource))
      if (
        url.hostname !== 'api.github.com' ||
        opts?.credentials !== 'omit' ||
        url.pathname !== '/search/issues'
      )
        throw Error('Unexpected request')
      incoming.push(url.searchParams.get('q') ?? '')
      return new Response(
        JSON.stringify({
          items: [
            {
              html_url: 'https://github.com/sample-org/Demo/pull/41',
              title: 'Open a hidden review',
              updated_at: '2026-02-04T15:22:05Z',
              user: { login: 'drew' },
              state: 'open',
              pull_request: {},
            },
          ],
        }),
        {
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }
  })
  const searches = () =>
    d.app.evaluate(() => (globalThis as typeof globalThis & { incoming: string[] }).incoming)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const report = modal(d)
  await expect(report.getByText('Your Spaces are ready')).toBeVisible()
  await report.getByLabel('Destination Profile').selectOption({ label: 'Home · Default' })
  await expect(report.getByRole('button', { name: /Reconnect Code Review/ })).toHaveCount(0)
  await report.getByLabel('Destination Profile').selectOption({ label: 'Studio · Profile 2' })
  await report.getByRole('button', { name: /Reconnect Code Review/ }).click()
  const dialog = d.page.getByRole('dialog', { name: 'GitHub Live Folder' })
  await expect(dialog.getByPlaceholder('owner/repository')).toHaveValue('sample-org/demo')
  await expect(dialog.getByPlaceholder('Username')).toHaveValue('')
  await dialog.getByPlaceholder('Username').fill('drew')
  const data = await d.snapshot()
  expect(JSON.stringify(data)).not.toContain('opaque-source-metadata')
  const group = Object.values(data.items).find((f) => f.kind === 'folder' && f.name === 'Code Review')
  if (group?.kind !== 'folder') throw Error('Missing Live Folder')
  expect(group.github).toBeUndefined()
  expect(group.pendingGitHub).toBe(true)
  expect(group.pendingFilters).toEqual({ authors: true, reviews: true, teamReviews: false })
  expect(group.hiddenRepositories).toEqual([
    'local/maps',
    'other/board',
    'sample-org/archive',
    'sample-org/legacy',
  ])
  expect(group.hiddenPulls).toEqual(['https://github.com/sample-org/demo/pull/41'])
  expect(group.children).toHaveLength(1)
  expect(await searches()).toEqual([])
  await dialog.getByRole('button', { name: 'Reconnect Live Folder' }).click()
  await expect.poll(searches).toHaveLength(2)
  const before = await searches()
  expect(before.slice().sort()).toEqual([
    'is:pr is:open author:drew repo:sample-org/demo',
    'is:pr is:open review-requested:drew repo:sample-org/demo',
  ])
  const read = async () => {
    const row = (await d.snapshot()).items[group.id]
    if (row?.kind !== 'folder') throw Error('Missing Live Folder')
    return row
  }
  await expect.poll(async () => (await read()).filteredPulls?.length).toBe(1)
  const updated = await read()
  if (updated.kind !== 'folder') throw Error('Missing Live Folder')
  expect(updated.children).toEqual(group.children)
  expect(updated.github?.login).toBe('drew')
  expect(updated.hiddenRepositories).toEqual(group.hiddenRepositories)
  expect(updated.pendingGitHub).toBeUndefined()
  expect(updated.pendingFilters).toBeUndefined()
  expect(updated.hiddenPulls).toEqual(group.hiddenPulls)
  await d.page.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  const folder = d.page.locator('.side-row.folder').filter({ hasText: 'Code Review' })
  await pick(d, folder, ['Pull Requests', 'Show Hidden Pull Requests'])
  await expect.poll(async () => (await read()).children).toHaveLength(2)
  const shown = await read()
  expect(shown.children[1]).toBe(group.children[0])
  expect(shown.hiddenPulls).toBeUndefined()
  expect(shown.hiddenRepositories).toEqual(group.hiddenRepositories)
  expect(await searches()).toEqual(before)
})

test('download history scrolls past the recent shelf and searches older records without launching files', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addOlderDownloads(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  const p = d.page
  await p.getByLabel('Library', { exact: true }).click()
  await p.getByRole('button', { name: 'Downloads', exact: true }).click()
  await expect(p.locator('.download-row').first()).toContainText('Guide.pdf')
  const list = p.getByRole('list', { name: 'Downloads' })
  const size = () => list.getByRole('listitem').first().getAttribute('aria-setsize')
  await expect.poll(size).toBe('500')
  const scroll = p.locator('.library-scroll')
  const bottom = await scroll.evaluate((el) => {
    // A scroll can already be visible when the next page arrives before
    // Chromium delivers the scroll event to the virtual list.
    el.addEventListener('scroll', (event) => event.stopImmediatePropagation(), {
      capture: true,
      once: true,
    })
    el.scrollTop = el.scrollHeight
    return el.scrollTop
  })
  await expect.poll(size).toBe('660')
  expect(bottom).toBeGreaterThan(26000)
  expect(await scroll.evaluate((el) => el.scrollTop)).toBe(bottom)
  const seam = list.locator('[aria-posinset="500"]')
  await expect(seam).toBeInViewport()
  const after = list.locator('[aria-posinset="501"] .row-info').first()
  const next = await after.textContent()
  await pick(d, seam.locator('.download-row'), ['Hide from Arc'])
  await expect.poll(size).toBe('659')
  await expect(seam).toBeInViewport()
  expect(await seam.locator('.row-info').textContent()).toBe(next)
  // Scrolling normally should fetch one additional page at a time,
  // without following the loading indicator down to the last row.
  for (const count of [819, 979, 1139, 1299, 1400]) {
    const top = await scroll.evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop
    })
    await expect.poll(size).toBe(String(count))
    expect(await scroll.evaluate((el) => el.scrollTop)).toBe(top)
  }
  await expect(p.locator('.downloads-more')).toHaveCount(0)
  await p.getByLabel('Search Downloads').fill('Study 1398')
  const old = p.locator('.download-row')
  await expect(old).toContainText('Study 1398.pdf')
  expect(await scroll.evaluate((el) => el.scrollTop)).toBe(0)
  await expect(old.locator('small')).toHaveText('From Arc · PDF from downloads.example.test')
  await expect(old.locator('.row-info')).not.toHaveAttribute('draggable', 'true')
  await expect(old.locator('.row-info')).toHaveAttribute(
    'title',
    'https://downloads.example.test/study/1398',
  )
  const data = await d.snapshot()
  const studio = data.profiles.find((p) => p.name === 'Studio')!
  const found = await p.evaluate(
    (profile) => window.arc.request('downloadPage', { profiles: [profile], query: 'study' }),
    studio.id,
  )
  expect(found.items).toHaveLength(0)

  // This hit is outside both the recent shelf and all loaded pages. A
  // reconnect has to replace it in place without reordering or reloading.
  const path = join(d.profile, 'Study 1398.pdf')
  const original = Buffer.alloc(1300, 7)
  await writeFile(path, original)
  await folderPicker(d, path)
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
  await pick(d, old, ['Locate Download…'])
  await expect(old.locator('.row-info')).toHaveAttribute('draggable', 'true')
  await expect(old.locator('.row-info')).toHaveAttribute('title', path)
  await pick(d, old, ['Disconnect File'])
  await expect(old.locator('.row-info')).not.toHaveAttribute('draggable', 'true')
  expect(await readFile(path)).toEqual(original)
})

test('Switch reconnects local downloads by content, keeps unverified matches optional and never moves a file', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const source = join(root, 'User Data/Default/Preferences')
  const originalPreferences = JSON.stringify({
    download: { default_directory: '/Users/Previous Mac/Client/Original PDFs' },
  })
  await writeFile(source, originalPreferences)
  const folder = join(d.profile, 'Local downloads')
  await mkdir(folder)
  const pdf = join(folder, 'Guide.pdf')
  const plain = join(folder, 'Guide.txt')
  const original = Buffer.alloc(1300, 42)
  await writeFile(pdf, original)
  await writeFile(plain, 'text')
  const time = base + 5000
  await utimes(plain, time / 1000, time / 1000)
  const db = new DatabaseSync(join(root, 'User Data/Default/History'))
  try {
    db.exec(
      'ALTER TABLE downloads ADD COLUMN hash BLOB; ALTER TABLE downloads ADD COLUMN end_time INTEGER',
    )
    db.prepare('UPDATE downloads SET hash=? WHERE id=1').run(
      createHash('sha256').update(original).digest(),
    )
    db.prepare('INSERT INTO downloads VALUES(2,?,4,?,1,NULL,?)').run(
      '/private/fixture/Guide.txt',
      chromiumTime(base + 4000),
      chromiumTime(time),
    )
    db.prepare('INSERT INTO downloads_url_chains VALUES(2,0,?)').run(garden + '?two')
  } finally {
    db.close()
  }
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const receipt = modal(d)
  await expect(receipt.getByText('Your Spaces are ready')).toBeVisible()
  const profile = receipt.getByLabel('Destination Profile')
  await profile.selectOption({ label: 'Studio · Profile 2' })
  const studio = await profile.inputValue()
  const directory = (id: string) => d.page.evaluate((id) => window.arc.request('downloadPath', id), id)
  const initial = await directory(studio)
  const location = receipt.getByRole('button', { name: /^Choose Download Folder/ })
  await expect(location).toHaveCount(0)
  await profile.selectOption({ label: 'Home · Default' })
  const home = await profile.inputValue()
  await expect(location).toContainText('Arc used “Original PDFs”')
  await expect(receipt).not.toContainText('Previous Mac')
  expect(await directory(home)).toBe(initial)
  await folderPicker(d, '')
  await location.click()
  await expect(location).toBeEnabled()
  expect(await directory(home)).toBe(initial)
  const alternate = join(d.profile, 'Another destination')
  await mkdir(alternate)
  await folderPicker(d, alternate)
  await location.click()
  await expect(location).toContainText('This Profile uses “Another destination”')
  expect(await directory(home)).toBe(alternate)
  const downloads = () =>
    d.page.evaluate(async () =>
      (await window.arc.request('downloadPage', { profiles: [], query: 'Guide' })).items.map(
        ({ name, path }) => [name, path],
      ),
    )
  expect(await downloads()).toEqual([
    ['Guide.txt', ''],
    ['Guide.pdf', ''],
  ])
  await folderPicker(d, folder)
  const choose = () => receipt.getByRole('button', { name: /^Reconnect Downloads…/ }).click()
  const check = (name: string) => receipt.getByRole('checkbox', { name: new RegExp(name) })
  await choose()
  const useFolder = check('Use this folder for new downloads in Home')
  await expect(useFolder).not.toBeChecked()
  await expect(check('Guide.pdf')).toBeChecked()
  await expect(check('Guide.txt')).not.toBeChecked()
  await expect(receipt.getByText('1 of 2 selected')).toBeVisible()
  await d.snap(info.outputPath('switch-downloads.png'))
  await useFolder.click()
  await check('Guide.pdf').click()
  await expect(button(d, 'Reconnect Selected')).toBeDisabled()
  await button(d, 'Cancel').click()
  expect(await downloads()).toEqual([
    ['Guide.txt', ''],
    ['Guide.pdf', ''],
  ])
  await choose()
  await button(d, 'Reconnect Selected').click()
  await expect(receipt.getByText(/1 download reconnected.*Locate Download/)).toBeVisible()
  expect(await directory(home)).toBe(alternate)
  expect(await downloads()).toEqual([
    ['Guide.txt', ''],
    ['Guide.pdf', await realpath(pdf)],
  ])
  await choose()
  await expect(button(d, 'Reconnect Selected')).toBeDisabled()
  await check('Guide.txt').click()
  await useFolder.click()
  // Swapping the file while the review is open must revoke this match.
  await writeFile(plain, 'swap')
  await button(d, 'Reconnect Selected').click()
  await expect(receipt.getByText(/1 file or record changed during review/)).toBeVisible()
  await expect(receipt.getByText(/download folder was left unchanged/)).toBeVisible()
  expect(await directory(home)).toBe(alternate)
  expect((await downloads())[0]).toEqual(['Guide.txt', ''])
  await writeFile(plain, 'text')
  await utimes(plain, time / 1000, time / 1000)
  await choose()
  await check('Guide.txt').click()
  await useFolder.click()
  await button(d, 'Reconnect Selected').click()
  await expect(receipt.getByText(/1 download reconnected. This folder is now the default/)).toBeVisible()
  await expect(location).toContainText('This Profile uses “Local downloads”')
  expect(await downloads()).toEqual([
    ['Guide.txt', await realpath(plain)],
    ['Guide.pdf', await realpath(pdf)],
  ])
  await button(d, 'Done').click()
  await d.restart()
  expect(await directory(home)).toBe(await realpath(folder))
  expect(await directory(studio)).toBe(initial)
  expect(await readFile(source, 'utf8')).toBe(originalPreferences)
  const p = d.page
  await p.getByLabel('Library', { exact: true }).click()
  await p.getByRole('button', { name: 'Downloads', exact: true }).click()
  const row = p.locator('.download-row').filter({ hasText: 'Guide.pdf' })
  await expect(row.locator('.row-info')).toHaveAttribute('draggable', 'true')
  await expect(row).toContainText('From Arc')
  await pick(d, row, ['Disconnect File'])
  await expect(row.locator('.row-info')).toHaveAttribute('title', garden)
  expect(await readFile(pdf)).toEqual(original)
  await folderPicker(d, pdf)
  await pick(d, row, ['Locate Download…'])
  await expect(row.locator('.row-info')).toHaveAttribute('draggable', 'true')
  expect(await readFile(plain, 'utf8')).toBe('text')

  await pick(d, row, ['Disconnect File'])
  await expect(row.locator('.row-info')).not.toHaveAttribute('draggable', 'true')
  const later = join(folder, 'Rome trip.pdf')
  await rename(pdf, later)
  await folderPicker(d, later)
  await pick(d, row, ['Locate Download…'])
  const moved = p.locator('.download-row').filter({ hasText: 'Rome trip.pdf' })
  await expect(moved.locator('.row-info')).toHaveAttribute('draggable', 'true')
  const search = p.getByLabel('Search Downloads')
  await search.fill('Guide.pdf')
  await expect(moved).toBeVisible()
  // Locate retains the exact path from the file picker. On macOS the
  // temporary directory can use /var while a folder scan resolves /private/var.
  expect((await downloads())[1]).toEqual(['Rome trip.pdf', later])
  await search.fill('Rome trip')
  await expect(moved).toBeVisible()
  await pick(d, moved, ['Disconnect File'])
  await expect(moved).toHaveCount(0)
  await search.fill('Guide.pdf')
  await expect(row).toBeVisible()
  expect(await readFile(later)).toEqual(original)
})

test('a separate sidebar backup restores missing Spaces against the selected User Data folder', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const backup = join(d.profile, 'Saved Sidebar.json')
  await rename(join(root, 'StorableSidebar.json'), backup)
  const original = await readFile(backup)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await expect(dialog.getByText(/No sidebar found/)).toBeVisible()
  await button(d, 'Back').click()
  const option = dialog.getByRole('checkbox', { name: 'Use a separate sidebar backup' })
  await option.click()
  await d.snap(info.outputPath('switch-backup.png'))
  async function pick(file: string) {
    await d.app.evaluate(
      ({ dialog }, files) => {
        dialog.showOpenDialog = async () => {
          const path = files.shift()
          return { canceled: !path, filePaths: path ? [path] : [] }
        }
      },
      [root, file],
    )
    await button(d, 'Choose Arc Folder…').click()
  }
  await pick('')
  await expect(option).toBeChecked()
  await pick(join(root, 'User Data', 'Local State'))
  await expect(dialog.getByText(/backup has no readable Arc sidebar/)).toBeVisible()
  await pick(backup)
  await expect(dialog.getByText(/Using your separate sidebar backup/)).toBeVisible()
  await expect(dialog.locator('.switch-space')).toHaveCount(3)
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  const state = await d.snapshot()
  const fieldwork = state.spaces.find((s) => s.name === 'Fieldwork')!
  expect(fieldwork.theme.colors).toEqual(['#f7a342', '#69b3de'])
  const hits = await d.page.evaluate(
    (profileId) => window.arc.request('history', { profileId, query: 'Botanico' }),
    fieldwork.profileId,
  )
  expect(hits).toMatchObject([{ url: garden, visits: 2 }])
  expect((await readFile(backup)).equals(original)).toBe(true)
  expect(JSON.stringify(state)).not.toContain(backup)
  expect((await readFile(join(d.profile, 'Library.sqlite'))).includes(backup)).toBe(false)
})

test('a shared Space in the switch remains a local preview until Add to Sidebar', async ({
  desktop: d,
}, info) => {
  test.setTimeout(75000)
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(await readFile(file, 'utf8'))
  const items = raw.sidebar.containers[1].items
  items.pin.childrenIds.unshift('share', 'guide')
  items.share = { id: 'share', ...localShare() }
  items.guide = {
    id: 'guide',
    title: 'Arc guide',
    data: {
      welcomeToArc: { _0: { tabType: { modernGetStarted: {} }, url: 'https://ignored.example/' } },
    },
  }
  const original = JSON.stringify(raw)
  await writeFile(file, original)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await d.restart()
  const p = d.page
  const pin = p.locator('.side-row').filter({ hasText: 'Trip notes' })
  await expect(pin).toBeVisible()
  const before = await d.snapshot()
  expect(before.spaces.some((s) => s.name === 'Field Guide')).toBe(false)
  const parent = before.spaces.find((s) =>
    s.pinned.some((id) => before.items[id].name === 'Trip notes'),
  )!
  expect(parent).toBeDefined()
  await p.locator('.side-row').filter({ hasText: 'Arc guide' }).click()
  const tour = p.locator('.page-frame.active .arc-tour')
  await expect(tour.locator('.lesson-preview')).toBeVisible()
  await expect(tour.locator('.lesson')).toHaveCount(4)
  await expect(p.locator('.page-frame.active webview')).toHaveCount(0)
  await d.snap(info.outputPath('switch-tour.png'))
  await pin.click()
  const preview = p.locator('.page-frame.active .shared-page')
  await expect(preview.locator('h1')).toHaveText('Field Guide')
  await expect(preview.locator('h3')).toHaveText(['Observations', 'Map and photos', 'Today'])
  await expect(preview.locator('.shared-links b')).toHaveText(['first', 'second', 'third'])
  await expect(preview.locator('.shared-links button')).toHaveCount(3)
  await expect(p.locator('.page-frame.active webview')).toHaveCount(0)
  await d.snap(info.outputPath('switch-shared-space.png'))
  await preview.getByRole('button', { name: 'Add to Sidebar' }).click()
  await expect.poll(async () => (await d.snapshot()).spaces.length).toBe(before.spaces.length + 1)
  const data = await d.snapshot()
  expect(data.profiles.map((p) => p.id)).toEqual(before.profiles.map((p) => p.id))
  const space = data.spaces.find((s) => s.name === 'Field Guide')!
  expect(space.profileId).toBe(parent.profileId)
  expect(space.icon).toBe('🪲')
  expect(space.theme.colors).toEqual(['#ff0033'])
  expect(space.today).toHaveLength(1)
  expect(space.pinned).toHaveLength(1)
  const folder = data.items[space.pinned[0]]
  expect(folder.name).toBe('Observations')
  if (folder.kind !== 'folder') throw Error('Missing shared folder')
  const split = data.items[folder.children[0]]
  if (split.kind !== 'tab') throw Error('Missing shared split')
  expect(split).toMatchObject({
    name: 'Map and photos',
    sleeping: true,
    axis: 'vertical',
    weights: [0.32, 0.68],
  })
  expect(split.activePage).toBe(split.pages[1].id)
  expect(split.pages.map((p) => p.url)).toEqual([
    'https://one.example/path?keep=yes',
    'https://two.example/visit',
  ])
  expect(JSON.stringify(data)).not.toMatch(/Remote Author|remote-share-id|Profile 99|ignored\.example/)
  await d.restart()
  expect((await d.snapshot()).items[split.id]).toMatchObject({
    axis: 'vertical',
    activePage: split.activePage,
  })
  expect(await readFile(file, 'utf8')).toBe(original)
})

test('a switched Site Settings pin reopens the original origin without visiting the site', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addBrowserPages(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await d.restart()
  const p = d.page
  const pin = p.locator('.side-row').filter({ hasText: 'Journal permissions' })
  await expect(pin).toBeVisible()
  await pin.click()
  const page = p.locator('.page-frame.active')
  await expect(page.locator('.ws-site-details')).toBeVisible()
  await expect(page.locator('.ws-toprow h2')).toHaveText('journal.test:8443')
  await expect(page.locator('webview')).toHaveCount(0)
  const infoBefore = await d.snapshot()
  expect(JSON.stringify(infoBefore)).not.toMatch(/Private[ +]sample/)
  await d.snap(info.outputPath('switch-site-details.png'))
  await page.getByRole('button', { name: 'Back to All sites' }).click()
  await expect(page.locator('.ws-site-details')).toHaveCount(0)
  await expect
    .poll(async () => (await d.snapshot()).profiles.map((profile) => profile.sites))
    .toEqual(infoBefore.profiles.map((profile) => profile.sites))
})

test('a local document pin stays closed until a file is chosen and keeps its new destination after restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addLocalFileLinks(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await expect(modal(d)).toContainText('2 file links')
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  const name = 'Study #1 café.txt'
  const page = d.page
  await page.getByText(name, { exact: true }).first().click()
  const panel = page.locator('.reconnect-document')
  await expect(panel).toContainText(name)
  await d.snap(info.outputPath('switch-file.png'))
  await folderPicker(d, '')
  const choose = panel.getByRole('button', { name: 'Choose File…' })
  await choose.click()
  await expect(choose).toBeEnabled()
  const target = join(d.profile, 'Selected.txt')
  await writeFile(target, 'User selected local notes')
  await folderPicker(d, target)
  await choose.click()
  const read = () => d.guest('document.body.innerText').catch(() => '')
  await expect.poll(read).toContain('User selected local notes')
  expect(JSON.stringify(await d.snapshot())).not.toContain('Sensitive')
  await expect(page.locator('.side-row.current')).toContainText('Selected.txt')
  await d.restart()
  await expect.poll(read).toContain('User selected local notes')
  expect(await d.guest('location.href')).toMatch(/^arc-file:\/\/.+\/Selected.txt$/)
})

test('the receipt can reconnect a split file and a Note in another Profile without visiting either tab', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  addLocalFileLinks(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const dialog = modal(d)
  const profile = dialog.getByLabel('Destination Profile')
  await profile.selectOption({ label: 'Studio · Profile 2' })
  const documents = dialog.locator('summary').filter({ hasText: 'Documents to reconnect' })
  await expect(documents).toContainText('(1)')
  await profile.selectOption({ label: 'Home · Default' })
  await expect(documents).toContainText('(4)')
  await documents.click()
  const file = dialog.getByRole('button', { name: 'Reconnect Design brief.PDF' })
  await file.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-documents.png'))
  const path = join(d.profile, 'Brief.txt')
  await writeFile(path, 'Remains closed')
  await folderPicker(d, path)
  await file.click()
  await expect(dialog.getByRole('status')).toContainText('Design brief.PDF reconnected')
  await expect(documents).toContainText('(3)')
  await expect(file).toHaveCount(0)
  const note = join(d.profile, 'List.md')
  await writeFile(note, '# Travel packing list')
  await folderPicker(d, note)
  await dialog.getByRole('button', { name: 'Reconnect Travel notes' }).click()
  await expect(documents).toContainText('(2)')
  await button(d, 'Done').click()
  const data = await d.snapshot()
  const home = data.profiles.find((p) => p.name === 'Home')!
  const tab = Object.values(data.items).find(
    (t) => t.kind === 'tab' && t.pages.some((p) => p.title === 'Brief.txt'),
  )!
  expect(tab.kind === 'tab' && tab.pages[1].home?.url).toMatch(/^arc-file:\/\/.+\/Brief.txt$/)
  expect(Object.values(data.docs).find((v) => v.title === 'Travel notes')).toMatchObject({
    body: '# Travel packing list',
    profileId: home.id,
  })
  expect(data.spaces.filter((s) => s.profileId === home.id).every((s) => !s.activeId)).toBe(true)
  expect(JSON.stringify(data)).not.toContain('Remains closed')
  await d.restart()
  await applicationAction(d, 'switchArc')
  await button(d, 'View last switch').click()
  await modal(d).getByLabel('Destination Profile').selectOption({ label: 'Home · Default' })
  await expect(modal(d).locator('summary').filter({ hasText: 'Documents to reconnect' })).toContainText(
    '(2)',
  )
})

async function localDocumentReview(
  d: Desktop,
  extra: (string | { name: string; fragment: string })[] = [],
) {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addLocalFileLinks(root)
  if (extra.length) {
    const path = join(root, 'StorableSidebar.json')
    const data = JSON.parse(await readFile(path, 'utf8'))
    const items = data.sidebar.containers[1].items
    for (const [i, entry] of extra.entries()) {
      const { name, fragment } = typeof entry === 'string' ? { name: entry, fragment: '' } : entry
      items.pin.childrenIds.push('local-' + i)
      items['local-' + i] = {
        data: {
          tab: { savedURL: 'file:///example/' + encodeURIComponent(name) + fragment, savedTitle: name },
        },
      }
    }
    await writeFile(path, JSON.stringify(data))
  }
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const dialog = modal(d)
  const destination = dialog.getByLabel('Destination Profile')
  await destination.selectOption({ label: 'Home · Default' })
  const rows = dialog.locator('summary').filter({ hasText: 'Documents to reconnect' })
  await expect(rows).toContainText('(' + (extra.length + 2) + ')')
  const first = join(d.profile, 'Study #1 café.txt')
  const second = join(d.profile, 'Design brief.PDF')
  await writeFile(first, 'The chosen document')
  await writeFile(second, 'Only a filename match')
  async function review(paths: string[]) {
    await d.app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async (_owner, options?: Electron.OpenDialogOptions) => {
        if (
          !options?.properties?.includes('multiSelections') ||
          !options.properties.includes('openFile')
        )
          throw Error('Expected the multi-file picker')
        return { canceled: !paths.length, filePaths: paths }
      }
    }, paths)
    await rows.click()
    await button(d, 'Choose Files…').click()
    await expect(dialog.getByRole('heading', { name: 'Reconnect local files' })).toBeVisible()
    await expect(button(d, 'Reconnect Selected')).toBeDisabled()
  }
  return { dialog, rows, first, second, review }
}

test('multiple local files stay unlinked until selected, then survive a restart without opening the split', async ({
  desktop: d,
}, info) => {
  const { dialog, rows, first, second, review } = await localDocumentReview(d)
  const before = await d.snapshot()
  const extra = join(d.profile, 'Unmatched.txt')
  await writeFile(extra, 'Not selected')
  await review([second, extra, first])
  await expect(dialog).toContainText('Matching files (2)')
  await expect(dialog).not.toContainText('Unmatched.txt')
  await expect(dialog).not.toContainText(d.profile)
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await button(d, 'Select All').click()
  await expect(dialog.getByRole('status')).toContainText('2 of 2 selected')
  await d.snap(info.outputPath('switch-file-review.png'))
  await d.page.keyboard.press('Escape')
  await expect(rows).toContainText('(2)')
  expect(JSON.stringify(await d.snapshot())).not.toContain('arc-file://')
  await review([second, first])
  await button(d, 'Select All').click()
  await button(d, 'Reconnect Selected').click()
  await expect(dialog.getByRole('status')).toHaveText('2 local files reconnected.')
  await expect(rows).toHaveCount(0)
  await button(d, 'Done').click()
  const workspace = await d.snapshot()
  expect(workspace.spaces.map((s) => s.activeId)).toEqual(before.spaces.map((s) => s.activeId))
  const home = workspace.profiles.find((p) => p.name === 'Home')!
  expect(workspace.spaces.filter((s) => s.profileId === home.id).every((s) => !s.activeId)).toBe(true)
  expect(
    await d.app.evaluate(({ webContents }) =>
      webContents.getAllWebContents().some((v) => v.getURL().startsWith('arc-file://')),
    ),
  ).toBe(false)
  expect(JSON.stringify(workspace)).not.toMatch(
    /The chosen document|Only a filename match|Sensitive Directory/,
  )
  const split = Object.values(workspace.items).find(
    (t) => t.kind === 'tab' && t.pages.some((p) => p.title === 'Design brief.PDF'),
  )
  expect(split?.kind === 'tab' && split.pages[1].home?.url).toMatch(
    /^arc-file:\/\/.+\/Design%20brief\.PDF#page=3$/,
  )
  await d.restart()
  await d.page.getByText('Study #1 café.txt', { exact: true }).first().click()
  await expect
    .poll(() => d.guest('document.body.innerText').catch(() => ''))
    .toContain('The chosen document')
})

test('repeated local file names stay out of the list and replacing one selection stops the whole edit', async ({
  desktop: d,
}) => {
  const { dialog, rows, first, second, review } = await localDocumentReview(d)
  await review([second, first])
  await button(d, 'Select All').click()
  await rename(first, first + '.previous')
  await writeFile(first, 'Changed')
  await button(d, 'Reconnect Selected').click()
  await expect(dialog.getByRole('status')).toContainText('changed')
  await expect(rows).toContainText('(2)')
  expect(JSON.stringify(await d.snapshot())).not.toContain('arc-file://')
  const another = join(d.profile, 'Duplicate')
  await mkdir(another)
  const copy = join(another, 'Design brief.PDF')
  await writeFile(copy, 'Duplicate')
  await review([second, first, copy])
  await expect(dialog).toContainText('2 files have a repeated name')
  await expect(dialog.getByRole('checkbox')).toHaveCount(1)
  await dialog.getByRole('checkbox', { name: /Study #1/ }).click()
  await button(d, 'Reconnect Selected').click()
  await expect(dialog.getByRole('status')).toContainText('1 local file reconnected.')
  await expect(rows).toContainText('(1)')
  await rows.click()
  await expect(button(d, 'Reconnect Design brief.PDF')).toBeVisible()
  await expect(button(d, 'Choose Files…')).toHaveCount(0)
})

test('searching matching files selects only the results and preserves a manual choice outside the search', async ({
  desktop: d,
}) => {
  const names = Array.from({ length: 11 }, (_, i) => 'Guide ' + i + '.txt')
  const { dialog, rows, first, second, review } = await localDocumentReview(d, names)
  const paths = names.map((name) => join(d.profile, name))
  await Promise.all(paths.map((file) => writeFile(file, 'Test guide')))
  await review([second, first, ...paths])
  const filter = dialog.getByRole('searchbox', { name: 'Find a local file' })
  await dialog.getByRole('checkbox', { name: /Design brief/ }).click()
  await filter.fill('CAFÉ'.normalize('NFD'))
  await expect(dialog.getByRole('checkbox')).toHaveCount(1)
  await button(d, 'Select All Results').click()
  await expect(dialog.getByRole('status')).toContainText('2 of 13 selected')
  await filter.fill('Guide 1')
  await button(d, 'Select All Results').click()
  await expect(dialog.getByRole('status')).toContainText('4 of 13 selected')
  await filter.fill('no matching file')
  await expect(dialog).toContainText('No matches for this search.')
  await filter.fill('')
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(4)
  await button(d, 'Reconnect Selected').click()
  await expect(dialog.getByRole('status')).toContainText('4 local files reconnected.')
  await expect(rows).toContainText('(9)')
  await rows.click()
  await expect(button(d, 'Reconnect Guide 0.txt')).toHaveCount(1)
  await expect(button(d, 'Reconnect Guide 1.txt')).toHaveCount(0)
  await expect(button(d, 'Reconnect Guide 10.txt')).toHaveCount(0)
})

test('reconnecting one PDF from the receipt keeps the page on both the pin and its saved home', async ({
  desktop: d,
}) => {
  const { dialog, rows, second } = await localDocumentReview(d)
  await rows.click()
  await folderPicker(d, second)
  await dialog.getByRole('button', { name: 'Reconnect Design brief.PDF' }).click()
  await expect(dialog.getByRole('status')).toContainText('Design brief.PDF reconnected')
  await button(d, 'Done').click()
  const data = await d.snapshot()
  const pages = Object.values(data.items).flatMap((t) => (t.kind === 'tab' ? t.pages : []))
  const page = pages.find((p) => p.title === 'Design brief.PDF')!
  expect(page.url).toMatch(/^arc-file:\/\/.+\/Design%20brief\.PDF#page=3$/)
  expect(page.home?.url).toBe(page.url)
  expect(
    await d.app.evaluate(({ webContents }) =>
      webContents.getAllWebContents().some((w) => w.getURL().startsWith('arc-file://')),
    ),
  ).toBe(false)
})

test('choosing a matching sound file in its tab reopens it at the saved time', async ({
  desktop: d,
}) => {
  const name = 'Interview.wav'
  await localDocumentReview(d, [{ name, fragment: '#t=npt:12.75' }])
  await button(d, 'Done').click()
  await d.page.getByText(name, { exact: true }).first().click()
  const panel = d.page.locator('.reconnect-document')
  await expect(panel).toContainText('0:12.75')
  const file = join(d.profile, name)
  await writeFile(file, wave(30).fill(0, 44))
  await folderPicker(d, file)
  await panel.getByRole('button', { name: 'Choose File…' }).click()
  await expect.poll(() => d.guest('location.hash').catch(() => '')).toBe('#t=12.75')
  // Chromium's standalone media document can use a video element even for WAV audio.
  expect(await d.guest('document.contentType')).toBe('audio/wav')
  await expect
    .poll(() => d.guest('document.querySelector("audio,video")?.currentTime').catch(() => 0))
    .toBeGreaterThanOrEqual(12.74)
  const position = await d.guest(
    `(()=>{const a=document.querySelector('audio,video');a.pause();return a.played.length?a.played.start(0):a.currentTime})()`,
  )
  expect(position).toBeCloseTo(12.75, 1)
})

test('a restored local movie uses the reviewed start and end times inside Chromium', async ({
  desktop: d,
}, info) => {
  const name = 'Trail.webm'
  const { review, dialog } = await localDocumentReview(d, [
    { name, fragment: '#t=00:00:03.5,00:00:04.5' },
  ])
  const file = join(d.profile, name)
  await writeFile(file, await movieFixture('long'))
  await review([file])
  await expect(dialog.getByRole('checkbox', { name: /Trail.webm/ })).toContainText('0:03.5–0:04.5')
  await button(d, 'Select All').click()
  await button(d, 'Reconnect Selected').click()
  await expect(dialog.getByRole('status')).toContainText('1 local file reconnected.')
  await button(d, 'Done').click()
  await d.page.getByText(name, { exact: true }).first().click()
  await expect.poll(() => d.guest('location.hash').catch(() => '')).toBe('#t=3.5,4.5')
  await expect
    .poll(() => d.guest('document.querySelector("video")?.currentTime').catch(() => 0))
    .toBeGreaterThanOrEqual(3.49)
  await d.guest(
    `(async()=>{const v=document.querySelector('video'); v.muted=true; if(v.paused&&v.currentTime<4.4)await v.play()})()`,
  )
  await expect.poll(() => d.guest('document.querySelector("video").paused')).toBe(true)
  const time = await d.guest('document.querySelector("video").currentTime')
  expect(time).toBeGreaterThanOrEqual(4.44)
  expect(time).toBeLessThan(5.2)
  expect(await d.guest('document.querySelector("video").played.start(0)')).toBeCloseTo(3.5, 1)
  await d.snap(info.outputPath('switch-movie-time.png'))
})

test('a reconnected local PDF opens on the imported page after a restart', async ({
  desktop: d,
}, info) => {
  const name = 'Guide to Rome.pdf'
  const { review, dialog } = await localDocumentReview(d, [{ name, fragment: '#page=3' }])
  const file = join(d.profile, name)
  await writeFile(file, postcardPDF({ extraPages: ['0.1 0.2 0.8', '0.9 0.15 0.1'] }))
  await review([file])
  await expect(dialog.getByRole('checkbox', { name: /Guide to Rome/ })).toContainText('Page 3')
  await button(d, 'Select All').click()
  await button(d, 'Reconnect Selected').click()
  await expect(dialog.getByRole('status')).toContainText('1 local file reconnected.')
  await button(d, 'Done').click()
  await d.restart()
  await d.page.getByText(name, { exact: true }).first().click()
  await expect.poll(() => d.guest('location.hash').catch(() => '')).toBe('#page=3')
  // Only the third page is red. Loading the correct URL alone does
  // not guarantee that the embedded PDF viewer honored its fragment.
  await expect
    .poll(
      () =>
        d.app.evaluate(async ({ webContents }) => {
          const pdf = webContents.getAllWebContents().find((w) => w.getURL().startsWith('arc-file://'))
          if (!pdf) return 0
          const pixels = (await pdf.capturePage()).resize({ width: 50, height: 40 }).toBitmap()
          let red = 0
          for (let i = 0; i < pixels.length; i += 4)
            if (pixels[i + 2] > 190 && pixels[i] < 85 && pixels[i + 1] < 90) red++
          return red
        }),
      { timeout: 15000 },
    )
    .toBeGreaterThan(150)
  await d.snap(info.outputPath('switch-pdf-page.png'))
})

test('Arc Data Export.md recovery assigns Spaces before copying, includes per-Space Favorites and restricts archive destinations', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  await rename(join(root, 'StorableSidebar.json'), join(d.profile, 'Saved.json'))
  await writeFile(join(root, 'Arc Data Export.md'), arcMarkdown)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const next = button(d, 'Continue')
  await expect(next).toBeDisabled()
  const choose = async (name: string, label: string) =>
    dialog.getByLabel('Profile for ' + name).selectOption({ label })
  await choose('Atlas', 'Home · Default')
  await choose('Trails', 'Home · Default')
  await choose('Studio design', 'Studio · Profile 2')
  await expect(next).toBeEnabled()
  await dialog.getByLabel('Profile for Trails').scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-markdown.png'))
  const studio = dialog.getByRole('checkbox', { name: /Studio/ })
  await studio.click()
  await expect(next).toBeDisabled()
  await studio.click()
  await choose('Studio design', 'Studio · Profile 2')
  await next.click()
  const archive = dialog.getByLabel('Archive destination for Little Arc')
  await archive.selectOption({ label: 'Trails · Home' })
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const [atlas, work, trails] = data.spaces.filter((s) =>
    ['Atlas', 'Studio design', 'Trails'].includes(s.name),
  )
  expect(data.profiles.find((p) => p.id === work.profileId)?.name).toBe('Studio')
  expect(atlas.profileId).toBe(trails.profileId)
  expect(trails.profileId).not.toBe(work.profileId)
  expect(data.items[trails.pinned[0]]).toMatchObject({ kind: 'folder', name: 'Favorites' })
  expect(data.archive.some((r) => r.from.spaceId === trails.id)).toBe(true)
})
test('Switch reconciles split extension entries and never offers to reinstall a flagged extension', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const folder = join(root, 'User Data', 'Profile 2')
  const flagged = 'e'.repeat(32)
  const removed = 'f'.repeat(32)
  const row = (name: string) => ({
    from_webstore: true,
    location: 1,
    state: 1,
    manifest: { name, version: '2' },
  })
  await writeFile(
    join(folder, 'Preferences'),
    JSON.stringify({
      extensions: {
        pinned_extensions: [flagged, arcAddon],
        external_uninstalls: [removed],
        settings: {
          [arcAddon]: { disable_reasons: [1] },
          [flagged]: row('Former Reader'),
        },
      },
    }),
  )
  await writeFile(
    join(folder, 'Secure Preferences'),
    JSON.stringify({
      extensions: {
        settings: {
          [arcAddon]: row('Clipper'),
          [flagged]: { blacklist_state: 1 },
          [removed]: row('Already removed'),
        },
      },
    }),
  )
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const report = modal(d)
  const select = report.getByLabel('Destination Profile')
  await select.selectOption({ label: 'Studio · Profile 2' })
  await report.locator('summary').filter({ hasText: 'Extensions (2)' }).click()
  const rows = report.locator('.switch-extension-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Former Reader')
  await expect(rows.first()).toContainText('Safety warning in Arc')
  await expect(rows.first()).not.toContainText('Install manually')
  await expect(rows.first().getByRole('button')).toHaveCount(0)
  await expect(rows.last()).toContainText('Was disabled')
  await expect(rows.last().getByRole('button', { name: 'Review…' })).toBeVisible()
  await expect(report).not.toContainText('Already removed')
  const receipt = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
  if (receipt.stage !== 'done') throw Error('Missing receipt')
  const decision = await d.page.evaluate(
    (args) => window.arc.request('switchArc', { op: 'extension', ...args }),
    { ticket: receipt.report.id, profileId: await select.inputValue(), id: flagged },
  )
  expect(decision).toMatchObject({ stage: 'error' })
  expect(JSON.stringify(decision)).toContain('safety warning')
})

test('Switch keeps an enabled extension with limited site access off until a separate review', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const id = publisherID(pair.publicKey.export({ type: 'spki', format: 'der' }))
  const manifest = {
    manifest_version: 3,
    name: 'Site reader',
    version: '2.0',
    permissions: ['storage'],
    content_scripts: [{ matches: ['https://*.example.com/*'], js: ['read.js'] }],
    background: { service_worker: 'worker.js' },
  }
  const bytes = signedExtension(
    zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'worker.js': reportWorker,
      'read.js': strToU8("document.body.dataset.loaded='yes'"),
    }),
    pair.privateKey,
  )
  const folder = join(root, 'User Data', 'Profile 2')
  await writeFile(
    join(folder, 'Secure Preferences'),
    JSON.stringify({
      extensions: {
        settings: {
          [id]: {
            location: 1,
            from_webstore: true,
            state: 1,
            withholding_permissions: true,
            runtime_granted_permissions: { explicit_host: ['https://private.example.com/*'] },
            manifest: { ...manifest, version: '1.0' },
          },
        },
      },
    }),
  )
  type Runtime = typeof globalThis & { loadedExtensions: string[] }
  const observe = () =>
    d.app.evaluate(({ app }, body) => {
      const state = globalThis as Runtime
      state.loadedExtensions = []
      const listen = (ses: Electron.Session) =>
        ses.extensions.on('extension-loaded', (_, ext) => state.loadedExtensions.push(ext.id))
      app.on('session-created', listen)
      const original = globalThis.fetch
      globalThis.fetch = async (input, init) =>
        new URL(String(input)).hostname === 'clients2.google.com'
          ? new Response(Buffer.from(body, 'base64'))
          : original(input, init)
    }, bytes.toString('base64'))
  await observe()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const report = modal(d)
  await report.getByLabel('Destination Profile').selectOption({ label: 'Studio · Profile 2' })
  await report.locator('summary').filter({ hasText: 'Extensions (1)' }).click()
  await expect(report).toContainText('Limited site access in Arc')
  await expect(report).toContainText('Access on specific sites')
  await expect(report).not.toContainText('Was disabled')
  await expect(report).not.toContainText('private.example.com')
  const profileId = (await d.snapshot()).profiles.find((p) => p.name === 'Studio')!.id
  await button(d, 'Review…').click()
  const prompt = d.page.getByRole('dialog', { name: 'Add the “Site reader” extension to Arc?' })
  await expect(prompt).toContainText('https://*.example.com/*')
  await expect(prompt).toContainText('Arc allowed automatic access on specific sites')
  await expect(prompt).toContainText('stay off')
  await expect(prompt).not.toContainText('private.example.com')
  await expect(prompt.locator('.sheet-site-warning')).toBeInViewport({ ratio: 0.99 })
  await d.snap(info.outputPath('switch-extension-stays-off.png'))
  await prompt.getByRole('button', { name: 'Add and Keep Off' }).click()
  await expect(report.getByLabel('Installed and off')).toBeVisible()
  expect(await d.app.evaluate(() => (globalThis as Runtime).loadedExtensions)).not.toContain(id)
  await button(d, 'Done').click()
  await d.restart()
  await observe()
  await focusNativeWindow(d, d.page)
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
  try {
    const row = db
      .prepare('SELECT value FROM prefs WHERE key=?')
      .get('extension-site-limits-' + profileId)
    expect(row?.value).toBe(JSON.stringify([id]))
  } finally {
    db.close()
  }
  const workers = await watchWorkers(d, profileId)
  const manage = (op: 'enable' | 'list') =>
    d.page.evaluate((args) => window.arc.request('extensions', args), {
      op,
      profileId,
      id,
      manager: true,
    })
  const disabled = {
    id,
    disabled: true,
    limitedSites: true,
    siteLimits: { extension: 'specific' },
    hosts: ['https://*.example.com/*'],
  }
  expect(await manage('list')).toMatchObject([disabled])
  const first = manage('enable')
  const change = d.page.getByRole('dialog', { name: 'Turn on “Site reader” without Arc’s site limits?' })
  const turnOn = change.getByRole('button', { name: 'Turn On', exact: true })
  await expect(change).toContainText('Studio')
  await expect(change).toContainText('https://*.example.com/*')
  await expect(change).not.toContainText('private.example.com')
  await expect(change).toContainText('Arc allowed automatic access on specific sites')
  await expect(change).toContainText('Turning it on allows the access listed here')
  await expect(change.locator('.sheet-site-warning')).toBeInViewport({ ratio: 0.99 })
  await d.snap(info.outputPath('switch-extension-site-review.png'))
  await expect(turnOn).toBeEnabled()
  await change.getByRole('heading').press('Enter')
  await change.getByRole('button', { name: 'Keep Off' }).click()
  expect(await first).toMatchObject([disabled])
  expect(await workers()).toEqual([])
  expect(await d.app.evaluate(() => (globalThis as Runtime).loadedExtensions)).not.toContain(id)
  const permit = manage('enable')
  await turnOn.click()
  const [on] = await permit
  expect(on.id).toBe(id)
  expect(on.disabled).toBeFalsy()
  expect(on.limitedSites).toBeUndefined()
  expect(on.siteLimits).toBeUndefined()
  await expect.poll(workers).toEqual([id + ' install'])
  await expect(change).toHaveCount(0)
})

test('Review in order stops at Cancel and installs a previously disabled extension without starting it', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const search = (host: string) => ({
    chrome_settings_overrides: {
      search_provider: {
        name: 'Evening Search',
        keyword: host,
        search_url: 'https://' + host + '/?q={searchTerms?}&lang={language}&page={startPage}&n={count}',
        is_default: true,
      },
    },
  })
  const packages = ['Dawn', 'Morning', 'Evening'].map((name, index) => {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const id = publisherID(pair.publicKey.export({ type: 'spki', format: 'der' }))
    const manifest = {
      manifest_version: 3,
      name,
      version: '2.0',
      action: {},
      permissions: ['storage'],
      ...(name === 'Morning' && { optional_permissions: ['nativeMessaging'] }),
      ...(index !== 0 && { options_ui: { page: 'settings.html' } }),
      ...(index !== 0 && search('fresh.example')),
      background: { service_worker: 'worker.js' },
    }
    const bytes = signedExtension(
      zipSync({
        'manifest.json': strToU8(JSON.stringify(manifest)),
        'worker.js': reportWorker,
        'settings.html': strToU8('<h1>Choose settings</h1>'),
      }),
      pair.privateKey,
    )
    const source = {
      location: 1,
      from_webstore: true,
      state: 1,
      disable_reasons: [],
      manifest: { ...manifest, ...(index !== 0 && search('former.example')) },
    }
    return { id, source, body: bytes.toString('base64') }
  })
  const folder = join(root, 'User Data', 'Profile 2')
  await writeFile(
    join(folder, 'Preferences'),
    JSON.stringify({
      extensions: {
        pinned_extensions: packages.map((p) => p.id),
        settings: { [packages[1].id]: { disable_reasons: [1] } },
      },
    }),
  )
  await writeFile(
    join(folder, 'Secure Preferences'),
    JSON.stringify({
      extensions: { settings: Object.fromEntries(packages.map((p) => [p.id, p.source])) },
    }),
  )
  const [missing, off, on] = packages.map((p) => p.id)
  type Runtime = typeof globalThis & {
    switchTest: { requests: string[]; prompts: string[]; loads: string[] }
  }
  await d.app.evaluate(({ dialog, app }, packages) => {
    const state: Runtime['switchTest'] = { requests: [], prompts: [], loads: [] }
    ;(globalThis as Runtime).switchTest = state
    app.on('session-created', (session) =>
      session.extensions.on('extension-loaded', (_, ext) => state.loads.push(ext.id)),
    )
    const original = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      if (url.hostname !== 'clients2.google.com') return original(input, init)
      const id = new URLSearchParams(url.searchParams.get('x')!).get('id')!
      state.requests.push(id)
      if (id === packages[0].id) return new Response(null, { status: 204 })
      return new Response(Buffer.from(packages.find((p) => p.id === id)!.body, 'base64'))
    }
    dialog.showMessageBox = async (...args: unknown[]) => {
      const o = args.at(-1) as Electron.MessageBoxOptions
      state.prompts.push([o.message, o.detail, o.buttons?.join(' ')].join(' '))
      return { response: 1, checkboxChecked: false }
    }
  }, packages)
  const calls = () => d.app.evaluate(() => (globalThis as Runtime).switchTest)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  let report = modal(d)
  const open = async () => {
    await report.getByLabel('Destination Profile').selectOption({ label: 'Studio · Profile 2' })
    await report.locator('summary').filter({ hasText: 'Extensions (3)' }).click()
  }
  await open()
  const studio = (await d.snapshot()).profiles.find((p) => p.name === 'Studio')!
  const list = (manager: boolean) =>
    d.page.evaluate((args) => window.arc.request('extensions', { op: 'list', ...args }), {
      profileId: studio.id,
      manager,
    })
  await expect(report).toContainText('Arc Rebuilt doesn’t support native messaging')
  const reports = await watchWorkers(d, studio.id)
  const dawn = report.getByRole('checkbox', { name: /Dawn/ })
  const morning = report.getByRole('checkbox', { name: /Morning/ })
  await expect(morning).toContainText('Requests native messaging')
  await expect(morning).toContainText('Offered search in Arc')
  await expect(report.getByRole('button', { name: /for search$/ })).toHaveCount(0)
  await button(d, 'Clear selection').click()
  await expect(button(d, 'Review 0…')).toBeDisabled()
  await expect(dawn).not.toBeChecked()
  await morning.click()
  await expect(button(d, 'Review 1…')).toBeEnabled()
  await button(d, 'Select all').click()
  expect((await calls()).requests).toEqual([])
  await button(d, 'Review 3…').click()
  await expect(report.getByRole('alert')).toContainText('no compatible package')
  await expect(dawn).not.toBeChecked()
  await expect(dawn).toContainText('Choose Review to retry')
  await expect(morning).toBeChecked()
  expect((await calls()).requests).toEqual([missing])
  expect((await calls()).prompts).toEqual([])
  await dawn.scrollIntoViewIfNeeded()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-extension-retry.png'))
  await button(d, 'Review 2…').click()
  const morningCard = d.page.getByRole('dialog', { name: 'Add the “Morning” extension to Arc?' })
  const keepOff = morningCard.getByRole('button', { name: 'Add and Keep Off' })
  await expect(keepOff).toBeEnabled()
  await expect(morningCard).toContainText('Arc Rebuilt doesn’t support native messaging')
  await expect(morningCard).toContainText('This extension was off in Arc')
  await morningCard.getByRole('button', { name: 'Cancel' }).click()
  await expect(button(d, 'Review 2…')).toBeEnabled()
  expect((await calls()).requests).toEqual([missing, off])
  expect(await list(true)).toHaveLength(0)
  await button(d, 'Review 2…').click()
  await keepOff.click()
  const evening = d.page.getByRole('dialog', { name: 'Add the “Evening” extension to Arc?' })
  await expect(evening).toContainText('Installing it keeps your current search engine')
  await evening.getByRole('button', { name: 'Add Extension' }).click()
  await expect(report.getByRole('status')).toContainText('2 of 2 extensions installed')
  await expect(report.getByRole('status')).toBeInViewport({ ratio: 0.95 })
  await expect(report.getByLabel('Installed and off')).toBeVisible()
  expect((await calls()).requests).toEqual([missing, off, off, on])
  expect((await calls()).loads).not.toContain(off)
  expect((await calls()).loads).toContain(on)
  await expect.poll(reports).toEqual([on + ' install'])
  expect(await list(false)).toMatchObject([{ id: on }])
  expect(await list(true)).toMatchObject([
    { id: on, unpacked: false },
    { id: off, disabled: true, unpacked: false, permissions: ['storage'], nativeMessaging: true },
  ])
  await report.getByLabel('Installed and off').scrollIntoViewIfNeeded()
  await expect(report.locator('.switch-extension-row').first()).toHaveText(/Dawn/)
  await d.snap(info.outputPath('switch-kept-off.png'))
  expect((await calls()).prompts).toEqual([])
  const searchForStudio = async () =>
    (await d.snapshot()).profiles.find((p) => p.id === studio.id)?.extensionSearch
  expect(await searchForStudio()).toBeUndefined()
  await expect(report.getByRole('button', { name: 'Options for Morning' })).toHaveCount(0)
  await expect(report.getByRole('button', { name: 'Options for Evening' })).toBeEnabled()
  await expect(report.getByRole('button', { name: 'Use Morning for search' })).toHaveCount(0)
  await expect(report).not.toContainText('former.example')
  await expect(report).toContainText('https://fresh.example')
  await report.getByRole('button', { name: 'Use Evening for search' }).click()
  const restore = () => report.getByRole('button', { name: 'Stop using Evening for search' })
  await expect(restore()).toBeVisible()
  expect((await calls()).prompts[0]).toContain('https://fresh.example')
  expect((await calls()).prompts[0]).toContain('Studio')
  const language = await d.app.evaluate(({ app }) => app.getLocale())
  expect(await searchForStudio()).toMatchObject({
    id: on,
    template: 'https://fresh.example/?q=%s&lang=' + language + '&page=1&n=10',
  })
  expect(
    (await d.snapshot()).profiles.filter((p) => p.id !== studio.id).every((p) => !p.extensionSearch),
  ).toBe(true)
  expect((await calls()).requests).toEqual([missing, off, off, on])
  await d.snap(info.outputPath('switch-extension-search.png'))
  await button(d, 'Done').click()
  await d.restart()
  const restarted = await watchWorkers(d, studio.id)
  expect(await list(false)).toMatchObject([{ id: on }])
  await expect.poll(restarted).toEqual([on + ' startup'])
  expect(await list(true)).toMatchObject([
    { id: on, unpacked: false },
    { id: off, disabled: true, unpacked: false },
  ])
  await applicationAction(d, 'switchArc')
  await button(d, 'View last switch').click()
  report = modal(d)
  await open()
  await expect(report.getByLabel('Installed and off')).toBeVisible()
  await expect(report.getByRole('button', { name: 'Review…' })).toHaveCount(1)
  await expect(report.getByText('Choose Review to retry', { exact: false })).toHaveCount(0)
  await expect(report.getByRole('button', { name: 'Options for Evening' })).toBeEnabled()
  await expect(report.getByRole('button', { name: 'Options for Morning' })).toHaveCount(0)
  await restore().click()
  await expect.poll(searchForStudio).toBeUndefined()
  await expect(report.getByRole('button', { name: 'Use Evening for search' })).toBeEnabled()
  await button(d, 'Done').click()
  await d.page.evaluate((args) => window.arc.request('extensions', { op: 'enable', ...args }), {
    profileId: studio.id,
    id: off,
  })
  await expect.poll(restarted).toEqual([on + ' startup', off + ' install'])
  expect((await list(false)).map((e) => e.id).sort()).toEqual([off, on].sort())
  expect(await list(true)).toMatchObject([
    { id: on, unpacked: false },
    { id: off, unpacked: false },
  ])
  await d.page.evaluate((args) => window.arc.request('extensions', { op: 'remove', ...args }), {
    profileId: studio.id,
    id: off,
  })
  await d.restart()
  const finalEvents = await watchWorkers(d, studio.id)
  expect(await list(true)).toMatchObject([{ id: on, unpacked: false }])
  await expect.poll(finalEvents).toEqual([on + ' startup'])
})

test('reviewing saved sidebars changes only the preview and recovers from a damaged alternative', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const current = join(root, 'StorableSidebar.json')
  const original = await readFile(current, 'utf8')
  const recent = 'StorableSidebar.2026-12-20-10-44-13-013.json'
  const broken = 'StorableSidebar.2026-12-18-11-40-17-221.json'
  const older = 'StorableSidebar.2026-12-02-13-12-42-812.json'
  // A changed page with today's ID must not take precedence over a
  // Profile's local favicon for the URL saved in the selected version.
  const { historyIcon, saved } = addWebsiteIcons(root)
  const folder = join(root, 'SidebarItemsFaviconCache')
  await mkdir(folder)
  const key = createHash('md5').update('favorite').digest('hex')
  const iconPath = join(folder, key + '.png')
  const cached = Buffer.from(historyIcon.split(',')[1], 'base64')
  await writeFile(iconPath, cached)
  const target = original.replace('Fieldwork', 'Winter journal')
  await writeFile(join(root, recent), original)
  await writeFile(join(root, broken), '{')
  await writeFile(join(root, older), target)
  // A readable window-only record must not win over a regular backup.
  const damaged = JSON.stringify({
    sidebar: {
      containers: [
        { global: {} },
        { items: [], spaces: [] },
        { incognito: { _0: 'temp' } },
        {
          spaces: ['s', { title: 'Window only', containerIDs: ['unpinned', 'today'] }],
          items: {
            today: { childrenIds: ['tab'] },
            tab: { data: { tab: { savedURL: 'https://scope.example/' } } },
          },
        },
      ],
    },
  })
  await writeFile(current, damaged)
  await folderPicker(d, root)
  const before = await d.snapshot()
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const version = dialog.getByRole('combobox', { name: 'Sidebar version' })
  const studio = dialog.getByRole('checkbox', { name: /Studio/ })
  await expect(version).toHaveValue(recent)
  await expect(dialog.getByText('Fieldwork', { exact: true })).toBeVisible()
  await studio.uncheck()
  await version.selectOption(broken)
  await expect(dialog.getByText(/previous preview is still selected/)).toBeVisible()
  await expect(studio).not.toBeChecked()
  await expect(version).toHaveValue(recent)
  await version.selectOption(older)
  await expect(version).toHaveValue(older)
  await expect(studio).not.toBeChecked()
  await expect(dialog.getByText('Winter journal', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Fieldwork', { exact: true })).toHaveCount(0)
  expect((await d.snapshot()).profiles).toEqual(before.profiles)
  await d.snap(info.outputPath('switch-versions.png'))
  await studio.check()
  await button(d, 'Continue').click()
  await expect(dialog.getByRole('checkbox', { name: /Reopen active/ })).not.toBeChecked()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const space = data.spaces.find((s) => s.name === 'Winter journal')!
  expect(space.theme.colors).toEqual(['#f7a342', '#69b3de'])
  const owner = data.profiles.find((profile) => profile.id === space.profileId)!
  expect(data.items[owner.favorites[0]]).toMatchObject({
    kind: 'tab',
    pages: [{ favicon: saved }],
  })
  expect(await readFile(iconPath)).toEqual(cached)
  expect(data.spaces.some((s) => s.name === 'Fieldwork')).toBe(false)
  const history = await d.page.evaluate(
    (profileId) => window.arc.request('history', { profileId, query: 'Botanico' }),
    space.profileId,
  )
  expect(history).toMatchObject([{ url: garden, visits: 2 }])
  expect(await readFile(current, 'utf8')).toBe(damaged)
  expect(JSON.stringify(data)).not.toMatch(/Window only|scope\.example/)
  expect(await readFile(join(root, older), 'utf8')).toBe(target)
  expect(await readFile(join(root, recent), 'utf8')).toBe(original)
  expect(await readFile(join(root, broken), 'utf8')).toBe('{')
  expect(JSON.stringify(data)).not.toContain(root)
})

test('Switch previews the Little Arc size and replaces an earlier resize for the next window and relaunch', async ({
  desktop: d,
}) => {
  await d.skip()
  const checkWindow = async (resize: boolean) => {
    const main = d.page
    const opened = d.app.waitForEvent('window')
    await main.evaluate((url) => window.arc.request('openWindow', { mode: 'little', url }), d.url)
    const page = await opened
    d.page = page
    await d.ready('Hotel de Russie')
    const panel = await d.app.browserWindow(page)
    try {
      if (resize) await panel.evaluate((win) => win.setBounds({ width: 633, height: 420 }))
      await expect
        .poll(() => page.evaluate(() => [innerWidth, innerHeight]))
        .toEqual(resize ? [633, 420] : [715, 489])
      const closed = page.waitForEvent('close')
      await panel.evaluate((win) => win.close())
      await closed
    } finally {
      d.page = main
      await panel.dispose()
    }
  }
  await checkWindow(true)
  // AppKit can finish closing the panel before the browser is key.
  // Switch from Arc is only available from a regular browser window.
  await focusNativeWindow(d, d.page)
  const root = join(d.profile, 'Little Arc size')
  writeArcFolder(root)
  await writeFile(
    join(root, 'StorableFeatureFlags.json'),
    JSON.stringify({
      version: 1,
      flags: [{ id: 'software-update-relaunch-animation-enabled', value: 'false' }],
    }),
  )
  const plist = join(root, 'company.thebrowser.Browser.plist')
  const raw =
    '<plist version="1.0"><dict><key>LittleBrowserWindow_size</key><data>' +
    Buffer.from('[715,489]').toString('base64') +
    '</data><key>hasHiddenSidebarWithGesture</key><true/></dict></plist>'
  await writeFile(plist, raw)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await button(d, 'Continue').click()
  await dialog.getByRole('checkbox', { name: /Arc preferences/ }).check()
  await dialog.locator('summary').filter({ hasText: 'Arc preferences to apply' }).click()
  await expect(dialog.getByText('Little Arc window · 715 × 489 pt')).toBeVisible()
  await expect(dialog.getByText('Launch animation · After updates only')).toBeVisible()
  await expect(dialog.getByText('Sidebar shortcut hint · Already shown')).toBeVisible()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await checkWindow(false)
  await d.restart()
  expect((await d.snapshot()).settings).toMatchObject({
    sidebarHintSeen: true,
    launchShimmer: false,
    animations: true,
  })
  await checkWindow(false)
  expect(await d.page.evaluate(() => performance.getEntriesByName('arc-launch-glow').length)).toBe(0)
  await focusNativeWindow(d, d.page)
  await d.dragSidebarClosed()
  await expect(d.page.locator('.sidebar-notice')).toHaveCount(0)
  expect(await readFile(plist, 'utf8')).toBe(raw)
})

test('Switch previews Mini Player placement and opens a call in the imported corner at the site’s requested size', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Floating windows')
  writeArcFolder(root)
  const position = (corner: string) =>
    Buffer.from(JSON.stringify({ screen: { _0: { [corner]: {} }, _1: [480, 270], _2: 0 } })).toString(
      'base64',
    )
  const plist = join(root, 'company.thebrowser.Browser.plist')
  const raw =
    '<plist version="1.0"><dict><key>LastVideoPIPPosition</key><data>' +
    position('bottomLeft') +
    '</data><key>currentAppIconName</key><string>arc.schoolbook</string><key>LastDocumentPIPPosition</key><data>' +
    position('topLeft') +
    '</data></dict></plist>'
  await writeFile(plist, raw)
  await folderPicker(d, root)
  const p = d.page
  await d.beginSetup()
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await expect(dialog.getByText('Choose your Profiles')).toBeVisible()
  await button(d, 'Continue').click()
  const pref = dialog.getByRole('checkbox', { name: /Arc preferences/ })
  if (!(await pref.isChecked())) await pref.check()
  const summary = dialog.locator('summary').filter({ hasText: 'Arc preferences to apply' })
  await summary.click()
  await expect(dialog.getByText('App icon · Schoolbook')).toBeVisible()
  expect((await d.snapshot()).settings.icon).toBe(0)
  await expect(dialog.getByText('Mini Video Player · Bottom left · 480 × 270 pt')).toBeVisible()
  await expect(dialog.getByText('Floating call window · Top left · 480 × 270 pt')).toBeVisible()
  expect((await d.snapshot()).settings.videoPosition).toBeUndefined()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  expect(await readFile(plist, 'utf8')).toBe(raw)
  expect((await d.snapshot()).settings.icon).toBe(5)
  expect((await d.snapshot()).settings.videoPosition).toMatchObject({
    kind: 'corner',
    corner: 'bottomLeft',
  })
  await d.restart()
  expect((await d.snapshot()).settings.icon).toBe(5)
  expect((await d.snapshot()).settings.documentPosition).toMatchObject({
    kind: 'corner',
    corner: 'topLeft',
  })
  await d.open()
  await d.ready('Hotel de Russie')
  const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const [panel] = await Promise.all([
    d.app.waitForEvent('window', {
      predicate: async (w) => {
        await w.waitForURL(/document-picture\.html/, { timeout: 7000 })
        return true
      },
    }),
    d.guest('documentPictureInPicture.requestWindow({width:360,height:210}).then(()=>true)'),
  ])
  const holder = await d.app.browserWindow(panel)
  try {
    await expect
      .poll(() => holder.evaluate((w) => w.getBounds()))
      .toEqual({ x: area.x + 10, y: area.y + 10, width: 360, height: 242 })
  } finally {
    await holder.dispose()
  }
})

test('Switch previews the custom search destination by Profile and applies only the reviewed choice', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'User Data/Profile 2/Preferences')
  const prefs = JSON.parse(await readFile(file, 'utf8'))
  const url =
    'https://work.example/search?q={searchTerms?}&lang={language}&enc={inputEncoding}&n={count}&p={startPage}'
  prefs.default_search_provider_data.template_url_data = { url }
  const keywords = new DatabaseSync(join(root, 'User Data/Profile 2/Web Data'))
  try {
    keywords.prepare("UPDATE keywords SET url=? WHERE keyword='work'").run(url)
    keywords.exec('ALTER TABLE keywords ADD COLUMN safe_for_autoreplace INTEGER')
    const add = keywords.prepare('INSERT INTO keywords VALUES(?,?,?,?,?)')
    add.run('Mountain', 'mtn', '{google:baseURL}search?q={searchTerms}&{google:RLZ}', 1, 0)
    add.run('Not Bing', 'fake', 'https://unrelated.test/?q={searchTerms}', 3, 0)
    add.run('Microsoft Bing', 'bing.com', 'https://www.bing.com/search?q={searchTerms}', 3, 1)
    for (let n = 0; n < 41; n++)
      add.run('Saved page', 'save-' + n, 'https://page.example/private-' + n + '?token=secret', 0, 0)
  } finally {
    keywords.close()
  }
  const locale = await d.app.evaluate(({ app }) => app.getLocale())
  const source = JSON.stringify(prefs)
  await writeFile(file, source)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const select = dialog.getByRole('checkbox', {
    name: /Use https:\/\/work\.example for searches in Studio/,
  })
  const category = dialog.getByRole('checkbox', { name: /Profile preferences/ })
  await expect(select).toBeVisible()
  await expect(select).not.toBeChecked()
  const review = dialog
    .locator('details')
    .filter({ has: d.page.locator('summary').filter({ hasText: 'Site Search shortcuts' }) })
  await review.locator('summary').click()
  await expect(review.getByRole('checkbox')).toHaveCount(40)
  await review.getByRole('button', { name: 'Show more shortcuts' }).click()
  await expect(review.getByRole('checkbox')).toHaveCount(42)
  await expect(review).not.toContainText('private-')
  await expect(review).not.toContainText('secret')
  const filter = review.getByRole('searchbox')
  await filter.fill('work.example')
  await review.getByRole('button', { name: 'Keep matching shortcuts inactive (1)' }).click()
  const engine = review.getByRole('checkbox', { name: /work\.example/ })
  await expect(engine).not.toBeChecked()
  await select.click()
  await expect(select).toBeChecked()
  await expect(engine).toBeChecked()
  await expect(engine).toBeDisabled()
  await expect(engine).toContainText('Default search engine')
  await filter.fill('page.example')
  await review.getByRole('button', { name: 'Keep matching shortcuts inactive (41)' }).click()
  await expect(review.locator('summary')).toContainText('1 active · 41 inactive')
  await review.getByRole('button', { name: /Restore Arc’s choices/ }).click()
  await expect(review.locator('summary')).toContainText('42 active · 0 inactive')
  await review.getByRole('checkbox').first().click()
  await category.click()
  await expect(review).toHaveCount(0)
  await expect(select).toHaveCount(0)
  await category.click()
  await expect(select).not.toBeChecked()
  await expect(review.locator('summary')).toContainText('42 active · 0 inactive')
  await select.click()
  await d.snap(info.outputPath('switch-engine.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog.getByText(/Searches in this Profile were set to open/)).toContainText(
    'https://work.example',
  )
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const [home, studio] = (await d.snapshot()).profiles
  expect(home.defaultSearchId).toBeUndefined()
  expect(home.engineAliases).toBeUndefined()
  expect(studio.engineAliases).toEqual({ Google: { name: 'Mountain', keyword: 'mtn' } })
  expect(studio.searches.filter((s) => s.template.includes('work.example'))).toHaveLength(1)
  expect(studio.searches.find((s) => s.id === studio.defaultSearchId)).toMatchObject({
    keyword: 'work',
    template: 'https://work.example/search?q=%s&lang=' + locale + '&enc=UTF-8&n=10&p=1',
  })
  expect(await readFile(file, 'utf8')).toBe(source)
})

test('the switch keeps only reviewed Boost JavaScript drafts and enabling a style never runs the draft', async ({
  desktop: d,
}, info) => {
  test.setTimeout(110_000)
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const source = join(root, 'StorableBoostsData.json')
  const host = new URL(d.url).hostname
  const text = 'document.body.dataset.exampleColor = "indigo"'
  const original = JSON.stringify({
    boostData: [
      { value: 'blue' },
      {
        profile: 'Default',
        hostPattern: host,
        title: 'Color sample',
        data: { css: 'p{color:#109}', js: text },
      },
      { value: 'purple' },
      {
        profile: 'Default',
        hostPattern: 'another.example',
        title: 'Private sample',
        data: { js: 'document.title="Unselected"' },
      },
    ],
  })
  await writeFile(source, original)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  const dialog = modal(d)
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const category = dialog.getByRole('checkbox', { name: /^Boost JavaScript drafts/ })
  await expect(category).not.toBeChecked()
  const show = dialog.locator('summary').filter({ hasText: 'Review JavaScript drafts · Home' })
  await expect(show).toHaveCount(0)
  await category.click()
  await show.click()
  const row = dialog.getByRole('checkbox', { name: /Color sample/ })
  await expect(row).not.toBeChecked()
  await expect(dialog).not.toContainText('exampleColor')
  await row.click()
  await expect(show).toContainText('1 of 2')
  await category.click()
  await category.click()
  await show.click()
  await expect(row).not.toBeChecked()
  await row.click()
  await expect(dialog.getByRole('checkbox', { name: /Private sample/ })).not.toBeChecked()
  await expect(row).toBeChecked()
  await expect(show).toContainText('1 of 2')
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await d.snap(info.outputPath('switch-boost-drafts.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog).not.toContainText('exampleColor')
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const read = async () => (await d.snapshot()).boosts
  const drafts = await read()
  expect(drafts).toHaveLength(1)
  expect(drafts[0]).toMatchObject({
    name: 'Color sample',
    host,
    enabled: false,
    js: '',
    jsEnabled: false,
    scriptDraft: { text, host },
  })
  expect(await readFile(source, 'utf8')).toBe(original)
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:1' }))
  await expect(d.page.getByRole('button', { name: 'Switch to Fieldwork' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const ran = () => d.guest('document.body.dataset.exampleColor')
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  await p.getByRole('switch', { name: 'Color sample' }).click()
  await expect.poll(async () => (await read())[0].enabled).toBe(true)
  expect(await ran()).toBeUndefined()
  await p.getByRole('button', { name: 'Edit Color sample' }).click()
  const editor = p.getByRole('dialog', { name: 'Boost Editor' })
  await editor.getByRole('button', { name: 'Code', exact: true }).click()
  await editor.getByRole('tab', { name: 'JS', exact: true }).click()
  await expect(editor.getByText('Imported draft · Off')).toBeVisible()
  await expect(editor.locator('.view-lines')).toContainText('exampleColor')
  await d.snap(info.outputPath('boost-draft.png'))
  const review = editor.getByRole('button', { name: 'Review Script…' })
  await review.click()
  await expect(editor.getByRole('alertdialog')).toContainText(new URL(d.url).origin)
  await editor.getByRole('button', { name: 'Cancel' }).click()
  expect(await ran()).toBeUndefined()
  expect((await read())[0].js).toBe('')
  await review.click()
  await editor.getByRole('button', { name: 'Save and Run' }).click()
  await expect.poll(ran).toBe('indigo')
  const [approved] = await read()
  expect(approved.scriptDraft).toBeUndefined()
  expect(approved.jsOrigin).toBe(new URL(d.url).origin)
  expect(approved.jsEnabled).toBe(true)
  expect(approved.js).toBe(text)
  expect(await readFile(source, 'utf8')).toBe(original)
})

test('personal Boost CSS drafts survive the switch but only affect the origin approved in the editor', async ({
  desktop: d,
}, info) => {
  test.setTimeout(110_000)
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const source = join(root, 'StorableBoostsData.json')
  const host = new URL(d.url).hostname
  const css =
    '/* personal layout */\n@media (min-width: 100px) {\n  h1 { letter-spacing: 13px !important; }\n}'
  const js = 'document.body.dataset.exampleColor = "indigo"'
  const original = JSON.stringify({
    boostData: [
      { value: 'blue' },
      { profile: 'Default', hostPattern: host, title: 'Typography', data: { css, js } },
      { value: 'red' },
      {
        profile: 'Default',
        hostPattern: host,
        title: 'Alternative',
        data: { css: 'nav{display:none}' },
      },
    ],
  })
  await writeFile(source, original)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  const dialog = modal(d)
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  for (const language of ['CSS', 'JavaScript']) {
    const category = dialog.getByRole('checkbox', { name: new RegExp('^Boost ' + language + ' drafts') })
    await expect(category).not.toBeChecked()
    await category.click()
    const summary = dialog
      .locator('summary')
      .filter({ hasText: 'Review ' + language + ' drafts · Home' })
    await summary.click()
    const choice = dialog.getByRole('checkbox', { name: new RegExp('Typography.*' + language) })
    await expect(choice).not.toBeChecked()
    await expect(dialog).not.toContainText('exampleColor')
    await expect(dialog).not.toContainText('personal layout')
    await choice.click()
    await expect(summary).toContainText(language === 'CSS' ? '1 of 2' : '1 of 1')
  }
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const read = async () => (await d.snapshot()).boosts
  const drafts = await read()
  expect(drafts).toHaveLength(1)
  expect(drafts[0]).toMatchObject({
    name: 'Typography',
    host,
    enabled: false,
    js: '',
    css: '',
    scriptDraft: { text: js, host },
    styleDraft: { text: css, host },
  })
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:1' }))
  await expect(d.page.getByRole('button', { name: 'Switch to Fieldwork' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const spacing = () => d.guest('getComputedStyle(document.querySelector("h1")).letterSpacing')
  const before = await spacing()
  expect(before).not.toBe('13px')
  await p.locator('.sidebar .address').hover()
  await p.locator('.sidebar .site-trigger').click()
  await p.getByRole('switch', { name: 'Typography' }).click()
  await expect.poll(async () => (await read())[0].enabled).toBe(true)
  await p.getByRole('button', { name: 'Edit Typography' }).click()
  const editor = p.getByRole('dialog', { name: 'Boost Editor' })
  await editor.getByRole('button', { name: 'Code', exact: true }).click()
  await expect(editor.locator('.view-lines')).toContainText('letter-spacing')
  await expect(editor.getByText('Imported draft · Off')).toBeVisible()
  expect(await spacing()).toBe(before)
  const review = editor.getByRole('button', { name: 'Review CSS…' })
  await review.click()
  const prompt = editor.getByRole('alertdialog')
  await expect(prompt).toContainText(new URL(d.url).origin)
  await expect(prompt).toContainText('load images')
  await d.snap(info.outputPath('boost-css-draft.png'))
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  expect((await read())[0].css).toBe('')
  expect(await spacing()).toBe(before)
  await review.click()
  await prompt.getByRole('button', { name: 'Apply CSS' }).click()
  await expect.poll(spacing).toBe('13px')
  const [approved] = await read()
  expect(approved.styleDraft).toBeUndefined()
  expect(approved.cssOrigin).toBe(new URL(d.url).origin)
  expect(approved.css).toBe(css)
  expect(approved.scriptDraft?.text).toBe(js)
  expect(approved.js).toBe('')
  expect(await d.guest('document.body.dataset.exampleColor')).toBeUndefined()
  await editor.getByRole('button', { name: 'Back' }).click()
  await editor.getByLabel('Done', { exact: true }).click()
  await d.restart()
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Other origin</title><h1>Other origin</h1>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.open('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/')
    await d.ready('Other origin')
    expect(await spacing()).not.toBe('13px')
    await d.open(d.url + '?approved')
    await d.ready('A postcard from Rome')
    await expect.poll(spacing).toBe('13px')
    expect(await d.guest('document.body.dataset.exampleColor')).toBeUndefined()
  } finally {
    server.closeAllConnections()
    server.close()
  }
  expect(await readFile(source, 'utf8')).toBe(original)
})

test('shared Boost drafts clear on Profile changes and can move by themselves', async ({
  desktop: d,
}, info) => {
  test.setTimeout(110_000)
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const cache = join(root, 'Boosts')
  boostFolder(cache, new URL(d.url).hostname)
  const original = await readFile(join(cache, '000004.log'))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  const dialog = modal(d)
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await dialog.getByRole('checkbox', { name: /^Boosts/ }).click()
  const target = dialog.getByLabel('Profile for cached Boosts')
  await expect(target).toHaveCount(0)
  await dialog.getByRole('checkbox', { name: /^Boost JavaScript drafts/ }).click()
  const summary = dialog
    .locator('summary')
    .filter({ hasText: 'Review JavaScript drafts · Shared Boosts' })
  await summary.click()
  const row = dialog.getByRole('checkbox', { name: /No usable design/ })
  await expect(row).not.toBeChecked()
  await expect(dialog).not.toContainText('not imported')
  await row.click()
  await expect(summary).toContainText('1 of 1')
  await expect(summary).toContainText('Home')
  await target.selectOption({ label: 'Studio · Profile 2' })
  await expect(summary).toContainText('0 of 1')
  await expect(summary).toContainText('Studio')
  await expect(row).not.toBeChecked()
  await row.click()
  await expect(row).toBeChecked()
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await d.snap(info.outputPath('switch-shared-boost-draft.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog).not.toContainText('not imported')
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const data = await d.snapshot()
  expect(data.boosts).toHaveLength(1)
  expect(data.boosts[0]).toMatchObject({
    name: 'No usable design',
    profileId: data.profiles[1].id,
    enabled: false,
    css: '',
    js: '',
    jsEnabled: false,
    scriptDraft: { text: 'not imported' },
  })
  expect(await readFile(join(cache, '000004.log'))).toEqual(original)
})

test('an Arc switch lets me choose a Profile for cached Boosts and turn one on after restart', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const cache = join(root, 'Boosts')
  boostFolder(cache, new URL(d.url).hostname)
  const original = await readFile(join(cache, '000004.log'))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  const dialog = modal(d)
  const cached = dialog.getByRole('checkbox', { name: 'Include cached Boost designs' })
  await expect(cached).toBeChecked()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const target = dialog.getByLabel('Profile for cached Boosts')
  await expect(target.locator('option:checked')).toHaveText('Home · Default')
  await target.selectOption({ label: 'Studio · Profile 2' })
  const take = dialog.getByRole('checkbox', { name: /^Boosts/ })
  await take.click()
  await expect(target).toHaveCount(0)
  await take.click()
  await expect(target.locator('option:checked')).toHaveText('Studio · Profile 2')
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await d.snap(info.outputPath('switch-boosts.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const data = await d.snapshot()
  expect(data.boosts.map((b) => b.name).sort()).toEqual(['Library', 'Paperback', 'Reading mode'])
  expect(data.boosts.find((b) => b.name === 'Paperback')).toMatchObject({
    profileId: data.profiles[1].id,
    enabled: false,
    js: '',
    jsEnabled: false,
    size: 125,
    hidden: ['#promo'],
  })
  expect(await readFile(join(cache, '000004.log'))).toEqual(original)
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:2' }))
  await expect(d.page.getByRole('button', { name: 'Switch to Client work' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(() => {
    const p = document.createElement('p')
    p.id='promo'
    p.textContent='Paperback'
    document.body.append(p)
  })()`)
  const hidden = () => d.guest('getComputedStyle(document.getElementById("promo")).display')
  expect(await hidden()).toBe('block')
  await d.page.locator('.sidebar .address').hover()
  await d.page.locator('.sidebar .site-trigger').click()
  await d.page.getByRole('switch', { name: 'Paperback' }).click()
  await expect.poll(hidden).toBe('none')
  await expect.poll(() => d.guest('getComputedStyle(document.body).fontFamily')).toMatch(/Georgia/)
  expect(await d.guest('getComputedStyle(document.body).textTransform')).toBe('uppercase')
})

test('Back and Forward from an Arc switch work on the page and across restart', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addTabVisits(root, d.url, d.url + 'fr', d.url + 'feed')
  const file = join(root, 'StorableSessionRestorationData.json')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  saved.mapping.keysToValues[0].browser.contextID = {
    contextType: { normal: {} },
    profile: { initial: {} },
  }
  await writeFile(file, JSON.stringify(saved))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const stored = dialog.getByRole('checkbox', { name: /Back and Forward/ })
  const history = dialog.getByRole('checkbox', { name: /Browsing history/ })
  await expect(stored).toBeChecked()
  await history.click()
  await expect(stored).toHaveCount(0)
  await history.click()
  await expect(stored).toBeChecked()
  await stored.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-navigation.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  // Two visits to this address started from the same first page (one
  // was Back). Destination visit IDs are independent of Arc's row IDs.
  const storedHistory = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
  try {
    const result = storedHistory
      .prepare('SELECT url,fromURL FROM visitReferrals WHERE url=? OR url=? ORDER BY visited')
      .all(d.url, d.url + 'feed')
    expect(result).toEqual([
      { url: d.url, fromURL: d.url + 'fr' },
      { url: d.url + 'feed', fromURL: d.url },
      { url: d.url, fromURL: d.url + 'fr' },
    ])
  } finally {
    storedHistory.close()
  }
  await d.page.locator('.today .side-row.tab').filter({ hasText: 'Journal parent' }).click()
  await d.ready('Hotel de Russie')
  const go = (name: string) => d.page.getByRole('button', { name, exact: true }).first()
  await expect(go('Back')).toBeEnabled()
  await expect(go('Forward')).toBeEnabled()
  await go('Forward').click()
  await d.ready('Reading list')
  await go('Back').click()
  await d.ready('Hotel de Russie')
  await d.restart()
  await d.ready('Hotel de Russie')
  await go('Back').click()
  await d.ready('Jardin de Paris')
  await go('Forward').click()
  await d.ready('Hotel de Russie')
})

test('Switch restores server redirect destinations without opening the intermediate links', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Redirects')
  writeArcFolder(root)
  addTabVisits(root, d.url, d.url + 'fr', d.url + 'feed', { redirects: true })
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await expect(modal(d).getByRole('checkbox', { name: /Back and Forward/ })).toBeChecked()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await expect(modal(d)).toHaveCount(0)

  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
  try {
    expect(db.prepare("SELECT url FROM history WHERE url LIKE '%/intermediate-%'").all()).toEqual([])
    expect(
      db
        .prepare('SELECT url FROM history WHERE url IN (?,?,?) ORDER BY url')
        .all(d.url, d.url + 'fr', d.url + 'feed')
        .map((r) => r.url),
    ).toEqual([d.url, d.url + 'feed', d.url + 'fr'])
  } finally {
    db.close()
  }

  await d.page.locator('.today .side-row.tab').filter({ hasText: 'Journal parent' }).click()
  await d.ready('Hotel de Russie')
  const go = (name: string) => d.page.getByRole('button', { name, exact: true }).first()
  await expect(go('Back')).toBeEnabled()
  await expect(go('Forward')).toBeEnabled()
  await go('Back').click()
  await d.ready('Jardin de Paris')
  await expect(go('Back')).toBeDisabled()
  await go('Forward').click()
  await d.ready('Hotel de Russie')
  await d.restart()
  await d.ready('Hotel de Russie')
  await go('Forward').click()
  await d.ready('Reading list')
  await expect(go('Forward')).toBeDisabled()
  await go('Back').click()
  await d.ready('Hotel de Russie')
})

test('Switch can resume a reviewed Favorite, keep its forward page, and reset to the original after restart', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const section = d.url + 'fr#roses'
  addPinVisits(root, d.url, section, d.url + 'feed')
  const { saved, historyIcon } = addWebsiteIcons(root)
  const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
  try {
    db.prepare('INSERT INTO icon_mapping VALUES(?,2)').run(d.url)
    db.prepare('INSERT INTO icon_mapping VALUES(?,1)').run(d.url + 'fr')
  } finally {
    db.close()
  }
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const review = dialog.locator('.switch-resume summary')
  const history = dialog.getByRole('checkbox', { name: /Browsing history/ })
  const navigation = dialog.getByRole('checkbox', { name: /Back and Forward/ })
  const pin = dialog.getByRole('checkbox', { name: /My Journal/ })
  await expect(navigation).toContainText('1 of 2')
  await expect(dialog.getByText(section, { exact: true })).toHaveCount(0)
  await review.click()
  await expect(pin).toHaveAttribute('aria-checked', 'false')
  await expect(pin).toContainText('Saved ' + d.url)
  await expect(pin).toContainText('Resume at ' + section)
  await expect(pin).toContainText('Back 1 · Forward 1')
  await pin.click()
  await expect(navigation).toContainText('2 of 2')
  await history.click()
  await expect(review).toHaveCount(0)
  await history.click()
  await review.click()
  await expect(pin).toHaveAttribute('aria-checked', 'false')
  await pin.click()
  await expect(navigation).toContainText('2 of 2')
  await pin.scrollIntoViewIfNeeded()
  await expect(dialog.getByRole('heading', { name: 'Choose what comes over' })).toBeInViewport({
    ratio: 1,
  })
  await expect(pin).toBeInViewport({ ratio: 1 })
  await d.snap(info.outputPath('switch-pin-visits.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  const favorite = async () => {
    const data = await d.snapshot()
    return data.items[data.profiles[0].favorites[0]]
  }
  await expect.poll(favorite).toMatchObject({
    name: 'My Journal',
    sleeping: true,
    pages: [{ url: section, favicon: historyIcon, home: { url: d.url, favicon: saved } }],
  })
  await d.page.locator('.favorite').first().click()
  await d.ready('Jardin de Paris')
  const go = (name: string) => d.page.getByRole('button', { name, exact: true }).first()
  await expect(go('Back')).toBeEnabled()
  await go('Forward').click()
  await d.ready('Reading list')
  await go('Back').click()
  await d.ready('Jardin de Paris')
  await d.restart()
  await d.ready('Jardin de Paris')
  expect(await d.guest('location.hash')).toBe('#roses')
  await d.page.evaluate(() => window.arc.request('command', { id: 'reset' }))
  await d.ready('Hotel de Russie')
  await expect
    .poll(favorite)
    .toMatchObject({ name: 'My Journal', pages: [{ url: d.url, home: { url: d.url } }] })
})

test('Switch keeps pin choices across review pages and clears them when their Profile is removed', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addReadingPins(root, 9)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const list = dialog.locator('.switch-resume')
  const review = list.locator('summary')
  const pins = list.getByRole('checkbox')
  await expect(review).toContainText('0 of 10')
  await review.click()
  await expect(pins).toHaveCount(8)
  await expect(pins.first()).toContainText('Reading')
  await pins.first().click()
  await list.getByRole('button', { name: 'Next' }).click()
  await expect(pins).toHaveCount(2)
  await expect(pins.last()).toContainText('Favorites')
  await expect(pins.first()).toBeFocused()
  await expect(pins.first()).toBeInViewport({ ratio: 1 })
  await pins.last().click()
  await expect(review).toContainText('2 of 10')
  await expect(dialog.getByRole('heading', { name: 'Choose what comes over' })).toBeInViewport({
    ratio: 1,
  })
  await expect(pins.last()).toBeInViewport({ ratio: 1 })
  await expect(list.getByRole('button', { name: 'Previous' })).toBeInViewport({ ratio: 1 })
  await d.snap(info.outputPath('switch-pin-visits-many.png'))
  await list.getByRole('button', { name: 'Previous' }).press('Enter')
  await expect(pins).toHaveCount(8)
  await expect(pins.first()).toBeFocused()
  await expect(pins.first()).toBeInViewport({ ratio: 1 })
  await expect(pins.first()).toBeChecked()
  await button(d, 'Back').click()
  const home = dialog.getByRole('checkbox', { name: /Home/ })
  await home.click()
  await button(d, 'Continue').click()
  await expect(review).toHaveCount(0)
  await button(d, 'Back').click()
  await home.click()
  await button(d, 'Continue').click()
  await expect(review).toContainText('0 of 10')
})

test('Switch counts links between visits only for the selected Profile and finishes at the end of the last batch', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Linked History')
  writeArcFolder(root, 1024)
  const file = new DatabaseSync(join(root, 'User Data', 'Default', 'History'))
  try {
    file.exec(`
      ALTER TABLE visits ADD COLUMN from_visit INTEGER;
      UPDATE visits SET from_visit=1 WHERE id=5;
      UPDATE visits SET from_visit=5 WHERE id=6;
      UPDATE visits SET from_visit=6 WHERE id>13;`)
  } finally {
    file.close()
  }
  await folderPicker(d, root)
  const { result, samples } = await d.page.evaluate(async () => {
    const chosen = await window.arc.request('switchArc', { op: 'choose' })
    if (chosen.stage !== 'chosen') throw Error('Missing fixture')
    const { ticket } = chosen
    const review = await window.arc.request('switchArc', { op: 'inspect', ticket })
    if (review.stage !== 'review') throw Error('Missing preview')
    const profile = review.preview.profiles.find((p) => p.directory === 'Default')!
    const samples: { step: number; total: number; label: string }[] = []
    const off = window.arc.on('switchProgress', (p) => {
      if (p.ticket === ticket && p.stage === 'copying') samples.push(p)
    })
    try {
      const result = await window.arc.request('switchArc', {
        op: 'apply',
        choice: { ticket, profiles: [profile.id], categories: ['history'], reopen: false },
      })
      return { result, samples }
    } finally {
      off()
    }
  })
  expect(result).toMatchObject({ stage: 'done', report: { counts: { history: 1028 } } })
  expect(samples[0].label).toContain('Copying visits')
  const firstLink = samples.find((p) => p.label.includes('Connecting visits'))!
  expect(firstLink.step).toBeGreaterThan(1028)
  expect(firstLink.step).toBeLessThan(2054)
  expect(samples.at(-1)).toMatchObject({ step: 2054, total: 2054 })
  for (const [i, p] of samples.entries()) {
    expect(p.total).toBe(2054)
    if (i > 0) expect(p.step).toBeGreaterThan(samples[i - 1].step)
  }
})

test('Stop during a large switch waits for rollback before an immediate second picker can import', async ({
  desktop: d,
}) => {
  await d.skip()
  const before = await d.snapshot()
  const root = join(d.profile, 'Large Arc Copy')
  writeArcFolder(root, 60000)
  await folderPicker(d, root)
  const restart = await d.page.evaluate(async () => {
    const chosen = await window.arc.request('switchArc', { op: 'choose' })
    if (chosen.stage !== 'chosen') throw Error('Missing fixture')
    const { ticket } = chosen
    const review = await window.arc.request('switchArc', { op: 'inspect', ticket })
    if (review.stage !== 'review') throw Error('Missing preview')
    const profiles = review.preview.profiles.map((p) => p.id)
    const stop = async () => {
      const cancel = window.arc.request('switchArc', { op: 'cancel', ticket })
      const retry = window.arc.request('switchArc', { op: 'choose' })
      return Promise.all([cancel, retry])
    }
    let pending: ReturnType<typeof stop> | undefined
    const off = window.arc.on('switchProgress', (p) => {
      if (!pending && p.ticket === ticket && p.stage === 'copying' && p.step >= 5000) pending = stop()
    })
    try {
      const first = await window.arc.request('switchArc', {
        op: 'apply',
        choice: { profiles, ticket, categories: ['history'], reopen: false },
      })
      return { first, next: await pending }
    } finally {
      off()
    }
  })
  expect(restart.first.stage).toBe('cancelled')
  expect(restart.next).toMatchObject([{ stage: 'cancelled' }, { stage: 'chosen' }])
  expect((await d.snapshot()).profiles).toEqual(before.profiles)
  expect(await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))).toEqual({
    stage: 'empty',
  })
  const chosen = restart.next![1]
  if (chosen.stage !== 'chosen') throw Error('Missing retry')
  const report = await d.page.evaluate(async (ticket) => {
    const retry = await window.arc.request('switchArc', { op: 'inspect', ticket })
    if (retry.stage !== 'review') throw Error('Missing second preview')
    return window.arc.request('switchArc', {
      op: 'apply',
      choice: {
        ticket,
        profiles: retry.preview.profiles.map((p) => p.id),
        categories: ['history'],
        reopen: false,
      },
    })
  }, chosen.ticket)
  expect(report).toMatchObject({ stage: 'done', report: { counts: { history: 60004 } } })
  expect((await d.snapshot()).profiles).toHaveLength(before.profiles.length + 2)
})

test('Switch restores the calendar choices of a sleeping Favorite without opening a service', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addCalendarFixture(root)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const choices = dialog.getByRole('checkbox', { name: /Live Calendar settings/ })
  const services = dialog.getByRole('checkbox', { name: /Mail and calendar previews/ })
  await expect(choices).toBeChecked()
  await expect(services).not.toBeChecked()
  await services.click()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await dialog.getByText('What was copied').click()
  await expect(dialog.locator('details > div').filter({ hasText: /Home · Default/ })).toContainText(
    'Live Calendar settings (1)',
  )
  await button(d, 'Done').click()
  const favorite = async () => {
    const data = await d.snapshot()
    return data.items[data.profiles[0].favorites[0]]
  }
  await expect
    .poll(favorite)
    .toMatchObject({ sleeping: true, calendar: { hover: false, countdown: false, lead: 5 } })
  await d.restart()
  const data = await d.snapshot()
  expect(data.settings.googleCalendarPreview).toBe(true)
  expect(data.settings.notionCalendarPreview).toBe(true)
  expect(data.settings.outlookCalendarPreview).toBe(false)
  // The saved window opens on Client work, which uses the Outlook pin.
  await d.page.locator('.space-dot').first().click()
  const tile = d.page.locator('.favorite[data-item="' + data.profiles[0].favorites[0] + '"]')
  await pick(d, tile, ['Live Calendar', 'Show Time to Next Meeting'])
  await expect
    .poll(favorite)
    .toMatchObject({ sleeping: true, calendar: { hover: false, countdown: true, lead: 5 } })
  await pick(d, tile, ['Live Calendar', 'Show Next Meeting Link', 'Two Minutes Before'])
  await expect.poll(favorite).toMatchObject({ sleeping: true, calendar: { lead: 2 } })
  expect((await d.snapshot()).profiles[1].favorites).toHaveLength(1)
})

test('Switch restores the last Library page without granting media access, then remembers a new choice after relaunch', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const photos = join(d.profile, 'Documents')
  await mkdir(photos, { recursive: true })
  const hidden = join(photos, 'First proof.png')
  await writeFile(hidden, pixel)
  await writeFile(join(photos, 'Chosen proof.png'), pixel)
  const excluded = JSON.stringify({
    ignoredFilePaths: [hidden],
    ignoredDirectoryPaths: [join(d.profile, 'Screenshots')],
  })
  await writeFile(join(root, 'IgnoredPaths.json'), excluded)
  await writeFile(
    join(root, 'StorableLibrary.json'),
    JSON.stringify({
      lastSelectedHomePage: 'screenshotsAndCaptures',
      preferences: {
        badgingPreferences: {
          dataSourcePreferences: [
            'desktop',
            false,
            'screenshot',
            true,
            'capture',
            false,
            'download',
            true,
          ],
        },
      },
      folderToPermissions: { downloads: true },
      hasEnabledMedia: true,
    }),
  )
  await folderPicker(d, root)
  const p = d.page
  await d.beginSetup()
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  await expect(dialog.getByRole('checkbox', { name: /Arc preferences/ })).toBeChecked()
  await dialog.locator('summary').filter({ hasText: 'Arc preferences to apply' }).click()
  await expect(dialog.getByText('Last Library page · Media', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Hidden files and folders · 2', { exact: true })).toBeVisible()
  await expect(dialog.getByText('First proof.png', { exact: false })).toHaveCount(0)
  await expect(
    dialog.getByText('Hide in Library · Desktop, Arc Captures', { exact: true }),
  ).toBeVisible()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  const open = () => d.page.getByRole('button', { name: 'Library', exact: true }).click()
  const tile = (name: string) =>
    d.page.locator('.library-rail').getByRole('button', { name, exact: true })
  await open()
  await expect(tile('Media')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.getByText('Your Media in the Library')).toBeVisible()
  const sources = () => d.page.evaluate(() => window.arc.request('libraryMedia', { op: 'read' }))
  expect(await sources()).toMatchObject({
    enabled: false,
    sources: ['documents', 'screenshots', 'downloads'],
    files: [],
    hidden: 2,
  })
  await pick(d, tile('Media'), ['Arc Captures'])
  await expect.poll(async () => (await sources()).sources).toContain('captures')
  await tile('Easels').click()
  await expect(tile('Easels')).toHaveAttribute('aria-pressed', 'true')
  await d.restart()
  await open()
  await expect(tile('Easels')).toHaveAttribute('aria-pressed', 'true')
  await tile('Media').click()
  await expect(d.page.getByText('Your Media in the Library')).toBeVisible()
  expect(await sources()).toMatchObject({
    enabled: false,
    sources: ['documents', 'screenshots', 'captures', 'downloads'],
    files: [],
    hidden: 2,
  })
  expect(await readFile(join(d.profile, 'Media.json'), 'utf8')).not.toContain('First proof')
  await d.page.locator('.show-media').click()
  const photosShown = d.page.locator('.capture-tile[data-source="documents"]')
  await expect(photosShown).toHaveCount(1)
  await expect(photosShown).toHaveAttribute('title', 'Chosen proof.png')
  await pick(d, tile('Media'), ['Show Hidden Media'])
  await expect(photosShown).toHaveCount(2)
  expect(await readFile(hidden)).toEqual(pixel)
  expect(await readFile(join(root, 'IgnoredPaths.json'), 'utf8')).toBe(excluded)
})

test('Switch previews Portrait Capture controls and restores them in the capture popover after restart', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const plist = join(root, 'company.thebrowser.Browser.plist')
  const raw = `<plist version="1.0"><dict>
    <key>portraitCaptureBackground</key><integer>1</integer>
    <key>portraitCaptureColorPercentage</key><real>0.225</real>
    <key>portraitCaptureHidesWatermark</key><true/>
    <key>captureShortcutLastSeen</key><date>2025-03-19T13:22:05Z</date>
  </dict></plist>`
  await writeFile(plist, raw)
  await folderPicker(d, root)
  const p = d.page
  await d.beginSetup()
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  await dialog.locator('summary').filter({ hasText: 'Arc preferences to apply' }).click()
  await expect(
    dialog.getByText('Portrait Capture · Custom Color, Color slider 22.5%, Watermark off', {
      exact: true,
    }),
  ).toBeVisible()
  await expect(dialog.getByText('Capture gesture hint · Already shown')).toBeVisible()
  expect((await d.snapshot()).settings.captureHintSeen).toBe(false)
  expect((await d.snapshot()).settings.portrait.watermark).toBe(true)
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  expect((await d.snapshot()).settings.portrait).toEqual({
    mode: 'color',
    value: 0.225,
    watermark: false,
  })
  expect(await readFile(plist, 'utf8')).toBe(raw)
  await d.open()
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).settings.captureHintSeen).toBe(true)
  await applicationAction(d, 'capture')
  await expect(d.page.locator('.cap-instructions')).toBeVisible()
  await expect(d.page.locator('.cap-hint')).toHaveCount(0)
  await d.page.keyboard.press('Escape')
  await expect(d.page.locator('.cap-instructions')).toHaveCount(0)
  await applicationAction(d, 'portrait')
  const portrait = d.page.locator('.portrait')
  await expect(portrait.getByLabel('Watermark')).toHaveAttribute('aria-pressed', 'false')
  await expect(portrait.getByLabel('Portrait Color')).toHaveValue('0.225')
  await expect(portrait.getByLabel('Use Website Color')).toHaveAttribute('aria-pressed', 'false')
  await portrait.getByLabel('Use Website Color').click()
  await expect(portrait.getByLabel('Use Website Color')).toHaveAttribute('aria-pressed', 'true')
  await expect(portrait.getByLabel('Portrait Color')).toHaveValue('0.225')
})

test('Switch searches download matches across result pages and reconnects only the filtered selection', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const count = 88
  addOlderDownloads(root, count)
  const folder = join(d.profile, 'Long set of downloads')
  await mkdir(folder)
  const db = new DatabaseSync(join(root, 'User Data/Default/History'))
  try {
    db.exec('ALTER TABLE downloads ADD COLUMN end_time INTEGER')
    db.prepare('UPDATE downloads SET end_time=?').run(chromiumTime(base))
  } finally {
    db.close()
  }
  for (let i = 1; i <= count; i++) {
    const file = join(folder, 'Study ' + i + '.pdf')
    await writeFile(file, Buffer.alloc(1300, i))
    await utimes(file, base / 1000, base / 1000)
  }
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const receipt = modal(d)
  await expect(receipt.getByText('Your Spaces are ready')).toBeVisible()
  await receipt.getByLabel('Destination Profile').selectOption({ label: 'Home · Default' })
  await folderPicker(d, folder)
  await receipt.getByRole('button', { name: /^Reconnect Downloads/ }).click()
  const files = receipt.getByRole('region', { name: 'Check these files' }).getByRole('checkbox')
  const useFolder = receipt.getByRole('checkbox', { name: /Use this folder for new downloads/ })
  await expect(files).toHaveCount(60)
  await expect(useFolder).not.toBeChecked()
  await d.snap(info.outputPath('switch-many-downloads.png'))
  await button(d, 'Show more downloads').click()
  await expect(files).toHaveCount(count)
  const search = receipt.getByLabel('Find a download')
  await d.page.keyboard.press(mod + '+f')
  await expect(search).toBeFocused()
  await expect(receipt.getByRole('search', { name: 'Find in switch' })).toHaveCount(0)
  await search.fill('STUDY 8')
  await expect(files).toHaveCount(10)
  await button(d, 'Select All Results').click()
  await expect(useFolder).not.toBeChecked()
  await expect(receipt.getByText('10 of 88 selected')).toBeVisible()
  await button(d, 'Reconnect Selected').click()
  await expect(receipt.getByRole('status')).toContainText('10 downloads reconnected')
  const rows = await d.page.evaluate(
    async () => (await window.arc.request('downloadPage', { profiles: [], query: 'Study' })).items,
  )
  const linked = rows.filter((r) => r.path)
  expect(linked).toHaveLength(10)
  expect(linked.every((r) => r.name.startsWith('Study 8') && r.arcDownload?.linked)).toBe(true)
  expect(rows.filter((r) => r.imported)).toHaveLength(78)
})

test('Switch restores only explicitly chosen bookmark backups and forgets the choice after deselection', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc bookmark backup')
  writeArcFolder(root)
  const file = join(root, 'User Data', 'Default', 'Bookmarks')
  const backup = file + '.bak'
  const original = await readFile(file, 'utf8')
  await rename(file, backup)
  await writeFile(file, '{"roots":')
  await writeFile(
    join(root, 'User Data', 'Profile 2', 'Bookmarks.bak'),
    JSON.stringify({
      roots: { bookmark_bar: { children: [{ name: 'Private draft', url: 'https://draft.example/' }] } },
    }),
  )
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const studio = dialog.getByRole('checkbox', { name: /Studio/ })
  await expect(studio).toBeChecked()
  await button(d, 'Continue').click()
  const bookmarks = dialog.getByRole('checkbox', { name: /^Bookmarks Keep links/ })
  const main = dialog.getByRole('checkbox', { name: /Recover bookmarks for .*Default/ })
  const work = dialog.getByRole('checkbox', { name: /Recover bookmarks for .*Profile 2/ })
  const pin = dialog.getByRole('checkbox', { name: /Pin a copy of my bookmarks/ })
  await expect(main).not.toBeChecked()
  await expect(work).not.toBeChecked()
  await expect(pin).toHaveCount(0)
  await expect(bookmarks).toHaveAccessibleName(/0 of 2/)
  await expect(dialog).not.toContainText('Private draft')
  await work.click()
  await expect(bookmarks).toHaveAccessibleName(/1 of 2/)
  await button(d, 'Back').click()
  await studio.click()
  await studio.click()
  await button(d, 'Continue').click()
  await expect(work).not.toBeChecked()
  await main.click()
  await expect(pin).toBeChecked()
  await bookmarks.click()
  await expect(main).toHaveCount(0)
  await bookmarks.click()
  await expect(main).not.toBeChecked()
  await main.click()
  await pin.click()
  await expect(bookmarks).toHaveAccessibleName(/1 of 2/)
  await d.snap(info.outputPath('switch-bookmark-backups.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await dialog.getByText('What was copied').click()
  await expect(dialog.getByText(/Bookmarks from Bookmarks\.bak \(1\)/)).toHaveCount(1)
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const bySpace = (name: string) =>
    d.page.getByRole('button', { name: 'Switch to ' + name, exact: true })
  await bySpace('Client work').click()
  await expect(bySpace('Client work')).toHaveAttribute('aria-pressed', 'true')
  await d.open('arc://bookmarks')
  const view = d.page.locator('.page-frame.active .web-bookmarks')
  await expect(view.getByRole('status')).toHaveText('This folder is empty')
  await bySpace('Fieldwork').click()
  await expect(bySpace('Fieldwork')).toHaveAttribute('aria-pressed', 'true')
  await d.open('arc://bookmarks')
  await expect(view.getByRole('option', { name: /Field notes/ })).toBeVisible()
  await expect(view).not.toContainText('Private draft')
  expect(await readFile(file, 'utf8')).toBe('{"roots":')
  expect(await readFile(backup, 'utf8')).toBe(original)
})

test('Switch can keep Profile bookmark folders without duplicating them in the sidebar, even without links', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Bookmarks on Mac')
  writeArcFolder(root)
  addBookmarkManagerPages(root)
  const backup = join(root, 'User Data', 'Default', 'Bookmarks')
  const original = JSON.stringify({
    roots: {
      bookmark_bar: {
        name: 'Lesezeichenleiste',
        children: [
          { id: '7618', name: 'Next trip', children: [{ id: '8391', name: 'Hotels', children: [] }] },
        ],
      },
      other: { name: 'Sonstiges', children: [{ name: 'Archive', children: [] }] },
    },
  })
  await writeFile(backup, original)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const studio = dialog.getByRole('checkbox', { name: /Studio/ })
  await expect(studio).toBeChecked()
  await studio.click()
  await button(d, 'Continue').click()
  const pin = dialog.getByRole('checkbox', { name: /Pin a copy of my bookmarks/ })
  await expect(pin).toBeChecked()
  await pin.click()
  await expect(pin).not.toBeChecked()
  await d.snap(info.outputPath('switch-bookmark-folders.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  const data = await d.snapshot()
  expect(
    Object.values(data.items).filter((item) => item.kind === 'folder' && item.name === 'Bookmarks'),
  ).toHaveLength(0)
  await d.restart()
  const view = d.page.locator('.page-frame.active .web-bookmarks')
  await d.page.locator('.side-row.tab').filter({ hasText: 'Trip bookmarks' }).click()
  await expect(view.getByRole('option', { name: 'Hotels' })).toBeVisible()
  await d.snap(info.outputPath('switch-bookmark-page.png'))
  await d.open('arc://bookmarks')
  await expect(view.getByRole('option', { name: 'Next trip' })).toBeVisible()
  await view.getByRole('option', { name: 'Next trip' }).dblclick()
  await expect(view.getByRole('option', { name: 'Hotels' })).toBeVisible()
  await view.getByRole('treeitem', { name: 'Other bookmarks' }).click()
  await expect(view.getByRole('option', { name: 'Archive' })).toBeVisible()
  expect(await readFile(backup, 'utf8')).toBe(original)
})

test('Switch restores bookmark icons offline after declining History and a pinned copy', async ({
  desktop: d,
}) => {
  const hits: string[] = []
  const server = createServer((req, res) => {
    hits.push(req.url ?? '')
    res.writeHead(204)
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const url = origin + '/notes'
    const source = join(d.profile, 'Bookmarks with icons')
    writeArcFolder(source)
    const { saved } = addWebsiteIcons(source)
    const choices = join(source, 'StorableCommandBarAdditionalRanking.json')
    const sourceChoices = JSON.parse(await readFile(choices, 'utf8'))
    sourceChoices.dataByProfile[1].queriesToSelectedArchetype['field no'] = {
      selectedAt: Math.floor(Date.now() / 1000) - 978307201,
      archetype: {
        type: 'chromiumArchetype',
        associatedValues: {
          associatedValue0: {
            type: 'chromiumBookmark',
            associatedValues: { url, title: 'Original title' },
          },
        },
      },
    }
    const originalChoices = JSON.stringify(sourceChoices)
    await writeFile(choices, originalChoices)
    const bookmarks = join(source, 'User Data', 'Default', 'Bookmarks')
    const original = (await readFile(bookmarks, 'utf8')).replace('https://notes.example/reading', url)
    await writeFile(bookmarks, original)
    const icons = new DatabaseSync(join(source, 'User Data', 'Default', 'Favicons'))
    icons
      .prepare('UPDATE icon_mapping SET page_url=? WHERE page_url=?')
      .run(url, 'https://notes.example/reading')
    icons.close()
    await folderPicker(d, source)
    await d.beginSetup()
    await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
    await button(d, 'Choose Arc Folder…').click()
    const dialog = modal(d)
    await dialog.getByRole('checkbox', { name: /Studio/ }).click()
    await button(d, 'Continue').click()
    for (const option of [/Pin a copy of my bookmarks/, /Browsing history/]) {
      const box = dialog.getByRole('checkbox', { name: option })
      await expect(box).toBeChecked()
      await box.click()
    }
    await expect(dialog.getByRole('checkbox', { name: /Website icons/ })).toBeChecked()
    await button(d, 'Start Switch').click()
    await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
    await button(d, 'Done').click()
    await expect(dialog).toHaveCount(0)
    await d.restart()
    await d.page.keyboard.press(mod + '+t')
    const field = d.page.locator('.command input')
    await field.fill('field no')
    const result = d.page.locator('.result').filter({ hasText: 'Field notes' })
    await expect(d.page.locator('.result.selected')).toContainText('Field notes')
    await expect(result).toHaveCount(1)
    await expect(result).toContainText('Bookmark')
    await expect(result.locator('img')).toHaveAttribute('src', saved)
    expect(hits).toEqual([])
    await field.press('Escape')
    await expect(field).toHaveCount(0)
    await d.open('arc://bookmarks')
    const row = d.page.getByRole('option', { name: 'Field notes' })
    const icon = row.locator('img')
    await expect(icon).toHaveAttribute('src', saved)
    await expect.poll(() => icon.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(32)
    await row.click()
    await d.page.keyboard.press('Delete')
    await expect(row).toHaveCount(0)
    await d.page.locator('.web-bookmarks').getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(icon).toHaveAttribute('src', saved)
    expect(hits).toEqual([])
    expect(await readFile(bookmarks, 'utf8')).toBe(original)
    expect(await readFile(choices, 'utf8')).toBe(originalChoices)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('Switch shows the saved membership cutout and title before consent and restores the design in Account', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Card on Mac')
  writeArcFolder(root)
  const card = join(root, 'StorableMembershipCard.json')
  const original = JSON.stringify({
    shapeName: 'Shape2',
    paletteNumber: 4,
    title: 'The Rambler',
    createdAt: '2023-02-01',
    name: 'Original Name',
  })
  await writeFile(card, original)
  const plist = join(root, 'company.thebrowser.Browser.plist')
  const signup = '2023-06-12T01:07:23Z'
  const day = localDay(new Date(signup))
  const preferences = '<plist><dict><key>localSignupDate</key><date>' + signup + '</date></dict></plist>'
  await writeFile(plist, preferences)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await expect(dialog.getByRole('checkbox', { name: /Studio/ })).toBeChecked()
  await button(d, 'Continue').click()
  const pick = dialog.getByRole('checkbox', { name: /Membership card/ })
  await expect(pick).not.toBeChecked()
  await pick.click()
  await expect(dialog.locator('.switch-member')).toHaveText('Leaf · Pool · The Rambler')
  const date = dialog.getByRole('checkbox', { name: /Date on your card/ })
  await expect(date).not.toBeChecked()
  const printed = membership(day).joined
  await expect(dialog.locator('time[datetime="' + day + '"]')).toHaveText(printed)
  await date.click()
  await expect(date).toBeChecked()
  await d.snap(info.outputPath('switch-membership.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await dialog.locator('summary').filter({ hasText: 'What was copied' }).click()
  await expect(dialog.getByText('Membership card (1)', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Date on your card (1)', { exact: true })).toBeVisible()
  await expect(dialog).not.toContainText(printed)
  expect(await readFile(plist, 'utf8')).toBe(preferences)
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  expect(await readFile(card, 'utf8')).toBe(original)
  await d.restart()
  const next = d.app.waitForEvent('window')
  await d.page.evaluate(() => window.arc.request('openWindow', { mode: 'settings', section: 'Account' }))
  const page = await next
  const face = page.getByRole('img', { name: /Membership Card, Arc Member, The Rambler/ })
  await expect(face).toBeVisible()
  await expect(face).not.toHaveAttribute('aria-label', /February 1, 2023/)
  await expect(face).toHaveAttribute(
    'aria-label',
    'Membership Card, Arc Member, The Rambler, joined ' + printed,
  )
  await expect(page.locator('.member-light.cutout')).toHaveCSS('width', '208px')
  const edit = page.getByRole('button', { name: 'Edit Name…' })
  await edit.click()
  await expect(page.getByLabel('Card design')).toHaveValue('Leaf')
  await expect(page.getByLabel('Date joined')).toHaveValue(day)
  await expect(page.getByRole('button', { name: 'Pool' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Display Name', { exact: true }).fill('Mara Ito')
  await page.getByLabel('Date joined').fill('2023-02-01')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(
    page.getByRole('img', { name: /Mara Ito, The Rambler, joined February 1, 2023/ }),
  ).toBeVisible()
  await page.mouse.move(2, 118)
  await page.screenshot({ path: info.outputPath('member-restored.png') })
})
test('Switch offers additional Arc settings one at a time and only applies the checked changes', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'More settings')
  writeArcFolder(root)
  const plist = join(root, 'company.thebrowser.Browser.plist')
  const original = `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
  <key>account</key><string>Private field</string>
  <key>modalEnabled</key><false/>
  <key>disableShiftClickToOpenLinksInModal</key><true/>
  <key>themeToCSSSharingAllowed</key><true/>
  <key>automaticallyUpdateArc</key><true/>
  <key>arcMaxAutoOptInEnabled</key><true/>
  <key>gptSiteSearchEnabled</key><true/>
  <key>saveCaptureToLibrary</key><true/>
  <key>instantLinksEnabled</key><true/>
  <key>renamePinnedTabsEnabled</key><true/>
  <key>renameDownloadsEnabled</key><true/>
  <key>hoverCardsEnabled</key><true/>
  <key>globalLittleBrowserHotkeyEnabled</key><true/>
  </dict></plist>`
  await writeFile(plist, original)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await expect(dialog.getByRole('checkbox', { name: /Studio/ })).toBeChecked()
  await button(d, 'Continue').click()
  const more = dialog.getByRole('region', { name: 'Additional Arc settings' })
  const pick = (name: RegExp) => more.getByRole('checkbox', { name })
  await expect(dialog).not.toContainText('Private field')
  await expect(more).toContainText('Estimated from an older setting')
  await expect(more.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(pick(/Tidy Downloads/)).not.toBeChecked()
  await expect(pick(/Instant Links/)).not.toBeChecked()
  await expect(pick(/Automatically enable new Max features/)).not.toBeChecked()
  await expect(pick(/Share Space colors/)).not.toBeChecked()
  await expect(pick(/Automatically check for updates/)).not.toBeChecked()
  await expect(more).toContainText('You choose when to download and install')
  await expect(pick(/Save Captures to Library/)).not.toBeChecked()
  await expect(more).toContainText('Keep the finished image and its web address')
  await pick(/Save Captures to Library/).click()
  await pick(/Tidy Tab Titles/).click()
  await pick(/ChatGPT in the Command Bar/).click()
  await more.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await d.snap(info.outputPath('switch-additional.png'))
  expect((await d.snapshot()).settings).toMatchObject({ chatGPT: false, tidyTitles: false })
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  const expected = {
    peek: false,
    shiftPeek: true,
    tidyTitles: true,
    chatGPT: true,
    saveCaptureToLibrary: true,
    autoCheckUpdates: false,
    shareTheme: false,
    instantLinks: false,
    hoverCards: false,
    tidyDownloads: false,
    maxAutoOptIn: false,
  }
  expect((await d.snapshot()).settings).toMatchObject(expected)
  await d.restart()
  expect((await d.snapshot()).settings).toMatchObject(expected)
  expect(await readFile(plist, 'utf8')).toEqual(original)
})

test('Switch narrows multiple imported ad blockers without changing other packages or installing anything', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const folder = join(root, 'User Data', 'Profile 2')
  const packages = [
    ['ddkjiahejlhfcafbddmgiahcphecmpfh', 'Localized blocker', true],
    ['b'.repeat(32), 'Adblock Plus', true],
    ['c'.repeat(32), 'Privacy Badger', false],
    ['d'.repeat(32), 'Travel', true],
  ] as const
  const settings = Object.fromEntries(
    packages.map(([id, name, enabled]) => [
      id,
      {
        location: 1,
        from_webstore: true,
        state: enabled ? 1 : 0,
        manifest: { manifest_version: 3, name, version: '2.0' },
      },
    ]),
  )
  await writeFile(
    join(folder, 'Preferences'),
    JSON.stringify({ extensions: { pinned_extensions: packages.map(([id]) => id) } }),
  )
  await writeFile(join(folder, 'Secure Preferences'), JSON.stringify({ extensions: { settings } }))
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const report = modal(d)
  const select = report.getByLabel('Destination Profile')
  const open = async () => {
    await select.selectOption({ label: 'Studio · Profile 2' })
    await report.locator('summary').filter({ hasText: 'Extensions (4)' }).click()
  }
  await open()
  const blockers = report.getByRole('combobox', { name: 'Ad blockers to review' })
  const check = (name: string) => report.getByRole('checkbox', { name: new RegExp(name) })
  await expect(blockers).toHaveValue('all')
  await expect(blockers.locator('option')).toHaveCount(4)
  await expect(button(d, 'Review 4…')).toBeEnabled()
  await blockers.selectOption({ label: 'Localized blocker' })
  await expect(check('Adblock Plus')).not.toBeChecked()
  await expect(check('Privacy Badger')).toBeChecked()
  await expect(button(d, 'Review 3…')).toBeEnabled()
  await check('Travel').click()
  await blockers.selectOption('none')
  await expect(button(d, 'Review 1…')).toBeEnabled()
  await expect(check('Travel')).not.toBeChecked()
  await expect(check('Privacy Badger')).toBeChecked()
  await check('Adblock Plus').click()
  await expect(blockers).toHaveValue('b'.repeat(32))
  await select.selectOption({ index: 0 })
  await open()
  await expect(check('Travel')).not.toBeChecked()
  await expect(blockers).toHaveValue('b'.repeat(32))
  await blockers.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await afterPaint(d)
  await d.snap(info.outputPath('switch-blockers.png'))
  await blockers.selectOption('all')
  await expect(button(d, 'Review 3…')).toBeEnabled()
  const profileId = await select.inputValue()
  expect(
    await d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
      profileId,
    ),
  ).toEqual([])
})

test('unassigned Captures follow the reviewed Profile through switch and restart', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const source = await readFile(join(root, 'Captures', 'one.png'))
  const path = join(root, 'StorableCaptures.json')
  const archive = JSON.parse(await readFile(path, 'utf8'))
  const address = d.url + '#capture-original'
  archive.items[0].sourceURL = address
  await writeFile(path, JSON.stringify(archive))
  const metadata = await readFile(path)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const captureCount = dialog.getByRole('checkbox', { name: /^Captures/ }).locator('b')
  await expect(captureCount).toHaveText('1 of 1')
  const selector = dialog.getByLabel('Profile for Captures')
  await dialog.getByRole('checkbox', { name: /^Captures/ }).press('Tab')
  await expect(selector).toBeFocused({ timeout: 2000 })
  await expect(selector).toBeInViewport({ ratio: 1 })
  const selected = selector.locator('option:checked')
  await expect(selected).toHaveText('Home · Default')
  await button(d, 'Back').click()
  await dialog.getByRole('checkbox', { name: /Home/ }).uncheck()
  await button(d, 'Continue').click()
  await expect(selected).toHaveText('Leave out')
  await expect(captureCount).toHaveText('0 of 1')
  await selector.selectOption({ label: 'Studio · Profile 2' })
  await expect(captureCount).toHaveText('1 of 1')
  await button(d, 'Back').click()
  await dialog.getByRole('checkbox', { name: /Home/ }).check()
  await button(d, 'Continue').click()
  await expect(selected).toHaveText('Studio · Profile 2')
  await selector.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-captures.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const p = d.page
  const data = await d.snapshot()
  const target = data.profiles.find((pr) => pr.name === 'Studio')!
  expect(data.media).toHaveLength(1)
  expect(data.media[0]).toMatchObject({
    profileId: target.id,
    name: 'First draft',
    url: address,
    layout: { scroll: { x: 0, y: 441 } },
  })
  // The switch decodes and writes a new PNG. Compare its visible pixels
  // and ensure the source bytes are untouched.
  const input = join(root, 'Captures', 'one.png')
  const output = join(d.profile, 'Captures', data.media[0].id + '.png')
  expect(await readFile(input)).toEqual(source)
  expect(
    await d.app.evaluate(
      ({ nativeImage }, { input, output }) => {
        const original = nativeImage.createFromPath(input)
        const saved = nativeImage.createFromPath(output)
        return !original.isEmpty() && saved.toBitmap().equals(original.toBitmap())
      },
      { input, output },
    ),
  ).toBe(true)
  expect(await readFile(join(root, 'StorableCaptures.json'))).toEqual(metadata)
  const library = p.getByRole('button', { name: 'Library', exact: true })
  const captures = p.locator('.capture-tile[data-source="captures"]')
  const show = async (name: string) => {
    await p.getByRole('button', { name: 'Switch to ' + name, exact: true }).click()
    await library.click()
    await p.locator('.library-rail').getByRole('button', { name: 'Media', exact: true }).click()
  }
  await show('Fieldwork')
  await expect(p.getByRole('button', { name: 'Show Media', exact: true })).toBeVisible()
  await expect(captures).toHaveCount(0)
  await p.keyboard.press('Escape')
  await show('Client work')
  await expect(captures).toHaveCount(1)
  await expect(captures).toHaveAccessibleName('First draft')
  await p.getByRole('button', { name: 'Dismiss Media introduction' }).click()
  await expect(captures).toBeInViewport()
  await expect
    .poll(() => captures.locator('img').evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0)
  await pick(d, captures, ['Copy URL'])
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe(address)
  if (process.platform === 'darwin') {
    // Replace both native services before selecting either menu item. Never
    // enter Messages or AirDrop from a test, including on a local desktop.
    await d.app.evaluate(({ app, nativeImage }) => {
      const module = process.getBuiltinModule('node:module')!
      const file = app.getAppPath() + '/dist/window.node'
      const addon = module.createRequire(file)(file)
      const choices: string[] = []
      Object.assign(globalThis, { captureShareChoices: choices })
      addon.composeImage = (png: Buffer, airDrop: boolean) => {
        if (nativeImage.createFromBuffer(png).isEmpty()) throw Error('Missing capture')
        choices.push(airDrop ? 'AirDrop' : 'Messages')
        return true
      }
    })
    const shared = () =>
      d.app.evaluate(
        () => (globalThis as typeof globalThis & { captureShareChoices: string[] }).captureShareChoices,
      )
    await pick(d, captures, ['Send via iMessage…'])
    await expect.poll(shared).toEqual(['Messages'])
    await pick(d, captures, ['AirDrop…'])
    await expect.poll(shared).toEqual(['Messages', 'AirDrop'])
  }
  await pick(d, captures, ['Open URL'])
  await d.ready('Hotel de Russie')
  expect(await d.guest('location.href')).toBe(address)
})

test('Switch previews both sides of a Space in the appearance that will be restored', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Paired Space')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const source = JSON.parse(await readFile(file, 'utf8'))
  const basic = (red: number) => ({
    style: {
      color: { _0: { basicColor: { _0: { color: { red, green: 0.25, blue: 0.5, alpha: 1 } } } } },
    },
  })
  source.sidebar.containers[1].spaces.find(
    (s: { title?: string }) => s.title === 'Fieldwork',
  ).customInfo.windowTheme = {
    background: { appearanceBased: { light: basic(0.875), dark: basic(0.125) } },
    windowAppearance: { appearanceBased: { light: 'light', dark: 'dark' } },
  }
  await writeFile(file, JSON.stringify(source))
  const original = await d.app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)
  const incoming = original ? 'light' : 'dark'
  await writeFile(
    join(root, 'company.thebrowser.Browser.plist'),
    '<plist><dict><key>appearance</key><string>' +
      (original ? 'NSAppearanceNameAqua' : 'NSAppearanceNameDarkAqua') +
      '</string></dict></plist>',
  )
  await folderPicker(d, root)
  await d.beginSetup()
  const p = d.page,
    dialog = modal(d)
  const swatch = dialog
    .locator('.switch-space')
    .filter({ hasText: 'Fieldwork' })
    .locator('.switch-swatch')
  const color = (dark: boolean) => 'color(srgb ' + (dark ? '0.125' : '0.875') + ' 0.25 0.5)'
  const painted = (el: Element) => getComputedStyle(el).getPropertyValue('--base').trim()
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await expect(swatch).toBeVisible()
  expect(await swatch.evaluate(painted)).toBe(color(!original))
  expect(await d.app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)).toBe(original)
  await d.snap(info.outputPath('switch-appearance-pair.png'))
  const preferences = dialog.getByRole('checkbox', { name: /Arc preferences/ })
  await button(d, 'Continue').click()
  await expect(preferences).toBeChecked()
  await preferences.click()
  await button(d, 'Back').click()
  await expect(swatch).toBeVisible()
  expect(await swatch.evaluate(painted)).toBe(color(original))
  await button(d, 'Continue').click()
  await preferences.click()
  await expect(preferences).toBeChecked()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => d.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe(incoming)
  await p.getByRole('button', { name: 'Switch to Fieldwork', exact: true }).click()
  await expect.poll(() => p.locator('.app').evaluate(painted)).toBe(color(!original))
})

test('a plain Arc Space keeps its unblended color from the switch preview through slider undo and restart', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Older Arc')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const theme = {
    background: {
      single: {
        _0: {
          style: {
            color: {
              _0: {
                basicColor: {
                  _0: {
                    color: { colorSpace: 'extendedSRGB', red: 0.125, green: 0.5, blue: 0.75, alpha: 1 },
                  },
                },
              },
            },
          },
          isVibrant: false,
        },
      },
    },
    windowAppearance: { single: { _0: 'light' } },
  }
  const source = JSON.parse(await readFile(file, 'utf8'))
  const spaces = source.sidebar.containers[1].spaces
  spaces.find((s: { title?: string }) => s.title === 'Fieldwork').customInfo.windowTheme = theme
  spaces.find((s: { title?: string }) => s.title === 'Client work').customInfo.windowTheme = {
    background: {
      single: {
        _0: {
          blendedSingleColor: {
            color: { red: 0.1, green: 0.2, blue: 0.3 },
            modifiers: { noiseFactor: 0.72, overlay: 'sand' },
          },
        },
      },
    },
  }
  const original = JSON.stringify(source)
  await writeFile(file, original)
  await folderPicker(d, root)
  await d.beginSetup()
  const p = d.page
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const preview = modal(d)
    .locator('.switch-space')
    .filter({ hasText: 'Fieldwork' })
    .locator('.switch-swatch')
  await expect(preview).toHaveCSS('background-image', /color\(srgb 0\.125 0\.5 0\.75\)/)
  const swatch = modal(d)
    .locator('.switch-space')
    .filter({ hasText: 'Client work' })
    .locator('.switch-swatch')
  const texture = (el: Element) => {
    const css = getComputedStyle(el, '::before')
    return [
      css.opacity,
      css.mixBlendMode,
      css.filter,
      css.backgroundImage.includes('texture-sand'),
      css.pointerEvents,
    ]
  }
  const sand = ['0.72', 'screen', 'invert(1)', true, 'none']
  expect(await swatch.evaluate(texture)).toEqual(sand)
  expect((await preview.evaluate(texture))[0]).toBe('0')
  await d.snap(info.outputPath('switch-basic-color.png'))
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await expect(modal(d)).toHaveCount(0)
  await p.getByRole('button', { name: 'Switch to Fieldwork', exact: true }).click()
  const current = () =>
    d.page.locator('.app').evaluate((node) => {
      const css = getComputedStyle(node)
      return [css.getPropertyValue('--base').trim(), Number(css.getPropertyValue('--window-opacity'))]
    })
  const paint = ['color(srgb 0.125 0.5 0.75)', 1]
  await expect.poll(current).toEqual(paint)
  await p.locator('.space-heading').hover()
  await pick(d, p.getByLabel('Edit Space', { exact: true }), ['Edit Theme Color…'], false, 'left')
  const intensity = p.getByRole('slider', { name: 'Intensity' })
  await expect(intensity).toHaveAttribute('aria-valuenow', '100')
  await intensity.hover()
  await p.mouse.wheel(0, 6)
  await expect(intensity).toHaveAttribute('aria-valuenow', '99')
  await expect.poll(async () => (await current())[1]).toBeCloseTo(1 - 0.01 * 0.315, 5)
  await p.keyboard.press('ControlOrMeta+z')
  await expect.poll(current).toEqual(paint)
  await p.getByLabel('Preset 7', { exact: true }).click()
  await expect.poll(current).not.toEqual(paint)
  await p.keyboard.press('ControlOrMeta+z')
  await expect.poll(current).toEqual(paint)
  await p.keyboard.press('Escape')
  await expect(p.locator('.theme-editor')).toHaveCount(0)
  await d.restart()
  await expect.poll(current).toEqual(paint)
  expect((await d.snapshot()).spaces[0].theme).toMatchObject({
    basicColor: true,
    appearance: 'light',
    intensity: 1,
  })
  await d.page.getByRole('button', { name: 'Library', exact: true }).click()
  await d.page.locator('.library-rail').getByRole('button', { name: 'Spaces', exact: true }).click()
  const card = d.page.locator('.manager-card[aria-label="Client work Space"]')
  await expect(card).toBeVisible()
  expect(await card.evaluate(texture)).toEqual(sand)
  await d.snap(info.outputPath('spaces-sand-card.png'))
  expect(await readFile(file, 'utf8')).toBe(original)
})

test('command usage from Arc ranks Actions after restart without running commands or importing web choices', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Action memory')
  writeArcFolder(root)
  addActionUsage(root)
  const file = join(root, 'StorableCommandBarAdditionalRanking.json')
  const before = await readFile(file)
  await folderPicker(d, root)
  await d.beginSetup()
  const p = d.page
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const actions = dialog.getByRole('checkbox', { name: /Command Bar actions/ })
  const choices = dialog.getByRole('checkbox', { name: /Command Bar choices/ })
  await expect(actions).toBeChecked()
  await choices.click()
  await expect(choices).not.toBeChecked()
  await expect(actions).toBeChecked()
  await expect(dialog).not.toContainText('private-target')
  await d.snap(info.outputPath('switch-actions.png'))
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  const data = await d.snapshot()
  const [home, work] = data.profiles
  const memory = (profileId: string) =>
    d.page.evaluate(
      (profileId) => window.arc.request('commandMemory', { profileId, query: 'field' }),
      profileId,
    )
  expect((await memory(home.id)).usage).toEqual({ downloads: 37, history: 3 })
  expect((await memory(work.id)).usage).toEqual({ newFolder: 61, sidebar: 5 })
  expect((await memory(home.id)).choice).toBeUndefined()
  await d.restart()
  const showActions = async (space: string, top: string) => {
    await d.page.getByRole('button', { name: 'Switch to ' + space, exact: true }).click()
    await d.page.keyboard.press(mod + '+t')
    await d.page.locator('.command input').press('Tab')
    await expect(d.page.locator('.command .scope')).toHaveText('Actions')
    await expect(d.page.locator('.result.selected strong').first()).toHaveText(top)
    await d.snap(info.outputPath('actions-' + space + '.png'))
    await d.page.keyboard.press('Escape')
    await expect(d.page.locator('.command .scope')).toHaveCount(0)
    await d.page.locator('.command input').press('Escape')
    await expect(d.page.locator('.command input')).toHaveCount(0)
  }
  await showActions('Fieldwork', 'View Downloads…')
  await showActions('Client work', 'New Folder…')
  expect((await d.snapshot()).spaces.map((s) => s.pinned)).toEqual(data.spaces.map((s) => s.pinned))
  expect(await readFile(file)).toEqual(before)
})

test('a local formatted Arc Note opens on its original pin, edits in place and keeps ranges after restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addScratchpad(root)
  const file = join(root, 'StorableARCDocuments', 'local-note.json')
  const before = await readFile(file)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  await expect(dialog.getByRole('checkbox', { name: /Local Notes/ })).toBeChecked()
  await expect(dialog).not.toContainText('Read the guide')
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  const p = d.page
  const pin = () =>
    d.page
      .locator('.side-row.tab')
      .filter({ hasText: /Local draft|On the coast/ })
      .first()
  await pin().click()
  await expect(p.getByLabel('Note title')).toHaveValue('On the coast')
  const editor = p.locator('.rich-note')
  const body = 'Seaside\n☀️ Read the guide\nPack lunch\nTake a map'
  await expect(editor).toBeFocused()
  expect(await editor.textContent()).toBe(body)
  await expect(editor.locator('[data-paragraph="h2"]')).toHaveText('Seaside')
  await expect(editor.locator('a, img, iframe, video, script')).toHaveCount(0)
  await expect(editor.locator('.note-link')).toHaveCount(2)
  await expect(editor.locator('[data-marker]')).toHaveCount(2)
  await expect(editor.locator('[data-marker]').nth(1)).toHaveAttribute('data-marker', '2.')
  const select = async (label: string) => {
    const span = editor
      .locator('span')
      .filter({ hasText: new RegExp('^' + label + '$') })
      .first()
    await span.evaluate((el) => {
      const text = el.firstChild!
      window.getSelection()!.setBaseAndExtent(text, 0, text, text.textContent!.length)
    })
  }
  await expect(editor.getByText('Read', { exact: true })).toHaveCSS('font-weight', '700')
  await expect(editor.getByText('guide', { exact: true })).toHaveCSS('font-style', 'italic')
  await applicationAction(d, 'light')
  await expect(p.getByLabel('Note title')).toHaveCSS('color', 'rgb(34, 12, 127)')
  await expect(editor).toHaveCSS('caret-color', 'rgb(39, 2, 194)')
  await expect(editor.getByText('Seaside')).toHaveCSS('color', 'rgb(110, 103, 141)')
  expect(
    await editor
      .locator('[data-marker]')
      .first()
      .evaluate((el) => getComputedStyle(el, '::before').getPropertyValue('text-wrap-mode')),
  ).toBe('nowrap')
  await d.snap(info.outputPath('switch-note-formatted.png'))
  await applicationAction(d, 'dark')
  await expect(p.getByLabel('Note title')).toHaveCSS('color', 'rgb(230, 230, 255)')
  await expect(editor).toHaveCSS('caret-color', 'rgb(147, 128, 224)')
  await expect(editor.getByText('Seaside')).toHaveCSS('color', 'rgb(205, 205, 255)')
  await select('guide')
  await p.keyboard.press(mod + '+k')
  const address = p.getByLabel('Link address')
  await expect(address).toHaveValue('https://guide.test/shore')
  await address.fill('file:///private')
  await expect(p.getByRole('button', { name: 'Apply link' })).toBeDisabled()
  await address.fill('https://reading.test/beach')
  await address.press('Enter')
  await expect(editor.locator('.note-link').first()).toHaveAttribute(
    'title',
    'https://reading.test/beach',
  )
  await select('Read')
  await p.getByRole('toolbar', { name: 'Note formatting' }).getByLabel('Underline').click()
  await expect(editor.getByText('Read', { exact: true })).toHaveCSS('text-decoration-line', 'underline')
  await p.keyboard.press(mod + '+z')
  await expect(editor.getByText('Read', { exact: true })).toHaveCSS('text-decoration-line', 'none')
  await p.keyboard.press(mod + '+Shift+z')
  await expect(editor.getByText('Read', { exact: true })).toHaveCSS('text-decoration-line', 'underline')
  await select('Read')
  await d.app.evaluate(({ clipboard }) => clipboard.writeText('https://new.test/'))
  await p.keyboard.press(mod + '+v')
  await expect(editor.getByText('Read', { exact: true })).toHaveAttribute('title', 'https://new.test/')
  await p.keyboard.press(mod + '+z')
  await select('Read')
  await p.keyboard.insertText('Browse')
  expect(await editor.textContent()).toBe(body.replace('Read', 'Browse'))
  await expect(editor.getByText('Browse', { exact: true })).toHaveCSS('font-weight', '700')
  await select('Take a map')
  await p.getByLabel('Paragraph style').selectOption('unorderedList')
  await expect(editor.locator('[data-marker]').nth(1)).toHaveAttribute('data-marker', '•')
  await d.snap(info.outputPath('switch-note-edited.png'))
  await select('Browse')
  await p.keyboard.press(mod + '+b')
  await expect(editor.getByText('Browse', { exact: true })).not.toHaveCSS('font-weight', '700')
  await p.keyboard.press(mod + '+z')
  await expect(editor.getByText('Browse', { exact: true })).toHaveCSS('font-weight', '700')
  await p.keyboard.press(mod + '+a')
  await d.app.evaluate(({ clipboard }) => clipboard.writeText('🌆\n'.repeat(65) + 'View'))
  await p.keyboard.press(mod + '+v')
  await expect.poll(() => editor.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  expect(await editor.textContent()).toBe('🌆\n'.repeat(65) + 'View')
  await p.keyboard.press(mod + '+z')
  await expect(editor.getByText('Browse', { exact: true })).toHaveCSS('font-weight', '700')
  await d.restart()
  await pin().click()
  const resumed = d.page.locator('.rich-note')
  await expect(resumed.getByText('Browse', { exact: true })).toHaveCSS(
    'text-decoration-line',
    'underline',
  )
  await expect(resumed.locator('.note-link').first()).toHaveAttribute(
    'title',
    'https://reading.test/beach',
  )
  await expect(resumed.locator('[data-marker]').nth(1)).toHaveAttribute('data-marker', '•')
  expect(await resumed.textContent()).toBe(body.replace('Read', 'Browse'))
  expect(await readFile(file)).toEqual(before)
})

for (const batch of [true, false]) {
  test(
    'HTML Notes from ' +
      (batch ? 'a ZIP' : 'a single pin') +
      ' stay offline while restoring formatted links',
    async ({ desktop: d }, info) => {
      await d.skip()
      const root = join(d.profile, 'Local HTML Notes')
      writeArcFolder(root)
      addDocumentFixture(root)
      await folderPicker(d, root)
      await applicationAction(d, 'switchArc')
      await button(d, 'Choose Arc Folder…').click()
      await button(d, 'Continue').click()
      await button(d, 'Start Switch').click()
      const dialog = modal(d)
      await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
      const home = (await d.snapshot()).profiles.find((p) => p.name === 'Home')!
      const id = Object.entries(home.pendingDocuments!).find(([, v]) => v.type === 'note')![0]
      const scene = new Resvg(
        '<svg xmlns="http://www.w3.org/2000/svg" width="216" height="90">' +
          '<rect width="216" height="90" fill="#c6defa"/><circle cx="158" cy="27" r="13" fill="#ffdd8c"/>' +
          '<path d="M0 49L52 37 81 53H216V90H0" fill="#477491"/><path d="M0 65Q62 55 124 78L178 90H0" fill="#efd5a1"/></svg>',
        { font: { loadSystemFonts: false } },
      )
        .render()
        .asPng()
      const html = strToU8(
        '<html><head><title>Travel notes</title><style>span.s1 {font-weight:bold;}</style></head>' +
          '<body><h1>Travel notes</h1><p>Private route <span class="s1">Guide</span> <a href="https://guide.test/shore">Beach</a></p>' +
          '<p><img alt="Sunset" src="' +
          (batch ? './Photos/Summer%20trip.png' : 'data:image/png;base64,' + scene.toString('base64')) +
          '"></p>' +
          '<img src="https://blocked.invalid/test.png"><script>document.body.innerText="Changed"</script>' +
          '<iframe src="https://blocked.invalid/online">Active</iframe></body></html>',
      )
      const requests: string[] = []
      d.page.on('request', (req) => {
        if (/blocked\.invalid|guide\.test/.test(req.url())) requests.push(req.url())
      })
      const file = join(d.profile, batch ? 'Arc-Notes-Export-2.zip' : 'Travel notes.html')
      const bytes = batch
        ? zipSync({ 'Notes/Travel notes.html': html, 'Notes/Photos/Summer trip.png': scene })
        : html
      await writeFile(file, bytes)
      await folderPicker(d, file)
      if (batch) {
        await dialog.getByRole('button', { name: /Import Notes…/ }).click()
        await expect(dialog.getByLabel('Destination for Notes/Travel notes.html')).toHaveValue(id)
        await expect(dialog).toContainText('Formatted')
        await expect(dialog).toContainText('1 picture')
        await expect(dialog).not.toContainText('One file couldn’t be read as a Note')
        await expect(dialog).not.toContainText('Summer trip')
        await expect(dialog).not.toContainText('Sunset')
        const warning = dialog.getByText(/Some items skipped/)
        await expect(warning).toBeVisible()
        expect(await warning.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
        await expect(dialog).not.toContainText('Private route')
        await d.snap(info.outputPath('switch-html-note-import.png'))
        await button(d, 'Import 1 Note').click()
        await expect(dialog.getByRole('status')).toContainText('1 link reconnected')
      }
      await button(d, 'Done').click()
      const pin = () => d.page.getByText('Travel notes', { exact: true }).first()
      await pin().click()
      if (!batch)
        await d.page.locator('.reconnect-document').getByRole('button', { name: 'Import Note…' }).click()
      const editor = d.page.locator('.rich-note')
      await expect(editor.getByText('Guide', { exact: true })).toHaveCSS('font-weight', '700')
      await expect(editor.locator('.note-link')).toHaveAttribute('title', 'https://guide.test/shore')
      await expect(editor.locator('a, img, iframe, script')).toHaveCount(0)
      const source = 'Private route Guide Beach\n\ufffc'
      expect(await editor.textContent()).toBe(source)
      const picture = () => d.page.locator('.rich-note').getByRole('img', { name: 'Sunset' })
      await expect(picture()).toHaveCSS('width', '216px')
      await expect(picture()).toHaveCSS('height', '90px')
      await expect(picture()).toHaveCSS('background-image', /^url\("data:image\/png;base64,iVBOR/)
      if (batch) {
        await d.snap(info.outputPath('switch-note-picture.png'))
        await editor.focus()
        await editor.evaluate((el) => window.getSelection()!.collapse(el.firstChild!, 0))
        await d.page.keyboard.insertText('My ')
        expect(await editor.textContent()).toBe('My ' + source)
        await picture().evaluate((el) =>
          window.getSelection()!.setBaseAndExtent(el.firstChild!, 0, el.firstChild!, 1),
        )
        await d.page.keyboard.press('Backspace')
        await expect(picture()).toHaveCount(0)
        expect(await editor.textContent()).toBe('My ' + source.slice(0, -1))
        await d.page.keyboard.press(mod + '+z')
        await expect(picture()).toHaveCSS('height', '90px')
        await expect(picture()).toHaveClass(/selected/)
        expect(await editor.textContent()).toBe('My ' + source)
      }
      expect(requests).toEqual([])
      expect(await readFile(file)).toEqual(Buffer.from(bytes))
      if (batch) {
        await d.restart()
        await pin().click()
        await expect(d.page.locator('.rich-note .note-link')).toHaveText('Beach')
        await expect(picture()).toHaveCSS('width', '216px')
        expect((await d.snapshot()).docs[id]).toMatchObject({
          images: [{ location: source.length + 2, alt: 'Sunset' }],
        })
        const output = join(d.profile, 'Recovered Notes.zip')
        await d.app.evaluate(({ dialog }, filePath) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath })
        }, output)
        await applicationAction(d, 'exportNotes')
        await expect(d.page.getByRole('status')).toHaveText('Notes exported')
        const { notes } = await readNoteFiles([output])
        const recovered = notes.find((n) => n.name === 'Travel notes.html')
        expect(recovered).toMatchObject({
          title: 'Travel notes',
          body: 'My ' + source,
          images: [{ location: source.length + 2, alt: 'Sunset' }],
        })
        expect(recovered?.formats?.find((f) => f.type === 'link')?.url).toBe('https://guide.test/shore')
        const stored = (await d.snapshot()).docs[id]
        expect(recovered?.images).toEqual(stored.type === 'note' && stored.images)
      }
    },
  )
}

test('Archive links reconnect from the switch receipt and the restored split opens its local Note', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addArchivedDocuments(root, d.url)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const archive = dialog.getByRole('checkbox', { name: /Archived tabs/ })
  const notes = dialog.getByRole('checkbox', { name: /Local Notes/ })
  await expect(notes).toBeChecked()
  await archive.uncheck()
  await expect(notes).toHaveCount(0)
  await archive.check()
  await expect(notes).toBeChecked()
  await expect(dialog).not.toContainText('Private shoreline')
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await dialog.getByLabel('Destination Profile').selectOption({ label: 'Home · Default' })
  const docs = dialog.locator('summary').filter({ hasText: 'Documents to reconnect' })
  await docs.click()
  const file = dialog.getByRole('button', { name: 'Reconnect Local sketch.txt' })
  await file.scrollIntoViewIfNeeded()
  await expect(dialog).toContainText('Local file · Archive')
  await expect(dialog).toContainText('Note · Archive')
  await expect(dialog).not.toContainText('Sensitive')
  await d.snap(info.outputPath('switch-archived-documents.png'))
  const path = join(d.profile, 'Study.txt')
  await writeFile(path, 'Offline study')
  await folderPicker(d, path)
  await file.click()
  await expect(dialog.getByRole('status')).toContainText('Local sketch.txt reconnected')
  const draft = join(d.profile, 'Travel notes.html')
  await writeFile(draft, '<p><b>Check tide</b> before lunch</p>')
  await folderPicker(d, draft)
  await dialog.getByRole('button', { name: 'Reconnect Travel notes' }).click()
  await expect(dialog.getByRole('status')).toContainText('Travel notes reconnected')
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const home = data.profiles.find((p) => p.name === 'Home')!
  const saved = data.archive.filter((row) => row.profileId === home.id)
  expect(
    saved.some(
      (row) => row.tab.pages[0].url.startsWith('arc-file://') && row.tab.pages[0].title === 'Study.txt',
    ),
  ).toBe(true)
  expect(Object.values(data.docs).find((doc) => doc.title === 'Travel notes')).toMatchObject({
    profileId: home.id,
    body: 'Check tide before lunch',
    formats: [{ location: 0, length: 10, type: 'bold' }],
  })
  expect(JSON.stringify(data)).not.toMatch(/Sensitive|Offline study/)
  const p = d.page
  await p.getByLabel('Library', { exact: true }).click()
  await p.getByText('Archived Tabs', { exact: true }).first().click()
  await p.getByLabel('Search Archive').fill('Dunes')
  const row = p.locator('.library-row').filter({ hasText: 'Coast study' })
  await expect(row).toBeVisible()
  await p.getByLabel('Search Archive').fill('Field book')
  await expect(row).toBeVisible()
  await row.hover()
  await row.getByRole('button', { name: 'Restore Tab' }).click()
  await p.getByRole('button', { name: /Tab restored to .*Click to view/ }).click()
  await expect(p.locator('.page-frame.visible .note-editor textarea')).toHaveValue(
    'Private shoreline measurements',
  )
  await expect(p.locator('.page-frame.visible webview')).toHaveCount(1)
  await d.snap(info.outputPath('switch-archived-split.png'))
})

test('saved GitHub cards are opt-in and hover shows only matching local checks without contacting GitHub', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addSavedPulls(root)
  await d.app.evaluate(({ net }) => {
    const liveRequests: string[] = []
    Object.assign(globalThis, { liveRequests })
    const original = net.fetch
    net.fetch = async (input, opts) => {
      const url = String(input)
      if (!url.includes('github.com')) return original(input, opts)
      liveRequests.push(url)
      throw Error('A saved card must stay offline')
    }
  })
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const enabled = dialog.getByRole('checkbox', { name: /Saved pull request previews/ })
  await expect(enabled).not.toBeChecked()
  await expect(dialog).not.toContainText('Prepare the guide')
  await enabled.check()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  const p = d.page
  await p.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  const group = p.locator('.side-row.folder').filter({ hasText: 'Code Review' })
  await group.click()
  const other = p.locator('.side-row.tab').filter({ hasText: 'Original' })
  await expect(other).toContainText('lee')
  await expect(p.locator('.side-row.tab').filter({ hasText: 'My change' })).not.toContainText('dan')
  await expect(p.locator('.side-row.pull-row')).toHaveCount(1)
  await other.hover()
  const card = p.getByRole('dialog', { name: 'Pull request' })
  await expect(card).toContainText('Saved')
  await expect(card).toContainText('Prepare the guide')
  await expect(card).toContainText('Changes requested')
  await expect(card).toContainText('7 files')
  await expect(card).toContainText('Release tests')
  await expect(card).toContainText('2 failed')
  await expect(card.locator('.pull-checks b')).toHaveText('6/8')
  await expect(card.getByLabel(/Show comments/)).toHaveCount(0)
  await d.snap(info.outputPath('switch-saved-pull.png'))
  await p.locator('.side-row.tab').filter({ hasText: 'My change' }).hover()
  await expect(card).toContainText('#43')
  await expect(card).toContainText('You commented')
  await expect(card).toContainText('Unresolved conversations')
  await expect(card).toContainText('stack of 4 pull requests')
  await expect(card).not.toContainText('private-source-branch')
  await d.snap(info.outputPath('switch-saved-stack.png'))
  await pick(d, p.locator('.side-row.tab').filter({ hasText: 'My change' }), ['Copy PR #43'])
  await expect.poll(() => d.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('43')
  expect(
    await d.app.evaluate(
      () => (globalThis as typeof globalThis & { liveRequests: string[] }).liveRequests,
    ),
  ).toEqual([])
  expect(JSON.stringify(await d.snapshot())).not.toMatch(
    /hidden-viewer|wrong-owner|Private conversation|private-job/,
  )
  await d.restart()
  const imported = Object.values((await d.snapshot()).items).filter(
    (i) => i.kind === 'tab' && i.savedPull,
  )
  expect(imported).toHaveLength(2)
  expect(imported.every((i) => i.kind === 'tab' && !i.pull && i.sleeping)).toBe(true)
})

test('a team-only GitHub Live Folder keeps its filters and waits for a verified team before searching', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addLiveFixture(root, 4)
  await d.app.evaluate(({ net }) => {
    const requests: string[] = []
    Object.assign(globalThis, { teamSearches: requests })
    const original = net.fetch
    net.fetch = async (input, opts) => {
      const target = new URL(String(input))
      if (target.hostname !== 'api.github.com') return original(input, opts)
      requests.push(target.searchParams.get('q') ?? '')
      return new Response('{"items":[]}', { headers: { 'Content-Type': 'application/json' } })
    }
  })
  const requests = () =>
    d.app.evaluate(() => (globalThis as typeof globalThis & { teamSearches: string[] }).teamSearches)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const report = modal(d)
  await report.getByLabel('Destination Profile').selectOption({ label: 'Studio · Profile 2' })
  await report.getByRole('button', { name: /Reconnect Code Review/ }).click()
  const dialog = d.page.getByRole('dialog', { name: 'GitHub Live Folder' })
  await expect(dialog.getByRole('checkbox', { name: 'Created by Me' })).not.toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'Review Requests', exact: true })).not.toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: 'Team Review Requests' })).toBeChecked()
  await dialog.getByPlaceholder('Username').fill('drew')
  const team = dialog.getByPlaceholder('organization/team')
  await expect(team).toHaveValue('')
  const reconnect = dialog.getByRole('button', { name: 'Reconnect Live Folder' })
  await expect(reconnect).toBeDisabled()
  await team.fill('sample-org')
  await expect(reconnect).toBeDisabled()
  await team.fill('sample-org/design')
  expect(await requests()).toEqual([])
  await d.snap(info.outputPath('switch-github-filters.png'))
  await reconnect.click()
  await expect
    .poll(requests)
    .toEqual(['is:pr is:open team-review-requested:sample-org/design repo:sample-org/demo'])
})

test('Switch restores Blank Windows offline and discards their separate sidebars on close', async ({
  desktop: d,
}, info) => {
  const requests: string[] = []
  const server = createServer((req, res) => {
    requests.push(req.url ?? '')
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<title>Concert schedule</title><p>Opening night</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.skip()
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const root = join(d.profile, 'Blank Window recovery')
    writeArcFolder(root)
    const snapshot = blankSnapshot('Concert', base + '/concert', business)
    snapshot.add('tickets', base + '/tickets')
    addWindowSidebars(root, [snapshot, littleSnapshot('Morning', base + '/morning')])
    await folderPicker(d, root)
    await applicationAction(d, 'switchArc')
    await button(d, 'Choose Arc Folder…').click()
    await button(d, 'Continue').click()
    const dialog = modal(d)
    const blanks = dialog.getByRole('checkbox', { name: /Blank Windows/ })
    await expect(blanks).not.toBeChecked()
    await expect(dialog.getByRole('checkbox', { name: /Little Arc windows/ })).not.toBeChecked()
    await expect(dialog).toContainText('Studio · 2 tabs')
    await expect(dialog).not.toContainText('Draft Concert')
    await blanks.check()
    await expect(dialog.getByRole('checkbox', { name: /Reopen active tabs/ })).not.toBeChecked()
    await button(d, 'Start Switch').click()
    const blank = await restoredBrowser(d)
    await expect(dialog).toContainText('Blank Windows open separately.')
    await expect(blank.locator('.blank-header')).toContainText('This Window')
    await expect(blank.locator('.app')).toHaveCSS('--sidebar-width', '276px')
    const rows = blank.locator('.side-row').filter({ hasText: /Draft / })
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText('Draft Concert-tab')
    await expect(rows.nth(1)).toContainText('Draft tickets')
    await expect(blank.locator('webview')).toHaveCount(0)
    await button(d, 'Done').click()
    const main = d.page
    const data = await d.snapshot()
    const studio = data.profiles.find((p) => p.name === 'Studio')!
    expect(JSON.stringify(data)).not.toContain(base)
    const boot = await blank.evaluate(() => window.arc.request('bootstrap', undefined))
    expect(boot.options).toMatchObject({ mode: 'blank', profileId: studio.id })
    expect(boot.data.spaces[0].activeId).toBeNull()
    expect(requests).toEqual([])
    d.page = blank
    await blank.bringToFront()
    await d.snap(info.outputPath('restored-blank-window.png'))
    await rows.nth(1).click()
    await d.ready('Concert schedule')
    expect(requests).toContain('/tickets')
    expect(requests).not.toContain('/concert')
    expect(requests).not.toContain('/morning')
    await blank.locator('.blank-header').hover()
    await expect(blank.getByRole('button', { name: 'Move to…' })).toBeVisible()
    const closed = blank.waitForEvent('close')
    await (await d.app.browserWindow(blank)).evaluate((w) => w.close())
    await closed
    d.page = main
    await d.restart()
    expect(JSON.stringify(await d.snapshot())).not.toContain(base)
    expect(d.app.windows().filter((w) => w.url() === d.page.url())).toHaveLength(1)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('Switch restores a Blank Window split with the selected pane and can move both tabs to a Space', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Blank Window switch')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  await writeFile(
    file,
    (await readFile(file, 'utf8')).replaceAll('https://journal.example/', d.url + 'fixture/'),
  )
  addWindowSidebars(root, [blankWithGroup('Both', d.url, business)])
  await folderPicker(d, root)
  await d.beginSetup()
  const main = d.page
  await main.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const blanks = dialog.getByRole('checkbox', { name: /Blank Windows/ })
  await expect(blanks).not.toBeChecked()
  await blanks.check()
  await expect(dialog).toContainText('Studio · 2 tabs')
  await dialog.getByRole('checkbox', { name: /Reopen active/ }).check()
  await button(d, 'Start Switch').click()
  const blank = await restoredBrowser(d)
  await expect(dialog).toContainText('Blank Windows open separately.')
  await button(d, 'Done').click()
  const data = await d.snapshot()
  const studio = data.spaces.find((s) => s.name === 'Client work')!
  const before = studio.today.length
  await focusNativeWindow(d, blank)
  d.page = blank
  await d.ready('Italian Gardens')
  await expect(blank.locator('.page-frame.visible webview')).toHaveCount(2)
  const group = blank.getByRole('button', { name: 'Garden visits' })
  await expect(group).toHaveAttribute('aria-expanded', 'false')
  await group.click()
  await expect(group).toHaveAttribute('aria-expanded', 'true')
  await expect(blank.locator('.side-row.current')).toContainText('Both gardens')
  await d.snap(info.outputPath('restored-blank-split.png'))
  const closed = blank.waitForEvent('close')
  await blank.locator('.blank-header').hover()
  await pick(d, blank.getByRole('button', { name: 'Move to…' }), ['🌵 Client work'], false, 'left')
  await closed
  d.page = main
  await d.ready('Italian Gardens')
  await expect(main.locator('.space-name')).toHaveText('Client work')
  const after = await d.snapshot()
  const moved = after.spaces.find((s) => s.id === studio.id)!
  expect(moved.today).toHaveLength(before + 2)
  const split = after.items[moved.today[1]]
  expect(split.kind).toBe('tab')
  if (split.kind !== 'tab') throw Error('Missing Split View')
  expect(split.todayGroup?.title).toBe('Garden visits')
  const sibling = after.items[moved.today[0]]
  expect(sibling.kind === 'tab' && sibling.todayGroup?.id).toBe(split.todayGroup?.id)
  expect(split.activePage).toBe(split.pages[1].id)
  expect(split.pages.map((p) => p.url)).toEqual([d.url, d.url + 'next'])
  expect(split.weights).toEqual([0.4, 0.6])
  expect(split.axis).toBe('vertical')
})

test('open Little Arc pages stay offline through the switch and restore muted in their original Profile', async ({
  desktop: d,
}, info) => {
  const requests: string[] = []
  const server = createServer((req, res) => {
    requests.push(req.url ?? '')
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<title>Concert schedule</title><p>Opening night</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await d.skip()
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const address = base + '/tickets'
    const root = join(d.profile, 'Live Little Arc')
    writeArcFolder(root)
    addWindowSidebars(root, [
      littleSnapshot('Concert', address, business),
      littleSnapshot('Home', base + '/morning'),
    ])
    await folderPicker(d, root)
    await applicationAction(d, 'switchArc')
    await button(d, 'Choose Arc Folder…').click()
    await button(d, 'Continue').click()
    const dialog = modal(d)
    const windows = dialog.getByRole('checkbox', { name: /Little Arc windows/ })
    await expect(windows).not.toBeChecked()
    await expect(dialog).not.toContainText('Little Concert')
    await dialog.getByRole('checkbox', { name: /Archived tabs/ }).uncheck()
    await windows.check()
    await d.snap(info.outputPath('little-pages-review.png'))
    await button(d, 'Start Switch').click()
    await expect(dialog.getByText('Restore in Little Arc')).toBeVisible()
    await button(d, 'Done').click()
    await d.restart()
    const data = await d.snapshot()
    const studio = data.profiles.find((p) => p.name === 'Studio')!
    expect(data.archive).toHaveLength(2)
    const entry = data.archive.find((row) => row.profileId === studio.id)!
    expect(entry.tab.pages[0].url).toBe(address)
    const p = d.page
    const by = (name: string) => p.getByRole('button', { name, exact: true })
    await by('Switch to Fieldwork').click()
    await expect(p.locator('.space-name')).toHaveText('Fieldwork')
    expect(await p.evaluate((id) => window.arc.request('restoreLittle', id), entry.id)).toBeNull()
    await by('Switch to Client work').click()
    await expect(p.locator('.space-name')).toHaveText('Client work')
    await by('Library').click()
    await by('Archived Tabs').click()
    await by('Filter').click()
    await by('Little Arc').click()
    const rows = p.locator('.library-row')
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('Little Concert')
    expect(requests).toEqual([])
    const next = d.app.waitForEvent('window')
    await pick(d, rows.first(), ['Restore in Little Arc'])
    d.page = await next
    await d.ready('Concert schedule')
    const boot = await d.page.evaluate(() => window.arc.request('bootstrap', undefined))
    expect(boot.options).toMatchObject({ mode: 'little', profileId: studio.id })
    expect(boot.restoredPageId).toBe(entry.tab.pages[0].id)
    await expect
      .poll(() =>
        d.app.evaluate(
          ({ webContents }, url) =>
            webContents
              .getAllWebContents()
              .find((w) => w.getURL() === url)
              ?.isAudioMuted(),
          address,
        ),
      )
      .toBe(true)
    expect(requests.filter((path) => path === '/tickets')).toHaveLength(1)
    expect(requests).not.toContain('/morning')
    expect((await d.snapshot()).archive.map((row) => row.tab.pages[0].url)).toEqual([base + '/morning'])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

async function restoreBlankTrip(d: Desktop) {
  const root = join(d.profile, 'Blank window trip')
  writeArcFolder(root)
  addWindowVisits(root, d.url, d.url + 'fr', d.url + 'elsewhere', 'blank')
  await folderPicker(d, root)
  await d.beginSetup()
  const main = d.page
  await main.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const navigation = dialog.getByRole('checkbox', { name: /Back and Forward/ })
  const history = dialog.getByRole('checkbox', { name: /Browsing history/ })
  const blanks = dialog.getByRole('checkbox', { name: /Blank Windows/ })
  await expect(navigation).toHaveCount(0)
  await blanks.check()
  await expect(navigation).toBeChecked()
  await history.uncheck()
  await expect(navigation).toHaveCount(0)
  await history.check()
  await expect(navigation).toBeChecked()
  await button(d, 'Start Switch').click()
  const blank = await restoredBrowser(d)
  await button(d, 'Done').click()
  await expect(blank.locator('.blank-header')).toBeVisible()
  await expect(blank.locator('webview')).toHaveCount(0)
  await focusNativeWindow(d, blank)
  d.page = blank
  return { blank, main }
}

async function followBlankTrip(d: Desktop) {
  await d.ready('Hotel de Russie')
  await d.guestKey('[', [primary])
  await d.ready('Jardin de Paris')
  await d.guestKey(']', [primary])
  await d.ready('Hotel de Russie')
  await d.guestKey(']', [primary])
  await d.ready('Around Rome')
}

test('Blank Window loads only its own Back and Forward list on first selection', async ({
  desktop: d,
}) => {
  const { blank } = await restoreBlankTrip(d)
  await blank.locator('.side-row').filter({ hasText: 'Draft Travel-tab' }).click()
  await followBlankTrip(d)
})

test('moving an unopened Blank Window tab to a Space brings its Back and Forward list', async ({
  desktop: d,
}) => {
  const { blank, main } = await restoreBlankTrip(d)
  const closed = blank.waitForEvent('close')
  await blank.locator('.blank-header').hover()
  await pick(d, blank.getByRole('button', { name: 'Move to…' }), ['🍊 Fieldwork'], false, 'left')
  await closed
  d.page = main
  await expect(main.locator('.space-name')).toHaveText('Fieldwork')
  await followBlankTrip(d)
})

test('deleting a visit before opening a Blank Window tab forgets the pending history', async ({
  desktop: d,
}) => {
  const { blank, main } = await restoreBlankTrip(d)
  const boot = await blank.evaluate(() => window.arc.request('bootstrap', undefined))
  await main.evaluate((args) => window.arc.request('forget', args), {
    profileId: boot.options.profileId!,
    url: d.url + 'fr',
  })
  await blank.locator('.side-row').filter({ hasText: 'Draft Travel-tab' }).click()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest<number>('history.length')).toBe(1)
})

test('Back and Forward return with the matched Little Arc page after relaunch', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Little Arc trip')
  writeArcFolder(root)
  addWindowVisits(root, d.url, d.url + 'fr', d.url + 'elsewhere')
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const navigation = dialog.getByRole('checkbox', { name: /Back and Forward/ })
  const history = dialog.getByRole('checkbox', { name: /Browsing history/ })
  const panels = dialog.getByRole('checkbox', { name: /Little Arc windows/ })
  await expect(navigation).toHaveCount(0)
  await panels.check()
  await expect(navigation).toBeChecked()
  await history.uncheck()
  await expect(navigation).toHaveCount(0)
  await history.check()
  await expect(navigation).toBeChecked()
  await panels.uncheck()
  await expect(navigation).toHaveCount(0)
  await panels.check()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await d.restart()
  const main = d.page
  const by = (name: string) => main.getByRole('button', { name, exact: true })
  await by('Switch to Fieldwork').click()
  await by('Library').click()
  await by('Archived Tabs').click()
  await main.getByLabel('Search Archive').fill('Little Travel')
  const row = main.locator('.library-row').filter({ hasText: 'Little Travel' })
  await expect(row).toBeVisible()
  const next = d.app.waitForEvent('window')
  await pick(d, row, ['Restore in Little Arc'])
  d.page = await next
  await d.ready('Hotel de Russie')
  await d.page.getByRole('button', { name: 'Back', exact: true }).click()
  await d.ready('Jardin de Paris')
  await d.guestKey(']', [primary])
  await d.ready('Hotel de Russie')
  await d.guestKey(']', [primary])
  await d.ready('Around Rome')
})

test('Profile fonts imported outside the five Fonts controls reach CSS cursive and fantasy in a new tab', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Profile fonts')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const source = JSON.parse(await readFile(path, 'utf8'))
  const mac = process.platform === 'darwin'
  const cursive = mac ? 'Menlo' : 'DejaVu Sans Mono'
  const fantasy = mac ? 'Georgia' : 'DejaVu Serif'
  Object.assign(source.webkit.webprefs.fonts, {
    cursive: { Zyyy: cursive, Hans: fantasy },
    fantasy: { Zyyy: fantasy, Hant: cursive },
    serif: { Cyrl: cursive, Aran: 'Saved Urdu font' },
    sansserif: { Jpan: fantasy },
  })
  const raw = JSON.stringify(source)
  await writeFile(path, raw)
  await d.skip()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await modal(d)
    .getByRole('checkbox', { name: /Profile preferences/ })
    .check()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  expect(data.profiles.find((p) => p.name === 'Home')?.pageFonts).toBeUndefined()
  expect(data.profiles.find((p) => p.name === 'Studio')?.pageFonts?.families).toMatchObject({
    cursive,
    fantasy,
  })
  await d.page.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  const samples = () =>
    d.guest<number[]>(`(()=>{
    const sample=document.createElement('span')
    sample.textContent='Wellington III iii WWW 300'
    sample.style.cssText='display:inline-block;font-size:30px;white-space:nowrap'
    document.body.append(sample)
    const widths = [['en','cursive'],['zh-CN','cursive'],['zh-TW','fantasy'],['en','fantasy'],['ru','serif'],['ja','sans-serif'],['en','"${cursive}"'],['en','"${fantasy}"']].map(([lang,family])=>{
      sample.lang=lang
      sample.style.fontFamily=family
      return sample.getBoundingClientRect().width
    })
    sample.remove()
    return widths
  })()`)
  const [mono, serif] = (await samples()).slice(-2)
  expect(mono).not.toBe(serif)
  const widths = [mono, serif, mono, serif, mono, serif, mono, serif]
  await expect.poll(samples).toEqual(widths)
  await d.guest('document.getElementById("link").click()')
  await d.ready('Italian Gardens')
  await expect.poll(samples).toEqual(widths)
  await d.app.evaluate(async ({ webContents }) => {
    const page = webContents.getAllWebContents().find((w) => w.getTitle() === 'Italian Gardens')!
    await new Promise<void>((done) => {
      page.once('did-finish-load', () => done())
      page.reload()
    })
  })
  await expect.poll(samples).toEqual(widths)
  await expect
    .poll(() =>
      d.app.evaluate(({ webContents }) =>
        webContents
          .getAllWebContents()
          .find((w) => w.getTitle() === 'Italian Gardens')
          ?.debugger.isAttached(),
      ),
    )
    .toBe(false)
  await d.open('arc://settings/fonts')
  const systems = d.page.getByRole('region', { name: 'Fonts by writing system' })
  const selected = systems.getByRole('combobox', { name: 'Writing system' })
  await expect(selected.locator('option')).toHaveCount(5)
  await selected.selectOption('Aran')
  await expect(systems).toContainText('can’t apply')
  await expect(systems).toContainText('Saved Urdu font')
  await systems.getByRole('button', { name: /Remove/ }).click()
  await expect(selected.locator('option')).toHaveCount(4)
  await selected.selectOption('Cyrl')
  const family = systems.getByRole('combobox', { name: 'Cyrillic serif font' })
  await expect(family).toHaveValue(cursive)
  await systems.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('fonts-by-script.png'))
  await family.selectOption(fantasy)
  const studio = async () => (await d.snapshot()).profiles.find((p) => p.name === 'Studio')!.pageFonts!
  await expect.poll(async () => (await studio()).scripts?.Cyrl?.serif).toBe(fantasy)
  expect((await studio()).scripts).not.toHaveProperty('Aran')
  await d.open(d.url + '?font')
  await d.ready('A postcard from Rome')
  await expect.poll(samples).toEqual([mono, serif, mono, serif, serif, serif, mono, serif])
  await d.open('arc://settings/fonts')
  await selected.selectOption('Cyrl')
  await family.selectOption('')
  await expect(selected.locator('option')).toHaveCount(3)
  await expect.poll(async () => (await studio()).scripts?.Cyrl).toBeUndefined()
  expect((await studio()).families).toMatchObject({ cursive, fantasy })
  expect((await studio()).scripts).toEqual({
    Jpan: { sansSerif: fantasy },
    Hans: { cursive: fantasy },
    Hant: { fantasy: cursive },
  })
  expect(await readFile(path, 'utf8')).toBe(raw)
})

test('Tidy Downloads offers only verified renames and keeps both names searchable after relaunch', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const folder = join(d.profile, 'Downloads')
  await mkdir(folder, { recursive: true })
  const path = join(folder, 'Travel notes.pdf')
  const original = Buffer.alloc(1300, 42)
  await writeFile(path, original)
  const guid = 'BFE06CBF-FAE4-46CD-9449-E63A97122D1A'
  const source = join(root, 'StorableDownloadMetadata.json')
  const raw = JSON.stringify({
    version: 1,
    downloadIDToFilenameMap: {
      [guid]: {
        url: 'file:///Users/Previous%20Mac/Documents/Travel%20notes.pdf',
        date: base / 1000 + 60 - 978307200,
      },
    },
  })
  await writeFile(source, raw)
  const db = new DatabaseSync(join(root, 'User Data/Default/History'))
  try {
    db.exec('ALTER TABLE downloads ADD COLUMN hash BLOB; ALTER TABLE downloads ADD COLUMN guid TEXT')
    db.prepare('UPDATE downloads SET hash=?,guid=? WHERE id=1').run(
      createHash('sha256').update(original).digest(),
      guid.toLowerCase(),
    )
  } finally {
    db.close()
  }
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const receipt = modal(d)
  await expect(receipt.getByText('Your Spaces are ready')).toBeVisible()
  await receipt.getByLabel('Destination Profile').selectOption({ label: 'Home · Default' })
  await folderPicker(d, folder)
  await receipt.getByRole('button', { name: /^Reconnect Downloads/ }).click()
  const check = receipt.getByRole('checkbox', { name: /Travel notes.pdf.*Guide.pdf/ })
  await expect(check).not.toBeChecked()
  await expect(receipt.getByRole('region', { name: 'Renamed downloads' })).toBeVisible()
  await expect(receipt).not.toContainText('Previous Mac')
  await expect(button(d, 'Reconnect Selected')).toBeDisabled()
  await d.snap(info.outputPath('switch-renamed-download.png'))
  await check.click()
  await button(d, 'Reconnect Selected').click()
  await expect(receipt.getByText(/1 download reconnected/)).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const p = d.page
  await p.getByLabel('Library', { exact: true }).click()
  await p.getByRole('button', { name: 'Downloads', exact: true }).click()
  const row = p.locator('.download-row').filter({ hasText: 'Travel notes.pdf' })
  const search = p.getByLabel('Search Downloads')
  await search.fill('Guide.pdf')
  await expect(row.locator('.row-info')).toHaveAttribute('draggable', 'true')
  await search.fill('Travel notes')
  await expect(row).toBeVisible()
  await pick(d, row, ['Disconnect File'])
  await expect(row).toHaveCount(0)
  await search.fill('Guide.pdf')
  await expect(p.locator('.download-row').filter({ hasText: 'Guide.pdf' })).toBeVisible()
  expect(await readFile(source, 'utf8')).toBe(raw)
  expect(await readFile(path)).toEqual(original)
})

test('Switch restores display, activity and MIDI blocks only for the matching Profile', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Device settings')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const source = JSON.parse(await readFile(path, 'utf8'))
  const origin = new URL(d.url).origin
  Object.assign(source.profile.default_content_setting_values, {
    midi_sysex: 2,
    idle_detection: 1,
  })
  Object.assign(source.profile.content_settings.exceptions, {
    window_placement: { [origin + ',*']: { setting: 2 } },
    idle_detection: { 'http://127.0.0.1:*,*': { setting: 2 } },
    midi_sysex: { [origin + ',*']: { setting: 1 } },
  })
  const raw = JSON.stringify(source)
  await writeFile(path, raw)
  await d.skip()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await modal(d)
    .getByRole('checkbox', { name: /Profile preferences/ })
    .check()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await d.restart()
  const { profiles } = await d.snapshot()
  const home = profiles.find((p) => p.name === 'Home')!
  const studio = profiles.find((p) => p.name === 'Studio')!
  expect(home.sites[origin]).toBeUndefined()
  expect(home.blockedPermissions).toBeUndefined()
  expect(home.blockedSitePatterns).toBeUndefined()
  expect(studio.sites[origin].permissions).toEqual({ 'window-management': 'deny' })
  expect(studio.blockedPermissions).toContain('midi')
  expect(studio.blockedPermissions).not.toContain('idle-detection')
  await d.page.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  for (const permission of ['window-management', 'idle-detection'] as const) {
    await askSiteAccess(d, permission)
    await expect.poll(() => d.guest('window.answer')).toMatch(/^(denied|NotAllowedError)$/)
    await expect(d.page.locator('.permission')).toHaveCount(0)
  }
  expect(await readFile(path, 'utf8')).toBe(raw)
})

test('the switched Command Bar respects a removed Site Search after restart and keeps the other Profile intact', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const source = join(root, 'User Data/Profile 2/History')
  const history = new DatabaseSync(source)
  try {
    history.exec(`
      CREATE TABLE urls(id INTEGER PRIMARY KEY,url TEXT,title TEXT,hidden INTEGER);
      CREATE TABLE visits(id INTEGER PRIMARY KEY,url INTEGER,visit_time INTEGER,transition INTEGER);
      INSERT INTO urls VALUES(1,'https://work.example/search?q=Caf%C3%A9+shelves','Catalog',0);
      INSERT INTO urls VALUES(2,'https://work.example/search?q=Caf%C3%A9+link','Not a search',0);
    `)
    const insert = history.prepare('INSERT INTO visits(url,visit_time,transition) VALUES (?,?,?)')
    insert.run(1, chromiumTime(base + 10), 10)
    insert.run(2, chromiumTime(base + 20), 0)
  } finally {
    history.close()
  }
  const originalHistory = await readFile(source)
  const path = join(root, 'User Data/Profile 2/Web Data')
  const before = await readFile(path)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(modal(d)).toHaveCount(0)
  await d.restart()
  const p = d.page
  const visit = async (space: string) => {
    const current = p.locator('.space-name').first()
    if ((await current.textContent()) !== space)
      await p.getByRole('button', { name: 'Switch to ' + space, exact: true }).click()
    await expect(current).toHaveText(space)
    await p.keyboard.press(mod + '+t')
    const bar = p.getByRole('dialog', { name: 'Command Bar' })
    await expect(bar).toBeVisible()
    return bar
  }
  const bar = await visit('Client work')
  const input = bar.locator('input')
  await input.fill('work')
  await expect(bar.locator('.site-hint')).toContainText('Studio archive')
  await input.press('Tab')
  await expect(bar.locator('.scope')).toHaveText('Studio archive')
  const prefix = 'cafe\u0301'
  await p.keyboard.insertText(prefix)
  await expect(input).toHaveValue(prefix + ' shelves')
  await expect
    .poll(() => input.evaluate((field: HTMLInputElement) => field.selectionStart))
    .toBe(prefix.length)
  await input.press('Escape')
  await expect(bar.locator('.scope')).toHaveCount(0)
  expect(await readFile(source)).toEqual(originalHistory)
  await input.fill('youtube')
  await expect(bar.locator('.site-hint')).toHaveCount(0)
  await input.press('Tab')
  await expect(bar.locator('.scope')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
  const personal = await visit('Reading')
  await personal.locator('input').fill('youtube')
  await expect(personal.locator('.site-hint')).toContainText('YouTube')
  expect(await readFile(path)).toEqual(before)
})

test('an imported regional Site Search owns Tab even while the address field completes a global host', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Web Data')
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      ALTER TABLE keywords ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
      INSERT INTO keywords VALUES('Amazon','amazon.com','https://www.amazon.com/s?k={searchTerms}',0,2);
      INSERT INTO keywords VALUES('Amazon India','amazon.in','https://www.amazon.in/s?k={searchTerms}',0,1);
    `)
  } finally {
    db.close()
  }
  const before = await readFile(path)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const review = dialog
    .locator('details')
    .filter({ has: d.page.locator('summary').filter({ hasText: 'Site Search shortcuts' }) })
  await review.locator('summary').click()
  const work = review.getByRole('checkbox', { name: /work.*work\.example/ })
  const regional = review.getByRole('checkbox', { name: /amazon\.in/ })
  const inactive = review.getByRole('checkbox', { name: /amazon\.com/ })
  await expect(inactive).toBeDisabled()
  await expect(inactive).not.toBeChecked()
  await expect(regional).toBeChecked()
  await work.click()
  await expect(work).not.toBeChecked()
  await d.snap(info.outputPath('switch-site-search.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog).toContainText('1 Site Search shortcut kept inactive')
  await button(d, 'Done').click()
  await d.restart()
  const p = d.page
  const data = await d.snapshot()
  const space = data.spaces.find((s) => s.name === 'Client work')!
  const copy = data.profiles.find((profile) => profile.id === space.profileId)!
  expect(copy.searches.find((s) => s.keyword === 'work')).toMatchObject({
    inactive: true,
    template: 'https://work.example/search?q=%s',
  })
  await d.app.evaluate(({ session }, id) => {
    session
      .fromPartition('persist:arc-' + id)
      .protocol.handle(
        'https',
        () => new Response('<title>Shopping test</title>', { headers: { 'Content-Type': 'text/html' } }),
      )
  }, space.profileId)
  await p.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  await expect(p.locator('.space-name').first()).toHaveText('Client work')
  const field = p.locator('.command input')
  await p.keyboard.press(mod + '+t')
  await field.fill('amazon')
  await expect(field).toHaveValue('amazon.com')
  await expect(p.locator('.site-hint')).toContainText('Amazon India')
  await field.press('Tab')
  await expect(p.locator('.command .scope')).toHaveText('Amazon India')
  await field.fill('tea & coffee')
  await field.press('Enter')
  await d.ready('Shopping test')
  const result = new URL((await d.guest('location.href')) as string)
  expect(result.origin + result.pathname).toBe('https://www.amazon.in/s')
  expect([...result.searchParams]).toEqual([['k', 'tea & coffee']])
  expect(await readFile(path)).toEqual(before)
})

for (const mode of ['secure', 'off', 'custom']) {
  test(
    'Secure DNS review keeps the switch offline and separates the device setting · ' + mode,
    async ({ desktop: d }, info) => {
      const root = join(d.profile, 'Arc Fixture')
      writeArcFolder(root)
      const file = join(root, 'User Data/Local State')
      const state = JSON.parse(await readFile(file, 'utf8'))
      const secret = 'https://private.example.test/opaque-token{?dns}'
      const endpoint = 'https://dns.google/dns-query{?dns}'
      const source = JSON.stringify({
        ...state,
        dns_over_https:
          mode === 'off'
            ? { mode }
            : { mode: 'secure', templates: mode === 'secure' ? endpoint : secret },
      })
      await writeFile(file, source)
      await d.app.evaluate(({ app }) => {
        const calls: unknown[] = []
        Object.assign(app, { resolverChanges: calls })
        app.configureHostResolver = (options) => {
          calls.push(options)
        }
      })
      const changes = () =>
        d.app.evaluate(({ app }) => (app as unknown as { resolverChanges: unknown[] }).resolverChanges)
      await folderPicker(d, root)
      await d.beginSetup()
      await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
      await button(d, 'Choose Arc Folder…').click()
      await button(d, 'Continue').click()
      const dialog = modal(d)
      const offer = dialog.getByRole('checkbox', { name: /Review Secure DNS after switching/ })
      await expect(offer).not.toBeChecked()
      await expect(offer).toContainText(
        mode === 'secure' ? 'Google (Public DNS)' : mode === 'off' ? 'Off' : 'Custom configuration',
      )
      await expect(dialog).not.toContainText('opaque-token')
      await offer.check()
      await button(d, 'Start Switch').click()
      await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
      await button(d, 'Done').click()
      await expect(dialog).toHaveCount(0)
      await applicationAction(d, 'switchArc')
      await button(d, 'View last switch').click()
      const summary = dialog.locator('summary').filter({ hasText: 'Review Secure DNS' })
      await summary.click()
      const review = dialog.locator('.switch-dns')
      await expect(review).toContainText('OS default')
      await expect(dialog).not.toContainText('opaque-token')
      expect(
        JSON.stringify(await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))),
      ).not.toContain('opaque-token')
      expect(await changes()).toEqual([])
      if (mode === 'custom') {
        await expect(review).toContainText('arc://settings/security')
        await expect(review.getByRole('button')).toHaveCount(0)
        await expect(review.getByRole('checkbox')).toHaveCount(0)
      } else {
        const check = review.getByRole('checkbox', { name: /all Profiles, including Incognito/ })
        const apply = review.getByRole('button', {
          name: mode === 'secure' ? 'Use Google (Public DNS)' : 'Turn Off Secure DNS',
        })
        await expect(apply).toBeDisabled()
        await check.check()
        await expect(apply).toBeEnabled()
        await summary.click()
        await expect(review).toHaveCount(0)
        await summary.click()
        await expect(check).not.toBeChecked()
        expect(await changes()).toEqual([])
        await check.check()
        // Simulate a change from the Security pane during review.
        await d.page.evaluate(async (endpoint) => {
          await window.arc.request('secureDNS', { mode: 'secure', endpoint })
        }, secret)
        await expect(check).not.toBeChecked()
        await expect(apply).toBeDisabled()
        await expect(review).toContainText('Custom configuration')
        await expect(dialog).not.toContainText('opaque-token')
        await check.check()
        await apply.scrollIntoViewIfNeeded()
        await d.snap(info.outputPath('switch-dns-' + mode + '.png'))
        await apply.click()
        await expect(review).toContainText('already uses Arc’s setting')
        expect(await changes()).toEqual([
          { secureDnsMode: 'secure', secureDnsServers: [secret], enableBuiltInResolver: true },
          mode === 'secure'
            ? { secureDnsMode: 'secure', secureDnsServers: [endpoint], enableBuiltInResolver: true }
            : { secureDnsMode: 'off', secureDnsServers: [] },
        ])
        await d.page.evaluate(() => window.arc.request('secureDNS', { mode: 'automatic' }))
      }
      await button(d, 'Done').click()
      expect(await readFile(file, 'utf8')).toBe(source)
      expect(JSON.stringify(await d.snapshot())).not.toContain('dns.google')
    },
  )
}

async function reviewSignIn(d: Desktop, root: string, pinBookmarks = true) {
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  if (!pinBookmarks)
    await modal(d)
      .getByRole('checkbox', { name: /Pin a copy of my bookmarks/ })
      .uncheck()
  await button(d, 'Start Switch').click()
  const dialog = modal(d)
  const summary = dialog.locator('summary').filter({ hasText: 'Sign in to websites' })
  await expect(summary).toBeVisible()
  const data = await d.snapshot()
  const [home, work] = data.profiles
  await d.app.evaluate(
    ({ session }, profiles) => {
      for (const { id, name } of profiles) {
        const ses = session.fromPartition('persist:arc-' + id)
        const pages: string[] = []
        Object.assign(ses, { pages })
        ses.protocol.handle('https', (r) => {
          if (!r.url.endsWith('/favicon.ico')) pages.push(r.url)
          return new Response('<title>' + name + ' homepage</title>', {
            headers: { 'Content-Type': 'text/html' },
          })
        })
      }
    },
    data.profiles.map(({ id, name }) => ({ id, name })),
  )
  const pages = () =>
    d.app.evaluate(
      ({ session }, ids) =>
        ids.map((id) => Reflect.get(session.fromPartition('persist:arc-' + id), 'pages') as string[]),
      [home.id, work.id],
    )
  const site = (name: string) => dialog.getByRole('checkbox', { name, exact: true })
  const picker = dialog.getByLabel('Destination Profile')
  return { dialog, summary, data, home, work, pages, site, picker }
}

test('signing back in starts only selected HTTPS homepages in the chosen Profile', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const original = JSON.parse(await readFile(file, 'utf8'))
  const items = original.sidebar.containers[1].items
  original.sidebar.containers[1].spaces[5].customInfo.iconType = { icon: { _0: 'linear' } }
  original.sidebar.containers[1].spaces[1].customInfo.iconType = { icon: 'figma' }
  const diary = 'https://journal.example:8443'
  const drawing = 'https://sketch.example'
  const studio = 'https://office.example'
  items.favorite.data.tab.savedURL = diary + '/inbox?folder=private'
  items.left.data.tab.savedURL = drawing + '/board/one#notes'
  items.right.data.tab.savedURL = diary + '/account/another'
  items.book.data.tab.savedURL = 'http://cleartext.example/ignored'
  items.studio.data.tab.savedURL = studio + '/studio'
  items.project.data.tab.savedURL = studio + '/team'
  for (let n = 1; n <= 10; n++) {
    const id = 'team-' + n
    items.board.childrenIds.push(id)
    items[id] = { data: { tab: { savedURL: 'https://team-' + n + '.example/board' } } }
  }
  await writeFile(file, JSON.stringify(original))
  const before = await readFile(file)
  const { dialog, summary, data, home, work, pages, site, picker } = await reviewSignIn(d, root)
  await picker.selectOption(work.id)
  await summary.click()
  await expect(button(d, 'Open Sites')).toBeDisabled()
  await expect(dialog.locator('.switch-site')).toHaveCount(11)
  const filter = dialog.getByRole('searchbox', { name: 'Find a site' })
  await filter.fill('office')
  await site(studio).click()
  await filter.fill('TEAM-9')
  await expect(site(studio)).toBeChecked()
  await expect(dialog.locator('.switch-site')).toHaveCount(2)
  await expect(button(d, 'Open Site')).toBeEnabled()
  await summary.click()
  await expect(site(studio)).toHaveCount(0)
  await summary.click()
  await expect(site(studio)).not.toBeChecked()
  await site(studio).click()
  await picker.selectOption(home.id)
  await summary.click()
  await expect(button(d, 'Open Sites')).toBeDisabled()
  await expect(dialog.locator('.switch-site')).toHaveText([diary, drawing, 'https://notes.example'])
  await site(diary).click()
  await site(drawing).click()
  await button(d, 'Clear selection').click()
  await expect(site(diary)).not.toBeChecked()
  await site(diary).click()
  await site(drawing).click()
  await button(d, 'Open Sites').scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-sites.png'))
  expect(await pages()).toEqual([[], []])
  await button(d, 'Open Sites').click()
  await expect(dialog).toHaveCount(0)
  await d.ready('Home homepage')
  expect(await pages()).toEqual([[diary + '/'], []])
  const after = await d.snapshot()
  const first = after.spaces[0]
  expect(first.profileId).toBe(home.id)
  expect(first.icon).toBe('symbol:linear')
  expect(after.spaces[1].icon).toBe('symbol:figma')
  await expect(d.page.locator('.space-heading [data-symbol="linear"]')).toBeVisible()
  await expect(d.page.locator('.dock-glyph [data-symbol="figma"]')).toBeVisible()
  expect(first.today.slice(2)).toEqual(data.spaces[0].today)
  expect(first.activeId).toBe(first.today[0])
  expect(after.items[first.today[1]]).toMatchObject({ kind: 'tab', pages: [{ url: drawing + '/' }] })
  expect(after.spaces[1].today).toEqual(data.spaces[1].today)
  expect(after.items[home.favorites[0]]).toEqual(data.items[home.favorites[0]])
  expect(await readFile(file)).toEqual(before)
})

test('Today sign-in is opt in, stays in one Profile and opens only the chosen Space', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const original = JSON.parse(await readFile(file, 'utf8'))
  const items = original.sidebar.containers[1].items
  const diary = 'https://diary.example:8443'
  const pin = 'https://sketch.example'
  const client = 'https://client.example'
  items.favorite.data.tab.savedURL = pin + '/album'
  items.child.data.tab.savedURL = pin + '/another/album'
  items.parent.data.tab.savedURL = diary + '/inbox?folder=private#read'
  items.task.data.tab.savedURL = client + '/private'
  await writeFile(file, JSON.stringify(original))
  const before = await readFile(file)
  const { dialog, summary, data, home, work, pages, site, picker } = await reviewSignIn(d, root)
  const [fieldwork, clientWork, reading] = data.spaces
  expect(fieldwork.profileId).toBe(home.id)
  expect(clientWork.profileId).toBe(work.id)
  const destination = dialog.getByRole('combobox', { name: 'Open sites in Space' })
  const today = site('Include Today tabs')
  await picker.selectOption(work.id)
  await summary.click()
  await expect(destination).toHaveCount(0)
  await expect(today).not.toBeChecked()
  await expect(site(client)).toHaveCount(0)
  await today.click()
  await expect(site(diary)).toHaveCount(0)
  await site(client).click()
  await picker.selectOption(home.id)
  await summary.click()
  await expect(today).not.toBeChecked()
  await expect(site(client)).toHaveCount(0)
  await expect(site(diary)).toHaveCount(0)
  await expect(button(d, 'Open Sites')).toBeDisabled()
  await expect(destination).toHaveValue(fieldwork.id)
  expect(
    await destination.evaluate((el) => {
      const row = el.closest('label')!
      const body = row.parentElement!
      const caption = body.querySelector('.switch-extension-info')!.getBoundingClientRect()
      const { left, right } = row.getBoundingClientRect()
      return [left - caption.left, right - caption.right]
    }),
  ).toEqual([0, 0])
  await expect(destination.locator('option')).toHaveText([fieldwork.name, reading.name])
  await destination.selectOption(reading.id)
  await today.click()
  await expect(site(pin)).toHaveCount(1)
  await expect(site(client)).toHaveCount(0)
  await expect(dialog.locator('.switch-site').filter({ hasText: diary })).toHaveCount(1)
  await expect(dialog.locator('.switch-site').filter({ hasText: 'folder=private' })).toHaveCount(0)
  await site(pin).click()
  await site(diary).click()
  await today.click()
  await expect(site(pin)).toBeChecked()
  await expect(site(diary)).toHaveCount(0)
  await expect(button(d, 'Open Site')).toBeEnabled()
  await today.click()
  await expect(site(diary)).not.toBeChecked()
  await summary.click()
  await summary.click()
  await expect(today).not.toBeChecked()
  await expect(site(pin)).not.toBeChecked()
  await expect(destination).toHaveValue(fieldwork.id)
  await destination.selectOption(reading.id)
  await today.click()
  await site(diary).click()
  await site(pin).click()
  await button(d, 'Open Sites').scrollIntoViewIfNeeded()
  await afterPaint(d)
  await expect(dialog.getByText('Today · Opens first')).toBeVisible()
  await d.snap(info.outputPath('switch-sites-today.png'))
  expect(await pages()).toEqual([[], []])
  await button(d, 'Open Sites').click()
  await expect(dialog).toHaveCount(0)
  await d.ready('Home homepage')
  expect(await pages()).toEqual([[diary + '/'], []])
  const after = await d.snapshot()
  const opened = after.spaces.find((s) => s.id === reading.id)!
  expect(opened.activeId).toBe(opened.today[0])
  expect(after.items[opened.today[0]]).toMatchObject({ kind: 'tab', pages: [{ url: diary + '/' }] })
  expect(after.items[opened.today[1]]).toMatchObject({ kind: 'tab', pages: [{ url: pin + '/' }] })
  expect(opened.today.slice(2)).toEqual(reading.today)
  expect(after.spaces[0].today).toEqual(fieldwork.today)
  for (const id of fieldwork.today) expect(after.items[id]).toEqual(data.items[id])
  expect(after.spaces[1].today).toEqual(clientWork.today)
  expect(await readFile(file)).toEqual(before)
})

test('reviewing ad blocker lists waits for every download and copies only checked site exceptions', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'BlockList.json')
  const source = JSON.stringify({
    enabledBlockLists: [{ id: 'EasyList' }, 'de', 'AdGuardCookies'],
    excludedHosts: ['ignore.example', 'keep.example', '*.invalid'],
    blockListData: { de: { contents: ['https://private.example/rules', { text: '##.private' }] } },
  })
  await writeFile(file, source)
  await d.app.evaluate(({ net }) => {
    const calls: { url: string; credentials?: string; redirect?: string }[] = []
    Object.assign(net, { filterCalls: calls })
    const handler: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), credentials: init?.credentials, redirect: init?.redirect })
      return calls.length === 1
        ? new Response('Unavailable', { status: 503 })
        : new Response('##.postcard-sponsor\n/ordinary.js$script')
    }
    Object.assign(net, { fetch: handler })
    globalThis.fetch = handler
  })
  const calls = () => d.app.evaluate(({ net }) => Reflect.get(net, 'filterCalls'))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const offer = dialog.getByRole('checkbox', { name: /Review ad blocker lists after switching/ })
  await expect(offer).not.toBeChecked()
  await expect(offer).toContainText('EasyList Germany')
  await expect(dialog).not.toContainText('private.example')
  await offer.check()
  await dialog.locator('summary').filter({ hasText: 'Ad blocker exceptions' }).click()
  await dialog.getByRole('checkbox', { name: 'ignore.example' }).check()
  await expect(dialog.getByRole('checkbox', { name: 'keep.example' })).not.toBeChecked()
  await d.snap(info.outputPath('switch-filter-choices.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  const defaults = { blockAds: true, blockTrackers: true, blockCookieBanners: false }
  const before = await d.snapshot()
  expect(before.settings).toMatchObject(defaults)
  for (const p of before.profiles) {
    expect(p.sites['https://ignore.example']?.blockAds).toBe(false)
    expect(p.sites['https://keep.example']).toBeUndefined()
  }
  const summary = dialog.locator('summary').filter({ hasText: 'Review ad blocker lists' })
  await summary.click()
  const review = dialog.locator('.switch-dns')
  await expect(review).toContainText('easylist.to')
  const record = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
  expect(JSON.stringify(record)).not.toContain('private.example')
  expect(JSON.stringify(record)).not.toContain('ignore.example')
  if (record.stage !== 'done') throw Error('Missing receipt')
  for (const [ticket, install] of [
    [record.report.id, 'fr'],
    ['unknown', 'de'],
  ]) {
    expect(
      await d.page.evaluate(
        async ({ ticket, install }) =>
          window.arc.request('switchFilters', { ticket, install }).then(
            () => false,
            () => true,
          ),
        { ticket, install },
      ),
    ).toBe(true)
  }
  const check = review.getByRole('checkbox')
  const apply = review.getByRole('button', { name: 'Download and apply' })
  await expect(apply).toBeDisabled()
  await check.check()
  await expect(apply).toBeEnabled()
  await d.snap(info.outputPath('switch-filters.png'))
  await summary.click()
  await summary.click()
  await expect(apply).toBeDisabled()
  await check.check()
  expect(await calls()).toEqual([])
  await apply.click()
  await expect(review.getByRole('alert')).toContainText('current selection stays')
  expect((await d.snapshot()).settings).toMatchObject(defaults)
  await expect(check).not.toBeChecked()
  await check.check()
  await apply.click()
  await expect(review.getByRole('status')).toHaveText('Your active lists match.')
  const expected = {
    blockAds: true,
    blockTrackers: false,
    blockCookieBanners: true,
    filterLists: { trackers: false, fanboy: false, de: true },
  }
  expect((await d.snapshot()).settings).toMatchObject(expected)
  const request = {
    url: 'https://easylist.to/easylistgermany/easylistgermany.txt',
    credentials: 'omit',
    redirect: 'error',
  }
  expect(await calls()).toEqual([request, request])
  await button(d, 'Done').click()
  await d.restart()
  expect((await d.snapshot()).settings).toMatchObject(expected)
  await applicationAction(d, 'switchArc')
  await button(d, 'View last switch').click()
  await modal(d).locator('summary').filter({ hasText: 'Review ad blocker lists' }).click()
  await expect(
    modal(d).getByRole('status').filter({ hasText: 'Your active lists match.' }),
  ).toBeVisible()
  await button(d, 'Done').click()
  await d.open(d.url.replace('127.0.0.1', 'news.localhost') + 'filters')
  await d.ready('Filter test')
  // An actual request matches the restored downloaded filter. The site
  // has no blocker exception, and tracker protection was turned off.
  expect(await d.guest('window.loads')).toContain('/_lib/ga.js')
  expect(await d.guest('window.loads')).not.toContain('/ordinary.js')
  expect(await readFile(file, 'utf8')).toBe(source)
})

test('Switch follows the saved Profile list independently of Space order across a restart', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Saved order')
  writeArcFolder(root)
  const metadata = join(root, 'User Data', 'Local State')
  const local = JSON.parse(await readFile(metadata, 'utf8'))
  local.profile.profiles_order = ['Profile 2', 'Default']
  const before = JSON.stringify(local)
  await writeFile(metadata, before)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await expect(dialog.locator('.switch-card strong')).toHaveText(['Studio', 'Home'])
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  const data = await d.snapshot()
  expect(data.profiles.map((p) => p.name)).toEqual(['Studio', 'Home'])
  const [studio, home] = data.profiles
  expect(data.spaces.map((s) => [s.name, s.profileId])).toEqual([
    ['Fieldwork', home.id],
    ['Client work', studio.id],
    ['Reading', home.id],
  ])
  expect(data.lastSpaceId).toBe(data.spaces[1].id)
  await d.restart()
  const next = await d.snapshot()
  expect(next.lastSpaceId).toBe(data.lastSpaceId)
  expect(next.profiles.map((p) => p.id)).toEqual([studio.id, home.id])
  const opened = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await opened
  await settings.getByRole('tab', { name: 'Profiles' }).click()
  const buttons = settings.locator('.profile-list button[aria-pressed]')
  await expect(buttons.locator('span')).toHaveText(['Studio', 'Home'])
  await expect(buttons.locator('small')).toHaveText(['1 Space', '2 Spaces'])
  expect(await readFile(metadata, 'utf8')).toBe(before)
})

test('standalone sidebar recovery keeps links in fresh Profiles without assigning unrelated Favorites', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Unmatched owner')
  writeArcFolder(root)
  const path = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(await readFile(path, 'utf8'))
  const container = sidebar.sidebar.containers[1]
  container.spaces[1].profile = { default: true, ...business }
  container.spaces[3].profile = { default: false }
  container.spaces[5].profile = 'Recovered Profile 1'
  container.topAppsContainerIDs = ['Recovered Profile 1', 'apps', { default: false }, 'work-apps']
  const before = JSON.stringify(sidebar)
  await writeFile(path, before)
  const initial = await d.snapshot()
  await folderPicker(d, path)
  await applicationAction(d, 'import')
  await d.page.getByRole('button', { name: /Choose File/ }).click()
  const dialog = d.page.getByRole('dialog', { name: 'Import Preview' })
  await expect(dialog.getByRole('status')).toContainText('separate recovered Profiles')
  await expect(dialog.locator('.import-name small')).toHaveText([
    'Recovered Profile 1',
    'Recovered Profile 2',
    'Recovered Profile 3',
  ])
  await dialog.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const result = await d.snapshot()
  const recovered = result.profiles.slice(initial.profiles.length)
  expect(recovered.map((p) => p.favorites.length)).toEqual([1, 0, 0])
  for (const [i, name] of ['Fieldwork', 'Client work', 'Reading'].entries()) {
    const space = result.spaces.find((s) => s.name === name)!
    expect(space.profileId).toBe(recovered[i].id)
    expect(space.pinned).toHaveLength(1)
  }
  expect(JSON.stringify(result.items)).not.toContain('Work dashboard')
  expect(await readFile(path, 'utf8')).toBe(before)
})

test('Little Arc site review restores the chosen Profile for an external link after relaunch', async ({
  desktop: d,
}, info) => {
  test.setTimeout(75_000)
  const root = join(d.profile, 'Little Arc choices')
  writeArcFolder(root)
  const path = join(root, 'company.thebrowser.Browser.plist')
  const host = new URL(d.url).hostname
  const body = `<plist version="1.0"><dict>
    <key>domainToProfilePreferences</key>
    <dict>
      <key>${host}</key><string>Default</string>
      ${Array.from({ length: 10 }, (_, n) => '<key>team-' + n + '.example</key><string>Profile 2</string>').join('')}
    </dict>
    <key>shouldBypassConfirmLittleBrowserProfileDialog</key><true/>
    <key>openExternalLinksInLittleBrowserEnabled</key><true/>
  </dict></plist>`
  await writeFile(path, body)
  await writeFile(join(root, 'StorableLinkRouting.json'), '{}')
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const sites = dialog.locator('details').filter({ hasText: 'Little Arc Profile choices' })
  await expect(sites).toContainText('0 of 11 selected')
  await sites.locator('summary').click()
  const filter = sites.getByRole('searchbox')
  await filter.fill('Studio')
  await expect(sites.getByRole('checkbox')).toHaveCount(10)
  await sites.getByRole('button', { name: /Select matching sites/ }).click()
  await expect(sites).toContainText('10 of 11 selected')
  await button(d, 'Back').click()
  await dialog.getByRole('checkbox', { name: /Studio/ }).uncheck()
  await dialog.getByRole('checkbox', { name: /Studio/ }).check()
  await button(d, 'Continue').click()
  await expect(sites).toContainText('0 of 11 selected')
  await sites.locator('summary').click()
  const pickSite = sites.getByRole('checkbox', { name: /Home/ })
  await expect(pickSite).toContainText(host)
  await pickSite.check()
  const confirm = dialog.getByRole('checkbox', { name: /Use Arc’s confirmation setting/ })
  await expect(confirm).not.toBeChecked()
  await confirm.check()
  await filter.fill(host)
  await expect(sites.getByRole('checkbox')).toHaveCount(1)
  await expect(pickSite).toBeChecked()
  await pickSite.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-little-sites.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog).toContainText('Little Arc will change Profiles without asking first.')
  await dialog.locator('summary').filter({ hasText: 'What was copied' }).click()
  await expect(dialog).toContainText('1 Little Arc site')
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  expect(await readFile(path, 'utf8')).toBe(body)
  await d.restart()
  const after = await d.snapshot()
  expect(after.lastSpaceId).toBe(after.spaces[1].id)
  const opened = d.app.waitForEvent('window')
  await d.app.evaluate(
    ({ app }, url) => app.emit('open-url', { preventDefault() {} }, url),
    d.url + 'little-redirect',
  )
  d.page = await opened
  await d.ready('Italian Gardens')
  const indicator = d.page.locator('.little-profile')
  await expect(indicator).toHaveText('Home')
  await expect(d.page.locator('.little-location')).toHaveText('localhost')
  await expect(d.page.locator('.open-in')).toHaveText('Open in Fieldwork')
  await d.app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
  await pick(d, indicator, ['Studio'], false, 'left')
  await expect(indicator).toHaveText('Studio')
  await d.ready('Italian Gardens')
})

test('Reading List opens in the chosen Switch Profile with its original titles and read state after restart', async ({
  desktop: d,
}, info) => {
  test.setTimeout(75_000)
  const root = join(d.profile, 'Saved pages in Arc')
  writeArcFolder(root)
  addReadingLists(root)
  const path = join(root, 'User Data/Default/Sync Data/LevelDB')
  const files = await import('node:fs/promises')
  const bytes = async () =>
    Promise.all(
      (await files.readdir(path)).sort().map(async (f) =>
        createHash('sha256')
          .update(await readFile(join(path, f)))
          .digest('hex'),
      ),
    )
  const before = await bytes()
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const receipt = modal(d)
  const check = receipt.getByRole('checkbox', { name: /Reading List/ })
  await expect(check).toBeChecked()
  await check.uncheck()
  await button(d, 'Back').click()
  await button(d, 'Continue').click()
  await expect(check).not.toBeChecked()
  await check.check()
  await button(d, 'Start Switch').click()
  await expect(receipt.getByText('Your Spaces are ready')).toBeVisible()
  await receipt.getByLabel('Destination Profile').selectOption({ label: 'Home · Default' })
  await receipt.getByRole('button', { name: /Open Reading List/ }).click()
  await expect(receipt).toHaveCount(0)
  const list = () => d.page.locator('.reading-panel')
  await expect(list().getByText('Sketches')).toBeVisible()
  await list().getByRole('button', { name: "Expand Pages you've read" }).click()
  await expect(list().getByText('Haru · 春')).toBeVisible()
  await expect(list().getByText('Work copy')).toHaveCount(0)
  await d.snap(info.outputPath('switch-reading-list.png'))
  await d.restart()
  await d.page.keyboard.press(mod + '+t')
  await d.page.locator('.command input').fill('Reading List')
  await d.page.locator('.result').filter({ hasText: 'Reading List' }).first().click()
  await expect(list().getByText('Sketches')).toBeVisible()
  await list().getByRole('button', { name: "Expand Pages you've read" }).click()
  await expect(list().getByText('Haru · 春')).toBeVisible()
  await d.page.evaluate(() => window.arc.request('command', { id: 'space:2' }))
  await expect(list()).toHaveCount(0)
  await d.page.keyboard.press(mod + '+t')
  await d.page.locator('.command input').fill('Reading List')
  await d.page.locator('.result').filter({ hasText: 'Reading List' }).first().click()
  await expect(list().getByText('Work copy')).toBeVisible()
  await expect(list().getByText('Sketches')).toHaveCount(0)
  expect(await bytes()).toEqual(before)
})

test('Switch changes an existing global Little Arc key only after review and keeps it through restart', async ({
  desktop: d,
}, info) => {
  test.skip(!virtualDisplay && !hostedMac, 'Use only an isolated test desktop')
  const root = join(d.profile, 'Little Arc keys')
  writeArcFolder(root)
  const file = join(root, 'StorableKeyBindings.json')
  const source = JSON.stringify({
    userOverrides: {
      showLittleArc: {
        shortcut: { deviceIndependentModifierFlags: 0x1a0000, keyEquivalent: 'u' },
        priority: 'overrideWebView',
      },
    },
  })
  await writeFile(file, source)
  const old = createWorkspace()
  old.settings.globalLittle = true
  old.settings.shortcuts.little = 'Mod+Alt+Shift+Y'
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(old))
  await d.launch()
  const registered = () =>
    d.app.evaluate(({ globalShortcut }) =>
      ['Y', 'U'].map((key) => globalShortcut.isRegistered('CommandOrControl+Alt+Shift+' + key)),
    )
  await expect.poll(registered).toEqual([true, false])
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  const dialog = modal(d)
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const keys = dialog.getByRole('checkbox', { name: /^Keyboard shortcuts\b/ })
  await expect(keys).toBeVisible()
  if (!(await keys.isChecked())) await keys.click()
  const change = dialog.getByRole('checkbox', { name: /for Little Arc in any app/ })
  const label = mod === 'Meta' ? '⌥⇧⌘' : 'Ctrl+Alt+Shift+'
  await expect(change).toContainText('Use ' + label + 'U')
  await expect(change).toContainText('Replaces ' + label + 'Y')
  await expect(change).not.toBeChecked()
  await change.click()
  await expect(change).toBeChecked()
  await keys.click()
  await expect(change).toHaveCount(0)
  await keys.click()
  await expect(change).not.toBeChecked()
  await change.click()
  await expect(change).toBeChecked()
  await expect(change).toBeInViewport({ ratio: 1 })
  await afterPaint(d)
  await d.snap(info.outputPath('switch-little-key.png'))
  expect(await registered()).toEqual([true, false])
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect.poll(registered).toEqual([false, true])
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const { settings } = await d.snapshot()
  expect(settings.globalLittle).toBe(true)
  expect(settings.shortcuts.little).toBe('Mod+Alt+Shift+U')
  expect(settings.priorities.little).toBe('browser')
  await expect.poll(registered).toEqual([false, true])
  expect(await readFile(file, 'utf8')).toBe(source)
  if (virtualDisplay) {
    const win = await d.app.browserWindow(d.page)
    try {
      await win.evaluate((w) => w.hide())
      const next = d.app.waitForEvent('window', { timeout: 8000 })
      desktopKey('little')
      await expect((await next).locator('.app.little')).toBeVisible()
      expect(await win.evaluate((w) => w.isVisible())).toBe(false)
    } finally {
      await win.evaluate((w) => w.show())
      await win.dispose()
    }
  }
})

test('Switch leaves an occupied Little Arc key alone when turning on its use in other apps', async ({
  desktop: d,
}, info) => {
  test.skip(!virtualDisplay && !hostedMac, 'Use only an isolated test desktop')
  const root = join(d.profile, 'Unavailable Little Arc key')
  writeArcFolder(root)
  await writeFile(
    join(root, 'StorableKeyBindings.json'),
    JSON.stringify({
      userOverrides: {
        showLittleArc: {
          shortcut: { deviceIndependentModifierFlags: 0x1a0000, keyEquivalent: 'u' },
        },
      },
    }),
  )
  const held = await d.app.evaluate(({ globalShortcut }) =>
    globalShortcut.register('CommandOrControl+Alt+Shift+U', () => {}),
  )
  expect(held).toBe(true)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  const dialog = modal(d)
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const settings = dialog.getByLabel('Additional Arc settings')
  const scope = settings.getByRole('checkbox', { name: /^Little Arc shortcut/ })
  await expect(scope).not.toBeChecked()
  const change = settings.getByRole('checkbox', { name: /Use Arc’s saved shortcut/ })
  await expect(change).toHaveCount(0)
  await scope.click()
  await expect(change).not.toBeChecked()
  await change.click()
  const label = mod === 'Meta' ? '⌥⇧⌘U' : 'Ctrl+Alt+Shift+U'
  await expect(scope).toContainText('Use ' + label + ' in any app.')
  await scope.click()
  await expect(change).toHaveCount(0)
  await scope.click()
  await expect(change).not.toBeChecked()
  await change.click()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-little-global.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await dialog.getByText(/^Things to check/).click()
  await expect(dialog.getByText(/Little Arc shortcut could not be changed/)).toBeVisible()
  const registered = await d.app.evaluate(({ globalShortcut }) => {
    const key = 'CommandOrControl+Alt+Shift+U'
    const result = [
      globalShortcut.isRegistered(key),
      globalShortcut.isRegistered('CommandOrControl+Alt+N'),
    ]
    globalShortcut.unregister(key)
    return result
  })
  expect(registered).toEqual([true, false])
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const { settings: saved } = await d.snapshot()
  expect(saved.globalLittle).toBe(false)
  expect(saved.shortcuts.little).toBeUndefined()
})

test('Switch previews Mac shortcut states and keeps the chosen keys and removals through restart', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Keys')
  writeArcFolder(root)
  const file = join(root, 'StorableKeyBindings.json')
  const rows = [
    {
      action: { identifier: 'showSidebar', name: 'Source name' },
      source: { userDefined: {} },
      state: { valid: { _0: { keyEquivalent: 'u', deviceIndependentModifierFlags: 0x120000 } } },
      priority: { overrideWebView: {} },
    },
    {
      action: { identifier: 'item3' },
      source: { userDefined: {} },
      state: { valid: { _0: { keyEquivalent: '3', deviceIndependentModifierFlags: 0x100000 } } },
      priority: { promptAfterConsumedByWebView: {} },
    },
    {
      action: { identifier: 'space2' },
      source: { userDefined: {} },
      state: { unset: {} },
      priority: { low: {} },
    },
    {
      action: { identifier: 'viewHistory' },
      source: { userDefined: {} },
      state: {
        conflict: { shortcut: { keyEquivalent: 'u', deviceIndependentModifierFlags: 0x120000 } },
      },
      priority: { low: {} },
    },
  ]
  const source = JSON.stringify({ userOverrides: rows })
  await writeFile(file, source)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  const dialog = modal(d)
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const option = dialog.getByRole('checkbox', { name: /^Keyboard shortcuts\b/ })
  const reminders = dialog.getByRole('checkbox', { name: /^Global shortcut reminders\b/ })
  await expect(option).not.toBeChecked()
  await expect(
    dialog.getByText('Includes 1 removed shortcut. Only default keys can be cleared.'),
  ).toBeVisible()
  const review = dialog.locator('summary').filter({ hasText: 'Review shortcuts (3)' })
  await review.evaluate((el) => el.scrollIntoView({ block: 'end' }))
  await review.click()
  await expect(dialog.getByText('Show/Hide Sidebar — ⇧⌘U · Prefer Arc')).toBeVisible()
  await expect(dialog.getByText('Go to Sidebar Item 3 — ⌘3 · Use Both')).toBeVisible()
  const removal = dialog.getByText('Go to Space 2 — Remove shortcut')
  await expect(removal).toBeVisible()
  await expect(removal).toBeInViewport({ ratio: 1, timeout: 2200 })
  await expect(option).toBeInViewport({ ratio: 1 })
  await expect(dialog).not.toContainText('Source name')
  await expect(option).not.toBeChecked()
  await d.snap(info.outputPath('switch-keys.png'))
  await option.click()
  await expect(option).toBeChecked()
  await expect(reminders).not.toBeChecked()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const { settings } = await d.snapshot()
  expect(settings.shortcuts).toMatchObject({ sidebar: 'Mod+Shift+U', 'space:2': '' })
  expect(settings.priorities).toMatchObject({ sidebar: 'browser', 'index:3': 'both' })
  expect(settings.priorities.history).toBeUndefined()
  const app = d.page.locator('.app')
  const hidden = () => app.evaluate((el) => el.classList.contains('sidebar-hidden'))
  const initial = await hidden()
  await d.page.keyboard.press(mod + '+Shift+u')
  await expect.poll(hidden).toBe(!initial)
  if (!initial) await d.page.keyboard.press(mod + '+Shift+u')
  await expect.poll(hidden).toBe(false)
  const p = d.page
  await d.dragSidebarClosed()
  await expect(p.locator('.toast kbd')).toHaveText(
    process.platform === 'darwin' ? '⇧⌘U' : 'Ctrl+Shift+U',
  )
  expect((await d.snapshot()).settings.sidebarHintSeen).toBe(true)
  await d.snap(info.outputPath('switch-sidebar-key.png'))
  // Item 3 kept its original key but carried an explicit Use Both choice.
  // Verify that the imported priority beats the new Prefer Websites default.
  await d.page.keyboard.press(mod + '+Shift+u')
  await expect.poll(hidden).toBe(false)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`window.siteKeys=[]
    addEventListener('keydown', e => {
      if(e.code==='Digit3' || e.code==='KeyU'){
        e.preventDefault()
        window.siteKeys.push(e.code)
      }
    }, true)
    true`)
  await d.guestKey('3', [primary])
  await expect(p.getByRole('status').filter({ hasText: 'again to Go to Sidebar Item 3' })).toBeVisible()
  await d.guestKey('U', [primary, 'shift'])
  await expect.poll(hidden).toBe(true)
  expect(await d.guest('window.siteKeys')).toEqual(['Digit3'])
  expect(await readFile(file, 'utf8')).toBe(source)
})

test('Switch recalls submitted Google searches in their original Profile and keeps the source on deletion', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'User Data/Default/History')
  const history = new DatabaseSync(file)
  const url =
    'https://www.google.com/search?q=lyre+birds&oq=lyreb&gs_lcrp=AB-cd_123%3D&sourceid=chrome&ie=UTF-8'
  try {
    history.prepare('INSERT INTO urls VALUES(11,?,?,0)').run(url, 'Search results')
    const visit = history.prepare('INSERT INTO visits(url,visit_time,transition) VALUES (11,?,?)')
    visit.run(chromiumTime(base + 10), 0)
    visit.run(chromiumTime(base + 20), 0x30000005)
  } finally {
    history.close()
  }
  const original = await readFile(file)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(modal(d)).toHaveCount(0)
  await d.restart()
  const p = d.page
  const visit = async (space: string) => {
    const current = p.locator('.space-name').first()
    if ((await current.textContent()) !== space)
      await p.getByRole('button', { name: 'Switch to ' + space, exact: true }).click()
    await expect(current).toHaveText(space)
    await p.keyboard.press(mod + '+t')
    await p.locator('.command input').fill('lyre')
  }
  const recalled = p.locator('.command .result').filter({ hasText: 'lyre birds' })
  await visit('Client work')
  await expect(p.locator('.command .result').first()).toHaveAccessibleDescription('Search DuckDuckGo')
  await expect(recalled).toHaveCount(0)
  await p.keyboard.press('Escape')
  await visit('Fieldwork')
  await expect(recalled).toHaveAccessibleDescription('Search Google')
  await expect(recalled.locator('.history-clock')).toBeVisible()
  await expect(recalled).not.toContainText('gs_lcrp')
  const profileId = (await d.snapshot()).profiles[0].id
  const visits = () =>
    p.evaluate((profileId) => window.arc.request('history', { profileId, query: 'lyre' }), profileId)
  expect(await visits()).toMatchObject([{ url, visits: 2 }])
  await recalled.hover()
  await recalled.getByRole('button', { name: 'Delete Suggestion' }).click()
  await expect(recalled).toHaveCount(0)
  await expect.poll(visits).toMatchObject([{ url, visits: 1 }])
  expect(await readFile(file)).toEqual(original)
})

test('Switch follows the recorded Profile in a damaged sidebar before and after restart', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(await readFile(file, 'utf8'))
  const { items } = raw.sidebar.containers[1]
  items.apps.data = { itemContainer: { _0: { sidebarContext: { incognito: {} } } } }
  items.favorite.data.tab.savedURL = 'https://private-favorite.invalid/'
  items.project.parentID = { _0: { rawValue: 'board' } }
  items.pin.childrenIds.unshift('project')
  items.project.data.tab.savedURL = d.url + 'one'
  const path = join(root, 'StorableArchiveItems.json')
  const archive = JSON.parse(await readFile(path, 'utf8'))
  const hidden = {
    ...archive.items[0],
    sidebarItem: {
      id: 'masked',
      data: { tab: { _0: { isPrivate: true, savedURL: 'https://private-archive.invalid/' } } },
    },
  }
  const entries = [hidden, ...archive.items].flatMap((record, i) => {
    const id = { rawValue: 'arc-' + i }
    return [id, { ...record, sidebarItem: { ...record.sidebarItem, id } }]
  })
  const before = JSON.stringify({ items: entries })
  await writeFile(path, before)
  const source = JSON.stringify(raw)
  await writeFile(file, source)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  const notes = modal(d).locator('summary').filter({ hasText: 'Review before switching' })
  await notes.click()
  await expect(modal(d).getByText(/conflicting locations/)).toBeVisible()
  await expect(modal(d).getByText(/1 archive entry could not be transferred/)).toBeVisible()
  await expect(modal(d)).not.toContainText('private-archive.invalid')
  await expect(modal(d)).not.toContainText('private-favorite.invalid')
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  const verify = async () => {
    const data = await d.snapshot()
    expect(JSON.stringify(data.items)).not.toContain('private-favorite.invalid')
    expect(data.archive).toHaveLength(2)
    expect(JSON.stringify(data)).not.toContain('private-archive.invalid')
    expect(await readFile(path, 'utf8')).toBe(before)
    const project = Object.values(data.items).filter(
      (t) => t.kind === 'tab' && t.name === 'Campaign brief',
    )
    expect(project).toHaveLength(1)
    const owner = data.spaces.filter((s) => s.pinned.includes(project[0].id))
    expect(owner.map((s) => s.name)).toEqual(['Client work'])
    expect(data.profiles.find((p) => p.id === owner[0].profileId)?.name).toBe('Studio')
    expect(await readFile(file, 'utf8')).toBe(source)
  }
  await verify()
  await d.restart()
  await verify()
})

test('Switch leaves archived pages with a different Profile unassigned even with only one destination', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  await mkdir(root)
  const id = 'AC2475FF-11A5-450D-8CB7-D64A06F299AB'
  const sidebar = (profile: unknown) =>
    JSON.stringify({
      sidebar: {
        spaces: [id, { profile, title: 'Client work', containerIDs: ['pinned', 'board'] }],
        items: {
          board: { childrenIds: ['project'] },
          project: { title: 'Project tasks', data: { tab: { savedURL: d.url + 'project' } } },
        },
      },
    })
  const current = join(root, 'StorableSidebar.json')
  const dated = 'StorableSidebar.2026-03-11-09-10-12-858.json'
  const old = join(root, dated)
  await writeFile(current, sidebar(business))
  await writeFile(old, sidebar({ default: true }))
  const archive = join(root, 'StorableArchiveItems.json')
  const original = JSON.stringify({
    items: [
      {
        reason: 'manual',
        source: { space: { _0: id } },
        archivedAt: 790000000,
        sidebarItem: { id: 'old', data: { tab: { savedURL: d.url + 'current-work-only' } } },
      },
    ],
  })
  await writeFile(archive, original)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const version = dialog.getByRole('combobox', { name: 'Sidebar version' })
  await expect(version).toHaveValue('StorableSidebar.json')
  await version.selectOption(dated)
  await expect(version).toHaveValue(dated)
  const review = dialog.locator('summary').filter({ hasText: 'Review before switching' })
  await review.click()
  await expect(dialog.getByText(/different Profile/)).toBeVisible()
  await button(d, 'Continue').click()
  const included = dialog.getByRole('checkbox', { name: /Archived tabs/ }).locator('b')
  await expect(included).toHaveText('0 of 1')
  const where = dialog.getByLabel('Archive destination for Client work')
  await expect(where).toHaveValue('')
  await expect(where.locator('option')).toHaveCount(2)
  await where.selectOption({ index: 1 })
  await expect(where).not.toHaveValue('')
  await expect(included).toHaveText('1 of 1')
  await where.selectOption('')
  await expect(included).toHaveText('0 of 1')
  await d.snap(info.outputPath('archive-other-profile.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  expect(data.archive).toHaveLength(0)
  expect(JSON.stringify(data.items)).toContain('Project tasks')
  expect(JSON.stringify(data)).not.toContain('current-work-only')
  expect(await readFile(current, 'utf8')).toBe(sidebar(business))
  expect(await readFile(old, 'utf8')).toBe(sidebar({ default: true }))
  expect(await readFile(archive, 'utf8')).toBe(original)
})

test('Switch can check subfolders for this Profile and never follows a later change of folder', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Saved Arc')
  writeArcFolder(root)
  const folder = join(d.profile, 'Fieldwork')
  const sub = join(folder, 'Travels', '2026')
  await mkdir(sub, { recursive: true })
  const pdf = join(sub, 'Guide.pdf')
  const original = Buffer.alloc(1300, 42)
  await writeFile(pdf, original)
  const db = new DatabaseSync(join(root, 'User Data/Default/History'))
  try {
    db.exec('ALTER TABLE downloads ADD COLUMN hash BLOB')
    db.prepare('UPDATE downloads SET hash=? WHERE id=1').run(
      createHash('sha256').update(original).digest(),
    )
  } finally {
    db.close()
  }
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  const receipt = modal(d)
  const profile = receipt.getByLabel('Destination Profile')
  await profile.selectOption({ label: 'Home · Default' })
  const home = await profile.inputValue()
  const nested = receipt.getByRole('checkbox', { name: 'Include subfolders' })
  const scan = receipt.getByRole('button', { name: /^Reconnect Downloads/ })
  const use = receipt.getByRole('checkbox', { name: /Use this folder/ })
  const file = receipt.getByRole('checkbox', { name: /Guide\.pdf/ })
  const apply = button(d, 'Reconnect Selected')
  const folderFor = () => d.page.evaluate((id) => window.arc.request('downloadPath', id), home)
  const destination = await folderFor()
  await folderPicker(d, folder)
  await expect(nested).not.toBeChecked()
  await scan.click()
  await expect(receipt.getByRole('status')).toContainText('No matches in this folder')
  await nested.click()
  await profile.selectOption({ label: 'Studio · Profile 2' })
  await profile.selectOption(home)
  await expect(nested).not.toBeChecked()
  await nested.click()
  await scan.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-folder-option.png'))
  await scan.click()
  await expect(file).toBeChecked()
  await expect(file).toContainText('Travels/2026')
  await expect(receipt).not.toContainText(d.profile)
  await expect(receipt).toContainText('Fieldwork and 2 subfolders')
  await expect(use).not.toBeChecked()
  const search = receipt.getByLabel('Find a download')
  await search.fill('2025')
  await expect(file).toHaveCount(0)
  await search.fill('TRAVELS')
  await expect(file).toBeChecked()
  await d.snap(info.outputPath('switch-subfolder-files.png'))
  await use.click()
  const away = join(d.profile, 'Offsite')
  await rename(sub, away)
  await mkdir(sub)
  await rename(join(away, 'Guide.pdf'), pdf)
  await apply.click()
  await expect(receipt.getByRole('status')).toContainText('1 file or record changed during review')
  expect(await folderFor()).toBe(destination)
  await expect(nested).not.toBeChecked()
  await nested.click()
  await scan.click()
  await expect(file).toBeChecked()
  await use.click()
  await apply.click()
  await expect(receipt.getByRole('status')).toContainText('1 download reconnected')
  expect(await folderFor()).toBe(await realpath(folder))
  await button(d, 'Done').click()
  await d.restart()
  const rows = await d.page.evaluate(
    async () => (await window.arc.request('downloadPage', { profiles: [], query: 'Guide' })).items,
  )
  expect(rows).toMatchObject([
    { profileId: home, path: await realpath(pdf), arcDownload: { linked: true } },
  ])
  expect(await readFile(pdf)).toEqual(original)
})

test('the graphics reminder changes the next launch only after explicit review in the saved switch report', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'User Data/Local State')
  const source = JSON.stringify({
    ...JSON.parse(await readFile(file, 'utf8')),
    hardware_acceleration_mode: { enabled: false },
    hardware_acceleration_mode_previous: true,
  })
  await writeFile(file, source)
  const graphics = () => d.page.evaluate(() => window.arc.request('graphicsControls', undefined))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const offer = dialog.getByRole('checkbox', { name: /Review graphics acceleration after switching/ })
  await expect(offer).not.toBeChecked()
  await expect(offer).toContainText('Arc turned off graphics acceleration.')
  await offer.check()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  expect(await graphics()).toMatchObject({ active: true, enabled: true })
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await applicationAction(d, 'switchArc')
  await button(d, 'View last switch').click()
  await dialog.locator('summary').filter({ hasText: 'Review graphics acceleration' }).click()
  const review = dialog.locator('.switch-graphics')
  await expect(review).toContainText('On when available')
  await expect(review).toContainText('all Profiles and Incognito')
  expect(await graphics()).toMatchObject({ active: true, enabled: true })
  await d.snap(info.outputPath('switch-graphics-review.png'))
  await review.getByRole('button', { name: 'Turn Off Graphics Acceleration' }).click()
  await expect(review).toContainText('Acceleration will be off after you quit and reopen')
  expect(await graphics()).toMatchObject({ active: true, enabled: false })
  expect(await readFile(file, 'utf8')).toBe(source)
})

test('Switch previews a dated Archive independently, keeps the prior preview on damage and recovers only assigned items', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const current = join(root, 'StorableArchiveItems.json')
  const rows = JSON.parse(await readFile(current, 'utf8'))
  rows.items[0].sidebarItem.data.tab.savedURL = d.url + 'recovered-tab'
  const little = rows.items.pop()
  rows.items.push(
    ...Array.from({ length: 10 }, (_, i) => ({
      ...little,
      archivedAt: little.archivedAt - i,
      sidebarItem: {
        data: {
          tab: {
            savedURL: 'https://museum.example/room/' + i + '?search=collection#note',
            savedTitle: 'Museum stop ' + (i + 1),
          },
        },
      },
    })),
    {
      ...little,
      source: 'incognito',
      sidebarItem: { data: { tab: { savedURL: 'https://private.invalid/' } } },
    },
  )
  const backup = JSON.stringify(rows)
  const empty = '{"items":[]}'
  const saved = 'StorableArchiveItems.2026-03-11-09-10-12-858.json'
  const broken = 'StorableArchive.2025-11-01-11-14-50.json'
  const older = 'StorableSidebar.2026-03-12-08-32-02-111.json'
  const sidebar = await readFile(join(root, 'StorableSidebar.json'), 'utf8')
  await writeFile(current, empty)
  await writeFile(join(root, saved), backup)
  await writeFile(join(root, broken), '{')
  await writeFile(join(root, older), sidebar.replace('Fieldwork', 'Earlier title'))
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const archive = dialog.getByRole('combobox', { name: 'Archive version' })
  const version = dialog.getByRole('combobox', { name: 'Sidebar version' })
  await expect(archive).toHaveValue('current')
  await archive.selectOption(saved)
  await expect(archive).toHaveValue(saved)
  await expect(dialog.getByText(/may contain tabs you deleted/)).toBeVisible()
  await version.selectOption(older)
  await expect(version).toHaveValue(older)
  await expect(archive).toHaveValue(saved)
  await archive.selectOption('current')
  await expect(archive).toHaveValue('current')
  await expect(version).toHaveValue(older)
  await archive.selectOption(saved)
  await expect(archive).toHaveValue(saved)
  await d.snap(info.outputPath('switch-archive-versions.png'))
  await archive.selectOption(broken)
  await expect(dialog.getByText(/previous preview is still selected/)).toBeVisible()
  await expect(archive).toHaveValue(saved)
  await expect(version).toHaveValue(older)
  await button(d, 'Continue').click()
  const include = dialog.getByRole('checkbox', { name: /^Archived tabs/ })
  await expect(include).not.toBeChecked()
  await include.check()
  const target = dialog.getByLabel(/Archive destination for Space .*Earlier title/)
  await expect(target).toHaveValue('')
  await expect(dialog.getByLabel('Archive destination for Little Arc')).toHaveValue('')
  await expect(include.locator('b')).toHaveText('0 of 12')
  const review = dialog.locator('.switch-archive-review:has(summary[aria-label$="Little Arc"])')
  const items = review.getByRole('listitem')
  await expect(review.locator('li')).toHaveCount(0)
  await review.locator('summary').press('Enter')
  await expect(items).toHaveCount(8)
  await expect(items.first()).toContainText('Museum stop 1')
  await expect(items.first()).toContainText('museum.example')
  await expect(review).not.toContainText(/collection|room\/|private\.invalid/)
  const previous = review.getByRole('button', { name: 'Previous' })
  const next = review.getByRole('button', { name: 'Next' })
  await expect(previous).toBeDisabled()
  await next.click()
  await expect(items).toHaveCount(2)
  await expect(items.last()).toContainText('Museum stop 10')
  await expect(review.getByRole('list')).toBeFocused()
  await expect(items.first()).toBeInViewport({ ratio: 1 })
  await expect(next).toBeDisabled()
  await expect(previous).toBeInViewport({ ratio: 1 })
  await afterPaint(d)
  await d.snap(info.outputPath('switch-archive-review.png'))
  await previous.press('Enter')
  await expect(items).toHaveCount(8)
  await expect(items.first()).toBeInViewport({ ratio: 1 })
  await expect(include.locator('b')).toHaveText('0 of 12')
  await target.selectOption({ label: 'Reading · Home' })
  await expect(include.locator('b')).toHaveText('1 of 12')
  const first = dialog.locator('.switch-archive-review:has(summary[aria-label$="Earlier title"])')
  await first.locator('summary').click()
  await expect(first.getByRole('listitem')).toContainText('Journal old')
  await expect(first).not.toContainText('recovered-tab')
  await expect(review.locator('li')).toHaveCount(0)
  await expect(dialog.getByLabel('Archive destination for Little Arc')).toHaveValue('')
  await expect(target).toHaveValue(/.+/)
  await expect(target).toBeInViewport({ ratio: 1 })
  await expect(first.getByRole('listitem')).toBeInViewport({ ratio: 1 })
  await afterPaint(d)
  await d.snap(info.outputPath('switch-archive-groups.png'))
  await expect(first.getByRole('listitem')).toBeVisible()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Recovered Archive items from 2026-03-11 09:10:12.858.')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const data = await d.snapshot()
  const reading = data.spaces.find((s) => s.name === 'Reading')!
  expect(data.archive.map((row) => [row.from.spaceId, row.profileId, row.tab.pages[0].url])).toEqual([
    [reading.id, reading.profileId, d.url + 'recovered-tab'],
  ])
  expect(await readFile(current, 'utf8')).toBe(empty)
  expect(await readFile(join(root, saved), 'utf8')).toBe(backup)
  expect(await readFile(join(root, broken), 'utf8')).toBe('{')
})

test('unmatched Spaces recover only by choice and keep independent quiet Profiles across a restart', async ({
  desktop: d,
}, info) => {
  const full = join(d.profile, 'Complete fixture')
  writeArcFolder(full)
  const root = join(d.profile, 'Arc')
  await mkdir(root)
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(await readFile(join(full, 'StorableSidebar.json'), 'utf8'))
  const container = sidebar.sidebar.containers[1]
  container.topAppsContainerIDs = []
  for (const index of [1, 3, 5])
    container.spaces[index].profile = { custom: { _0: { directoryBasename: '../Default' } } }
  container.spaces[1].isIncognito = true
  await writeFile(file, JSON.stringify(sidebar))
  const before = await readFile(file)
  const previous = structuredClone(sidebar)
  previous.sidebar.containers[1].spaces[5].title = 'Previous'
  await writeFile(join(root, 'StorableSidebar.2026-03-11-09-10-12-858.json'), JSON.stringify(previous))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await expect(dialog.getByRole('heading', { name: 'Choose Spaces to recover' })).toBeVisible()
  const fieldwork = dialog.getByRole('checkbox', { name: /Fieldwork/ })
  const reading = dialog.getByRole('checkbox', { name: /Reading/ })
  const next = button(d, 'Continue')
  await expect(fieldwork).not.toBeChecked()
  await expect(reading).not.toBeChecked()
  await expect(dialog.getByText('Client work')).toHaveCount(0)
  await expect(next).toBeDisabled()
  await fieldwork.click()
  await expect(next).toBeEnabled()
  const chooser = dialog.getByRole('combobox', { name: 'Sidebar version' })
  await chooser.selectOption({ index: 1 })
  await expect(dialog.getByRole('checkbox', { name: /Previous/ })).not.toBeChecked()
  await expect(next).toBeDisabled()
  await chooser.selectOption({ index: 0 })
  await expect(fieldwork).not.toBeChecked()
  await fieldwork.click()
  await reading.click()
  await expect(dialog.getByText('2 Profiles selected')).toBeVisible()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-recover-spaces.png'))
  await next.click()
  await expect(dialog.locator('.switch-recovery .switch-space')).toHaveCount(2)
  await expect(dialog.getByRole('checkbox', { name: /Reopen active/ })).toHaveCount(0)
  await afterPaint(d)
  await d.snap(info.outputPath('switch-recover-summary.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog.getByText(/This Space was recovered/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: /Import (Passwords|Addresses)/ })).toHaveCount(0)
  await dialog.getByLabel('Destination Profile').selectOption({ index: 1 })
  await expect(dialog.getByText(/This Space was recovered/)).toBeVisible()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-recovered.png'))
  await button(d, 'Done').click()
  const check = async () => {
    const data = await d.snapshot()
    expect(data.spaces.map((s) => s.name)).toEqual(['Fieldwork', 'Reading'])
    expect(data.spaces.map((s) => s.profileId)).toEqual(data.profiles.map((p) => p.id))
    expect(data.spaces.map((s) => s.activeId)).toEqual([null, null])
    expect(data.profiles.map((p) => p.favorites)).toEqual([[], []])
    expect(Object.values(data.items).filter((t) => t.kind === 'tab' && t.sleeping)).toHaveLength(4)
    expect(data.spaces[0].theme.colors).toEqual(['#f7a342', '#69b3de'])
    expect(JSON.stringify(data.items)).not.toContain('Campaign brief')
  }
  await check()
  await d.restart()
  await expect(d.page.locator('.space-name')).toHaveText('Fieldwork')
  await check()
  expect(await readFile(file)).toEqual(before)
})

test('recovering one Space beside matched Profiles keeps their history and follow-up steps separate', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Mixed Arc')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(await readFile(file, 'utf8'))
  sidebar.sidebar.containers[1].spaces[3].profile = { default: false }
  await writeFile(file, JSON.stringify(sidebar))
  const before = await readFile(file)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const reading = dialog.getByRole('checkbox', { name: /Reading/ })
  await expect(reading).not.toBeChecked()
  await expect(dialog.getByText('2 Profiles selected')).toBeVisible()
  await reading.click()
  await expect(dialog.getByText('3 Profiles selected')).toBeVisible()
  await button(d, 'Continue').click()
  await expect(dialog.locator('.switch-recovery .switch-space')).toHaveCount(1)
  await expect(dialog.getByRole('checkbox', { name: /Reopen active/ })).not.toBeChecked()
  await expect(dialog.locator('optgroup option').filter({ hasText: 'Reading' })).toHaveCount(0)
  await button(d, 'Back').click()
  await expect(reading).toBeChecked()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-recover-mixed.png'))
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  const data = await d.snapshot()
  expect(data.spaces.map((s) => s.name)).toEqual(['Fieldwork', 'Client work', 'Reading'])
  const [home, studio, separate] = data.profiles
  expect(data.spaces.map((s) => s.profileId)).toEqual([home.id, studio.id, separate.id])
  expect(home.favorites.length).toBeGreaterThan(0)
  expect(separate.favorites).toEqual([])
  expect(data.spaces[2].activeId).toBeNull()
  expect(data.archive.some((entry) => entry.from.spaceId === data.spaces[2].id)).toBe(false)
  const select = dialog.getByLabel('Destination Profile')
  const passwords = dialog.getByRole('button', { name: /Import Passwords/ })
  await select.selectOption(home.id)
  await expect(passwords).toBeVisible()
  await select.selectOption(separate.id)
  await expect(passwords).toHaveCount(0)
  await expect(dialog.getByText(/This Space was recovered/)).toBeVisible()
  const history = (profileId: string) =>
    d.page.evaluate(
      (id) => window.arc.request('history', { profileId: id, query: 'Botanico' }),
      profileId,
    )
  expect(await history(home.id)).toMatchObject([{ url: garden, visits: 2 }])
  expect(await history(separate.id)).toEqual([])
  await button(d, 'Done').click()
  await d.restart()
  await applicationAction(d, 'switchArc')
  await button(d, 'View last switch').click()
  const saved = modal(d)
  await saved.getByLabel('Destination Profile').selectOption(separate.id)
  await expect(saved.getByRole('button', { name: /Import (Passwords|Addresses)/ })).toHaveCount(0)
  const receipt = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
  if (receipt.stage !== 'done') throw Error('Missing receipt')
  const owner = receipt.report.profiles.find((p) => p.id === separate.id)
  expect(owner).toMatchObject({ recovered: true, directory: '', spaces: 1, pages: 1, counts: {} })
  expect(
    await d.page.evaluate((args) => window.arc.request('switchArc', { op: 'addresses', ...args }), {
      ticket: receipt.report.id,
      profileId: separate.id,
    }),
  ).toMatchObject({ stage: 'error' })
  await folderPicker(d, '')
  for (const op of ['reviewNotes', 'reviewDocuments'] as const) {
    expect(
      await d.page.evaluate((args) => window.arc.request('switchArc', args), {
        op,
        ticket: receipt.report.id,
        profileId: separate.id,
      }),
    ).toMatchObject({ stage: 'error', message: expect.stringMatching(/Choose .*Profile/) })
  }
  await saved.getByLabel('Destination Profile').selectOption(studio.id)
  await expect(saved.getByRole('button', { name: /Import Passwords/ })).toBeVisible()
  await button(d, 'Done').click()
  expect(await readFile(file)).toEqual(before)
})

test('Switch restores a reviewed JSON Formatter display in Developer Mode without reinstalling its extension', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const folder = addFormatter(root, 'Default', 'force_dark')
  addFormatter(root, 'Profile 2', 'force_light')
  const log = join(folder, '000003.log')
  const original = await readFile(log)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await dialog.getByRole('checkbox', { name: /Studio/ }).click()
  await button(d, 'Continue').click()
  const theme = dialog.getByRole('checkbox', { name: /JSON Formatter in Developer Mode/ })
  await expect(theme).not.toBeChecked()
  await expect(theme).toContainText('Home · Default · Dark')
  await expect(theme).not.toContainText('Studio')
  const list = dialog.getByRole('checkbox', { name: /Save an install list/ })
  await expect(list).toBeChecked()
  await list.click()
  await theme.click()
  await expect(theme).toBeChecked()
  await d.snap(info.outputPath('switch-formatter.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog.locator('summary').filter({ hasText: /Extensions \(\d/ })).toHaveCount(0)
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const data = await d.snapshot()
  expect(data.profiles).toHaveLength(1)
  expect(data.profiles[0].jsonDisplay).toBe('dark')
  await d.open('arc://settings/system')
  await expect(d.page.getByRole('combobox', { name: 'JSON Formatter in Developer Mode' })).toHaveValue(
    'dark',
  )
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ name: 'Rome' }))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    await d.open('http://127.0.0.1:' + (server.address() as AddressInfo).port + '/data')
    await expect
      .poll(() => d.guest('document.querySelector("#jsonFormatterParsed")?.textContent'))
      .toContain('Rome')
    await expect
      .poll(() => d.guest('getComputedStyle(document.body).backgroundColor'))
      .toBe('rgb(26, 26, 26)')
    await d.snap(info.outputPath('switch-formatter-page.png'))
  } finally {
    server.closeAllConnections()
    server.close()
  }
  expect(await readFile(log)).toEqual(original)
})

test('Switch restores Extensions preferences in an empty Profile only as reviewed', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'User Data', 'Default', 'Preferences')
  const source = JSON.stringify({
    extensions: { pinned_by_default: true, ui: { developer_mode: true } },
  })
  await writeFile(file, source)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  await dialog.getByRole('checkbox', { name: /Studio/ }).click()
  await button(d, 'Continue').click()
  const future = dialog.getByRole('checkbox', { name: /Pin new extensions to Toolbar/ })
  const dev = dialog.getByRole('checkbox', { name: /Developer mode in Manage Extensions/ })
  await expect(future).toBeChecked()
  await expect(dev).not.toBeChecked()
  await expect(dev).toContainText('Home · Default')
  await expect(dev).not.toContainText('Studio')
  await expect(dialog.getByRole('checkbox', { name: /Save an install list/ })).toHaveCount(0)
  await dev.click()
  await expect(dev).toBeChecked()
  await d.snap(info.outputPath('switch-extension-preferences.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog.locator('summary').filter({ hasText: /Extensions \(\d/ })).toHaveCount(0)
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const [profile] = (await d.snapshot()).profiles
  expect(profile).toMatchObject({ name: 'Home', extensionDeveloperMode: true, pinNewExtensions: true })
  expect(profile.pinnedExtensions ?? []).toHaveLength(0)
  await d.open('arc://extensions')
  const web = d.page.locator('.web-extensions')
  const tools = web.getByRole('switch', { name: 'Developer mode' })
  await expect(tools).toHaveAttribute('aria-checked', 'true')
  await expect(web.getByRole('article')).toHaveCount(0)
  const extension = join(d.profile, 'Garden Guide')
  await mkdir(extension)
  await writeFile(
    join(extension, 'manifest.json'),
    JSON.stringify({ manifest_version: 3, name: 'Garden Guide', version: '1.0', action: {} }),
  )
  await folderPicker(d, extension)
  type Confirm = typeof globalThis & { approvals: string[] }
  await d.app.evaluate(({ dialog }) => {
    const approvals = ((globalThis as Confirm).approvals = [] as string[])
    dialog.showMessageBox = async (...args: unknown[]) => {
      const offer = args.at(-1) as Electron.MessageBoxOptions
      approvals.push(offer.message)
      const load = approvals.length === 2 && offer.message === 'Load this extension?'
      return { response: load ? 1 : 0, checkboxChecked: false }
    }
  })
  const load = web.getByRole('button', { name: 'Load unpacked' })
  await load.click()
  await expect
    .poll(() => d.app.evaluate(() => (globalThis as Confirm).approvals))
    .toEqual(['Load this extension?'])
  await expect(load).toBeEnabled()
  await expect(web.getByRole('article')).toHaveCount(0)
  expect((await d.snapshot()).profiles[0].pinnedExtensions ?? []).toHaveLength(0)
  await load.click()
  await expect(web.getByRole('heading', { name: 'Garden Guide' })).toBeVisible()
  await expect(web.getByRole('switch', { name: 'Pin new extensions to Toolbar' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect.poll(async () => (await d.snapshot()).profiles[0].pinnedExtensions).toHaveLength(1)
  await tools.click()
  await expect(tools).toHaveAttribute('aria-checked', 'false')
  expect(await readFile(file, 'utf8')).toBe(source)
})

test('Switch restores the built-in Profile avatar, retains default colors, and lets the user choose a different picture', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'User Data', 'Default', 'Preferences')
  const source = JSON.stringify({ profile: { avatar_index: 31, using_gaia_avatar: false } })
  await writeFile(file, source)
  const local = join(root, 'User Data', 'Local State')
  const state = JSON.parse(await readFile(local, 'utf8'))
  Object.assign(state.profile.info_cache.Default, {
    default_avatar_fill_color: -2890755,
    default_avatar_stroke_color: -16166200,
  })
  state.profile.info_cache['Profile 2'].avatar_icon = 'chrome://theme/IDR_PROFILE_AVATAR_28'
  await writeFile(local, JSON.stringify(state))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const home = dialog.getByRole('checkbox', { name: /Home.*Default/ })
  const studio = dialog.getByRole('checkbox', { name: /Studio/ })
  await expect(home.locator('img[src="avatars/31.png"]')).toBeVisible()
  await expect(studio.locator('img[src="avatars/28.png"]')).toBeVisible()
  await d.snap(info.outputPath('switch-profile-art.png'))
  await studio.click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const [profile] = (await d.snapshot()).profiles
  expect(profile).toMatchObject({
    name: 'Home',
    avatarIndex: 31,
    avatarColors: { fill: '#d3e3fd', stroke: '#0952c8' },
  })
  await d.open('arc://settings/manageProfile')
  const settings = d.page.locator('.web-settings:visible')
  const grid = settings.locator('.ws-profile-art')
  const radio = (name: string) => settings.getByRole('radio', { name, exact: true })
  const fox = radio('Fox')
  await expect(fox).toBeChecked()
  await expect(grid.getByRole('radio')).toHaveCount(30)
  await expect
    .poll(() =>
      grid
        .locator('img')
        .evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length),
    )
    .toBe(29)
  const background = grid.locator('svg:not(.lucide) circle')
  await expect(background).toHaveAttribute('fill', '#d3e3fd')
  await expect(background).toHaveAttribute('r', '24')
  await expect(grid.locator('svg:not(.lucide) path')).toHaveAttribute('fill', '#0952c8')
  const circles = await grid
    .locator('label')
    .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().toJSON()))
  expect(circles[0]).toMatchObject({ width: 72, height: 72 })
  expect(circles[1].x - circles[0].x).toBeCloseTo(97)
  if (circles[5].y === circles[0].y) expect(circles[6].y - circles[0].y).toBeCloseTo(97)
  await d.snap(info.outputPath('profile-avatars.png'))
  await fox.press('ArrowRight')
  await expect(radio('Monkey')).toBeChecked()
  await radio('🐙').check()
  await expect(radio('🐙')).toBeChecked()
  await expect(radio('Monkey')).not.toBeChecked()
  await radio('Dragon').check()
  await settings.getByRole('button', { name: 'Back to You and Google' }).click()
  await expect(settings.locator('.ws-avatar img[src="avatars/29.png"]')).toBeVisible()
  await d.restart()
  expect((await d.snapshot()).profiles[0]).toMatchObject({ name: 'Home', avatarIndex: 29 })
  expect(await readFile(file, 'utf8')).toBe(source)
  expect(await readFile(local, 'utf8')).toBe(JSON.stringify(state))
})

test('Switch previews a dated window layout independently and retains it after a damaged selection', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80_000)
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  multipleLayouts(root)
  const current = join(root, 'StorableWindows.json')
  const raw = await readFile(current, 'utf8')
  const layout = 'StorableWindows.2026-03-11-09-10-12-858.json'
  const broken = 'StorableWindows.2026-03-12-09-10-12-858.json'
  const archive = 'StorableArchiveItems.2026-03-01-09-10-12-858.json'
  const sidebar = 'StorableSidebar.2026-03-11-09-10-12-858.json'
  await writeFile(join(root, layout), raw)
  await writeFile(join(root, broken), '{')
  await writeFile(current, '{')
  await writeFile(join(root, archive), await readFile(join(root, 'StorableArchiveItems.json')))
  await writeFile(
    join(root, sidebar),
    (await readFile(join(root, 'StorableSidebar.json'), 'utf8')).replace('Fieldwork', 'Older fieldwork'),
  )
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const layouts = dialog.getByRole('combobox', { name: 'Window layout' })
  const archives = dialog.getByRole('combobox', { name: 'Archive version' })
  const sidebars = dialog.getByRole('combobox', { name: 'Sidebar version' })
  await expect(layouts).toHaveValue('current')
  await layouts.selectOption(layout)
  await expect(dialog.locator('.switch-versions')).toContainText(
    '2 windows · Fieldwork in front · 235 pt sidebar',
  )
  await expect(layouts).toHaveValue(layout)
  await archives.selectOption(archive)
  await expect(archives).toHaveValue(archive)
  await sidebars.selectOption(sidebar)
  await expect(dialog.locator('.switch-versions')).toContainText('Older fieldwork in front')
  await expect(layouts).toHaveValue(layout)
  await expect(archives).toHaveValue(archive)
  await layouts.selectOption('current')
  await expect(layouts).toHaveValue('current')
  await expect(sidebars).toHaveValue(sidebar)
  await expect(archives).toHaveValue(archive)
  await layouts.selectOption(layout)
  await expect(layouts).toHaveValue(layout)
  await d.snap(info.outputPath('switch-window-layout.png'))
  await layouts.selectOption(broken)
  await expect(dialog.getByText(/previous preview is still selected/)).toBeVisible()
  await expect(layouts).toHaveValue(layout)
  await expect(sidebars).toHaveValue(sidebar)
  await expect(archives).toHaveValue(archive)
  await button(d, 'Continue').click()
  const apply = dialog.getByRole('checkbox', { name: /^Window and Sidebar/ })
  await expect(apply).toContainText('2026-03-11 09:10:12.858')
  await expect(apply).not.toBeChecked()
  const more = dialog.getByRole('checkbox', { name: /Restore other windows/ })
  await expect(more).toHaveCount(0)
  await apply.check()
  await expect(more).not.toBeChecked()
  await more.check()
  await expect(dialog.getByRole('checkbox', { name: /^Reopen active tabs/ })).not.toBeChecked()
  await button(d, 'Start Switch').click()
  const other = await restoredBrowser(d)
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog).toContainText('Restored the window layout from 2026-03-11 09:10:12.858.')
  const restored = await d.app.browserWindow(other)
  try {
    await expect.poll(() => restored.evaluate((w) => w.isVisible())).toBe(true)
  } finally {
    await restored.dispose()
  }
  await afterPaint(d)
  const receipt = info.outputPath('switch-window-receipt.png')
  if (process.platform === 'linux' && process.env.ARC_TEST_WINDOW_MANAGER === '1') {
    // X11 masks the covered part of a captured window. A focused but obscured receipt
    // produces a solid rectangle here, even when its DOM looks correct.
    await expect
      .poll(async () => {
        await d.snap(receipt)
        return d.app.evaluate(({ nativeImage }, file) => {
          const image = nativeImage.createFromPath(file)
          const { width, height } = image.getSize()
          const pixels = image.toBitmap()
          let lo = 255
          let hi = 0
          for (let y = Math.floor(height * 0.25); y < height * 0.75; y += 3) {
            for (let x = Math.floor(width * 0.36); x < width * 0.64; x += 3) {
              const green = pixels[(y * width + x) * 4 + 1]
              lo = Math.min(lo, green)
              hi = Math.max(hi, green)
            }
          }
          return hi - lo
        }, receipt)
      })
      .toBeGreaterThan(45)
  } else {
    await d.snap(receipt)
  }
  await button(d, 'Done').click()
  await expect(d.page.locator('.app')).toHaveCSS('--sidebar-width', '235px')
  await expect(other.locator('.app')).toHaveCSS('--sidebar-width', '310px')
  await expect(d.page.getByRole('button', { name: 'Collection', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await expect(other.getByRole('button', { name: 'Collection', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  expect((await d.snapshot()).spaces.every((s) => s.activeId === null)).toBe(true)
  expect(await readFile(current, 'utf8')).toBe('{')
  expect(await readFile(join(root, layout), 'utf8')).toBe(raw)
})

async function switchWebPreferences(d: Desktop, root: string) {
  await d.skip()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await modal(d)
    .getByRole('checkbox', { name: /Profile preferences/ })
    .check()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await d.restart()
}

test('Switch restores stored JavaScript and image opt-outs for only the matching web Profile', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Older web preferences')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const source = JSON.parse(await readFile(path, 'utf8'))
  source.webkit ??= {}
  source.webkit.webprefs ??= {}
  Object.assign(source.webkit.webprefs, { javascript_enabled: false, loads_images_automatically: false })
  const raw = JSON.stringify(source)
  await writeFile(path, raw)
  await switchWebPreferences(d, root)
  const check = async (space: string, scripts: string[], images: number[]) => {
    await d.page.getByRole('button', { name: 'Switch to ' + space, exact: true }).click()
    await expect(d.page.locator('.space-name')).toHaveText(space)
    await d.open(d.url + 'content-sample')
    await d.ready('Document rules')
    await expect
      .poll(() =>
        d.guest(
          '({scripts:window.loads??[],images:Array.from(document.images,i=>i.naturalWidth),loaded:document.readyState})',
        ),
      )
      .toEqual({ scripts, images, loaded: 'complete' })
  }
  await check('Client work', [], [0, 0])
  await check('Fieldwork', ['inline', '/ordinary.js'], [1, 1])
  expect(await readFile(path, 'utf8')).toBe(raw)
})

test('Switch restores web text and 3D choices, honors declarations and resets one Profile', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Legacy webpages')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const source = JSON.parse(await readFile(path, 'utf8'))
  source.disable_3d_apis = true
  source.intl = { ...source.intl, charset_default: 'utf8' }
  const raw = JSON.stringify(source)
  await writeFile(path, raw)
  await switchWebPreferences(d, root)
  const p = d.page
  const web = p.locator('.web-settings:visible')
  const go = async (space: string) => {
    await p.getByRole('button', { name: 'Switch to ' + space, exact: true }).click()
    await expect(p.locator('.space-name')).toHaveText(space)
  }
  const encoding = web.getByRole('combobox', { name: 'Fallback encoding' })
  const gl = web.getByRole('switch', { name: 'Allow sites to use WebGL' })
  const message = '日本語 Français • Español • 日の出 🌅'
  const server = createServer((req, res) => {
    const label = req.url?.slice(1)
    res.setHeader('content-type', label === 'header' ? 'text/html; charset=utf-8' : 'text/html')
    res.end(
      (label === 'bom' ? '\ufeff' : '') +
        '<!doctype html>' +
        (label === 'meta' ? '<meta charset=utf-8>' : '') +
        '<title>Text sample</title><p>' +
        message +
        '</p>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const visit = async (path: string, encoding: string) => {
      await d.open(origin + '/' + path)
      await d.ready('Text sample')
      await expect
        .poll(() => d.guest('[location.pathname,document.characterSet]'))
        .toEqual(['/' + path, encoding])
      if (encoding === 'UTF-8')
        expect(await d.guest("document.querySelector('p').textContent")).toBe(message)
    }
    await go('Client work')
    await visit('plain', 'UTF-8')
    // A CI machine can have no GL driver. The error tells an explicit
    // renderer restriction apart from a normal device failure.
    const rejected = await d.guest(`['webgl','webgl2'].map(kind=>{
      const c=document.createElement('canvas')
      let reason=''
      c.addEventListener('webglcontextcreationerror',e=>reason=e.statusMessage)
      return !c.getContext(kind) && /disabled by/i.test(reason)
    })`)
    expect(rejected).toEqual([true, true])
    await d.open('arc://settings/languages')
    await expect(encoding).toHaveValue('utf-8')
    await encoding.selectOption('shift_jis')
    await visit('changed', 'Shift_JIS')
    for (const name of ['header', 'meta', 'bom']) await visit(name, 'UTF-8')
    await d.open('arc://settings/system')
    await expect(gl).not.toBeChecked()
    await gl.click()
    await expect(gl).toBeChecked()
    await go('Fieldwork')
    await d.open('arc://settings/languages')
    await expect(encoding).toHaveValue('')
    await encoding.selectOption('windows-1252')
    await visit('other', 'windows-1252')
    await go('Client work')
    await d.open('arc://settings/resetProfileSettings')
    const reset = web.getByRole('dialog', { name: 'Reset settings?' })
    await reset.getByRole('button', { name: 'Reset settings', exact: true }).click()
    await expect(reset).toHaveCount(0)
    await d.restart()
    await d.open('arc://settings/languages')
    await expect(d.page.getByRole('combobox', { name: 'Fallback encoding' })).toHaveValue('')
    const data = await d.snapshot()
    expect(data.profiles.find((p) => p.name === 'Studio')!.disableWebGL).toBeUndefined()
    expect(data.profiles.some((p) => p.defaultEncoding === 'windows-1252')).toBe(true)
    expect(await readFile(path, 'utf8')).toBe(raw)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('Find in switch works before a first tab, moves between visible matches and never toggles a choice', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  await folderPicker(d, root)
  await d.beginSetup()
  const p = d.page
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const field = dialog.getByRole('textbox', { name: 'Find in switch' })
  const result = dialog.getByRole('search').getByRole('status')
  const history = dialog.getByRole('checkbox', { name: /Browsing history/ })
  const choices = () =>
    dialog
      .getByRole('checkbox')
      .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('aria-checked')))
  await expect(dialog.getByText('Choose your Profiles')).toBeVisible()
  await p.keyboard.press(mod + '+f')
  await expect(field).toBeFocused()
  await field.fill('Studio')
  await expect(result).toHaveText(/^1 of \d+$/)
  await button(d, 'Continue').click()
  await expect(field).toHaveCount(0)
  await expect(history).toBeVisible()
  const checked = await choices()
  await button(d, 'Find in switch').click()
  await expect(field).toBeFocused()
  await field.fill('tabs')
  await expect(result).toHaveText(/^1 of ([2-9]|\d{2,})$/)
  const total = Number((await result.innerText()).split(' of ')[1])
  await field.press('Shift+Enter')
  await expect(result).toHaveText(total + ' of ' + total)
  await field.press('Enter')
  await expect(result).toHaveText('1 of ' + total)
  await field.press(mod + '+g')
  await expect(result).toHaveText('2 of ' + total)
  await field.press(mod + '+Shift+g')
  await expect(result).toHaveText('1 of ' + total)
  await field.fill('.*[a-z](')
  await expect(result).toHaveText('No matches')
  await expect(button(d, 'Next match')).toBeDisabled()
  await field.press('Enter')
  await expect(button(d, 'Start Switch')).toBeVisible()
  await field.fill('browsING history')
  await expect(result).toHaveText('1 of 1')
  await expect(history).toBeInViewport({ ratio: 1 })
  await d.snap(info.outputPath('switch-find.png'))
  await field.press('Tab')
  await expect(history).toBeFocused()
  await expect(field).toHaveCount(0)
  expect(await choices()).toEqual(checked)
  await p.keyboard.press(mod + '+f')
  await expect(field).toHaveValue('')
  await field.fill('Archived tabs')
  await field.press('Escape')
  await expect(history).toBeFocused()
  expect(await choices()).toEqual(checked)
  expect(
    await p.evaluate(() => CSS.highlights.has('switch-current') || CSS.highlights.has('switch-results')),
  ).toBe(false)
  expect((await d.snapshot()).onboarded).toBe(false)
})

test('the native Find command stays inside the switch review and receipt above a live page', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  await folderPicker(d, root)
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest("document.body.insertAdjacentHTML('beforeend','<p>Outside the switch</p>')")
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const field = dialog.getByRole('textbox', { name: 'Find in switch' })
  const result = dialog.getByRole('search').getByRole('status')
  await expect(button(d, 'Start Switch')).toBeVisible()
  await applicationAction(d, 'find')
  await expect(field).toBeFocused()
  await field.fill('Outside the switch')
  await expect(result).toHaveText('No matches')
  await field.fill('tabs')
  await expect(result).toHaveText(/^1 of ([2-9]|\d{2,})$/)
  await applicationAction(d, 'findNext')
  await expect(result).toHaveText(/^2 of /)
  await applicationAction(d, 'findPrev')
  await expect(result).toHaveText(/^1 of /)
  await applicationAction(d, 'find')
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    0, 4,
  ])
  await expect(p.getByRole('search', { name: 'Find in page' })).toHaveCount(0)
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(field).toHaveCount(0)
  await button(d, 'Find in switch').click()
  const copied = dialog.getByText('What was copied')
  await field.fill('Archived tabs (')
  await expect(result).toHaveText('No matches')
  await copied.click()
  await expect(result).toHaveText(/^1 of \d+$/)
  await copied.click()
  await expect(result).toHaveText('No matches')
  await field.fill('Import Passwords')
  await expect(result).toHaveText('1 of 1')
  const passwords = dialog.getByRole('button', { name: /Import Passwords/ })
  await expect(passwords).toBeInViewport()
  await d.snap(info.outputPath('switch-find-receipt.png'))
  await button(d, 'Close find').click()
  await expect(field).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  expect(await p.evaluate(() => CSS.highlights.has('switch-results'))).toBe(false)
})

test('Switch distinguishes matching Profile names, keeps edits across versions and discards unchecked names', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const original = await readFile(join(root, 'StorableSidebar.json'), 'utf8')
  const older = 'StorableSidebar.2026-12-02-13-12-42-812.json'
  await writeFile(join(root, older), original.replace('Fieldwork', 'Winter journal'))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const rename = button(d, 'Rename copy of Studio · Profile 2')
  await rename.click()
  const work = dialog.getByRole('textbox', { name: 'Name for copy of Studio · Profile 2' })
  const home = dialog.getByRole('textbox', { name: 'Name for copy of Home · Default' })
  await expect(work).toBeFocused()
  await work.fill('  home  ')
  const conflicts = dialog.getByText('Another Profile has this name.', { exact: false })
  await expect(conflicts).toHaveCount(2)
  await expect(home).toHaveAttribute('placeholder', 'Home')
  await work.press('Escape')
  await expect(rename).toBeFocused()
  await expect(work).toHaveCount(0)
  await expect(conflicts).toHaveCount(0)
  await rename.click()
  await expect(work).toBeFocused()
  await work.fill('Office')
  await work.press('Enter')
  await expect(button(d, 'Use original name for Studio · Profile 2')).toBeFocused()
  await dialog.getByRole('combobox', { name: 'Sidebar version' }).selectOption(older)
  await expect(dialog.getByText('Winter journal', { exact: true })).toBeVisible()
  await expect(work).toHaveValue('Office')
  const selected = dialog.getByRole('checkbox', { name: /Studio/ })
  await selected.uncheck()
  await expect(work).toHaveCount(0)
  await selected.check()
  await expect(work).toHaveCount(0)
  await button(d, 'Rename copy of Home · Default').click()
  await expect(home).toBeFocused()
  await home.fill('Field notes 🗺️')
  await button(d, 'Continue').click()
  await expect(dialog.getByText('Field notes 🗺️ · Auto-archive Today tabs after 7 days')).toBeVisible()
  await dialog
    .getByLabel('Archive destination for Little Arc')
    .selectOption({ label: 'Reading · Field notes 🗺️' })
  await button(d, 'Back').click()
  await expect(home).toHaveValue('Field notes 🗺️')
  await d.snap(info.outputPath('switch-copy-review.png'))
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  const result = await d.snapshot()
  expect(result.profiles.map((p) => p.name)).toEqual(['Field notes 🗺️', 'Studio'])
  expect(result.spaces.map((s) => s.profileId)).toEqual([
    result.profiles[0].id,
    result.profiles[1].id,
    result.profiles[0].id,
  ])
  await dialog.getByLabel('Destination Profile').selectOption({ label: 'Field notes 🗺️ · Default' })
  await expect(dialog.getByLabel('Destination Profile')).toHaveValue(result.profiles[0].id)
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  expect(await readFile(join(root, 'StorableSidebar.json'), 'utf8')).toBe(original)
})

test('Switch keeps a renamed copy isolated from existing Profiles and recognizes the source after a restart', async ({
  desktop: d,
}, info) => {
  test.setTimeout(75_000)
  await d.skip()
  const existing = (await d.snapshot()).profiles[0]
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const home = dialog.getByRole('textbox', { name: 'Name for copy of Home · Default' })
  await button(d, 'Rename copy of Home · Default').click()
  await expect(home).toBeFocused()
  await home.fill(existing.name)
  const warning = dialog.getByText('Another Profile has this name.', { exact: false })
  await expect(warning).toBeVisible()
  await d.snap(info.outputPath('switch-copy-collision.png'))
  await home.fill('Travel')
  await expect(warning).toHaveCount(0)
  await dialog.getByRole('checkbox', { name: /Studio/ }).uncheck()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  const after = await d.snapshot()
  const saved = after.profiles.at(-1)!
  expect(saved.name).toBe('Travel')
  expect(saved.id).not.toBe(existing.id)
  expect(after.profiles[0].name).toBe(existing.name)
  await expect(dialog.getByLabel('Destination Profile')).toHaveValue(saved.id)
  await dialog.getByText('What was copied', { exact: true }).click()
  await expect(dialog.getByText('Travel · Default · From Home', { exact: true })).toBeVisible()
  await button(d, 'Done').click()
  await expect(dialog).toHaveCount(0)
  await d.restart()
  const opened = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await opened
  await settings.getByRole('tab', { name: 'Profiles', exact: true }).click()
  await settings.getByRole('button', { name: /^Travel —/ }).click()
  await settings.getByRole('button', { name: 'Rename Profile' }).click()
  await settings.getByRole('textbox', { name: 'Profile name' }).fill('Trips')
  await settings.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(async () => (await d.snapshot()).profiles.find((p) => p.id === saved.id)?.name)
    .toBe('Trips')
  await settings.close()
  await d.waitForWindowFocus(d.page)
  await applicationAction(d, 'switchArc')
  await button(d, 'View last switch').click()
  const reopened = modal(d)
  const owner = reopened.getByLabel('Destination Profile')
  await expect(owner).toHaveValue(saved.id)
  await expect(owner.locator('option:checked')).toHaveText('Trips · Default')
  await button(d, 'Done').click()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await expect(reopened.getByText(/A previous switch included this name and folder/)).toHaveCount(1)
  await expect(reopened.locator('.switch-previous')).toContainText('The copy is called Trips.')
  await expect(reopened.getByRole('checkbox', { name: /Home/ })).not.toBeChecked()
  await expect(reopened.getByRole('checkbox', { name: /Studio/ })).toBeChecked()
  await d.page.keyboard.press('Escape')
  const history = async (profileId: string) =>
    d.page.evaluate(
      (profileId) => window.arc.request('history', { profileId, query: 'Botanico' }),
      profileId,
    )
  expect(await history(existing.id)).toEqual([])
  expect(await history(saved.id)).toMatchObject([{ url: garden, visits: 2 }])
})

test('Switch restores the right extension details after a second copy, without requesting an install', async ({
  desktop: d,
}, info) => {
  test.setTimeout(110_000)
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addExtensionPages(root)
  const original = await readFile(join(root, 'StorableSidebar.json'), 'utf8')
  await folderPicker(d, root)
  const copy = async (again: boolean) => {
    await applicationAction(d, 'switchArc')
    await button(d, 'Choose Arc Folder…').click()
    const dialog = modal(d)
    if (again) {
      const studio = dialog.getByRole('checkbox', { name: /Studio/ })
      await expect(studio).not.toBeChecked()
      await studio.click()
      const name = dialog.getByRole('textbox', { name: 'Name for copy of Studio · Profile 2' })
      if (!(await name.isVisible())) await button(d, 'Rename copy of Studio · Profile 2').click()
      await name.fill('Design copy')
    }
    await button(d, 'Continue').click()
    await button(d, 'Start Switch').click()
    await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
    const state = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
    if (state.stage !== 'done') throw Error('Missing receipt')
    await button(d, 'Done').click()
    await expect(dialog).toHaveCount(0)
    return state.report
  }
  const first = await copy(false)
  const studio = first.profiles.find((p) => p.name === 'Studio')!
  const other = first.profiles.find((p) => p.name === 'Home')!
  const second = await copy(true)
  expect(second.profiles[0].name).toBe('Design copy')
  expect(second.profiles[0].extensions.some((e) => e.id === arcAddon)).toBe(true)
  await d.restart()
  const p = d.page
  const hint = (profileId: string) =>
    p.evaluate(({ profileId, id }) => window.arc.request('extensionSwitchSource', { profileId, id }), {
      profileId,
      id: arcAddon,
    })
  expect(await hint(other.id)).toBeUndefined()
  expect(await hint(second.profiles[0].id)).toEqual({ ticket: second.id, name: 'Design Clipper' })
  expect(await hint(studio.id)).toEqual({ ticket: first.id, name: 'Design Clipper' })
  const traffic = await d.app.evaluateHandle(() => {
    const requested: string[] = []
    const previous = globalThis.fetch
    globalThis.fetch = async (url, options) => {
      if (/clients2\.google\.com|chromewebstore\.google\.com|googleusercontent\.com/.test(String(url))) {
        requested.push('store')
        throw Error('Unexpected request from a switch receipt')
      }
      return previous(url, options)
    }
    return requested
  })
  await p.getByRole('button', { name: 'Switch to Client work', exact: true }).first().click()
  const tab = p.locator('.side-row').filter({ hasText: 'Clipper permissions' })
  await tab.click()
  const web = p.locator('.web-extensions:visible')
  await expect(web.getByRole('heading', { name: 'Design Clipper' })).toBeVisible()
  await expect(web).toContainText('It isn’t installed in Studio.')
  await d.snap(info.outputPath('switch-addon-page.png'))
  await web.getByRole('button', { name: 'View in saved switch' }).click()
  const dialog = modal(d)
  await expect(dialog.getByLabel('Saved switches')).toHaveValue(first.id)
  await expect(dialog.getByLabel('Destination Profile')).toHaveValue(studio.id)
  const row = dialog.locator('[data-extension-target]')
  await expect(row).toContainText('Design Clipper')
  await expect(row).toBeFocused()
  await expect(row).toBeInViewport({ ratio: 1 })
  await expect(row.getByRole('button', { name: 'Review…' })).toBeEnabled()
  await d.snap(info.outputPath('switch-addon-review.png'))
  await p.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(web.getByRole('button', { name: 'View in saved switch' })).toBeVisible()
  expect(await traffic.jsonValue()).toEqual([])
  await traffic.dispose()
  for (const profile of [studio, second.profiles[0]]) {
    const installed = await p.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'list' }),
      profile.id,
    )
    expect(installed).toEqual([])
  }
  expect(await readFile(join(root, 'StorableSidebar.json'), 'utf8')).toBe(original)
})

test('Switch restores only reviewed site exceptions and the exact Profile can use and revoke them after restart', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Content exceptions')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const source = JSON.parse(await readFile(path, 'utf8'))
  const origin = new URL(d.url).origin
  const allowed = { [origin + ',*']: { setting: 1 } }
  source.profile.default_content_setting_values.javascript = 2
  Object.assign(source.profile.content_settings.exceptions, {
    javascript: allowed,
    popups: allowed,
    notifications: allowed,
    media_stream_camera: allowed,
    images: Object.fromEntries(
      Array.from({ length: 41 }, (_, i) => ['https://gallery-' + i + '.example:443,*', { setting: 1 }]),
    ),
  })
  const raw = JSON.stringify(source)
  await writeFile(path, raw)
  await d.skip()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  const sites = dialog.locator('details').filter({ hasText: 'Allowed sites' })
  const summary = sites.locator('summary')
  await expect(summary).toContainText('0 of 43 selected')
  await summary.click()
  await expect(sites.getByRole('checkbox')).toHaveCount(40)
  await expect(sites.getByRole('button', { name: /Select all/ })).toHaveCount(0)
  await sites.getByRole('button', { name: 'Show more sites' }).click()
  await expect(sites.getByRole('checkbox')).toHaveCount(43)
  const filter = sites.getByRole('searchbox')
  await filter.fill('pop-ups')
  const popup = sites.getByRole('checkbox', { name: /Allow pop-ups and redirects.*Studio.*Profile 2/ })
  await expect(popup).toContainText(origin)
  await popup.check()
  await filter.fill('gallery-40')
  await expect(sites.getByRole('checkbox')).toHaveCount(1)
  await expect(summary).toContainText('1 of 43 selected')
  await button(d, 'Back').click()
  const studio = dialog.getByRole('checkbox', { name: /Studio/ })
  await studio.uncheck()
  await studio.check()
  await button(d, 'Continue').click()
  await expect(summary).toContainText('0 of 43 selected')
  await summary.click()
  await filter.fill(origin)
  await expect(sites.getByRole('checkbox')).toHaveCount(2)
  await sites.getByRole('checkbox', { name: /Allow JavaScript/ }).check()
  await popup.check()
  await expect(summary).toContainText('2 of 43 selected')
  await summary.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-allowed-sites.png'))
  await button(d, 'Start Switch').click()
  await dialog.locator('summary').filter({ hasText: 'What was copied' }).click()
  await expect(dialog).toContainText('2 site exceptions')
  await button(d, 'Done').click()
  await d.restart()
  const { profiles } = await d.snapshot()
  const saved = profiles.find((p) => p.name === 'Studio')!
  expect(saved.blockedPermissions).toContain('javascript')
  expect(saved.sites[origin]?.permissions).toEqual({ javascript: 'allow', popups: 'allow' })
  expect(saved.sites['https://gallery-40.example']).toBeUndefined()
  expect(profiles.find((p) => p.name === 'Home')!.sites[origin]).toBeUndefined()
  await d.page.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  // A real page request without a user gesture requires the reviewed rule.
  const requestPopup = () =>
    d.page
      .locator('.page-frame.active webview')
      .first()
      .evaluate((node) =>
        (node as Electron.WebviewTag).executeJavaScript("window.open('/next');void 0", false),
      )
  await requestPopup()
  await d.ready('Italian Gardens')
  await d.open('arc://settings/content/popups')
  const settings = d.page.locator('.web-settings')
  const entry = settings.getByLabel('Permission for ' + origin)
  await expect(entry).toHaveAccessibleDescription(/^Allowed to /)
  await entry.getByRole('button', { name: 'More actions for ' + origin }).click()
  await settings.getByRole('menuitem', { name: 'Block' }).click()
  await expect(entry).toHaveAccessibleDescription(/^Not allowed to /)
  await d.page.keyboard.press(mod + '+w')
  await d.ready('Italian Gardens')
  await requestPopup()
  const blocked = d.page.locator('.sidebar .address').getByRole('button', { name: 'Pop-ups Blocked' })
  await expect(blocked).toHaveAttribute('data-tip', 'Pop-ups Blocked (1)')
  expect(await readFile(path, 'utf8')).toBe(raw)
})

test('Switch distinguishes same-name Spaces through setup, the Archive and sign-in without renaming them', async ({
  desktop: d,
}, info) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const file = join(root, 'StorableSidebar.json')
  const copy = JSON.parse(await readFile(file, 'utf8'))
  const list = copy.sidebar.containers[1].spaces
  list[3].title = list[1].title = 'Fieldwork'
  await writeFile(file, JSON.stringify(copy))
  const before = await readFile(file)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  const dialog = modal(d)
  const names = dialog.locator('.switch-space .truncate')
  await expect(names).toHaveText(['Fieldwork (1)', 'Fieldwork (2)', 'Fieldwork'], { timeout: 5000 })
  await button(d, 'Rename copy of Studio · Profile 2').click()
  await dialog.getByRole('textbox', { name: 'Name for copy of Studio · Profile 2' }).fill('Home')
  await button(d, 'Continue').click()
  const where = dialog.getByLabel('Archive destination for Little Arc')
  await expect(where.locator('option')).toHaveText([
    'Leave out',
    'Fieldwork (1) · Home · Default',
    'Fieldwork (2) · Home · Default',
    'Fieldwork · Home · Profile 2',
  ])
  await where.selectOption({ label: 'Fieldwork (2) · Home · Default' })
  await d.snap(info.outputPath('switch-duplicate-spaces.png'))
  await button(d, 'Start Switch').click()
  await dialog.getByLabel('Destination Profile').selectOption({ label: 'Home · Default' })
  await dialog.locator('summary').filter({ hasText: 'Sign in to websites' }).click()
  const destination = dialog.getByRole('combobox', { name: 'Open sites in Space' })
  await expect(destination.locator('option')).toHaveText(['Fieldwork (1)', 'Fieldwork (2)'])
  await destination.selectOption({ label: 'Fieldwork (2)' })
  const second = (await d.snapshot()).spaces[2].id
  await expect(destination).toHaveValue(second)
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  expect(data.spaces.map((s) => s.name)).toEqual(['Fieldwork', 'Fieldwork', 'Fieldwork'])
  expect(data.archive[0].from.spaceId).toBe(second)
  expect(await readFile(file)).toEqual(before)
})

test('Switch restores hyperlink auditing per Profile and keeps sendBeacon and navigation working', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  const root = join(d.profile, 'Saved site requests')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const raw = await readFile(path, 'utf8')
  await switchWebPreferences(d, root)
  const seen = new Map<string, string[]>()
  const server = createServer((req, res) => {
    const url = req.url ?? ''
    if (req.method === 'POST') {
      seen.set(url, [
        String(req.headers.dnt ?? ''),
        String(req.headers['sec-gpc'] ?? ''),
        req.headers['ping-to'] ? 'ping' : 'beacon',
      ])
      res.writeHead(204).end()
      return
    }
    res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' })
    if (url.startsWith('/from/')) {
      const id = url.slice(6)
      res.end(
        '<!doctype html><title>Postcards</title><a href="/landing/' +
          id +
          '" ping="/count/' +
          id +
          ' /other/' +
          id +
          '">Send</a>',
      )
    } else res.end('<!doctype html><title>Letterbox</title>')
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  try {
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const space = async (name: string) => {
      await d.page.getByRole('button', { name: 'Switch to ' + name, exact: true }).click()
      await expect(d.page.locator('.space-name')).toHaveText(name)
    }
    const follow = async (id: string, signals: string, allowed: boolean) => {
      await d.open(base + '/from/' + id)
      await d.ready('Postcards')
      expect(await d.guest("navigator.sendBeacon('/beacon/" + id + "','message')")).toBe(true)
      await d.guestClick('a')
      await d.ready('Letterbox')
      await expect.poll(() => d.guest('location.pathname')).toBe('/landing/' + id)
      await expect.poll(() => seen.get('/beacon/' + id)).toEqual([signals, signals, 'beacon'])
      if (allowed)
        for (const part of ['count', 'other']) {
          await expect.poll(() => seen.get('/' + part + '/' + id)).toEqual([signals, signals, 'ping'])
        }
    }
    await space('Client work')
    await follow('saved', '1', false)
    await d.open('arc://settings/cookies')
    const toggle = d.page
      .locator('.web-settings:visible')
      .getByRole('switch', { name: /Allow hyperlink auditing/ })
    await expect(toggle).not.toBeChecked()
    await toggle.click()
    await expect(toggle).toBeChecked()
    await follow('allowed', '1', true)
    await d.open('arc://settings/privacy')
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await follow('blocked', '1', false)
    await space('Fieldwork')
    await follow('home', '', true)
    expect([...seen.keys()].filter((path) => /^\/(count|other)\//.test(path)).sort()).toEqual([
      '/count/allowed',
      '/count/home',
      '/other/allowed',
      '/other/home',
    ])
    expect(await readFile(path, 'utf8')).toBe(raw)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('Switch restores site scores with History, keeps them private to the matching Profile and forgets the ranking when cleared', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  const root = join(d.profile, 'Visit scores')
  writeArcFolder(root)
  const folder = join(root, 'User Data', 'Default')
  const history = join(folder, 'History')
  const settings = join(folder, 'Preferences')
  const now = Date.now() - 4000
  const site = {
    setting: { rawScore: 37, pointsAddedToday: 6, lastEngagementTime: Number(chromiumTime(now)) },
  }
  const text = JSON.stringify({
    profile: {
      content_settings: {
        exceptions: {
          site_engagement: {
            'https://moss.test:443,*': site,
            'https://unvisited.test:443,*': site,
            'https://[*.]tree.test:443,*': site,
          },
        },
      },
    },
  })
  await writeFile(settings, text)
  const url = 'https://moss.test/letters'
  const other = 'https://tree.test/letters'
  const source = new DatabaseSync(history)
  try {
    const page = source.prepare('INSERT INTO urls(url,title) VALUES(?,?)')
    const visit = source.prepare('INSERT INTO visits(url,visit_time,transition) VALUES(?,?,0)')
    visit.run(page.run(url, 'Arboretum Guide').lastInsertRowid, chromiumTime(now - 5000))
    visit.run(page.run(other, 'Arboretum Index').lastInsertRowid, chromiumTime(now - 1000))
  } finally {
    source.close()
  }
  const original = await readFile(history)
  await d.skip()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const dialog = modal(d)
  await dialog.getByRole('checkbox', { name: /Browsing history/ }).check()
  await dialog.getByRole('checkbox', { name: /Profile preferences/ }).uncheck()
  await button(d, 'Start Switch').click()
  await button(d, 'Done').click()
  await d.restart()
  const p = d.page
  await p.getByRole('button', { name: 'Switch to Fieldwork', exact: true }).click()
  const data = await d.snapshot()
  const id = data.spaces.find((s) => s.name === 'Fieldwork')!.profileId
  const scores = () => {
    const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
    try {
      return db.prepare('select profile,origin,points from visitScores where points=37').all()
    } finally {
      db.close()
    }
  }
  expect(scores()).toEqual([{ profile: id, origin: 'https://moss.test', points: 37 }])
  expect(JSON.stringify(data)).not.toContain('unvisited.test')
  const search = async () => {
    await p.keyboard.press(mod + '+t')
    await p.getByRole('combobox').first().fill('arboretum')
  }
  const rows = p.getByRole('option').filter({ has: p.locator('.result-history') })
  await search()
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Arboretum Guide')
  await p.keyboard.press('Escape')
  await p.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  await p.evaluate(
    async ({ id, url, other }) => {
      await window.arc.request('visit', {
        profileId: id,
        page: { url, title: 'Arboretum Guide' },
        count: true,
      })
      await window.arc.request('visit', {
        profileId: id,
        page: { url: other, title: 'Arboretum Index' },
        count: true,
      })
    },
    { id: data.spaces.find((s) => s.name === 'Client work')!.profileId, url, other },
  )
  await search()
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Arboretum Index')
  await p.keyboard.press('Escape')
  await p.getByRole('button', { name: 'Switch to Fieldwork', exact: true }).click()
  await search()
  await expect(rows.first()).toContainText('Arboretum Guide')
  await p.evaluate(({ profileId, url }) => window.arc.request('forget', { profileId, url }), {
    profileId: id,
    url,
  })
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Arboretum Index')
  expect(scores()).toEqual([])
  expect(await readFile(history)).toEqual(original)
  expect(await readFile(settings, 'utf8')).toBe(text)
})

test('Switch keeps an intentional blank Favorite and closed tab without reopening contents or changing Arc', async ({
  desktop: d,
}) => {
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const sidebar = join(root, 'StorableSidebar.json')
  const archive = join(root, 'StorableArchiveItems.json')
  const source = JSON.parse(await readFile(sidebar, 'utf8'))
  const closed = JSON.parse(await readFile(archive, 'utf8'))
  const favorite = source.sidebar.containers[1].items.favorite.data.tab
  for (const tab of [favorite, closed.items[0].sidebarItem.data.tab]) {
    tab.savedURL = 'about:blank'
    tab.content = 'discard transient page'
  }
  await writeFile(sidebar, JSON.stringify(source))
  await writeFile(archive, JSON.stringify(closed))
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const [home, studio] = data.profiles
  const id = home.favorites[0]
  expect(data.items[id]).toMatchObject({
    sleeping: true,
    pages: [{ url: 'about:blank', home: { url: 'about:blank' } }],
  })
  expect(JSON.stringify(data.items[studio.favorites[0]])).not.toContain('about:blank')
  expect(JSON.stringify(data)).not.toContain('discard transient page')
  const blanks = data.archive.filter((e) => e.tab.pages[0].url === 'about:blank')
  expect(blanks).toHaveLength(1)
  expect(blanks[0].profileId).toBe(home.id)
  const space = d.page.getByRole('button', { name: 'Switch to Fieldwork', exact: true })
  if ((await space.getAttribute('aria-pressed')) !== 'true') await space.click()
  await d.page.locator('.favorite[data-item="' + id + '"]').click()
  await expect
    .poll(() => d.guest('[location.href,document.body.textContent]').catch(() => null))
    .toEqual(['about:blank', ''])
  expect(await readFile(sidebar, 'utf8')).toBe(JSON.stringify(source))
  expect(await readFile(archive, 'utf8')).toBe(JSON.stringify(closed))
})

test('Switch restores referrer suppression on links, redirects and live requests only in the selected Profile', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  const root = join(d.profile, 'Saved referrers')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const raw = await readFile(path, 'utf8')
  await switchWebPreferences(d, root)
  const seen = new Map<string, string>()
  const server = createServer((req, res) => {
    const url = req.url ?? ''
    seen.set(url, String(req.headers.referer ?? ''))
    if (url === '/probe') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(
        JSON.stringify([
          req.headers.referer ?? '',
          req.headers.origin,
          req.headers.dnt,
          req.headers['sec-gpc'],
        ]),
      )
      return
    }
    if (url.startsWith('/redirect/')) {
      res.writeHead(302, { location: url.replace('/redirect/', '/landing/') })
      res.end()
      return
    }
    res.writeHead(200, {
      'content-type': 'text/html',
      'cache-control': 'no-store',
      'referrer-policy': 'unsafe-url',
    })
    if (url.startsWith('/from/')) {
      const id = url.slice(6)
      res.end(
        '<!doctype html><title>Trailhead</title><textarea></textarea><a referrerpolicy="unsafe-url" href="/redirect/' +
          id +
          '">Open</a>',
      )
    } else
      res.end(
        '<!doctype html><script>window.arrival = document.referrer</script><title>Ridgetop</title>',
      )
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  try {
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const p = d.page
    const toggle = p.locator('.web-settings:visible').getByRole('switch', { name: /Send referrers/ })
    const probe =
      "fetch('/probe', { method:'POST', referrerPolicy: 'unsafe-url', referrer:location.origin + '/explicit' }).then(r => r.json())"
    const visit = async (id: string, allowed: boolean) => {
      const start = base + '/from/' + id
      await d.open(start)
      await d.ready('Trailhead')
      await d.guest("document.querySelector('a').click();void 0")
      await d.ready('Ridgetop')
      const expected = allowed ? start : ''
      for (const step of ['redirect', 'landing']) expect(seen.get('/' + step + '/' + id)).toBe(expected)
      expect(await d.guest('[window.arrival,document.referrer]')).toEqual([expected, expected])
      const from = allowed ? base + '/landing/' + id : ''
      // A regular subframe follows the native document default. A site
      // can also set a different policy for its own embedded document.
      const frame = await d.guest(`new Promise(resolve => {
        const f=document.createElement('iframe')
        f.src='/frame/${id}'
        f.onload=()=>resolve(f.contentWindow.arrival)
        document.body.append(f)
      })`)
      expect(seen.get('/frame/' + id)).toBe(from)
      expect(frame).toBe(from)
      await d.guest(`new Promise(resolve => {
        const f=document.createElement('iframe')
        f.referrerPolicy='unsafe-url'
        f.src='/override/${id}'
        f.onload=()=>resolve(true)
        document.body.append(f)
      })`)
      expect(seen.get('/override/' + id)).toBe(from)
    }
    await p.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
    await visit('copied', false)
    await d.open(base + '/from/draft')
    await d.ready('Trailhead')
    await d.guest("document.querySelector('textarea').value = 'a note'")
    const draft = await p.locator('.page-frame.active').getAttribute('data-page')
    const background = (js: string) => d.guest(js, '.page-frame[data-page="' + draft + '"] webview')
    await d.open('arc://settings/privacy')
    await expect(toggle).not.toBeChecked()
    await toggle.evaluate((button) => button.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await d.snap(info.outputPath('referrer-opt-out.png'))
    expect(await background(probe)).toEqual(['', base, '1', '1'])
    await toggle.click()
    await expect(toggle).toBeChecked()
    expect(await background(probe)).toEqual([base + '/explicit', base, '1', '1'])
    expect(await background("document.querySelector('textarea').value")).toBe('a note')
    await visit('restored', true)
    await d.open('arc://settings/cookies')
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await visit('off', false)
    await p.getByRole('button', { name: 'Switch to Fieldwork', exact: true }).click()
    await visit('other', true)
    await d.open('arc://settings/privacy')
    await expect(toggle).toHaveCount(0)
    expect(await readFile(path, 'utf8')).toBe(raw)
  } finally {
    server.close()
    server.closeAllConnections()
  }
})

test('bookmark sign-in reviews only HTTPS sites from the receipt, reacts to edits and keeps paths private', async ({
  desktop: d,
}, info) => {
  test.slow()
  const root = join(d.profile, 'Unpinned sites')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Bookmarks')
  await writeFile(
    join(root, 'User Data/Default/Bookmarks'),
    JSON.stringify({
      roots: { bookmark_bar: { name: 'Bookmarks bar', children: [] } },
    }),
  )
  const billing = 'https://billing.example:8443'
  const notes = 'https://notes.example'
  const original = JSON.stringify({
    roots: {
      bookmark_bar: {
        name: 'Bookmarks bar',
        children: [
          {
            name: 'Members',
            children: [
              { name: 'Private invoice', url: billing + '/private-invoice?view=1#check' },
              { name: 'Private receipt', url: billing + '/orders' },
              { name: 'Insecure', url: 'http://skip.example/account' },
            ],
          },
          { name: 'Private notes', url: notes + '/private-notes' },
        ],
      },
    },
  })
  await writeFile(path, original)
  const sidebar = join(root, 'StorableSidebar.json')
  const workspace = JSON.parse(await readFile(sidebar, 'utf8'))
  workspace.sidebar.containers[1].items.task.data.tab.savedURL = billing + '/today?hidden'
  await writeFile(sidebar, JSON.stringify(workspace))
  const { dialog, summary, home, work, pages, site, picker } = await reviewSignIn(d, root, false)
  const report = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
  if (report.stage !== 'done') throw Error('Missing receipt')
  const ticket = report.report.id
  const getSites = (ticket: string, profileId: string) =>
    d.page.evaluate((args) => window.arc.request('switchBookmarkSites', args), { ticket, profileId })
  expect(await getSites('unrelated', work.id)).toBeUndefined()
  expect(await getSites('', work.id)).toBeUndefined()
  expect(await getSites(ticket, home.id)).toBeUndefined()
  expect(await getSites(ticket, work.id)).toEqual({
    revision: expect.any(Number),
    sites: [billing, notes],
  })
  await picker.selectOption(work.id)
  await summary.click()
  const bookmarks = site('Include bookmarked sites')
  await expect(bookmarks).not.toBeChecked()
  await expect(site(billing)).toHaveCount(0)
  await bookmarks.click()
  await expect(site(billing)).not.toBeChecked()
  await expect(site(notes)).not.toBeChecked()
  await expect(dialog.locator('.switch-site').filter({ hasText: billing })).toContainText('Bookmark')
  await expect(dialog).not.toContainText('private-invoice')
  await expect(site('http://skip.example')).toHaveCount(0)
  await site(billing).click()
  // Adding a second source for this address must not hide a selection.
  await site('Include Today tabs').click()
  await expect(site(billing)).toHaveCount(1)
  await expect(site(billing)).toBeChecked()
  await site('Include Today tabs').click()
  await expect(site(billing)).toBeChecked()
  await bookmarks.click()
  await expect(button(d, 'Open Sites')).toBeDisabled()
  await bookmarks.click()
  await expect(site(billing)).not.toBeChecked()
  await picker.selectOption(home.id)
  await summary.click()
  await expect(bookmarks).toHaveCount(0)
  await expect(site(billing)).toHaveCount(0)
  await picker.selectOption(work.id)
  await summary.click()
  await expect(bookmarks).not.toBeChecked()
  await bookmarks.click()
  await expect(site(billing)).not.toBeChecked()
  await site(billing).click()
  // Simulate the bookmark editor changing the same Profile during review.
  await d.page.evaluate(async (profileId) => {
    const { snapshot } = await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } })
    if (!snapshot) throw Error('Missing bookmarks')
    await window.arc.request('bookmarks', {
      profileId,
      op: {
        kind: 'edit',
        revision: snapshot.revision,
        edits: [{ kind: 'create', entry: { title: 'New invoice', url: 'https://new.example/path' } }],
      },
    })
  }, work.id)
  await expect(bookmarks).not.toBeChecked()
  await expect(dialog).toContainText('Bookmarks changed')
  await expect(button(d, 'Open Sites')).toBeDisabled()
  await bookmarks.click()
  await expect(site(billing)).not.toBeChecked()
  await expect(site('https://new.example')).not.toBeChecked()
  await site(billing).click()
  await site(notes).click()
  await button(d, 'Open Sites').scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-bookmark-sites.png'))
  expect(await pages()).toEqual([[], []])
  await button(d, 'Open Sites').click()
  await expect(dialog).toHaveCount(0)
  await d.ready(work.name + ' homepage')
  expect(await pages()).toEqual([[], [billing + '/']])
  const data = await d.snapshot()
  const [first, second] = data.spaces.find((s) => s.profileId === work.id)!.today
  expect(data.items[first]).toMatchObject({ kind: 'tab', pages: [{ url: billing + '/' }] })
  expect(data.items[second]).toMatchObject({ kind: 'tab', pages: [{ url: notes + '/' }] })
  expect(await readFile(path, 'utf8')).toBe(original)
})

test('Switch keeps a precise location block in its own Profile after restarting', async ({
  desktop: d,
}, info) => {
  test.slow()
  const root = join(d.profile, 'Location choices')
  writeArcFolder(root)
  const origin = new URL(d.url).origin
  const path = join(root, 'User Data/Profile 2/Preferences')
  const source = JSON.parse(await readFile(path, 'utf8'))
  const settings = ((source.profile ??= {}).content_settings ??= {})
  ;(settings.exceptions ??= {}).geolocation_with_options = {
    [origin + ',*']: { setting: { approximate: 1, precise: 2 } },
  }
  const raw = JSON.stringify(source)
  await writeFile(path, raw)
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await modal(d)
    .getByRole('checkbox', { name: /Profile preferences/ })
    .check()
  const note = modal(d).locator('.switch-notes li').filter({ hasText: 'Arc blocked precise location' })
  await expect(note).toContainText('Profile 2')
  await expect(note).not.toContainText(origin)
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Finish setting up')).toBeVisible()
  const review = modal(d).locator('summary').filter({ hasText: 'Things to check' })
  await review.click()
  await expect(note).toBeVisible()
  await note.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('switch-location.png'))
  await button(d, 'Done').click()
  await d.restart()
  const [home, studio] = (await d.snapshot()).profiles
  expect(studio.sites[origin]?.permissions).toMatchObject({ geolocation: 'deny' })
  expect(home.sites[origin]?.permissions?.geolocation).toBeUndefined()
  await d.page.getByRole('button', { name: 'Switch to Client work', exact: true }).click()
  await d.open()
  await d.ready('Hotel de Russie')
  await withSyntheticLocation(d, async () => {
    await d.guest(
      "window.reason=null;navigator.geolocation.getCurrentPosition(()=>window.reason='granted',e=>window.reason=e.code);void 0",
    )
    await expect.poll(() => d.guest('window.reason')).toBe(1)
    await expect(d.page.locator('.permission')).toHaveCount(0)
    await expect(d.page.getByRole('button', { name: 'Review location request' })).toHaveCount(0)
  })
  expect(await readFile(path, 'utf8')).toBe(raw)
})

test('Switch restores exact Archive website icons across restart only inside their own Profile', async ({
  desktop: d,
}, info) => {
  test.slow()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const { historyIcon } = addWebsiteIcons(root)
  const file = join(root, 'StorableArchiveItems.json')
  const rows = JSON.parse(await readFile(file, 'utf8'))
  const url = 'https://coast.example:8443/guide?id=7#sand'
  for (const [i, title] of ['Glowing sand', 'Different Profile'].entries()) {
    const item = rows.items[i].sidebarItem.data.tab
    item.savedURL = url
    item.savedTitle = title
  }
  await writeFile(file, JSON.stringify(rows))
  const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
  try {
    db.prepare('INSERT INTO icon_mapping VALUES(?,1)').run(url)
    db.prepare('INSERT INTO icon_mapping VALUES(?,2)').run(url.split('#')[0])
  } finally {
    db.close()
  }
  await folderPicker(d, root)
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const archived = data.archive.filter((row) => row.tab.pages[0].url === url)
  expect(archived).toHaveLength(2)
  expect(archived.find((row) => row.tab.pages[0].title === 'Glowing sand')?.tab.pages[0].favicon).toBe(
    historyIcon,
  )
  const other = archived.find((row) => row.tab.pages[0].title === 'Different Profile')
  expect(other).toBeDefined()
  expect(other?.tab.pages[0].favicon).toBeUndefined()
  const p = d.page
  const space = p.getByRole('button', { name: 'Switch to Fieldwork', exact: true })
  if ((await space.getAttribute('aria-pressed')) !== 'true') await space.click()
  await p.getByLabel('Library', { exact: true }).click()
  await p.getByText('Archived Tabs', { exact: true }).first().click()
  await p.getByLabel('Search Archive').fill('Glowing sand')
  const mark = p
    .locator('.library-row')
    .filter({ hasText: 'Glowing sand' })
    .locator('.archive-image img.favicon')
  await expect(mark).toHaveAttribute('src', historyIcon)
  await expect.poll(() => mark.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(32)
  await d.snap(info.outputPath('switch-archive-site-icon.png'))
})

test('Switch preserves address and payment exclusions by site and Profile across restart', async ({
  desktop: d,
}, info) => {
  test.slow()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const prefs = join(root, 'User Data/Default/Preferences')
  const original = JSON.stringify({
    autofill: {
      types_blocked: [
        { url_pattern: 'https://[*.]forms.example.test', blocked_types: ['contact_info'] },
        { url_pattern: 'pay.example.test', blocked_types: ['payments'] },
        { url_pattern: 'https://both.example.test:443/*', blocked_types: ['all'] },
      ],
    },
  })
  await writeFile(prefs, original)
  await folderPicker(d, root)
  await d.beginSetup()
  const p = d.page
  await p.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const state = await d.snapshot()
  const home = state.spaces.find((space) => space.name === 'Fieldwork')!.profileId
  const studio = state.spaces.find((space) => space.name === 'Client work')!.profileId
  await mockForms(d, home)
  await mockForms(d, studio)
  const show = async (space: string) => {
    const button = d.page.getByRole('button', { name: 'Switch to ' + space, exact: true })
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  }
  const check = async (site: string, address: boolean, payment: boolean, profileId = home) => {
    const url = 'https://' + site + '/checkout'
    await d.open(url)
    await d.ready('Test form')
    // Both Profiles load the same form. In Studio, Chromium and the browser
    // must agree on the imported 90% scale before targeting the fields.
    const view = d.page.locator('.page-frame.active webview').first()
    const scale = profileId === studio ? 0.9 : 1
    const ratio = await d.page.evaluate(() => devicePixelRatio)
    await expect.poll(() => d.guest('location.href')).toBe(url)
    await expect.poll(() => d.guest('devicePixelRatio')).toBeCloseTo(scale * ratio, 3)
    await expect
      .poll(() => view.evaluate((v: Electron.WebviewTag) => v.getZoomFactor()))
      .toBeCloseTo(scale, 3)
    const id = await view.evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
    expect(
      await d.app.evaluate(
        ({ webContents, session }, { id, profileId }) =>
          webContents.fromId(id)?.session === session.fromPartition('persist:arc-' + profileId),
        { id, profileId },
      ),
    ).toBe(true)
    const offers = async (field: string, label: string, allowed: boolean) => {
      const labels = await fieldLabels(d, field)
      expect(labels).not.toContain('Reload')
      if (allowed) expect(labels).toContain(label)
      else expect(labels).not.toContain(label)
    }
    await offers('postcode', 'Fill Postal code…', address)
    await offers('payment', 'Fill Card Number…', payment)
    await offers('secret', 'Select password', true)
  }
  await show('Fieldwork')
  await check('shop.forms.example.test', false, true)
  await check('pay.example.test', true, false)
  await check('both.example.test', false, false)
  await d.open('arc://settings/addresses')
  const list = d.page.getByRole('group', { name: 'Sites blocked from address autofill' })
  await expect(list.getByText('https://[*.]forms.example.test:*', { exact: true })).toBeVisible()
  await expect(list).not.toContainText('pay.example.test')
  await d.snap(info.outputPath('switch-autofill-sites.png'))
  await list.getByRole('button', { name: 'Remove https://both.example.test', exact: true }).click()
  await expect(list).not.toContainText('both.example.test')
  await check('both.example.test', true, false)
  await show('Client work')
  await check('shop.forms.example.test', true, true, studio)
  expect(await readFile(prefs, 'utf8')).toBe(original)
})

test('Switch previews an Easels export and saves reviewed boards with the sidebar and their own pictures', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  const archive = join(d.profile, 'Arc Easels.zip')
  const cover = new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="31" height="19"><rect width="31" height="19" fill="#2044fc"/></svg>',
  )
    .render()
    .asPng()
  const files = zipSync({
    'Collection/Board/easel.json': strToU8(
      JSON.stringify({
        title: 'Moodboard',
        easelID: 'sample-board',
        objects: [
          {
            frame: { x: 0.1, y: 0.2, width: 0.3, height: 0.2 },
            content: { type: 'image', src: 'images/cover.png', altText: 'Ultramarine' },
          },
        ],
      }),
    ),
    'Collection/Board/images/cover.png': cover,
    'Collection/Plan/index.html': strToU8(
      '<script type="application/json" id="easel-data">{"title":"Work plan","objects":[]}</script>',
    ),
    'Collection/Other/easel.json': strToU8(JSON.stringify({ title: 'Not selected', objects: [] })),
  })
  await writeFile(archive, files)
  const assets = () => readdir(join(d.profile, 'Captures')).catch(() => [])
  const before = await assets()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const picker = modal(d).getByRole('region', { name: 'Easels export' })
  await folderPicker(d, archive)
  await button(d, 'Add Easels…').click()
  const board = picker.getByLabel('Profile for Moodboard')
  await expect(board).toHaveValue('', { timeout: 15_000 })
  await expect(picker.getByText('More than one match')).toBeVisible()
  await expect(picker.getByText(/From HTML/)).toBeVisible()
  await picker.getByLabel('Assign all boards').selectOption({ label: 'Studio · Profile 2' })
  await expect(picker).toContainText('3 of 3 included')
  await picker.getByLabel('Assign all boards').selectOption('auto')
  await expect(picker).toContainText('0 of 3 included')
  await board.selectOption({ label: 'Home · Default' })
  await picker.getByLabel('Profile for Work plan').selectOption({ label: 'Studio · Profile 2' })
  await expect(picker).toContainText('2 of 3 included')
  await expect(picker).toContainText('1 picture')
  await button(d, 'Back').click()
  await button(d, 'Continue').click()
  await expect(picker).toContainText('2 of 3 included')
  await folderPicker(d, '')
  await button(d, 'Replace…').click()
  await expect(button(d, 'Start Switch')).toBeEnabled()
  await expect(picker).toContainText('2 of 3 included')
  await afterPaint(d)
  await d.snap(info.outputPath('switch-add-easels.png'))
  expect(await assets()).toEqual(before)
  expect(Object.values((await d.snapshot()).docs).some((b) => b.title === 'Moodboard')).toBe(false)
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await expect(modal(d).getByText('2 Easels imported · 1 reconnected')).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const home = data.profiles.find((p) => p.name === 'Home')!
  const studio = data.profiles.find((p) => p.name === 'Studio')!
  const docs = Object.values(data.docs)
  const saved = docs.find((doc) => doc.title === 'Moodboard')
  expect(saved).toMatchObject({ type: 'easel', profileId: home.id, arcSource: 'sample-board' })
  if (saved?.type !== 'easel') throw Error('Missing Easel')
  const picture = saved.objects[0].href
  expect(picture).toMatch(/^arc-media:\/\/[a-f0-9-]+$/)
  const key = picture!.slice('arc-media://'.length)
  expect(data.media.some((v) => v.id === key)).toBe(false)
  const stored = join(d.profile, 'Captures', key + '.png')
  expect(
    await d.app.evaluate(({ nativeImage }, path) => nativeImage.createFromPath(path).getSize(), stored),
  ).toEqual({ width: 31, height: 19 })
  expect(docs.find((b) => b.title === 'Work plan')?.profileId).toBe(studio.id)
  expect(docs.some((b) => b.title === 'Not selected')).toBe(false)
  expect(Object.values(home.pendingDocuments ?? {}).some((v) => v.type === 'easel')).toBe(false)
  expect(Object.values(studio.pendingDocuments ?? {}).some((v) => v.type === 'easel')).toBe(true)
  expect(
    Object.values(data.items).some(
      (v) =>
        v.kind === 'tab' && v.pages.length === 2 && v.pages[1].home?.url === 'arc://easel/' + saved.id,
    ),
  ).toBe(true)
  expect(Buffer.from(await readFile(archive)).equals(files)).toBe(true)
  const restored = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
  expect(
    restored.stage === 'done' && restored.report.profiles.find((p) => p.id === home.id)?.easels,
  ).toMatchObject({ imported: 1, attached: 1 })
})

test('Switch can replace, remove and cancel a reviewed Easels export without writing pictures or closing the Arc preview', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  const file = join(d.profile, 'Easel.zip')
  const board = (title: string) =>
    writeFile(
      file,
      zipSync({
        'easel.json': strToU8(JSON.stringify({ title, easelID: 'sample-board', objects: [] })),
      }),
    )
  const prior = await d.snapshot()
  const assets = () => readdir(join(d.profile, 'Captures')).catch(() => [])
  const before = await assets()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await folderPicker(d, file)
  await board('April')
  await button(d, 'Add Easels…').click()
  const picker = modal(d).getByRole('region', { name: 'Easels export' })
  const april = picker.getByLabel('Profile for April')
  await april.selectOption({ label: 'Home · Default' })
  await writeFile(file, 'not a ZIP')
  await button(d, 'Replace…').click()
  await expect(picker.getByRole('alert')).toContainText('Easels export')
  await expect(picker).toContainText('1 of 1 included')
  await board('May')
  await button(d, 'Replace…').click()
  await expect(april).toHaveCount(0)
  await expect(picker.getByLabel('Profile for May')).toHaveValue('')
  await button(d, 'Remove Easels export').click()
  await expect(picker.getByLabel('Profile for May')).toHaveCount(0)
  await button(d, 'Add Easels…').click()
  await picker.getByLabel('Profile for May').selectOption({ label: 'Studio · Profile 2' })
  await d.page.keyboard.press('Escape')
  await expect(modal(d)).toHaveCount(0)
  expect(await assets()).toEqual(before)
  const current = await d.snapshot()
  expect(current.profiles).toEqual(prior.profiles)
  expect(current.docs).toEqual(prior.docs)
  expect((await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))).stage).toBe(
    'empty',
  )
})

test('Switch includes exported Notes with reviewed destinations, rechecks local copies and saves both receipts', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const file = join(d.profile, 'Arc-Notes-Export-1.zip')
  const bytes = zipSync({
    'Notes/Packing.md': strToU8('# Travel notes\n\nA waterproof camera'),
    'Notes/Local draft.md': strToU8('First line\nSecond line'),
    'Notes/Studio.txt': strToU8('Unpublished text'),
    'Notes/Photo.jpg': new Uint8Array(32),
  })
  await folderPicker(d, file)
  await writeFile(file, bytes)
  await button(d, 'Add Notes…').click()
  const picker = modal(d).getByRole('region', { name: 'Notes export' })
  const row = (name: string) => picker.getByLabel('Destination for Notes/' + name)
  await expect(row('Packing.md')).toHaveValue(/.+/)
  const id = await row('Packing.md').inputValue()
  await expect(row('Local draft.md')).toHaveValue('')
  await expect(picker).toContainText('Already in Library')
  await expect(picker).not.toContainText('Unpublished text')
  await expect(picker).toContainText('One file couldn’t be read as a Note')
  await expect(row('Studio.txt')).toHaveValue('')
  await row('Studio.txt').selectOption({ label: 'Studio · Profile 2' })
  const second = await row('Studio.txt').inputValue()
  await writeFile(file, zipSync({ 'Counterfeit.md': strToU8('unreviewed') }))
  const local = modal(d).getByRole('checkbox', { name: /Local Notes/ })
  await local.click()
  await expect(row('Local draft.md')).toHaveValue(/.+/)
  await expect(row('Studio.txt')).toHaveValue(second)
  await local.click()
  await expect(row('Local draft.md')).toHaveValue('')
  await expect(row('Packing.md')).toHaveValue(id)
  await expect(picker).toContainText('2 of 3 included')
  await picker.scrollIntoViewIfNeeded()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-add-notes.png'))
  await row('Local draft.md').selectOption({ label: 'Home · Default' })
  await expect(picker).toContainText('3 of 3 included')
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await expect(modal(d)).toContainText('2 exported Notes imported · 1 reconnected · 1 duplicate skipped')
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const home = data.profiles.find((p) => p.name === 'Home')!
  const studio = data.profiles.find((p) => p.name === 'Studio')!
  expect(data.docs[id]).toMatchObject({
    title: 'Travel notes',
    body: 'A waterproof camera',
    profileId: home.id,
  })
  expect(home.pendingDocuments?.[id]).toBeUndefined()
  const notes = Object.values(data.docs).filter((d) => d.type === 'note')
  expect(notes.filter((n) => n.title === 'Local draft')).toHaveLength(1)
  expect(notes.find((n) => n.title === 'Studio')).toMatchObject({
    profileId: studio.id,
    body: 'Unpublished text',
  })
  expect(JSON.stringify(data)).not.toContain('unreviewed')
  const restored = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
  expect(
    restored.stage === 'done' && restored.report.profiles.find((p) => p.id === home.id)?.noteExport,
  ).toEqual({ imported: 1, attached: 1, repeated: 1 })
  expect(
    restored.stage === 'done' && restored.report.profiles.find((p) => p.id === studio.id)?.noteExport,
  ).toEqual({ imported: 1, attached: 0, repeated: 0 })
})

test('Switch combines a Notes ZIP and Easel collection, saves the reviewed pictures and reconnects their original links together', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const png = new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="52"><rect width="72" height="52" fill="#4890ad"/></svg>',
  )
    .render()
    .asPng()
  const notes = join(d.profile, 'Notes.zip')
  const boards = join(d.profile, 'Easels.zip')
  const noteFiles = zipSync({
    'Notes/Map.html': strToU8(
      '<title>Travel notes</title><p><strong>Bay</strong> <img src="coast.png" alt="Pacific"></p>',
    ),
    'Notes/coast.png': png,
  })
  const boardFiles = zipSync({
    'Collection/Board/easel.json': strToU8(
      JSON.stringify({
        title: 'Moodboard',
        easelID: 'sample-board',
        objects: [
          {
            frame: { x: 0.1, y: 0.2, width: 0.3, height: 0.2 },
            content: { type: 'image', src: 'images/shore.png', altText: 'Shore' },
          },
        ],
      }),
    ),
    'Collection/Board/images/shore.png': png,
  })
  await writeFile(notes, noteFiles)
  await writeFile(boards, boardFiles)
  await folderPicker(d, notes)
  await button(d, 'Add Notes…').click()
  const dialog = modal(d)
  const review = dialog.getByRole('region', { name: 'Notes export' })
  const note = review.getByLabel('Destination for Notes/Map.html')
  await expect(note).toHaveValue(/.+/)
  const id = await note.inputValue()
  await expect(review).toContainText('Formatted · 1 picture')
  await folderPicker(d, boards)
  await button(d, 'Add Easels…').click()
  const album = dialog.getByRole('region', { name: 'Easels export' })
  const target = album.getByLabel('Profile for Moodboard')
  await target.selectOption({ label: 'Home · Default' })
  await expect(album).toContainText('1 of 1 included')
  await expect(album).toContainText('1 picture')
  await button(d, 'Back').click()
  await button(d, 'Continue').click()
  await expect(note).toHaveValue(id)
  await expect(target).toHaveValue(/.+/)
  await target.scrollIntoViewIfNeeded()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-add-exports.png'))
  await button(d, 'Start Switch').click()
  await expect(dialog.getByText('Your Spaces are ready')).toBeVisible()
  await expect(dialog).toContainText('1 Easel imported · 1 reconnected')
  await expect(dialog).toContainText('1 exported Note imported · 1 reconnected')
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const home = data.profiles.find((p) => p.name === 'Home')!
  const doc = data.docs[id]
  if (doc?.type !== 'note') throw Error('Missing Note')
  expect(doc.profileId).toBe(home.id)
  expect(doc.body).toBe('Bay \ufffc')
  expect(doc.formats?.length).toBeGreaterThan(0)
  expect(doc.images).toEqual([{ location: 4, alt: 'Pacific', png: Buffer.from(png).toString('base64') }])
  const board = Object.values(data.docs).find((d) => d.title === 'Moodboard')
  if (board?.type !== 'easel') throw Error('Missing Easel')
  expect(board.profileId).toBe(home.id)
  expect(board.objects[0].href).toMatch(/^arc-media:\/\/[a-f0-9-]+$/)
  const key = board.objects[0].href!.slice('arc-media://'.length)
  const copy = join(d.profile, 'Captures', key + '.png')
  expect(
    await d.app.evaluate(({ nativeImage }, path) => nativeImage.createFromPath(path).getSize(), copy),
  ).toEqual({ width: 72, height: 52 })
  expect(
    Object.values(home.pendingDocuments ?? {}).some((p) => p.type === 'easel' || p.type === 'note'),
  ).toBe(false)
  expect((await readFile(notes)).equals(noteFiles)).toBe(true)
  expect((await readFile(boards)).equals(boardFiles)).toBe(true)
})

test('Switch keeps reviewed Notes on cancel and invalid replacement, supports bulk assignment and removes Notes before closing', async ({
  desktop: d,
}) => {
  await d.skip()
  const prior = await d.snapshot()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const notes = join(d.profile, 'Notes.zip')
  const bytes = zipSync({
    'Plan.md': strToU8('Draft for April'),
    'Draft.md': strToU8('Draft for May'),
    'Pinned.md': strToU8('# Travel notes\n\nA waterproof camera'),
  })
  await writeFile(notes, bytes)
  await folderPicker(d, notes)
  await button(d, 'Add Notes…').click()
  const review = modal(d).getByRole('region', { name: 'Notes export' })
  const first = review.getByLabel('Destination for Plan.md')
  const pin = review.getByLabel('Destination for Pinned.md')
  await expect(first).toHaveValue('')
  await expect(pin).toHaveValue(/.+/)
  const id = await pin.inputValue()
  await review.getByLabel('Notes without a match').selectOption({ label: 'Studio · Profile 2' })
  await expect(review).toContainText('3 of 3 included')
  await expect(pin).toHaveValue(id)
  const plan = await first.inputValue()
  await folderPicker(d, '')
  await button(d, 'Replace Notes export').click()
  await expect(first).toBeEnabled()
  await expect(first).toHaveValue(plan)
  await folderPicker(d, notes)
  await writeFile(notes, bytes.slice(0, -5))
  await button(d, 'Replace Notes export').click()
  await expect(review.getByRole('alert')).toContainText('ZIP')
  await expect(first).toHaveValue(plan)
  await writeFile(notes, zipSync({ 'June.md': strToU8('Next') }))
  await button(d, 'Replace Notes export').click()
  await expect(review.getByLabel('Destination for June.md')).toHaveValue('')
  await expect(pin).toHaveCount(0)
  await button(d, 'Remove Notes export').click()
  await expect(review.getByLabel('Destination for June.md')).toHaveCount(0)
  await button(d, 'Add Notes…').click()
  await review.getByLabel('Destination for June.md').selectOption({ label: 'Home · Default' })
  await d.page.keyboard.press('Escape')
  await expect(modal(d)).toHaveCount(0)
  const current = await d.snapshot()
  expect(current.profiles).toEqual(prior.profiles)
  expect(current.docs).toEqual(prior.docs)
  expect((await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))).stage).toBe(
    'empty',
  )
})

test('Switch prepares only chosen Easel pictures and discards a late conversion after switching boards', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  function board(name: string, width: number) {
    const png = new Resvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        width +
        '" height="20"><rect width="' +
        width +
        '" height="20" fill="#4890ad"/></svg>',
    )
      .render()
      .asPng()
    return {
      [name + '/easel.json']: strToU8(
        JSON.stringify({
          title: name,
          objects: [
            {
              frame: { x: 0.1, y: 0.2, width: 0.3, height: 0.2 },
              content: { type: 'image', src: 'images/coast.png' },
            },
          ],
        }),
      ),
      [name + '/images/coast.png']: png,
    }
  }
  const exportFile = join(d.profile, 'Collections.zip')
  await writeFile(
    exportFile,
    zipSync({ ...board('North', 67), ...board('South', 83), ...board('West', 75) }),
  )
  await folderPicker(d, exportFile)
  // Hold a real PNG conversion open while switching to another board.
  await d.page.evaluate(() => {
    const convert = OffscreenCanvas.prototype.convertToBlob
    const calls: number[] = []
    let resume: () => void
    const waiting = new Promise<void>((r) => {
      resume = r
    })
    const converted = () => calls
    Object.assign(window, { releaseBoard: () => resume(), converted })
    OffscreenCanvas.prototype.convertToBlob = async function (options) {
      if (this.height === 20) {
        calls.push(this.width)
        if (this.width === 67) await waiting
      }
      return convert.call(this, options)
    }
  })
  const converted = () =>
    d.page.evaluate(() => (window as unknown as { converted(): number[] }).converted())
  await button(d, 'Add Easels…').click()
  const picker = modal(d).getByRole('region', { name: 'Easels export' })
  const start = button(d, 'Start Switch')
  const boardFor = (name: string) => picker.getByLabel('Profile for ' + name)
  await expect(picker).toContainText('0 of 3 included')
  expect(await converted()).toEqual([])
  await boardFor('North').selectOption({ label: 'Home · Default' })
  await expect.poll(converted).toEqual([67])
  await expect(start).toBeDisabled()
  await expect(picker).toContainText('Preparing picture 1 of 1')
  await boardFor('North').selectOption('')
  await boardFor('South').selectOption({ label: 'Studio · Profile 2' })
  await expect(picker).toContainText('1 of 3 included · 1 picture')
  await expect(start).toBeEnabled()
  await d.page.evaluate(() => (window as unknown as { releaseBoard(): void }).releaseBoard())
  await boardFor('South').selectOption({ label: 'Home · Default' })
  await afterPaint(d)
  expect(await converted()).toEqual([67, 83])
  await start.click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await button(d, 'Done').click()
  const snapshot = await d.snapshot()
  const docs = Object.values(snapshot.docs)
  expect(docs.some((d) => ['North', 'West'].includes(d.title))).toBe(false)
  const saved = docs.find((d) => d.title === 'South')
  if (saved?.type !== 'easel') throw Error('Missing selected Easel')
  expect(saved.profileId).toBe(snapshot.profiles.find((p) => p.name === 'Home')?.id)
  const key = saved.objects[0].href!.slice('arc-media://'.length)
  const picture = join(d.profile, 'Captures', key + '.png')
  expect(
    await d.app.evaluate(({ nativeImage }, path) => nativeImage.createFromPath(path).getSize(), picture),
  ).toEqual({ width: 83, height: 20 })
})

test('Switch routes several individual Easels to different Profiles and keeps them after a mixed ZIP replacement', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const first = join(d.profile, 'Assembly.html')
  const second = join(d.profile, 'Checklist.json')
  const unrelated = join(d.profile, 'Introduction.html')
  const archive = join(d.profile, 'Collection.zip')
  const page = '<script type="application/json" id="easel-data">{"title":"Build","objects":[]}</script>'
  await writeFile(first, page)
  await writeFile(second, '{"title":"Plan","objects":[]}')
  await writeFile(unrelated, '<h1>Welcome</h1>')
  await writeFile(archive, zipSync({ 'index.html': strToU8(page) }))
  const choose = (paths: string[]) =>
    d.app.evaluate(({ dialog }, paths) => {
      dialog.showOpenDialog = async (_window, options?: Electron.OpenDialogOptions) => {
        const allowed = options?.properties?.includes('multiSelections')
        return { canceled: !allowed, filePaths: allowed ? paths : [] }
      }
    }, paths)
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await choose([first, unrelated, second])
  await button(d, 'Add Easels…').click()
  const picker = modal(d).getByRole('region', { name: 'Easels export' })
  await expect(picker).toContainText('1 skipped.')
  await picker.getByLabel('Profile for Build').selectOption({ label: 'Studio · Profile 2' })
  await picker.getByLabel('Profile for Plan').selectOption({ label: 'Home · Default' })
  await expect(picker).toContainText('2 of 2 included')
  await choose([archive, second])
  await button(d, 'Replace…').click()
  await expect(picker.getByRole('alert')).toContainText('Choose a ZIP or collection on its own.')
  await expect(picker.getByRole('alert')).toContainText('Your previous selection is still here.')
  await expect(picker).toContainText('2 of 2 included')
  await afterPaint(d)
  await d.snap(info.outputPath('switch-individual-easels.png'))
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await expect(modal(d).getByText('2 Easels imported · 0 reconnected', { exact: true })).toBeVisible()
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const profiles = Object.fromEntries(data.profiles.map((p) => [p.id, p.name]))
  const boards = Object.values(data.docs).filter((d) => d.type === 'easel')
  expect(boards.map((b) => [b.title, profiles[b.profileId]]).sort()).toEqual([
    ['Build', 'Studio'],
    ['Plan', 'Home'],
  ])
  expect(await readFile(first, 'utf8')).toBe(page)
})

test('Switch reconnects an Easel saved as a picture and blocks unreadable images before publishing', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  const photo = join(d.profile, 'Moodboard.PNG')
  const broken = join(d.profile, 'Draft.png')
  const png = new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1170" height="1560"><rect width="1170" height="1560" fill="#2044fc"/></svg>',
  )
    .render()
    .asPng()
  await writeFile(photo, png)
  await writeFile(broken, png.subarray(0, 12))
  const assets = () => readdir(join(d.profile, 'Captures')).catch(() => [])
  const before = await assets()
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  const picker = modal(d).getByRole('region', { name: 'Easels export' })
  await d.app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = async (_window, options?: Electron.OpenDialogOptions) => {
        const ext = options?.filters?.[0]?.extensions
        const ok = ['png', 'jpg', 'jpeg'].every((v) => ext?.includes(v))
        return { canceled: !ok, filePaths: ok ? paths : [] }
      }
    },
    [photo, broken],
  )
  await button(d, 'Add Easels…').click()
  await picker.getByLabel('Profile for Moodboard').selectOption({ label: 'Home · Default' })
  await expect(picker).toContainText('Image only')
  await expect(picker).toContainText('1 picture')
  const bad = picker.getByLabel('Profile for Draft')
  await bad.selectOption({ label: 'Studio · Profile 2' })
  await expect(bad).toHaveAttribute('aria-invalid', 'true')
  await expect(button(d, 'Start Switch')).toBeDisabled()
  await button(d, 'Review images').click()
  await expect(picker.getByRole('alert')).toBeFocused()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-easel-image-review.png'))
  expect(await assets()).toEqual(before)
  await d.page.keyboard.press('Tab')
  await expect(picker.getByRole('button', { name: 'Leave this image out' })).toBeFocused()
  await d.page.keyboard.press('Enter')
  await expect(bad).toBeFocused()
  await expect(bad).toHaveValue('')
  await expect(picker.getByRole('alert')).toHaveCount(0)
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await expect(modal(d).getByText('1 Easel imported · 1 reconnected')).toBeVisible()
  await expect(modal(d)).toContainText('1 image-only')
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const docs = Object.values(data.docs).filter((d) => d.type === 'easel')
  expect(docs).toHaveLength(1)
  expect(docs[0]).toMatchObject({
    profileId: data.profiles.find((p) => p.name === 'Home')?.id,
    title: 'Moodboard',
    titleFrame: null,
    objects: [{ kind: 'image', width: 900, height: 1200, x: 50, y: 50 }],
  })
  const image = docs[0].objects[0].href
  expect(image).toMatch(/^arc-media:\/\//)
  const path = join(d.profile, 'Captures', image!.slice('arc-media://'.length) + '.png')
  expect(
    await d.app.evaluate(({ nativeImage }, file) => nativeImage.createFromPath(file).getSize(), path),
  ).toEqual({ width: 1170, height: 1560 })
  expect(await readFile(photo)).toEqual(png)
})

test('Switch assigns several Notes ZIPs and loose files by source, including hidden rows, then saves reviewed copies only', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  addDocumentFixture(root)
  const personal = join(d.profile, 'Home.zip')
  const office = join(d.profile, 'Work.zip')
  const loose = join(d.profile, 'Travel notes.md')
  const first = zipSync({
    'Trip.md': strToU8('Personal route'),
    'Supplies.txt': strToU8('Personal list'),
  })
  const second = zipSync({
    'Trip.md': strToU8('Business route'),
    ...Object.fromEntries(
      Array.from({ length: 42 }, (_, i) => ['Minutes ' + i + '.txt', strToU8('Discussion ' + i)]),
    ),
  })
  await writeFile(personal, first)
  await writeFile(office, second)
  await writeFile(loose, 'Portable draft')
  await folderPicker(d, root)
  await applicationAction(d, 'switchArc')
  await button(d, 'Choose Arc Folder…').click()
  await button(d, 'Continue').click()
  await d.app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: paths })
    },
    [personal, loose, office],
  )
  await button(d, 'Add Notes…').click()
  const picker = modal(d).getByRole('region', { name: 'Notes export' })
  const from = picker.getByLabel('Show Notes from')
  const row = (name: string) => picker.getByLabel('Destination for ' + name, { exact: true })
  await expect(picker).toContainText('1 of 46 included')
  const pinned = await row('Travel notes.md').inputValue()
  expect(pinned).toBeTruthy()
  await expect(row('Home.zip / Trip.md')).toHaveValue('')
  await expect(row('Work.zip / Trip.md')).toHaveValue('')
  await from.selectOption({ label: 'Work.zip' })
  await expect(row('Home.zip / Trip.md')).toHaveCount(0)
  await expect(row('Work.zip / Minutes 41.txt')).toHaveCount(0)
  await picker.getByLabel('Assign all 43 Notes').selectOption({ label: 'Studio · Profile 2' })
  await expect(picker).toContainText('44 of 46 included')
  const search = picker.getByRole('searchbox', { name: 'Find a Note' })
  await search.fill('Minutes 41')
  await expect(row('Work.zip / Minutes 41.txt')).toHaveValue(/.+/)
  await picker.getByLabel('Assign 1 Note matching the search').selectOption('')
  await expect(row('Work.zip / Minutes 41.txt')).toHaveValue('')
  await from.selectOption({ label: 'Home.zip' })
  await expect(search).toHaveValue('')
  await picker.getByLabel('Assign all 2 Notes').selectOption({ label: 'Home · Default' })
  await expect(picker).toContainText('45 of 46 included')
  await from.scrollIntoViewIfNeeded()
  await afterPaint(d)
  await d.snap(info.outputPath('switch-assign-zip.png'))
  await from.selectOption({ label: 'Individual files' })
  await expect(row('Travel notes.md')).toHaveValue(pinned)
  await expect(picker).not.toContainText('Portable draft')
  await writeFile(office, second.slice(0, -5))
  await button(d, 'Replace Notes export').click()
  await expect(picker.getByRole('alert')).toContainText('Your previous selection is still here.')
  await expect(picker).toContainText('45 of 46 included')
  await button(d, 'Start Switch').click()
  await expect(modal(d).getByText('Your Spaces are ready')).toBeVisible()
  await expect(modal(d)).toContainText('45 exported Notes imported · 1 reconnected')
  await button(d, 'Done').click()
  await d.restart()
  const data = await d.snapshot()
  const notes = Object.values(data.docs).filter((d) => d.type === 'note')
  const home = data.profiles.find((p) => p.name === 'Home')!.id
  const studio = data.profiles.find((p) => p.name === 'Studio')!.id
  expect(data.docs[pinned]).toMatchObject({
    title: 'Travel notes',
    body: 'Portable draft',
    profileId: home,
  })
  expect(notes.find((n) => n.body === 'Business route')).toMatchObject({
    profileId: studio,
    title: 'Trip',
  })
  expect(notes.find((n) => n.body === 'Personal route')).toMatchObject({
    profileId: home,
    title: 'Trip',
  })
  expect(notes.filter((n) => n.title.startsWith('Minutes ') && n.profileId === studio)).toHaveLength(41)
  expect(notes.some((n) => n.title === 'Minutes 41')).toBe(false)
  expect(await readFile(personal)).toEqual(Buffer.from(first))
})
