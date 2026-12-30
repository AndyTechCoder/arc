import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { test, expect, primary, fixtureArgs, type Desktop, type FixtureHost } from './browser'
import { buildFixture } from './macFixture'
import { applicationAction } from './nativeMenu'
import { writeArcFolder } from '../arcSwitch'
import { postcardPDF } from './pdfFixture'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'

// Drive both the menu and the browser shortcut. Substitute only the
// native path decision, leaving Chromium and publication on disk live.
async function destination(d: Desktop, path: string, index = 0, hold = false) {
  await d.app.evaluate(
    ({ dialog }, { path, index, hold }) => {
      const choose = async (defaultPath?: string) => {
        Reflect.set(globalThis, 'pageChoice', defaultPath)
        if (hold) await new Promise<void>((resolve) => Reflect.set(globalThis, 'releaseChoice', resolve))
      }
      Reflect.deleteProperty(globalThis, 'pageChoice')
      if (process.platform === 'darwin' && index >= 0) {
        const req = process
          .getBuiltinModule('node:module')!
          .createRequire(process.cwd() + '/dist/main.cjs')
        const binding = req('./window.node')
        const original = binding.savePagePanel
        binding.savePagePanel = async (_view: Buffer, suggestion: string, initial: number) => {
          Reflect.set(globalThis, 'pageInitial', initial)
          binding.savePagePanel = original
          await choose(suggestion)
          return path ? { path, index } : null
        }
      } else {
        const original = dialog.showSaveDialog
        dialog.showSaveDialog = async (...args: unknown[]) => {
          dialog.showSaveDialog = original
          await choose((args.at(-1) as Electron.SaveDialogOptions).defaultPath)
          return { canceled: !path, filePath: path }
        }
      }
    },
    { path, index, hold },
  )
}
const downloads = (d: Desktop) =>
  d.page.evaluate(async () => (await window.arc.request('bootstrap', undefined)).downloads)
const suggestion = (d: Desktop) =>
  d.app.evaluate(() => Reflect.get(globalThis, 'pageChoice') as string | undefined)
async function documents(d: Desktop) {
  await d.skip()
  const directory = join(d.profile, 'documents')
  await mkdir(directory)
  await d.app.evaluate(({ app }, directory) => app.setPath('downloads', directory), directory)
  await d.open(d.url + 'content-sample')
  await d.ready('Document rules')
  return directory
}

test('a webpage ending in .pdf with an embedded PDF keeps the webpage save panel', async ({
  desktop: d,
}) => {
  const directory = await documents(d)
  await d.guest(`history.replaceState(null, '', '/article.pdf')
    const embed = document.createElement('embed')
    embed.type = 'application/pdf'
    embed.src = URL.createObjectURL(new Blob([Uint8Array.fromBase64('${postcardPDF().toString('base64')}')],{type:embed.type}))
    document.body.append(embed)`)
  await expect
    .poll(() =>
      d.app.evaluate(({ webContents }) =>
        webContents
          .getAllWebContents()
          .some((w) =>
            w.mainFrame.framesInSubtree.some(
              (f) => f.url === 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html',
            ),
          ),
      ),
    )
    .toBe(true)
  await destination(d, '')
  await applicationAction(d, 'save')
  await expect.poll(() => suggestion(d)).toBe(join(directory, 'Document rules.html'))
  expect(await downloads(d)).toHaveLength(0)
})

