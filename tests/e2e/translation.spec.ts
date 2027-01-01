import { expect, test, type Desktop } from './browser'
import { addStudioProfile } from './studio'
import { applicationAction, focusNativeWindow, pick } from './nativeMenu'
import { existsSync } from 'node:fs'
import { verifiedFile } from '../../src/main/translationFile'
import { copyFile, mkdir, readFile, unlink } from 'node:fs/promises'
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
  expect((await d.snapshot()).profiles[0].translation?.sites).toEqual(['127.0.0.1'])
  await d.restart()
  await d.ready('Jardin de Paris')
  await expect(d.page.locator('.translation-available')).toHaveCount(0)
})
test('the translation symbol sits one toolbar slot before Site Control Center and anchors the 236 point card', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await expect(p.locator('.translation-available')).toBeVisible()
  await p.evaluate(() => window.arc.request('command', { id: 'devMode' }))
  await expect(p.locator('.dev-toolbar')).toHaveCount(0)
  await p.evaluate(() => window.arc.request('command', { id: 'toolbar' }))
  const toolbar = p.locator('.normal-toolbar')
  const button = toolbar.getByRole('button', { name: 'Translation Options' })
  await expect(button).toBeVisible()
  const site = (await toolbar.locator('.site-trigger').boundingBox())!
  const anchor = (await button.boundingBox())!
  expect([
    anchor.width,
    anchor.height,
    site.x - anchor.x,
    anchor.y + 12 - (site.y + site.height / 2),
  ]).toEqual([32, 24, 36, 0])
  if (process.platform === 'darwin') {
    const symbol = button.locator('[data-system-symbol="siteTranslate"]')
    await expect(symbol).toBeVisible()
    expect(await symbol.boundingBox()).toMatchObject({ width: 16, height: 15 })
  }
  await button.click()
  const card = p.locator('.translate-bubble')
  await expect(card).toBeVisible()
  await d.snap(info.outputPath('translation-toolbar.png'))
  const bounds = (await card.boundingBox())!
  const tip = (await card.locator('.popover-tip').boundingBox())!
  expect([bounds.width, bounds.height, bounds.y - anchor.y - anchor.height]).toEqual([236, 102, 13])
  expect(tip.height).toBeCloseTo(10.5, 1)
  expect(tip.x + tip.width / 2).toBeCloseTo(anchor.x + anchor.width / 2, 0)
  if (process.platform === 'darwin')
    expect(await card.locator('[data-system-symbol="siteTranslateBadge"]').boundingBox()).toMatchObject({
      width: 17,
      height: 10,
    })
  const areas = await card
    .locator('.translate-actions button')
    .evaluateAll((buttons) => buttons.map((b) => [b.clientWidth, b.clientHeight]))
  expect(areas).toEqual([
    [104, 32],
    [104, 32],
  ])
  await p.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
})

async function prepareModel(d: Desktop, pair: 'fr>en' | 'de>en' = 'fr>en', cold = false) {
  const fixture = process.env.ARC_TEST_MODELS
  test.skip(
    !fixture && !process.env.ARC_TEST_DOWNLOAD_MODEL,
    'Run with a local model fixture or ARC_TEST_DOWNLOAD_MODEL=1.',
  )
  test.setTimeout(150000)
  if (fixture) {
    test.skip(
      pair === 'de>en' && models[pair].files.every(({ hash }) => !existsSync(join(fixture, hash))),
      'The optional German pack is missing from this offline fixture.',
    )
    const destination = join(d.profile, 'Translation Models')
    if (cold) {
      // Keep the new Profile empty. Serve the pinned pack through the real
      // request, streaming decompressor, integrity check and file cache.
      const files = models[pair].files.map((file) => ({
        url:
          'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/' +
          file.path,
        source: join(fixture, file.hash),
      }))
      await d.app.evaluate(async ({ net }, files) => {
        // The real server already has gzipped assets. Compressing a model
        // after clicking Translate made this test time the fixture server
        // and the browser together, especially on a busy Mac.
        const responses = new Map<string, Blob>()
        for (const { url, source } of files) {
          const bytes = await process.getBuiltinModule('node:fs')!.promises.readFile(source)
          const stream = new Blob([new Uint8Array(bytes)])
            .stream()
            .pipeThrough(new CompressionStream('gzip'))
          responses.set(url, await new Response(stream).blob())
        }
        const serve: typeof fetch = async (resource, options) => {
          const file = responses.get(String(resource))
          if (!file || options?.credentials !== 'omit' || options.redirect !== 'error' || options.body)
            throw Error('Unexpected translation request')
          return new Response(file.stream())
        }
        globalThis.fetch = net.fetch = serve
      }, files)
      return fixture
    }
    await mkdir(destination, { recursive: true })
    for (const { hash } of models[pair].files)
      await copyFile(join(fixture, hash), join(destination, hash))
    await d.app.evaluate(({ net }) => {
      globalThis.fetch = net.fetch = async () => {
        throw Error('Unexpected network request')
      }
    })
  }
  return fixture
}

async function translatedHeading(d: Desktop, fixture?: string) {
  // A terminal pack error will not resolve without another user action.
  const heading = () => d.guest("document.querySelector('h1')?.textContent")
  const error = d.page.getByText(/^Translation error/)
  await expect
    .poll(async () => (await error.count()) > 0 || (await heading()) === 'Life is beautiful.', {
      timeout: fixture ? 16_000 : 125_000,
    })
    .toBe(true)
  expect(await error.allTextContents()).toEqual([])
  expect(await heading()).toBe('Life is beautiful.')
}

