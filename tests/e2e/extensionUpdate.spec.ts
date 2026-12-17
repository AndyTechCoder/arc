import { generateKeyPairSync } from 'node:crypto'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { signedExtension } from '../../src/main/crx'
import { publisherID } from '../../src/main/verifyExtension'
import { test, expect, type Desktop } from './browser'

type UpdateState = { response: string; allow: boolean; requests: string[]; prompts: string[] }
type Fixtures = typeof globalThis & { testUpdate: UpdateState }

const manifest = (version: string, missing = false) => ({
  manifest_version: 3,
  name: 'Notebook',
  version,
  action: {},
  content_scripts: [{ matches: ['http://127.0.0.1/*'], js: [missing ? 'absent.js' : 'marker.js'] }],
  permissions: version === '1.0.0' ? [] : ['storage'],
})
const contents = (version: string) => 'document.body.dataset.notebook="' + version + '"'
async function start(d: Desktop) {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const base = await d.app.evaluate(
    ({ session }, id) => session.fromPartition('persist:arc-' + id).getStoragePath()!,
    profileId,
  )
  expect((await realpath(base)).startsWith(await realpath(d.profile))).toBe(true)
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const pub = key.publicKey.export({ type: 'spki', format: 'der' })
  const id = publisherID(pub)
  const root = join(base, 'Web Store Extensions', id)
  const old = join(root, '1.0.0_0')
  await mkdir(old, { recursive: true })
  await writeFile(
    join(old, 'manifest.json'),
    JSON.stringify({ ...manifest('1.0.0'), key: pub.toString('base64') }),
  )
  await writeFile(join(old, 'marker.js'), contents('1.0.0'))
  await d.restart()
  await d.app.evaluate(({ dialog }) => {
    const state: UpdateState = { response: '', allow: false, requests: [], prompts: [] }
    ;(globalThis as Fixtures).testUpdate = state
    const original = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      if (url.hostname !== 'clients2.google.com') return original(input, init)
      state.requests.push(url.href)
      return new Response(Buffer.from(state.response, 'base64'))
    }
    dialog.showMessageBox = async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.MessageBoxOptions
      state.prompts.push(options.message + ' ' + options.detail)
      return { response: state.allow ? 1 : 0, checkboxChecked: false }
    }
  })
  const stage = async (version: string, allow: boolean, missing = false) => {
    const data = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest(version, missing))),
      'marker.js': strToU8(contents(version)),
    })
    const response = signedExtension(data, key.privateKey).toString('base64')
    await d.app.evaluate(
      (_electron, next) => {
        Object.assign((globalThis as Fixtures).testUpdate, next)
      },
      { allow, response },
    )
  }
  const read = () =>
    d.app.evaluate(() => {
      const { requests, prompts } = (globalThis as Fixtures).testUpdate
      return { requests, prompts }
    })
  return { profileId, id, root, stage, read }
}
test('the Update button asks for new grants, installs a verified store update and restarts on its new version', async ({
  desktop: d,
}) => {
  const { id, root, stage, read } = await start(d)
  await stage('2.0.0', false)
  await d.open('arc://extensions')
  const web = d.page.locator('.web-extensions')
  const card = web.getByRole('article', { name: 'Notebook' })
  await web.getByRole('switch', { name: 'Developer mode' }).click()
  await expect(card).toContainText('1.0.0')
  await expect(card.getByRole('button', { name: 'Reload' })).toHaveCount(0)
  const update = web.getByRole('button', { name: 'Update', exact: true })
  await update.click()
  await expect.poll(async () => (await read()).prompts).toHaveLength(1)
  await expect(update).toBeEnabled()
  await expect(card).toContainText('1.0.0')
  const state = await read()
  expect(state.prompts[0]).toContain('storage')
  const url = new URL(state.requests[0])
  expect(url.origin).toBe('https://clients2.google.com')
  expect(new URLSearchParams(url.searchParams.get('x')!).get('id')).toBe(id)
  expect(url.href).not.toContain(d.url)
  await stage('2.0.0', true)
  await update.click()
  await expect(card).toContainText('2.0.0')
  expect(JSON.parse(await readFile(join(root, '2.0.0_0', 'manifest.json'), 'utf8')).version).toBe(
    '2.0.0',
  )
  await d.restart()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.notebook')).toBe('2.0.0')
})

test('a signed but unloadable package rolls back to the earlier working version, even after restart', async ({
  desktop: d,
}) => {
  const { stage, profileId, root } = await start(d)
  await stage('2.5.0', true, true)
  await expect(
    d.page.evaluate(
      (profileId) => window.arc.request('extensions', { profileId, op: 'update' }),
      profileId,
    ),
  ).rejects.toThrow('could not be installed')
  await expect(readFile(join(root, '2.5.0_0', 'manifest.json'))).rejects.toThrow()
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.notebook')).toBe('1.0.0')
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.notebook')).toBe('1.0.0')
})
