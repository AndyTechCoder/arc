import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow, applicationAction } from './nativeMenu'
import { writeArcFolder } from '../arcSwitch'
import { addStudioProfile } from './studio'
import type { SpellingAction } from '../../src/shared/spelling'

export function wordsFixture(words: string[]) {
  const text = words.map((w) => w + '\n').join('')
  return text + 'checksum_v1 = ' + createHash('md5').update(text).digest('hex')
}

// Use real persistent Chromium dictionaries on Linux. macOS and Windows
// also change the OS dictionary, so isolate just those external calls.
export async function spellingDialogs(d: Desktop, path: string) {
  const ids = (await d.snapshot()).profiles.map((p) => p.id)
  await d.app.evaluate(
    ({ dialog, session, app }, { path, ids }) => {
      const audit = { prompts: [] as Electron.MessageBoxOptions[], allow: false, picks: 0 }
      Reflect.set(app, 'wordAudit', audit)
      dialog.showOpenDialog = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.OpenDialogOptions
        if (options.title !== 'Import Learned Words') return { canceled: true, filePaths: [] }
        audit.picks++
        return { canceled: false, filePaths: [path] }
      }
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.MessageBoxOptions
        audit.prompts.push(options)
        const valid =
          options.cancelId === 0 && options.defaultId === 0 && options.buttons?.[0] === 'Cancel'
        return { response: valid && audit.allow ? 1 : 0, checkboxChecked: false }
      }
      if (process.platform === 'linux') return
      for (const id of ids) {
        const ses = session.fromPartition('persist:arc-' + id)
        const words = new Set<string>()
        ses.listWordsInSpellCheckerDictionary = async () => Array.from(words)
        ses.addWordToSpellCheckerDictionary = (w) => {
          if (words.has(w)) return false
          words.add(w)
          return true
        }
        ses.removeWordFromSpellCheckerDictionary = (w) => words.delete(w)
      }
    },
    { path, ids },
  )
  return async (allow?: boolean) =>
    d.app.evaluate(({ app }, allow) => {
      const audit = Reflect.get(app, 'wordAudit') as {
        prompts: Electron.MessageBoxOptions[]
        allow: boolean
        picks: number
      }
      if (allow !== undefined) audit.allow = allow
      return audit
    }, allow)
}

const send = (d: Desktop, action: SpellingAction) =>
  d.page.evaluate((input) => window.arc.request('spelling', input), action)
const list = (d: Desktop, profileId: string) => send(d, { op: 'list', profileId })