test('a real local language pack translates, observes changes, then restores the live document', async ({
  desktop: d,
}, info) => {
  const fixture = await prepareModel(d, 'fr>en', true)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const button = d.page.locator('.translation-available')
  await button.click()
  await d.page.locator('.translate-bubble').getByText('Translate', { exact: true }).click()
  const text = (selector: string) =>
    d.guest('document.querySelector(' + JSON.stringify(selector) + ')?.textContent')
  await translatedHeading(d, fixture)
  for (const file of models['fr>en'].files) {
    const saved = await readFile(join(d.profile, 'Translation Models', file.hash))
    expect(verifiedFile(saved, file)).toBe(true)
  }
  if (process.platform === 'darwin')
    await expect(d.page.locator('.dev-toolbar [data-system-symbol="siteTranslated"]')).toBeVisible()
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
  await d.page.keyboard.press('Escape')
  await expect(bubble).toHaveCount(0)
  // macOS selects the word under a secondary click. Target the page menu.
  await d.guest(
    `document.body.insertAdjacentHTML('beforeend', '<div id="blank" style="height:40px"></div>')`,
  )
  await pick(d, () => d.guestClick('#blank', [], undefined, 'right'), ['Translate to English'])
  await expect(bubble).toContainText('Translated from French.')
  expect(await text('h1')).toBe('Life is beautiful.')
  // A page can park its old body for Back and swap in a fresh one.
  await d.guest(`window.firstBody = document.body
    const replacement = document.createElement('body')
    replacement.innerHTML = '<h1>La vie est belle.</h1><p hidden>La vie est belle.</p><aside translate="no">La vie est belle.</aside>'
    document.body.replaceWith(replacement)
    true`)
  await expect.poll(() => text('h1')).toBe('Life is beautiful.')
  expect(await text('p')).toBe('La vie est belle.')
  expect(await text('aside')).toBe('La vie est belle.')
  await d.guest(`document.querySelector('p').hidden = false
    document.querySelector('aside').translate = true
    true`)
  await expect.poll(() => text('p')).toBe('Life is beautiful.')
  await expect.poll(() => text('aside')).toBe('Life is beautiful.')
  await d.guest(`document.querySelector('p').hidden = true
    document.querySelector('aside').textContent = 'Updated by the page'
    true`)
  await bubble.getByText('Use Original').click()
  await expect.poll(() => text('h1')).toBe('La vie est belle.')
  expect(await text('p')).toBe('La vie est belle.')
  expect(await text('aside')).toBe('Updated by the page')
  expect(await d.guest('firstBody.querySelector("h1").textContent')).toBe('La vie est belle.')
  expect(await d.guest('firstBody.querySelector("aside").textContent')).toBe(
    'Une promenade dans les jardins de Rome.',
  )
  expect(await d.guest('firstBody.querySelector("p").textContent')).toBe('42')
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

test('automatic translation waits for its Profile and honors Use Original until the next document', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await addStudioProfile(d)
  const fixture = await prepareModel(d)
  await d.open('arc://settings/languages')
  const p = d.page
  const web = p.locator('.web-settings')
  const prompt = 'Add languages to automatically translate'
  await web.getByRole('button', { name: prompt }).click()
  const dialog = web.getByRole('dialog', { name: prompt })
  await dialog.getByLabel('Search languages').fill('français')
  await dialog.getByLabel('Add French', { exact: true }).check()
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  const list = web.getByRole('list', { name: 'Automatically translate these languages' })
  await expect(list).toHaveText('French')
  await list.scrollIntoViewIfNeeded()
  await d.snap(info.outputPath('translation-languages.png'))
  const rules = async () => (await d.snapshot()).profiles[0].translation
  await expect.poll(rules).toMatchObject({ automatic: { fr: '' } })
  const title = () => d.guest('document.querySelector("h1").textContent')
  const webTab = () => d.page.locator('.side-row').filter({ hasText: 'Jardin de Paris' })
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await expect(p.locator('.translation-available')).toHaveText('Translation Available')
  expect(await title()).toBe('La vie est belle.')
  expect((await d.snapshot()).profiles[1].translation).toBeUndefined()
  await p.getByLabel('Switch to Personal', { exact: true }).click()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await translatedHeading(d, fixture)
  await d.guest('window.keepMe = 42')
  await p.locator('.translation-available').click()
  await p.locator('.translate-bubble').getByText('Use Original').click()
  await expect.poll(title).toBe('La vie est belle.')
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await d.ready('Jardin de Paris')
  await p.getByLabel('Switch to Personal', { exact: true }).click()
  await d.ready('Jardin de Paris')
  await expect(p.locator('.translation-available')).toHaveText('Translation Available')
  expect(await d.guest('window.keepMe')).toBe(42)
  expect(await title()).toBe('La vie est belle.')
  await d.restart()
  await expect(webTab()).toHaveCount(1)
  await d.ready('Jardin de Paris')
  await expect.poll(title, { timeout: 16_000 }).toBe('Life is beautiful.')
  // Single-page apps can set the language after the initial document.
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guest("document.documentElement.lang='en';true")
  await expect(d.page.locator('.translation-available')).toHaveCount(0)
  await d.guest(
    "document.querySelector('h1').textContent='La vie est belle.';document.documentElement.lang='fr';true",
  )
  await expect.poll(title, { timeout: 16_000 }).toBe('Life is beautiful.')
})

test('imported translation pairs remain inactive until enabled and never rules displace automatic ones', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.page.evaluate(async () => {
    const { revision } = await window.arc.request('bootstrap', undefined)
    window.arc.commit(revision, [
      {
        op: 'add',
        path: ['profiles', 0, 'translation'],
        value: {
          suggestions: { fr: 'it', de: 'en', es: '' },
          target: 'en',
          sites: ['blocked.example'],
        },
      },
    ])
  })
  await d.restart()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const p = d.page
  await expect(p.locator('.translation-available')).toHaveText('Translation Available')
  await d.open('arc://settings/languages')
  const web = p.locator('.web-settings')
  const rules = async () => (await d.snapshot()).profiles[0].translation
  const enable = web.getByLabel('Enable French to Italian')
  await expect(enable).toBeVisible()
  expect((await rules())?.automatic).toBeUndefined()
  await web.getByLabel('Dismiss German to English').click()
  await web.getByLabel('Enable Spanish to your preferred language').click()
  await expect.poll(rules).toMatchObject({ automatic: { es: '' } })
  await web.getByLabel('Translate into this language').selectOption('pt')
  await expect.poll(rules).toMatchObject({ automatic: { es: '' }, target: 'pt' })
  await web.getByLabel('Remove Spanish from automatically translated languages').click()
  await web.getByLabel('Translate into this language').selectOption('en')
  await enable.click()
  await expect.poll(rules).toMatchObject({ automatic: { fr: 'it' }, suggestions: {} })
  await expect(web.getByRole('list', { name: 'Automatically translate these languages' })).toContainText(
    'Translate to Italian',
  )
  await web.getByRole('button', { name: 'Add languages to never offer translation' }).click()
  const dialog = web.getByRole('dialog', { name: 'Add languages to never offer translation' })
  await dialog.getByLabel('Add French', { exact: true }).check()
  await dialog.getByRole('button', { name: 'Add', exact: true }).click()
  await expect.poll(rules).toMatchObject({ automatic: {}, never: ['fr'] })
  await web.getByLabel('Remove blocked.example').click()
  await expect.poll(async () => (await rules())?.sites).toEqual([])
  await p.locator('.side-row').filter({ hasText: 'Jardin de Paris' }).click()
  await d.ready('Jardin de Paris')
  await expect(p.locator('.translation-available')).toHaveCount(0)
  await p
    .locator('.side-row')
    .filter({ hasText: /Settings|Languages/ })
    .click()
  await web.getByLabel('Remove French from never offer translation languages').click()
  const toggle = web.getByRole('switch', { name: 'Offer to translate pages' })
  await toggle.click()
  await expect(web.getByLabel('Translate into this language')).toHaveCount(0)
  await expect.poll(rules).toMatchObject({ disabled: true, never: [] })
  await toggle.click()
  await p.locator('.side-row').filter({ hasText: 'Jardin de Paris' }).click()
  await expect(p.locator('.translation-available')).toHaveText('Translation Available')
})

