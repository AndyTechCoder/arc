import { expect, test } from './browser'
import { pick } from './nativeMenu'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import models from '../../src/main/translation-models.json' with { type: 'json' }

test('Translation Available stays within the 36 point pill and can be suppressed per site', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const p = d.page
  const button = p.locator('.translation-available')
  await expect(button).toHaveText('Translation Available')
  expect((await p.locator('.sidebar .address').boundingBox())?.height).toBe(36)
  const bubble = p.locator('.translate-bubble')
  await expect(bubble).toHaveCount(0)
  await button.click()
  await expect(bubble).toHaveText(/Translate this page to English\?/)
  await expect(bubble).toBeVisible()
  await d.snap(info.outputPath('translation.png'))
  const b = (await bubble.boundingBox())!
  const a = (await button.boundingBox())!
  expect([b.width, b.height, b.y - a.y - a.height]).toEqual([236, 102, 13])
  await pick(d, bubble.getByText('Options'), ['Never Translate This Site'], false, 'left')
  await expect(button).toHaveCount(0)
  await expect(bubble).toHaveCount(0)
  expect((await d.snapshot()).settings.translateNeverHosts).toEqual(['127.0.0.1'])
  await d.restart()
  await d.ready('Jardin de Paris')
  await expect(d.page.locator('.translation-available')).toHaveCount(0)
})
test('a real local language pack translates, observes changes, then restores the live document', async ({
  desktop: d,
}, info) => {
  const fixture = process.env.ARC_TEST_MODELS
  test.skip(
    !fixture && !process.env.ARC_TEST_DOWNLOAD_MODEL,
    'Run with a local model fixture or ARC_TEST_DOWNLOAD_MODEL=1.',
  )
  test.setTimeout(150000)
  if (fixture) {
    const destination = join(d.profile, 'Translation Models')
    await mkdir(destination, { recursive: true })
    for (const { hash } of models['fr>en'].files)
      await copyFile(join(fixture, hash), join(destination, hash))
    await d.app.evaluate(({ net }) => {
      globalThis.fetch = net.fetch = async () => {
        throw Error('Unexpected network request')
      }
    })
  }
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const button = d.page.locator('.translation-available')
  await button.click()
  await d.page.locator('.translate-bubble').getByText('Translate', { exact: true }).click()
  const text = (selector: string) =>
    d.guest('document.querySelector(' + JSON.stringify(selector) + ')?.textContent')
  await expect
    .poll(
      async () => {
        if (await d.page.getByText(/^Translation error/).count()) return 'failed'
        return (await text('h1')) === 'Life is beautiful.' ? 'translated' : 'waiting'
      },
      { timeout: fixture ? 16_000 : 125_000 },
    )
    .not.toBe('waiting')
  expect(await text('h1')).toBe('Life is beautiful.')
  await expect.poll(() => text('p')).toMatch(/book a room for two people/i)
  expect(await text('a')).toBe('Jardin de Paris')
  expect(await text('[contenteditable]')).toBe('Bonjour le monde !')
  expect(await d.guest('document.querySelector("input").value')).toBe('La vie est belle.')
  await d.guest(
    `const div=document.createElement('aside');div.textContent='Une promenade dans les jardins de Rome.';document.body.append(div)`,
  )
  await expect.poll(() => text('aside')).toMatch(/gardens of Rome/)
  await d.guest(`document.querySelector('p').textContent='42'`)
  await button.click()
  const bubble = d.page.locator('.translate-bubble')
  await expect(bubble).toContainText('Translated from French.')
  await d.snap(info.outputPath('translated.png'))
  await bubble.getByText('Use Original').click()
  await expect.poll(() => text('h1')).toBe('La vie est belle.')
  expect(await text('aside')).toBe('Une promenade dans les jardins de Rome.')
  expect(await text('p')).toBe('42')
  await expect(button).toHaveText('Translation Available')
  await button.click()
  const settings = d.app.waitForEvent('window')
  await pick(d, bubble.getByText('Options'), ['Language Settings'], false, 'left')
  const preferences = await settings
  await expect(preferences.getByRole('tab', { name: 'Advanced' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  const remove = preferences.getByRole('button', { name: 'Remove Downloads', exact: true })
  await remove.click()
  await expect(remove).toHaveCount(0)
  await preferences.getByLabel('Translate pages to', { exact: true }).selectOption('fr')
  await expect(button).toHaveCount(0)
})
test('rejects a malformed language pack without changing the page or sharing its text', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await d.app.evaluate(({ net }) => {
    const log: string[] = []
    Object.assign(globalThis, { testLangFiles: log })
    const invalid: typeof fetch = async (resource, options) => {
      if (options?.credentials !== 'omit' || options?.redirect !== 'error' || options.body)
        throw Error('Unexpected request')
      log.push(String(resource))
      return new Response(new Blob(['bad file']).stream().pipeThrough(new CompressionStream('gzip')))
    }
    net.fetch = invalid
    globalThis.fetch = invalid
  })
  const btn = d.page.getByRole('button', { name: 'Translation Options', exact: true })
  await btn.click()
  await pick(
    d,
    d.page.locator('.translate-bubble').getByText('Options'),
    ['Choose Another Language', 'German'],
    false,
    'left',
  )
  await expect(d.page.getByText('Translation error (language pack unavailable)')).toBeVisible()
  await expect(d.page.locator('.translation-available')).toHaveText('Translation Available')
  expect(await d.guest('document.querySelector("h1").textContent')).toBe('La vie est belle.')
  const urls: string[] = await d.app.evaluate(() => Reflect.get(globalThis, 'testLangFiles'))
  expect(urls.sort()).toEqual(
    models['fr>en'].files
      .map(
        (f) =>
          'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/' +
          f.path,
      )
      .sort(),
  )
})