test('Save Page As preserves a nearby resource folder and records each real format in Downloads', async ({
  desktop: d,
}) => {
  const directory = await documents(d)
  const existing = join(directory, 'Rome_files')
  await mkdir(existing)
  await writeFile(join(existing, 'mine.txt'), 'Keep this')
  const complete = join(directory, 'Rome.html')
  await destination(d, complete)
  await d.guestKey('S', [primary, 'shift'])
  await expect.poll(() => suggestion(d)).toBe(join(directory, 'Document rules.html'))
  await expect.poll(() => downloads(d)).toHaveLength(1)
  const [record] = await downloads(d)
  const html = await readFile(complete, 'utf8')
  expect(record).toMatchObject({
    name: 'Rome.html',
    path: complete,
    state: 'completed',
    source: d.url + 'content-sample',
  })
  expect(record.bytes).toBeGreaterThan(Buffer.byteLength(html))
  expect(decodeURI(html)).toContain('Rome (1)_files/content-pixel')
  expect(await readFile(join(directory, 'Rome (1)_files', 'content-pixel'), 'utf8')).toContain('<svg')
  expect(await readFile(join(existing, 'mine.txt'), 'utf8')).toBe('Keep this')
  expect(await readdir(existing)).toEqual(['mine.txt'])

  const single = join(directory, 'Page.mhtml')
  await destination(d, single, 1)
  await applicationAction(d, 'save')
  await expect.poll(() => downloads(d)).toHaveLength(2)
  const payload = await readFile(single, 'utf8')
  expect(payload).toContain('multipart/related')
  expect(payload).toContain('Content-Location: ' + d.url + 'content-pixel')

  const only = join(directory, process.platform === 'darwin' ? 'Original.html' : 'Original.htm')
  await destination(d, only, 2)
  await applicationAction(d, 'save')
  await expect.poll(() => downloads(d)).toHaveLength(3)
  expect(await readFile(only, 'utf8')).toContain('src="/content-pixel"')
  expect(await readdir(directory)).not.toContain('Original_files')
  expect((await readdir(directory)).filter((f) => f.startsWith('.arc-page-'))).toHaveLength(0)
  await d.restart()
  expect((await downloads(d)).map((item) => item.path)).toEqual([only, single, complete])
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, complete)
  await d.open(pathToFileURL(complete).href)
  await expect
    .poll(() =>
      d
        .guest('[document.images[0]?.naturalWidth, typeof window.loads, document.body.innerText.trim()]')
        .catch(() => undefined),
    )
    .toEqual([1, 'undefined', 'Content sample'])
})
test('cancelling Save Page As or navigating while the picker is open leaves the chosen file alone', async ({
  desktop: d,
}) => {
  const directory = await documents(d)
  const path = join(directory, 'Earlier.html')
  await writeFile(path, 'Previous version')
  await destination(d, '')
  await applicationAction(d, 'save')
  await expect.poll(() => suggestion(d)).toBeTruthy()
  await destination(d, path, 0, true)
  await applicationAction(d, 'save')
  await expect.poll(() => suggestion(d)).toBeTruthy()
  await d.guest('location.assign("/next"); void 0')
  await d.ready('Italian Gardens')
  await d.app.evaluate(() => Reflect.get(globalThis, 'releaseChoice')())
  await d.guest(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
  )
  expect(await readFile(path, 'utf8')).toBe('Previous version')
  expect(await downloads(d)).toHaveLength(0)
  expect(await readdir(directory)).toEqual(['Earlier.html'])
})
test('saving a selected local document writes the actual bytes and keeps the original tab', async ({
  desktop: d,
}) => {
  await d.skip()
  const dir = join(d.profile, 'Downloads')
  const original = join(dir, 'Café.txt')
  const copy = join(dir, 'Copy.txt')
  const text = 'Rome\r\n日本語\r\n'
  await writeFile(original, text)
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, original)
  await d.open(pathToFileURL(original).href)
  await expect.poll(() => d.guest('document.body.innerText').catch(() => '')).toContain('Rome')
  const url = await d.guest('location.href')
  await destination(d, copy, -1)
  await applicationAction(d, 'save')
  await expect.poll(() => downloads(d)).toHaveLength(1)
  expect(await readFile(copy, 'utf8')).toBe(text)
  expect(await readFile(original, 'utf8')).toBe(text)
  expect(await d.guest('location.href')).toBe(url)
})

test(
  'the Mac Save Page As sheet changes the suggested suffix and cancels without writing',
  { tag: '@system-file-chooser' },
  async ({ host: d }) => {
    test.skip(process.platform !== 'darwin', 'Requires the native AppKit format picker.')
    expect(await cancelSheet(d, false)).toEqual([
      'Webpage, Complete|Document rules.html',
      'Webpage, Single File|Document rules.mhtml',
      'Webpage, HTML Only|Document rules.html',
    ])
  },
)

test(
  'the Mac Save Image As sheet offers the suggested filename and cancels without writing',
  { tag: '@system-file-chooser' },
  async ({ host: d }) => {
    test.skip(process.platform !== 'darwin', 'Requires an AppKit save panel.')
    expect(await cancelSheet(d, true)).toEqual(['sheet|content-pixel.svg'])
  },
)

async function cancelSheet(d: FixtureHost, image: boolean) {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  const url = d.url + 'content-sample'
  openTab(data, url, { spaceId: data.lastSpaceId, zone: 'today' }, 'Document rules')
  const { executable } = d
  const dir = join(d.profile, 'documents')
  await mkdir(dir)
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  buildFixture(d)

  const { stdout } = await promisify(execFile)(executable, fixtureArgs('tests/e2e/saveSheet.cjs'), {
    env: {
      ...process.env,
      ARC_TEST_PROFILE: d.profile,
      ARC_FIXTURE_URL: url,
      ARC_TEST_SAVE_IMAGE: image ? '1' : '0',
    },
    killSignal: 'SIGKILL',
    timeout: 30_000,
  })
  const { formats: observed, count } = JSON.parse(stdout.split('ARC-SAVE ').at(-1)!.split('\n')[0])
  expect(count).toBe(0)
  expect(await readdir(dir)).toHaveLength(0)
  return observed
}