test('Language Settings follows the caller in an already open Settings window and Reset clears rules', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const p = d.page
  const [settings] = await Promise.all([
    d.app.waitForEvent('window', {
      predicate: async (w) =>
        w
          .locator('.settings-window')
          .waitFor({ timeout: 8000 })
          .then(
            () => true,
            () => false,
          ),
      timeout: 12000,
    }),
    applicationAction(d, 'settings'),
  ])
  await focusNativeWindow(d, p)
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const button = p.locator('.translation-available')
  const options = p.locator('.translate-bubble').getByText('Options')
  await button.click()
  await pick(d, options, ['Language Settings'], false, 'left')
  const choice = settings.getByLabel('Translate pages to', { exact: true })
  await expect(choice).toBeVisible()
  await choice.selectOption('es')
  await settings.getByRole('button', { name: 'Done', exact: true }).click()
  const profile = async () => (await d.snapshot()).profiles[1].translation
  await expect.poll(profile).toMatchObject({ target: 'es' })
  expect((await d.snapshot()).profiles[0].translation).toBeUndefined()
  await focusNativeWindow(d, p)
  await button.click()
  await expect(p.locator('.translate-bubble')).toContainText('Translate this page to Spanish?')
  await pick(d, options, ['Never Translate This Site'], false, 'left')
  await expect(button).toHaveCount(0)
  await expect.poll(profile).toMatchObject({ sites: ['127.0.0.1'] })
  await focusNativeWindow(d, settings)
  await settings.getByRole('button', { name: 'Reset Translated-site Prompts' }).click()
  await expect.poll(profile).toEqual({ target: 'es' })
  await expect(button).toHaveText('Translation Available')
})

async function selectAndTranslate(d: Desktop, selector = 'h1') {
  await d.guest(
    'document.getSelection().selectAllChildren(document.querySelector(' +
      JSON.stringify(selector) +
      '))',
  )
  await pick(d, () => d.guestClick(selector, [], undefined, 'right'), ['Translate Selection to English'])
  const bubble = d.page.getByRole('dialog', { name: 'Translate Selection' })
  await expect(bubble).toBeVisible()
  return bubble
}

test('Translate Selection keeps the page unchanged, switches language tabs and can hand off to Translate Full Page', async ({
  desktop: d,
}, info) => {
  const fixture = await prepareModel(d)
  // Interrupt just the vocabulary file, as on a network handoff. Both
  // modes still use a real verified language pack and translate offline.
  const vocab = models['fr>en'].files[2]
  if (fixture) await unlink(join(d.profile, 'Translation Models', vocab.hash))
  const attempts = await d.app.evaluateHandle(
    ({ net }, { path, source }) => {
      const log: string[] = []
      const interrupt =
        (fetchFile: typeof fetch): typeof fetch =>
        async (resource, options) => {
          const url = String(resource)
          if (!url.endsWith('/' + path)) return fetchFile(resource, options)
          log.push(url)
          if (log.length === 1) throw Error('net::ERR_INTERNET_DISCONNECTED')
          if (!source) return fetchFile(resource, options)
          const bytes = process.getBuiltinModule('node:fs')!.readFileSync(source)
          return new Response(new Uint8Array(process.getBuiltinModule('node:zlib')!.gzipSync(bytes)))
        }
      const electronFetch = net.fetch.bind(net)
      net.fetch = interrupt((input, init) =>
        electronFetch(input instanceof URL ? input.href : input, init),
      )
      globalThis.fetch = interrupt(globalThis.fetch)
      return log
    },
    { path: vocab.path, source: fixture && join(fixture, vocab.hash) },
  )
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const heading = () => d.guest('document.querySelector("h1").textContent')
  const before = await d.snapshot()
  const bubble = await selectAndTranslate(d)
  const target = bubble.getByRole('tab', { name: 'English' })
  const passage = bubble.getByRole('tabpanel')
  await expect(target).toHaveAttribute('aria-selected', 'true')
  await expect(passage).toHaveText('Life is beautiful.', { timeout: fixture ? 16000 : 125000 })
  const downloads = await attempts.jsonValue()
  await attempts.dispose()
  expect(downloads.length).toBeGreaterThanOrEqual(2)
  expect(downloads.length).toBeLessThanOrEqual(3)
  expect(new Set(downloads)).toEqual(
    new Set([
      'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/' +
        vocab.path,
    ]),
  )
  expect(await heading()).toBe('La vie est belle.')
  // Share Quote takes the sidebar label while the passage stays selected.
  await expect(d.page.locator('.translate-button.applied')).toHaveCount(0)
  await expect(d.page.locator('.sidebar').getByRole('button', { name: 'Share Quote' })).toBeVisible()
  await d.snap(info.outputPath('selection-translated.png'))
  await bubble.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect
    .poll(() => d.page.evaluate(() => window.arc.request('clipboard', {})))
    .toBe('Life is beautiful.')
  await bubble.getByRole('tab', { name: 'French' }).click()
  await expect(passage).toHaveText('La vie est belle.')
  await target.click()
  await expect(passage).toHaveText('Life is beautiful.')
  expect(JSON.stringify(await d.snapshot())).not.toMatch(/La vie est belle|Life is beautiful/)
  expect((await d.snapshot()).profiles).toEqual(before.profiles)
  await bubble.getByRole('button', { name: 'Translate Full Page' }).click()
  await expect(bubble).toBeHidden()
  await expect.poll(heading, { timeout: 16000 }).toBe('Life is beautiful.')
  await d.guest('document.getSelection().removeAllRanges()')
  await expect(d.page.locator('.translation-available')).toHaveText('Translated')
})

test('selection translation detects a different language from its page, stays local and ends with the document', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("h1").textContent="La vie est belle."')
  const bubble = await selectAndTranslate(d)
  await expect(bubble.getByRole('tab', { name: 'French' })).toBeVisible()
  await expect(bubble.getByRole('tabpanel')).toHaveText('Life is beautiful.', {
    timeout: fixture ? 16000 : 125000,
  })
  await expect(d.page.locator('.translation-available')).toHaveCount(0)
  await d.guest('location.assign("/next")')
  await d.ready('Italian Gardens')
  await expect(bubble).toBeHidden()
  await expect(d.page.getByText('Life is beautiful.')).toHaveCount(0)
})