test('learned words are bound to one window and Profile, with the original spelling retained through review', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const [a, b] = (await d.snapshot()).profiles
  const path = join(d.profile, 'Custom Dictionary.txt')
  await writeFile(path, wordsFixture(['Larchwood', 'Wandervogel', '新幹線', 'Wandervogel']))
  const audit = await spellingDialogs(d, path)
  const profileId = a.id
  const review = await send(d, { op: 'choose', profileId })
  expect(review).toMatchObject({
    stage: 'preview',
    preview: { profileId, words: ['Larchwood', 'Wandervogel', '新幹線'], repeated: 1, already: 0 },
  })
  if (review.stage !== 'preview') throw Error('Missing spelling review')
  const save = { op: 'save' as const, profileId, ticket: review.preview.ticket, indices: [1, 2] }
  await writeFile(path, wordsFixture(['Replacement']))
  for (const indices of [[0, 0], [-1], [3], [0.2], []])
    expect(await send(d, { ...save, indices })).toMatchObject({ stage: 'error' })
  expect(await send(d, { ...save, profileId: b.id })).toMatchObject({ stage: 'error' })
  const first = d.page
  const other = d.app.waitForEvent('window')
  await first.evaluate((url) => window.arc.request('openWindow', { mode: 'browser', url }), d.url)
  d.page = await other
  await d.ready('Hotel de Russie')
  await focusNativeWindow(d, d.page)
  expect(await send(d, save)).toMatchObject({ stage: 'error' })
  d.page = first
  await focusNativeWindow(d, first)
  expect((await audit()).prompts).toEqual([])
  expect(await send(d, save)).toEqual({ stage: 'cancelled' })
  expect(await list(d, profileId)).toEqual({ stage: 'list', words: [] })
  const prompt = (await audit(true)).prompts[0]
  expect(prompt.message).toContain(a.name)
  expect(prompt.detail).toContain('Wandervogel')
  expect(prompt.detail).not.toContain('Replacement')
  if (process.platform === 'darwin') expect(prompt.detail).toContain('macOS')
  expect(await send(d, save)).toEqual({ stage: 'done', added: 2, already: 0, failed: 0 })
  expect(await send(d, save)).toMatchObject({ stage: 'error' })
  expect(await list(d, b.id)).toEqual({ stage: 'list', words: [] })
  expect(await list(d, a.id)).toEqual({
    stage: 'list',
    words: expect.arrayContaining(['Wandervogel', '新幹線']),
  })
  expect(await readFile(path, 'utf8')).toBe(wordsFixture(['Replacement']))
  const next = await send(d, { op: 'choose', profileId })
  if (next.stage !== 'preview') throw Error('Missing replacement review')
  await send(d, { op: 'cancel', ticket: next.preview.ticket, profileId })
  expect(await send(d, { ...save, ticket: next.preview.ticket, indices: [0] })).toMatchObject({
    stage: 'error',
  })
  if (process.platform === 'linux') {
    await d.restart()
    expect(await list(d, a.id)).toEqual({
      stage: 'list',
      words: expect.arrayContaining(['Wandervogel', '新幹線']),
    })
    expect(await list(d, b.id)).toEqual({ stage: 'list', words: [] })
  }
})

test('Customize spell check reviews a filtered selection, then adds and removes individual words', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const path = join(d.profile, 'Custom Dictionary.txt')
  await writeFile(path, wordsFixture(['Giardino', 'Orvieto', 'Venezia', 'Venezia', 'flumen']))
  const audit = await spellingDialogs(d, path)
  await d.open('arc://settings/languages')
  const p = d.page
  await p.getByRole('button', { name: 'Customize spell check', exact: true }).click()
  await expect(p.getByRole('heading', { name: 'Customize spell check' })).toBeVisible()
  const scope = p.locator('.dict-manager')
  await expect(scope).toContainText('No words added yet')
  await audit(true)
  const field = scope.getByRole('textbox', { name: 'Add a new word' })
  await field.fill('Giardino')
  await field.press('Enter')
  await expect(scope.getByRole('button', { name: 'Remove Giardino' })).toBeVisible()
  await scope.getByRole('button', { name: 'Import Learned Words…' }).click()
  const panel = p.getByRole('region', { name: 'Review learned words' })
  await expect(panel).toContainText('1 already in this Profile')
  await expect(panel).toContainText('1 duplicate skipped')
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await panel.getByRole('checkbox', { name: 'Orvieto' }).check()
  const filter = panel.getByRole('searchbox', { name: 'Search words' })
  await filter.fill('VENE')
  await panel.getByRole('button', { name: 'Select matches' }).click()
  await expect(panel).toContainText('2 of 3 words selected')
  await d.snap(info.outputPath('learned-words-selection.png'))
  await scope.getByRole('button', { name: /Add 2 words/ }).click()
  await expect(scope).toContainText('Added 2 words.')
  await expect(scope.getByRole('button', { name: 'Remove flumen' })).toHaveCount(0)
  await expect(scope.getByRole('button', { name: 'Remove Venezia' })).toBeVisible()
  await d.snap(info.outputPath('learned-words.png'))
  await audit(false)
  const remove = scope.getByRole('button', { name: 'Remove Orvieto' })
  await remove.click()
  await expect.poll(async () => (await audit()).prompts.length).toBe(3)
  await expect(remove).toBeEnabled()
  await audit(true)
  await remove.click()
  await expect(remove).toHaveCount(0)
  await p.getByRole('button', { name: 'Back to Languages' }).click()
  await expect(scope).toHaveCount(0)
})

