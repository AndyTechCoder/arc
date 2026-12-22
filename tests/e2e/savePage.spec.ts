import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { test, expect, primary, fixtureArgs, type Desktop } from './browser'
import { buildFixture } from './macFixture'
import { applicationAction } from './nativeMenu'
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
        binding.savePagePanel = async (_view: Buffer, suggestion: string) => {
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

test('the Mac Save Page As sheet changes the suggested suffix and cancels without writing', async ({
  desktop: d,
}) => {
  test.skip(process.platform !== 'darwin', 'Requires the native AppKit format picker.')
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  const url = d.url + 'content-sample'
  openTab(data, url, { spaceId: data.lastSpaceId, zone: 'today' }, 'Document rules')
  const executable = d.app.process().spawnfile
  await d.shutdown()
  const dir = join(d.profile, 'documents')
  await mkdir(dir)
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  buildFixture(d)

  const command = promisify(execFile)
  const run = command(executable, fixtureArgs('tests/e2e/saveSheet.cjs'), {
    env: { ...process.env, ARC_TEST_PROFILE: d.profile, ARC_FIXTURE_URL: url },
    killSignal: 'SIGKILL',
    timeout: 30_000,
  })
  // On the disposable Mac runner, capture only this fixture's main thread
  // if AppKit is still blocked after 18s. Don't sample any other window.
  const pid = run.child.pid
  const watchdog = setTimeout(async () => {
    if (
      !pid ||
      process.env.GITHUB_ACTIONS !== 'true' ||
      process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
      run.child.exitCode !== null
    )
      return
    const path = join(d.profile, 'save-sheet-stack.txt')
    try {
      await command('/usr/bin/sample', [String(pid), '1', '10', '-file', path], { timeout: 5000 })
      const sample = await readFile(path, 'utf8')
      console.error(sample.split('Call graph:').at(-1)?.split('\n').slice(0, 84).join('\n'))
    } catch {
      console.error('No stack sample available for the test browser.')
    }
  }, 18_000)
  const { stdout, stderr } = await run.finally(() => clearTimeout(watchdog))
  console.log(stderr)
  const { formats: observed, count } = JSON.parse(stdout.split('ARC-SAVE ').at(-1)!.split('\n')[0])
  expect(observed).toEqual([
    'Webpage, Complete|Document rules.html',
    'Webpage, Single File|Document rules.mhtml',
    'Webpage, HTML Only|Document rules.html',
  ])
  expect(count).toBe(0)
  expect(await readdir(dir)).toHaveLength(0)
})