test('a same-language selection waits for a new target and lets you recover from an unavailable model', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const phrase = 'The sky is blue.'
  await d.guest('document.querySelector("h1").textContent=' + JSON.stringify(phrase))
  await d.app.evaluate(({ net }) => {
    const attempted: string[] = []
    Object.assign(net, { attempted })
    const offline = async (address: unknown) => {
      attempted.push(String(address))
      throw Error('Offline')
    }
    globalThis.fetch = offline
    net.fetch = offline
  })
  const requests = () => d.app.evaluate(({ net }) => Reflect.get(net, 'attempted') as string[])
  const panel = await selectAndTranslate(d)
  await expect(panel.getByText(phrase)).toBeVisible()
  expect(await requests()).toEqual([])
  await pick(
    d,
    panel.getByRole('button', { name: 'Choose source language…' }),
    ['English'],
    false,
    'left',
  )
  await expect(panel.getByText('English', { exact: true })).toHaveCount(1)
  await expect(panel.getByText(phrase)).toBeVisible()
  expect(await requests()).toEqual([])
  await pick(
    d,
    panel.getByRole('button', { name: 'Choose Another Language…' }),
    ['Spanish'],
    false,
    'left',
  )
  await expect(panel.getByRole('alert')).toContainText('Couldn’t translate')
  const asked = await requests()
  expect(asked.length).toBeGreaterThan(0)
  expect(
    asked.every(
      (url) =>
        url.startsWith('https://storage.googleapis.com/moz-fx-translations-data') &&
        !url.includes('sky') &&
        !url.includes('127.0.0.1'),
    ),
  ).toBe(true)
  await panel.getByRole('button', { name: 'Try Again' }).click()
  await expect.poll(async () => (await requests()).length).toBeGreaterThan(asked.length)
  await panel.getByRole('tab', { name: 'English' }).click()
  await expect(panel.getByText(phrase)).toBeVisible()
  await pick(
    d,
    panel.getByRole('button', { name: 'Translate Options' }),
    ['Selection Not in English', 'French'],
    false,
    'left',
  )
  await expect(panel.getByRole('tab', { name: 'French' })).toBeVisible()
  await expect(panel.getByRole('alert')).toBeVisible()
  await d.snap(info.outputPath('selection-offline.png'))
  await d.page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  expect(await d.guest('document.querySelector("h1").textContent')).toBe(phrase)
  expect((await d.snapshot()).profiles[0].translation?.target).toBeUndefined()
})

test('removing downloaded languages cancels a shared transfer, and a later request starts fresh', async ({
  desktop: d,
}) => {
  await d.skip()
  const activity = await d.app.evaluateHandle(({ net }) => {
    const log = { requests: 0, stopped: 0 }
    const hold: typeof fetch = async (_url, init) => {
      log.requests++
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => {
            log.stopped++
            reject(Error('net::ERR_CONNECTION_ABORTED'))
          },
          { once: true },
        )
      })
    }
    net.fetch = globalThis.fetch = hold
    return log
  })
  const load = () =>
    d.page.evaluate(async () => {
      const pack = () =>
        window.arc.request('translationPack', { from: 'fr', to: 'en' }).then(
          () => true,
          () => false,
        )
      return Promise.all([pack(), pack()])
    })
  const count = models['fr>en'].files.length
  try {
    for (let n = 1; n <= 2; n++) {
      const loaded = load()
      await expect
        .poll(() => activity.jsonValue())
        .toEqual({ requests: n * count, stopped: (n - 1) * count })
      expect(
        await d.page.evaluate(() => window.arc.request('translationStorage', { clear: true })),
      ).toBe(0)
      expect(await loaded).toEqual([false, false])
      expect(await activity.jsonValue()).toEqual({ requests: n * count, stopped: n * count })
    }
  } finally {
    await activity.dispose()
  }
})

test('Translation Available follows late article text, language changes and page opt-outs', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const button = d.page.locator('.translation-available')
  const german =
    'Die Sonne scheint heute in Berlin. Wir gehen nach dem Frühstück durch den schönen Garten. Die Kinder spielen im Park und die Eltern lesen zusammen ein Buch. Am Abend gehen wir nach Hause.'
  await d.guest(
    "document.body.innerHTML='<div contenteditable>Draft</div><article hidden></article>';document.querySelector('article').textContent=" +
      JSON.stringify(german) +
      ';true',
  )
  await expect(button).toHaveCount(0)
  await d.guest("document.querySelector('article').hidden=false;true")
  await expect(button).toHaveText('Translation Available')
  await d.guest("document.documentElement.lang='en';true")
  await expect(button).toHaveCount(0)
  await d.guest("document.documentElement.lang='fr-FR';true")
  await expect(button).toHaveText('Translation Available')
  await d.guest(
    "document.head.insertAdjacentHTML('beforeend','<meta name=google content=notranslate>');true",
  )
  await expect(button).toHaveCount(0)
  await d.guest("document.querySelector('meta[name=google]').remove();true")
  await expect(button).toHaveText('Translation Available')
  await d.guest('document.documentElement.translate=false;true')
  await expect(button).toHaveCount(0)
  expect(await d.guest("document.querySelector('[contenteditable]').textContent")).toBe('Draft')
})

test('an offline German article translates after startup and restores around new edits', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d, 'de>en')
  await d.skip()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const original = 'Die Kinder spielen im Garten.'
  await d.guest(
    "document.documentElement.lang='de-AT';document.body.innerHTML='<h1>Das ist ein Buch.</h1><article>" +
      original +
      "</article><p>Die Blumen sind schön.</p><input value=Garten><pre>Die Kinder spielen im Garten.</pre>';true",
  )
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  const read = (selector: string) =>
    d.guest('document.querySelector(' + JSON.stringify(selector) + ').textContent')
  await expect
    .poll(() => read('article'), { timeout: fixture ? 16_000 : 125_000 })
    .toMatch(/children.*garden/i)
  expect(await read('h1')).toMatch(/\bbook\b/i)
  expect(await read('pre')).toBe(original)
  await d.guest(
    "document.querySelector('input').value='Edited';document.querySelector('p').textContent='42';true",
  )
  await button.click()
  await expect(menu).toContainText('Translated from German.')
  await menu.getByText('Use Original').click()
  await expect.poll(() => read('article')).toBe(original)
  expect(await read('h1')).toBe('Das ist ein Buch.')
  expect(await read('p')).toBe('42')
  expect(await d.guest("document.querySelector('input').value")).toBe('Edited')
})