test('the switch report reads the chosen dictionary once and never mixes words across Arc Profiles', async ({
  desktop: d,
}, info) => {
  test.slow()
  await d.skip()
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const folder = join(root, 'User Data', 'Profile 2')
  const original = wordsFixture([
    'Giardino',
    'Negroni',
    '新幹線',
    'Wandervogel',
    'Café',
    'Cafe\u0301',
    'Fjord',
    'Florentijn',
    'Volterra',
    'Pascal',
    'Amalfi',
  ])
  const source = join(folder, 'Custom Dictionary.txt')
  await writeFile(source, original)
  await writeFile(
    join(root, 'User Data', 'Default', 'Custom Dictionary.txt'),
    wordsFixture(['Homestead']),
  )
  await d.app.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
  }, root)
  await applicationAction(d, 'switchArc')
  const report = d.page.getByRole('dialog', { name: 'Switch from Arc' })
  const button = (name: string) => report.getByRole('button', { name, exact: true })
  await button('Choose Arc Folder…').click()
  await button('Continue').click()
  await button('Start Switch').click()
  const destination = report.getByLabel('Destination Profile')
  await destination.selectOption({ label: 'Studio · Profile 2' })
  const data = await d.snapshot()
  const studio = data.profiles.find((p) => p.name === 'Studio')!
  const home = data.profiles.find((p) => p.name === 'Home')!
  const backup = source + '.backup'
  const recovered = wordsFixture(['Terrazzo'])
  await writeFile(backup, recovered)
  const audit = await spellingDialogs(d, backup)
  const open = report.getByRole('button', { name: /Import Learned Words/ })
  const panel = report.getByRole('region', { name: 'Review learned words' })
  await open.click()
  await expect(panel).toContainText('Studio')
  await expect(panel).toContainText('1 duplicate skipped')
  await expect(panel.getByRole('checkbox')).toHaveCount(10)
  await expect(panel).not.toContainText('Homestead')
  await expect(button('Add Words…')).toBeDisabled()
  await panel.getByRole('checkbox', { name: '新幹線' }).check()
  await panel.getByRole('checkbox', { name: 'Giardino' }).check()
  await d.snap(info.outputPath('switch-learned-words.png'))
  await d.page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  expect(await list(d, studio.id)).toEqual({ stage: 'list', words: [] })
  await expect(destination).toHaveValue(studio.id)
  await open.click()
  await expect(panel.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await panel.getByRole('checkbox', { name: 'Volterra' }).check()
  expect((await audit(true)).picks).toBe(0)
  await button('Add 1 word…').click()
  await expect(report).toContainText('Added 1 word.')
  expect(await list(d, studio.id)).toEqual({ stage: 'list', words: ['Volterra'] })
  expect(await list(d, home.id)).toEqual({ stage: 'list', words: [] })
  await destination.selectOption({ label: 'Home · Default' })
  await open.click()
  await expect(panel.getByRole('checkbox')).toHaveCount(1)
  await expect(panel).toContainText('Homestead')
  await button('Back').click()
  expect(await readFile(source, 'utf8')).toBe(original)
  expect((await audit()).picks).toBe(0)
  await destination.selectOption({ label: 'Studio · Profile 2' })
  const damaged = original.replace('Volterra', 'Toscana')
  await writeFile(source, damaged)
  await open.click()
  await expect(report.getByRole('alert')).toContainText('checksum')
  await expect(panel).toHaveCount(0)
  expect((await audit()).picks).toBe(0)
  await button('Choose Another Copy…').click()
  await expect(panel).toContainText('backup')
  await expect(panel.getByRole('checkbox', { name: 'Terrazzo' })).not.toBeChecked()
  await button('Back').click()
  await button('Done').click()
  expect(await readFile(source, 'utf8')).toBe(damaged)
  expect(await readFile(backup, 'utf8')).toBe(recovered)
  expect(await list(d, studio.id)).toEqual({ stage: 'list', words: ['Volterra'] })
  expect((await audit()).picks).toBe(1)
})