test('Save Page As remembers a project folder for this Profile without changing automatic downloads', async ({
  desktop: d,
}) => {
  const directory = await documents(d)
  const project = join(d.profile, 'Travel')
  await mkdir(project)
  const profileId = (await d.snapshot()).profiles[0].id
  const prompt = async (choice = '') => {
    await destination(d, choice)
    await d.guestKey('S', [primary, 'shift'])
    await expect.poll(() => suggestion(d)).toBeTruthy()
    return suggestion(d)
  }
  expect(await prompt(join(project, 'Guide.html'))).toBe(join(directory, 'Document rules.html'))
  await expect.poll(() => downloads(d)).toHaveLength(1)
  expect(await prompt()).toBe(join(project, 'Document rules.html'))
  expect(await prompt()).toBe(join(project, 'Document rules.html'))
  await d.guest("const link = document.createElement('a'); link.href='/download'; link.click()")
  await expect.poll(() => readFile(join(directory, 'Rome.txt'), 'utf8').catch(() => '')).toBeTruthy()
  expect(await readdir(project)).not.toContain('Rome.txt')
  expect(await prompt()).toBe(join(project, 'Document rules.html'))
  await d.page.evaluate(
    (profileId) => window.arc.request('chooseDownloadPath', { profileId, reset: true }),
    profileId,
  )
  expect(await prompt()).toBe(join(directory, 'Document rules.html'))
})

test('Switch suggests only the old folder name and restores the Save Page As format in its own Profile', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const source = join(root, 'User Data/Default/Preferences')
  const original = JSON.stringify({
    download: { default_directory: '/Users/Previous Mac/Client/Original PDFs' },
    savefile: { default_directory: '/Users/Previous Mac/Client/Invoices', type: 2 },
  })
  await writeFile(source, original)
  const project = join(d.profile, 'Local project · NorthStudioDesignAndPhotography2026')
  const ordinary = join(d.profile, 'Ordinary')
  await mkdir(project)
  await mkdir(ordinary)
  const picker = (path: string) =>
    d.app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.OpenDialogOptions
        Reflect.set(globalThis, 'folderStart', options.defaultPath)
        return { canceled: !path, filePaths: path ? [path] : [] }
      }
    }, path)
  await picker(root)
  await applicationAction(d, 'switchArc')
  const modal = d.page.getByRole('dialog', { name: 'Switch from Arc' })
  const click = (name: string) => modal.getByRole('button', { name, exact: true }).click()
  await click('Choose Arc Folder…')
  await click('Continue')
  await expect(modal).toContainText('Invoices')
  await expect(modal).toContainText('Webpage, Single File')
  await expect(modal).not.toContainText('Previous Mac')
  await click('Start Switch')
  await expect(modal.getByText('Your Spaces are ready')).toBeVisible()
  const profile = modal.getByLabel('Destination Profile')
  const save = modal.getByRole('button', { name: /^Choose Save Folder/ })
  await profile.selectOption({ label: 'Studio · Profile 2' })
  await expect(save).toHaveCount(0)
  await profile.selectOption({ label: 'Home · Default' })
  const id = await profile.inputValue()
  await expect(save).toContainText('Invoices')
  await expect(modal).not.toContainText('Previous Mac')
  await picker(ordinary)
  await modal.getByRole('button', { name: /^Choose Download Folder/ }).click()
  await expect(save).toContainText('Ordinary')
  await picker('')
  await save.click()
  await expect(save).toContainText('Ordinary')
  await picker(project)
  await save.click()
  await expect(save).toContainText('Local project · NorthStudioDesignAndPhotography2026')
  const description = save.locator('small')
  expect(await description.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  expect(
    await save.evaluate((row) => {
      const edge = row.querySelector('svg:last-child')!.getBoundingClientRect().left
      const name = row.querySelector('small bdi:last-of-type')!
      return Array.from(name.getClientRects()).every((box) => box.right < edge)
    }),
  ).toBe(true)
  expect(await d.app.evaluate(() => Reflect.get(globalThis, 'folderStart'))).toBe(ordinary)
  expect(await d.page.evaluate((id) => window.arc.request('downloadPath', id), id)).toBe(ordinary)
  await save.scrollIntoViewIfNeeded()
  await expect(save).toBeInViewport()
  await d.snap(info.outputPath('switch-save-folders.png'))
  await click('Done')
  await d.restart()
  await d.page.getByRole('button', { name: 'Switch to Fieldwork', exact: true }).click()
  await d.open(d.url + 'content-sample')
  await d.ready('Document rules')
  await destination(d, '')
  await d.guestKey('S', [primary, 'shift'])
  const mac = process.platform === 'darwin'
  await expect
    .poll(() => suggestion(d))
    .toBe(join(project, mac ? 'Document rules.html' : 'Document rules.mhtml'))
  // The Mac sheet uses the selected menu index to replace the suffix as
  // it opens. The cross-platform dialog receives the chosen suffix directly.
  if (mac) expect(await d.app.evaluate(() => Reflect.get(globalThis, 'pageInitial'))).toBe(1)
  expect(await readdir(project)).toEqual([])
  expect(await readFile(source, 'utf8')).toBe(original)
})