test('translation follows nested same-origin articles while protecting editors and other documents', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const original = 'La vie est belle.'
  const output = 'Life is beautiful.'
  await d.guest(`(async()=>{
    window.articleFrame=async(owner,attrs='',html='<h2>La vie est belle.</h2>')=>{
      const frame=owner.createElement('iframe')
      const loaded=new Promise(done=>frame.addEventListener('load',done,{once:true}))
      frame.srcdoc='<!doctype html><html '+attrs+'><body>'+html
      owner.body.append(frame)
      await loaded
      return frame
    }
    const frame=await articleFrame(document,'lang=fr-CA')
    window.article=frame.contentDocument
    article.body.insertAdjacentHTML('beforeend','<section hidden>La vie est belle.</section><article translate=no>La vie est belle.</article><div contenteditable>La vie est belle.</div><pre>La vie est belle.</pre>')
    window.nested = await articleFrame(article)
    window.different = await articleFrame(document,'lang=en-US')
    window.optOut = await articleFrame(document,'','<meta name=google content=notranslate><h2>La vie est belle.</h2>')
    window.editor = await articleFrame(document)
    editor.contentDocument.designMode='on'
    window.hiddenFrame=await articleFrame(document)
    hiddenFrame.hidden=true
    window.ignored=await articleFrame(document)
    ignored.translate=false
    const opaque=document.createElement('iframe')
    opaque.setAttribute('sandbox','allow-scripts')
    opaque.srcdoc='<body><h2>La vie est belle.</h2><script>onmessage=()=>parent.postMessage(document.querySelector("h2").textContent,"*")<\/script>'
    window.opaque=opaque
    document.body.append(opaque)
    return true
  })()`)
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  const text = (target: string, selector = 'h2') =>
    d.guest(target + '.querySelector(' + JSON.stringify(selector) + ')?.textContent')
  await expect.poll(() => text('document', 'h1'), { timeout: fixture ? 16_000 : 125_000 }).toBe(output)
  await expect.poll(() => text('article')).toBe(output)
  await expect.poll(() => text('nested.contentDocument')).toBe(output)
  for (const id of ['different', 'optOut', 'editor', 'hiddenFrame', 'ignored'])
    expect(await text(id + '.contentDocument'), id).toBe(original)
  for (const name of ['section', 'article', 'div', 'pre'])
    expect(await text('article', name), name).toBe(original)
  expect(
    await d.guest(`new Promise(resolve=>{
    addEventListener('message',function read(e){
      if(e.source!==opaque.contentWindow)return
      removeEventListener('message',read)
      resolve(e.data)
    })
    opaque.contentWindow.postMessage('read','*')
  })`),
  ).toBe(original)
  await d.guest(`(async()=>{
    article.querySelector('section').hidden=false
    hiddenFrame.hidden=false
    ignored.translate=true
    window.later=await articleFrame(article)
    return true
  })()`)
  await expect.poll(() => text('article', 'section')).toBe(output)
  for (const id of ['hiddenFrame', 'ignored', 'later'])
    await expect.poll(() => text(id + '.contentDocument')).toBe(output)
  await d.guest(`(async()=>{
    const loaded=new Promise(done=>nested.addEventListener('load',done,{once:true}))
    nested.srcdoc='<body><h2>Je voudrais réserver une chambre pour deux personnes.</h2>'
    await loaded
    return true
  })()`)
  await expect.poll(() => text('nested.contentDocument')).toMatch(/book a room for two people/i)
  await d.guest(`article.querySelector('h2').textContent='Page edit'
    window.previous=later.contentDocument
    later.remove()
    hiddenFrame.hidden=true
    true`)
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(() => text('document', 'h1')).toBe(original)
  expect(await text('article')).toBe('Page edit')
  expect(await text('article', 'section')).toBe(original)
  expect(await text('nested.contentDocument')).toBe(
    'Je voudrais réserver une chambre pour deux personnes.',
  )
  expect(await text('previous')).toBe(original)
  expect(await text('ignored.contentDocument')).toBe(original)
  expect(await text('hiddenFrame.contentDocument')).toBe(original)
})

test('Translate waits for an arriving article and cancels that wait on Cancel or navigation', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  const p = d.page
  const button = p.locator('.translation-available')
  const menu = p.locator('.translate-bubble')
  const begin = async () => {
    await d.open(d.url + 'fr')
    await d.ready('Jardin de Paris')
    await d.guest("document.body.innerHTML='<main><input value=Draft></main>';true")
    await button.click()
    await menu.getByText('Translate', { exact: true }).click()
    await expect(button).toHaveText('Translating…')
  }
  await begin()
  const article =
    "document.querySelector('main').insertAdjacentHTML('beforeend','<h1>La vie est belle.</h1>');true"
  await d.guest(article)
  const heading = () => d.guest("document.querySelector('h1')?.textContent")
  await expect.poll(heading, { timeout: fixture ? 16_000 : 125_000 }).toBe('Life is beautiful.')
  expect(await d.guest("document.querySelector('input').value")).toBe('Draft')
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(heading).toBe('La vie est belle.')
  await d.guest("document.querySelector('h1').remove();true")
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await expect(button).toHaveText('Translating…')
  await button.click()
  await menu.getByText('Cancel', { exact: true }).click()
  await expect(button).toHaveText('Translation Available')
  await d.guest(article)
  await expect.poll(heading).toBe('La vie est belle.')
  await d.guest("document.querySelector('h1').remove();true")
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await expect(button).toHaveText('Translating…')
  await d.guest("location.href='/next';true")
  await d.ready('Italian Gardens')
  expect(await heading()).toBe('Italian Gardens')
})

test('translation starts at the reading position on a long article and still restores every section', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const p = d.page
  const button = p.locator('.translation-available')
  const menu = p.locator('.translate-bubble')
  await d.guest(`(()=>{
    const rows=[]
    for(let i=0;i<110;i++){
      const row=document.createElement('section')
      row.style.height='96px'
      row.dataset.line=String(i)
      row.textContent=i===90?'Je voudrais réserver une chambre pour deux personnes.':'Une promenade dans les jardins de Rome. '+i
      rows.push(row)
    }
    document.body.replaceChildren(...rows)
    rows[90].scrollIntoView({block:'center'})
    window.reading={first:null,visible:null,start:0,order:[]}
    const changed=new MutationObserver(records=>{
      const time=performance.now()-reading.start
      for(const {target} of records) {
        const index=Number(target.parentElement?.dataset.line)
        if(!Number.isInteger(index))continue
        reading.first??=time
        reading.last=time
        if(index===90)reading.visible??=time
        reading.order.push(index)
      }
    })
    changed.observe(document.body,{subtree:true,characterData:true})
    return true
  })()`)
  await button.click()
  await d.guest('reading.start=performance.now();true')
  await menu.getByText('Translate', { exact: true }).click()
  const row = (i: number) => d.guest("document.querySelectorAll('section')[" + i + '].textContent')
  await expect
    .poll(() => row(90), { timeout: fixture ? 30_000 : 125_000 })
    .toMatch(/book a room for two people/i)
  const timing = (await d.guest(
    '({first:Math.round(reading.first),visible:Math.round(reading.visible),firstTen:reading.order.slice(0,10),pos:reading.order.indexOf(90),scroll:scrollY})',
  )) as { pos: number; scroll: number }
  if (process.env.ARC_DETAIL_SAMPLES === '1') console.log('Reading time', JSON.stringify(timing))
  expect(timing.scroll).toBeGreaterThan(7000)
  expect(timing.pos).toBeGreaterThanOrEqual(0)
  expect(timing.pos).toBeLessThan(10)
  await expect.poll(() => row(109), { timeout: 30_000 }).toMatch(/gardens of Rome/i)
  expect(await row(0)).toMatch(/gardens of Rome/i)
  if (process.env.ARC_DETAIL_SAMPLES === '1')
    console.log('Finished reading', await d.guest('Math.round(reading.last)'))
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(() => row(90)).toBe('Je voudrais réserver une chambre pour deux personnes.')
  expect(await row(0)).toBe('Une promenade dans les jardins de Rome. 0')
  expect(await row(109)).toBe('Une promenade dans les jardins de Rome. 109')
})

