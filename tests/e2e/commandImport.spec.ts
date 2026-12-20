import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { applicationAction } from './nativeMenu'
import { test, expect, mod, type Desktop } from './browser'

const personal = 'https://museum.example/guides'
const other = 'https://studio.example/drawings'
const favorite = (url: string) => ({
  selectedAt: 802123456,
  archetype: { type: 'tab', associatedValues: { associatedValue0: { url, title: 'Unrelated title' } } },
})
const body = JSON.stringify({
  version: 1,
  dataByProfile: [
    { default: true },
    {
      queriesToSelectedArchetype: {
        zylo: favorite(personal),
        skip: thisSearch(),
        uncached: favorite('https://unknown.example/uncached'),
      },
    },
    { custom: { _0: { directoryBasename: 'Profile 8' } } },
    { queriesToSelectedArchetype: ['zylo', favorite(other)] },
  ],
})
function thisSearch() {
  return {
    archetype: { type: 'searchWhatYouTyped', associatedValues: { search: 'example search excluded' } },
  }
}

async function chooseFile(d: Desktop) {
  const file = join(d.profile, 'StorableCommandBarAdditionalRanking.json')
  await writeFile(file, body)
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, file)
  return file
}

async function first(d: Desktop, title: string) {
  await d.page.keyboard.press(mod + '+t')
  const bar = d.page.locator('.command input')
  await bar.fill('zylo')
  await expect(d.page.locator('.result.selected')).toContainText(title)
  await bar.press('Escape')
  await expect(bar).toHaveCount(0)
}

test('a Command Bar import only promotes existing suggestions in the chosen Profile, including after relaunch', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const {
    profiles: [{ id: profileId }],
    spaces,
  } = await d.snapshot()
  const file = await chooseFile(d)
  await d.page.evaluate(
    async ({ profileId, personal, other }) => {
      for (const [url, title] of [
        [personal, 'The art of Zylo'],
        [other, 'Zylo Studio'],
      ])
        await window.arc.request('visit', { profileId, page: { url, title }, count: true })
    },
    { profileId, personal, other },
  )
  await first(d, 'Zylo Studio')
  const preview = await d.page.evaluate(() => window.arc.request('import', undefined))
  expect(preview?.choices?.sources).toEqual([
    { name: 'Default', count: 2 },
    { name: 'Profile 8', count: 1 },
  ])
  expect(preview?.text).toBe('')
  expect(JSON.stringify(preview)).not.toMatch(/example|zylo|uncached/i)
  const dialog = d.page.getByRole('dialog', { name: 'Import Command Bar Choices' })
  async function open() {
    await applicationAction(d, 'import')
    await d.page.getByRole('button', { name: /Choose File/ }).click()
    await expect(dialog).toBeVisible()
  }
  await open()
  await expect(dialog.getByText('1 skipped')).toBeVisible()
  const profiles = dialog.getByRole('combobox')
  await expect(profiles.first()).toHaveValue(profileId)
  await expect(profiles.last()).toHaveValue('')
  await d.snap(info.outputPath('command-import-preview.png'))
  await profiles.first().selectOption('')
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()
  await profiles.last().selectOption(profileId)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await first(d, 'Zylo Studio')
  await open()
  await profiles.last().selectOption(profileId)
  await expect(dialog.getByRole('status')).toContainText('combining')
  await profiles.last().selectOption('')
  await dialog.getByRole('button', { name: 'Import 2 choices' }).click()
  await expect(dialog).toHaveCount(0)
  await first(d, 'The art of Zylo')
  expect((await d.snapshot()).spaces).toEqual(spaces)
  expect(await readFile(file, 'utf8')).toBe(body)
  const history = await d.page.evaluate(
    (profileId) => window.arc.request('history', { profileId, query: '', limit: 10 }),
    profileId,
  )
  expect(history.map((p) => p.url).sort()).toEqual([personal, other].sort())
  await d.restart()
  await first(d, 'The art of Zylo')
  await d.page.keyboard.press(mod + '+t')
  await d.page.locator('.command input').fill('uncached')
  await expect(d.page.locator('.command')).not.toContainText('unknown.example')
})

test('a saved choice preview can be canceled and cannot target a missing Profile or be used twice', async ({
  desktop: d,
}) => {
  await d.skip()
  await chooseFile(d)
  const id = (await d.snapshot()).profiles[0].id
  const result = await d.page.evaluate(async (id) => {
    const preview = async () => (await window.arc.request('import', undefined))!.choices!.ticket
    const accept = async (ticket: string, target: string) =>
      window.arc.request('importChoices', { ticket, targets: [null, target] }).catch(() => false)
    const original = await preview()
    await window.arc.request('cancelChoiceImport', original)
    const canceled = await accept(original, id)
    const current = await preview()
    const missing = await accept(current, 'not-a-profile')
    const accepted = await accept(current, id)
    const repeated = await accept(current, id)
    const { choice } = await window.arc.request('commandMemory', { profileId: id, query: 'zylo' })
    return { canceled, missing, accepted, repeated, choice }
  }, id)
  expect(result).toEqual({
    canceled: false,
    missing: false,
    accepted: 1,
    repeated: false,
    choice: other,
  })
})

test('a long Command Bar preview keeps manual destinations on later pages until Escape', async ({
  desktop: d,
}) => {
  await d.skip()
  const id = (await d.snapshot()).profiles[0].id
  const file = await chooseFile(d)
  const dataByProfile = Object.fromEntries(
    Array.from({ length: 20 }, (_, i) => [
      'Profile ' + (i + 1),
      { queriesToSelectedArchetype: { zylo: favorite(other) } },
    ]),
  )
  await writeFile(file, JSON.stringify({ dataByProfile }))
  await applicationAction(d, 'import')
  await d.page.getByRole('button', { name: /Choose File/ }).click()
  const dialog = d.page.getByRole('dialog', { name: 'Import Command Bar Choices' })
  const next = dialog.getByRole('button', { name: 'Next', exact: true })
  await next.click()
  const last = dialog.getByRole('combobox', { name: 'Destination for Profile 20' })
  await last.selectOption(id)
  await dialog.getByRole('button', { name: 'Previous' }).click()
  await expect(dialog.getByRole('button', { name: 'Import 1 choice' })).toBeEnabled()
  await expect(dialog.getByRole('combobox').first()).toHaveValue('')
  await next.click()
  await expect(last).toHaveValue(id)
  await d.page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(
    (
      await d.page.evaluate(
        (profileId) => window.arc.request('commandMemory', { profileId, query: 'zylo' }),
        id,
      )
    ).choice,
  ).toBeUndefined()
})