test('nearby articles can reuse an idle translator within one site and Profile', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const fixture = await prepareModel(d)
  const p = d.page
  const button = p.locator('.translation-available')
  const menu = p.locator('.translate-bubble')
  const workers = () => p.workers().filter((w) => w.url().endsWith('/translator-worker.js'))
  async function translate() {
    await button.click()
    await menu.getByText('Translate', { exact: true }).click()
    await translatedHeading(d, fixture)
  }
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await translate()
  expect(workers()).toHaveLength(1)
  const first = workers()[0]
  await d.open(d.url + 'elsewhere')
  await d.ready('Around Rome')
  await d.guest(
    "document.body.innerHTML='<h1>La vie est belle.</h1>';document.documentElement.lang='fr';true",
  )
  await translate()
  expect(workers()).toHaveLength(1)
  expect(workers()[0]).toBe(first)
  await p.locator('.side-row').filter({ hasText: 'Jardin de Paris' }).click()
  await d.ready('Jardin de Paris')
  await d.guest(
    "document.body.insertAdjacentHTML('beforeend','<aside>Une promenade dans les jardins de Rome.</aside>');true",
  )
  await expect
    .poll(() => d.guest("document.querySelector('aside').textContent"))
    .toMatch(/gardens of Rome/i)
  expect(workers()).toHaveLength(1)
  expect(workers()[0]).toBe(first)
  await p.getByLabel('Switch to Work', { exact: true }).click()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await translate()
  expect(workers().some((w) => w !== first)).toBe(true)
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(() => workers().some((w) => w !== first)).toBe(false)
  await p.getByLabel('Switch to Personal', { exact: true }).click()
  await d.ready('Jardin de Paris')
  expect(await d.guest("document.querySelector('h1').textContent")).toBe('Life is beautiful.')
  await d.open(d.url.replace('127.0.0.1', 'localhost') + 'fr')
  await d.ready('Jardin de Paris')
  await translate()
  expect(workers().some((w) => w !== first)).toBe(true)
  if (fixture) {
    // Removing the on-disk files must not satisfy a fresh request
    // using the still-running tab's engine while offline.
    expect(await p.evaluate(() => window.arc.request('translationStorage', { clear: true }))).toBe(0)
    await d.open(d.url.replace('127.0.0.1', 'localhost') + 'next')
    await d.ready('Italian Gardens')
    await d.guest(
      "document.body.innerHTML='<h1>La vie est belle.</h1>';document.documentElement.lang='fr';true",
    )
    await button.click()
    await menu.getByText('Translate', { exact: true }).click()
    await expect(p.getByText('Translation error (language pack unavailable)')).toBeVisible()
    expect(await d.guest("document.querySelector('h1').textContent")).toBe('La vie est belle.')
  }
})

test('translation follows a jump in the article and text that loads at the new reading position', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await d.guest(`(()=>{
    const rows = Array.from({length: 160}, (_, i) => {
      const row = document.createElement('p')
      row.style.height = '128px'
      row.dataset.line = String(i)
      row.textContent = 'Une promenade dans les jardins de Rome. ' + i
      return row
    })
    document.body.replaceChildren(...rows)
    window.reading = { start: 0, order: [], times: [] }
    const observer = new MutationObserver(records => {
      for (const {target} of records) {
        const index = Number(target.parentElement?.dataset.line)
        if (!Number.isInteger(index)) continue
        if (!reading.order.length) {
          reading.start = performance.now()
          const caption = document.createElement('span')
          caption.dataset.line = '160'
          caption.textContent = 'Je voudrais réserver une chambre pour deux personnes.'
          rows[140].after(caption)
          rows[140].scrollIntoView({block: 'center'})
        }
        reading.order.push(index)
        reading.times.push(Math.round(performance.now()-reading.start))
      }
    })
    observer.observe(document.body, {subtree:true, characterData:true})
    return true
  })()`)
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  const caption = () => d.guest('document.querySelector("span")?.textContent')
  await expect
    .poll(caption, { timeout: fixture ? 40_000 : 125_000 })
    .toMatch(/book a room for two people/i)
  const timing = (await d.guest(`[140,160].map(row=>{
    const position=reading.order.indexOf(row)
    return {row, position, ms:reading.times[position]}
  })`)) as { row: number; position: number; ms: number }[]
  if (process.env.ARC_DETAIL_SAMPLES === '1') console.log('After jump', JSON.stringify(timing))
  for (const { position } of timing) {
    expect(position).toBeGreaterThan(0)
    // Allow one full batch already in the worker when the reader moves.
    expect(position).toBeLessThan(10 + 12 + 10)
  }
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(caption).toBe('Je voudrais réserver une chambre pour deux personnes.')
  expect(await d.guest('document.querySelectorAll("p")[140].textContent')).toBe(
    'Une promenade dans les jardins de Rome. 140',
  )
})

test('local translation follows open components and leaves closed, opted-out and editable text alone', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const original = 'La vie est belle.'
  const output = 'Life is beautiful.'
  await d.guest(`(()=>{
    const source='La vie est belle.'
    window.component=(parent,mode='open')=>{
      const host=parent.ownerDocument.createElement('section')
      const root=host.attachShadow({mode})
      root.innerHTML=source+'<h2>'+source+'</h2>'
      parent.append(host)
      return root
    }
    window.card=component(document.body)
    window.nested=component(card)
    window.secret=component(document.body,'closed')
    window.hiddenCard=component(card)
    hiddenCard.host.hidden=true
    window.optOut=component(card)
    optOut.host.translate=false
    window.ignored=component(card)
    ignored.host.className='notranslate'
    window.edit=component(card)
    edit.host.contentEditable='true'
    window.widget=component(card)
    widget.host.setAttribute('role','textbox')
    const box=document.createElement('div')
    box.setAttribute('role','textbox')
    const slot=document.createElement('slot')
    box.append(slot)
    card.append(box)
    const draft=document.createElement('span')
    draft.textContent=source
    card.host.append(draft)
    window.draft=draft
    return true
  })()`)
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await translatedHeading(d, fixture)
  const text = (name: string) => d.guest(name + ".querySelector('h2').textContent")
  await expect.poll(() => text('card')).toBe(output)
  await expect.poll(() => text('nested')).toBe(output)
  await expect.poll(() => d.guest('card.firstChild.data')).toBe(output)
  for (const name of ['secret', 'optOut', 'hiddenCard', 'ignored', 'edit', 'widget']) {
    expect(await text(name), name).toBe(original)
  }
  expect(await d.guest('draft.textContent')).toBe(original)
  await d.guest(`hiddenCard.host.hidden=false
    window.later=component(nested)
    nested.querySelector('h2').textContent='Page edit'
    true`)
  await expect.poll(() => text('hiddenCard')).toBe(output)
  await expect.poll(() => text('later')).toBe(output)
  await d.guest('later.host.remove();true')
  await expect.poll(() => text('later')).toBe(original)
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(() => text('card')).toBe(original)
  expect(await d.guest('card.firstChild.data')).toBe(original)
  expect(await text('hiddenCard')).toBe(original)
  expect(await text('nested')).toBe('Page edit')
})

test('local translation follows a component inside an embedded article and frames inside that component', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await d.guest(`(async()=>{
    window.loadArticle=async (frame,lang)=>{
      const loaded=new Promise(done=>frame.addEventListener('load',done,{once:true}))
      frame.srcdoc='<!doctype html><html lang="'+lang+'"><body><p>La vie est belle.</p>'
      await loaded
    }
    const frame=document.createElement('iframe')
    document.body.append(frame)
    await loadArticle(frame,'fr')
    const doc=frame.contentDocument
    const host=doc.createElement('article')
    doc.body.append(host)
    window.article=host.attachShadow({mode:'open'})
    article.innerHTML='<p>La vie est belle.</p><iframe></iframe>'
    window.nested=article.querySelector('iframe')
    await loadArticle(nested,'fr')
    return true
  })()`)
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await translatedHeading(d, fixture)
  const text = (name: string) => d.guest(name + ".querySelector('p').textContent")
  const original = 'La vie est belle.'
  const output = 'Life is beautiful.'
  await expect.poll(() => text('article')).toBe(output)
  await expect.poll(() => text('nested.contentDocument')).toBe(output)
  await d.guest("loadArticle(nested,'en').then(()=>true)")
  await d.guest(
    `article.querySelector('p').textContent='Je voudrais réserver une chambre pour deux personnes.';true`,
  )
  await expect.poll(() => text('article')).toMatch(/book a room for two people/i)
  expect(await text('nested.contentDocument')).toBe(original)
  await d.guest("loadArticle(nested,'fr').then(()=>true)")
  await expect.poll(() => text('nested.contentDocument')).toBe(output)
  await d.guest('article.host.translate=false;true')
  await expect.poll(() => text('nested.contentDocument')).toBe(original)
  await d.guest('article.host.translate=true;true')
  await expect.poll(() => text('nested.contentDocument')).toBe(output)
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(() => text('nested.contentDocument')).toBe(original)
  expect(await text('article')).toBe('Je voudrais réserver une chambre pour deux personnes.')
})

test('Translation Available detects an article that arrives entirely inside a nested component', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d, 'de>en')
  await d.skip()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await d.guest("document.documentElement.lang='de';true")
  await expect(button).toHaveText('Translation Available')
  const german =
    'Die Sonne scheint heute in Berlin. Wir gehen nach dem Frühstück durch den schönen Garten. Die Kinder spielen im Park und die Eltern lesen zusammen ein Buch. Am Abend gehen wir nach Hause.'
  await d.guest(`(()=>{
    const text = ${JSON.stringify(german)}
    document.body.replaceChildren()
    const host = document.createElement('main')
    document.body.append(host)
    const outer=host.attachShadow({mode:'open'})
    outer.innerHTML='<section></section><div contenteditable>'+text+'</div><p translate="no">'+text+'</p>'
    const closed=document.createElement('article')
    closed.attachShadow({mode:'closed'}).textContent=text
    outer.append(closed)
    window.article=outer.querySelector('section').attachShadow({mode:'open'})
    document.documentElement.lang=''
    return true
  })()`)
  // Wait for a sample that saw the shell but ignored the other text.
  await expect(button).toHaveCount(0)
  const original = 'Die Kinder spielen im Garten.'
  await d.guest("article.innerHTML='<h2>" + original + '</h2><p>' + german + "</p>';true")
  await expect(button).toHaveText('Translation Available')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  const read = () => d.guest("article.querySelector('h2').textContent")
  await expect.poll(read, { timeout: fixture ? 16_000 : 125_000 }).toMatch(/children.*garden/i)
  await button.click()
  await expect(menu).toContainText('Translated from German.')
  await menu.getByText('Use Original').click()
  await expect.poll(read).toBe(original)
})

test('local translation honors opt-outs and editor changes after the article appears', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const original = 'La vie est belle.'
  const output = 'Life is beautiful.'
  await d.guest(`(()=>{
    const source='La vie est belle.'
    const article=window.article=document.createElement('section')
    const card=window.card=document.createElement('section')
    article.innerHTML='<div><p>'+source+'</p></div>'
    card.attachShadow({mode:'open'}).innerHTML='<p>'+source+'</p>'
    const edit=window.edit=document.createElement('section')
    edit.contentEditable='true'
    edit.textContent=source
    document.body.append(article,card,edit)
    return true
  })()`)
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await translatedHeading(d, fixture)
  const text = () => d.guest('[article.textContent, card.shadowRoot.textContent, edit.textContent]')
  await expect.poll(text).toEqual([output, output, original])
  await d.guest(`article.translate=false
    card.classList.add('notranslate')
    edit.contentEditable='false'
    true`)
  await expect.poll(text).toEqual([original, original, output])
  await d.guest(`article.translate=true
    card.classList.remove('notranslate')
    edit.setAttribute('role','textbox')
    edit.textContent='La vie est belle.'
    true`)
  await expect.poll(text).toEqual([output, output, original])
  await d.guest(`document.head.insertAdjacentHTML('beforeend','<meta name=google content=notranslate>')
    edit.removeAttribute('role')
    true`)
  await expect.poll(text).toEqual([original, original, original])
  await d.guest(`document.querySelector('meta[name=google]').remove()
    true`)
  await expect.poll(text).toEqual([output, output, output])
  await d.guest(`article.querySelector('p').firstChild.data='A page edit'
    document.documentElement.translate=false
    true`)
  await expect.poll(text).toEqual(['A page edit', original, original])
  await button.click()
  await menu.getByText('Use Original').click()
  await d.guest('document.documentElement.translate=true;true')
  await expect.poll(text).toEqual(['A page edit', original, original])
})

test('local translation reads through emphasis and links without recreating the article', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  await d.guest(`(()=>{
    const story=window.story=document.createElement('article')
    story.innerHTML='<p>Je voudrais <strong>réserver</strong> une chambre pour <a href="#deux">deux personnes</a>.</p>'+
      '<h2>La <em>vie</em> est belle.</h2>'+
      '<p>La <span translate="no">vie</span> est belle.</p>'+
      '<p>La <span contenteditable="true">vie</span> est belle.</p>'+
      '<p>La <code>vie</code> est belle.</p>'
    document.body.append(story)
    window.link=story.querySelector('a')
    window.bold=story.querySelector('strong')
    window.paragraph=story.firstChild
    window.pieces=Array.from(paragraph.childNodes)
    window.wasClicked=false
    link.addEventListener('click',event=>{event.preventDefault();window.wasClicked=true})
    return true
  })()`)
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await translatedHeading(d, fixture)
  await expect
    .poll(() => d.guest('paragraph.textContent'))
    .toBe('I would like to book a room for two people.')
  expect(await d.guest('[bold.textContent,link.textContent]')).toEqual(['book', 'two people'])
  expect(await d.guest('link.click();wasClicked')).toBe(true)
  expect(await d.guest("story.querySelector('a')===link&&link.hash==='#deux'")).toBe(true)
  expect(await d.guest("story.querySelector('strong')===bold")).toBe(true)
  expect(await d.guest('pieces.every((node,i)=>paragraph.childNodes[i]===node)')).toBe(true)
  await expect.poll(() => d.guest("story.querySelector('h2').textContent")).toBe('Life is beautiful.')
  expect(await d.guest("story.querySelector('em').textContent")).toBe('Life')
  expect(
    await d.guest("Array.from(story.querySelectorAll('span,code'),node=>node.textContent)"),
  ).toEqual(['vie', 'vie', 'vie'])
  await d.guest(`story.insertAdjacentHTML('beforeend','<p>Il <em>ne faut pas</em> traverser le <a href="#pont">pont</a>.</p>')
    true`)
  await expect
    .poll(() => d.guest('story.lastChild.textContent'))
    .toBe('You should not cross the bridge.')
  await d.guest("link.firstChild.data='42';true")
  await button.click()
  await menu.getByText('Use Original').click()
  await expect
    .poll(() => d.guest('paragraph.textContent'))
    .toBe('Je voudrais réserver une chambre pour 42.')
  expect(await d.guest("story.querySelector('h2').textContent")).toBe('La vie est belle.')
  expect(await d.guest('story.lastChild.textContent')).toBe('Il ne faut pas traverser le pont.')
  expect(await d.guest('pieces.every((node,i)=>paragraph.childNodes[i]===node)')).toBe(true)
})

test('a late sentence result cannot replace a page edit or write through a new editor', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const p = d.page
  const button = p.locator('.translation-available')
  const menu = p.locator('.translate-bubble')
  await d.guest(`(()=>{
    const row='<p>La <a href="#destination" title="Link destination">vie</a> est belle.</p>'
    document.body.innerHTML='<h1>La vie est belle.</h1>'+row.repeat(4)+row.replace('>vie<','><em>vie</em><')
    window.rows=Array.from(document.querySelectorAll('p'))
    return true
  })()`)
  // Pause one real job between the article scan and the language model.
  await p.evaluate(() => {
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, data, ...rest: unknown[]) {
      if (data?.name === 'translate') {
        Worker.prototype.postMessage = send
        Object.assign(window, {
          translationRequest: data.args[0].texts,
          resumeTranslation: () => Reflect.apply(send, this, [data, ...rest]),
        })
        return
      }
      Reflect.apply(send, this, [data, ...rest])
    }
  })
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await p.waitForFunction(() => 'resumeTranslation' in window)
  const request = await p.evaluate(
    () => (window as Window & { translationRequest?: unknown }).translationRequest,
  )
  expect(request).toEqual([
    { text: 'La vie est belle.', html: false, qualityScores: false },
    { text: 'La <b id="1">vie</b> est belle.', html: true, qualityScores: false },
  ])
  await d.guest(`rows[0].querySelector('a').firstChild.data='42'
    rows[1].contentEditable='true'
    rows[2].translate=false
    const phrase = rows[4].querySelector('em')
    phrase.contentEditable='true'
    phrase.firstChild.data='Votre texte'
    true`)
  await p.evaluate(() => (window as Window & { resumeTranslation?: () => void }).resumeTranslation?.())
  await translatedHeading(d, fixture)
  await expect.poll(() => d.guest("rows[0].querySelector('a').textContent")).toBe('42')
  await expect.poll(() => d.guest('rows[0].textContent')).toContain('beautiful')
  expect(await d.guest('rows.slice(1).map(row=>row.textContent)')).toEqual([
    'La vie est belle.',
    'La vie est belle.',
    'Life is beautiful.',
    'The Votre texte is beautiful.',
  ])
  await button.click()
  await menu.getByText('Use Original').click()
  await expect
    .poll(() => d.guest('rows.map(row=>row.textContent)'))
    .toEqual([
      'La 42 est belle.',
      'La vie est belle.',
      'La vie est belle.',
      'La vie est belle.',
      'La Votre texte est belle.',
    ])
})

test('local translation keeps a leading or trailing link in the same sentence as its neighbors', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const rows = await d.guest<string[]>(`(()=>{
    const story = window.article = document.createElement('article')
    story.innerHTML='<p><a href="#pont">Il ne faut pas</a> traverser le pont.</p>'
      +'<h3>Je voudrais réserver une chambre pour <strong>deux personnes</strong></h3>'
      +'<p><b>Le jardin</b> de <a href="#paris">Paris</a></p>'
      +'<p><em>Je voudrais</em> réserver une chambre pour deux personnes.</p>'
    document.body.prepend(story)
    window.texts = () => Array.from(story.children,x=>x.textContent)
    window.elements = Array.from(story.querySelectorAll('a,em,strong,b'))
    window.childrenAtStart = Array.from(story.children, row=>Array.from(row.childNodes))
    return texts()
  })()`)
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await translatedHeading(d, fixture)
  await expect
    .poll(() => d.guest('texts()'))
    .toEqual([
      'You should not cross the bridge.',
      'I would like to book a room for two people',
      'The garden of Paris',
      'I would like to book a room for two people.',
    ])
  expect(await d.guest('elements.map(x=>x.textContent)')).toEqual([
    'You should not',
    'two people',
    'The garden',
    'Paris',
    'I would like',
  ])
  const intact = () =>
    d.guest(
      `childrenAtStart.every((nodes,i)=>nodes.length===article.children[i].childNodes.length&&nodes.every((node,j)=>article.children[i].childNodes[j]===node))&&elements[0].hash==='#pont'&&elements[3].hash==='#paris'`,
    )
  expect(await intact()).toBe(true)
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(() => d.guest('texts()')).toEqual(rows)
  expect(await intact()).toBe(true)
})

test('local translation follows nested formatting without replacing the link or its listeners', async ({
  desktop: d,
}) => {
  const fixture = await prepareModel(d)
  await d.skip()
  await d.open(d.url + 'fr')
  await d.ready('Jardin de Paris')
  const before = await d.guest<string[]>(`(()=>{
    const story = document.createElement('article')
    story.innerHTML='<p>Il <a href="#pont"><strong><span>ne faut pas</span></strong></a> traverser le <em><span>pont</span></em>.</p>'
      +'<h3><em><span>Je voudrais</span></em> réserver une chambre pour deux personnes.</h3>'
      +'<p>Je voudrais réserver une chambre pour <a href="#deux"><strong>deux personnes</strong></a></p>'
      +'<p><span><a href="#skip"><em translate="no">Le jardin</em></a></span> de Paris</p>'
    document.body.prepend(story)
    const link = story.querySelector('a')
    let clicks = 0
    link.addEventListener('click', event => {event.preventDefault(); clicks++})
    const nodes = [story,...story.querySelectorAll('*')].map(el=>[el,Array.from(el.childNodes)])
    window.rows = () => Array.from(story.children,x=>x.textContent)
    window.inspectArticle = () => {
      story.querySelector('a strong span').click()
      return [
        clicks, nodes.every(([el,children])=>el.childNodes.length===children.length&&children.every((n,i)=>el.childNodes[i]===n)),
        link.hash, link.textContent, story.querySelector('a[href="#skip"]').textContent
      ]
    }
    return rows()
  })()`)
  const button = d.page.locator('.translation-available')
  const menu = d.page.locator('.translate-bubble')
  await button.click()
  await menu.getByText('Translate', { exact: true }).click()
  await translatedHeading(d, fixture)
  await expect
    .poll(() => d.guest('rows().slice(0,3)'))
    .toEqual([
      'You should not cross the bridge.',
      'I would like to book a room for two people.',
      'I would like to book a room for two people',
    ])
  expect(await d.guest('inspectArticle()')).toEqual([1, true, '#pont', 'You should not', 'Le jardin'])
  await button.click()
  await menu.getByText('Use Original').click()
  await expect.poll(() => d.guest('rows()')).toEqual(before)
  expect(await d.guest('inspectArticle()')).toEqual([2, true, '#pont', 'ne faut pas', 'Le jardin'])
})
