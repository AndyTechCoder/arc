import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { Resvg } from '@resvg/resvg-js'
import { applicationAction } from './nativeMenu'
import { expect, test, mod, primary } from './browser'

test('downloads, Archive filters and restoring a tab', async ({ desktop: d }, info) => {
  test.setTimeout(75_000)
  const p = d.page
  await d.skip()
  await d.app.evaluate(({ app }, profile) => app.setPath('downloads', profile), d.profile)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#file')
  // File finalization can outlive a short locator timeout on macOS.
  // Observe the transient bin as soon as it lands, in parallel with
  // the file check so either failure identifies the missing step.
  await Promise.all([
    expect
      .poll(() => readFile(join(d.profile, 'Rome.txt'), 'utf8').catch(() => ''), { timeout: 25_000 })
      .toBe('Travel journal'),
    p.waitForFunction(
      () => document.querySelector<HTMLElement>('.download-bin')?.dataset.file === 'Rome.txt',
      undefined,
      { timeout: 25_000 },
    ),
  ])
  await d.guestKey('W', [primary])
  await expect(p.locator('.page-frame.visible')).toHaveCount(1)
  await expect(p.locator('.side-row.current')).toContainText('Getting Started')
  // The completed file is still in the bin. Its first click opens
  // Downloads even though closing the last page just added a tab.
  await p.getByLabel('Library', { exact: true }).click()
  await expect(p.getByLabel('Search Downloads')).toBeVisible()
  await expect(p.locator('.download-row')).toContainText('Rome.txt')
  await p.getByRole('button', { name: 'Archived Tabs', exact: true }).click()
  await expect(p.getByLabel('Search Archive')).toBeVisible()
  await expect(p.locator('.library-row')).toHaveCount(1)
  await d.snap(info.outputPath('archive.png'))
  const archive = p.locator('.library-row')
  expect(await archive.boundingBox()).toMatchObject({ x: 120, y: 83, width: 288, height: 56 })
  expect(await p.getByLabel('Search Archive').boundingBox()).toMatchObject({ x: 164 })
  expect(await p.locator('.day-item h4').boundingBox()).toMatchObject({ y: 56, height: 27 })
  expect(await archive.locator('.archive-image').boundingBox()).toMatchObject({
    x: 130,
    y: 99,
    width: 24,
    height: 24,
  })
  expect(await archive.locator('.row-info > span').boundingBox()).toMatchObject({ x: 164 })
  await archive.hover()
  const restore = archive.getByRole('button', { name: 'Restore Tab' })
  await restore.hover()
  expect(await restore.boundingBox()).toMatchObject({ x: 364, y: 95, width: 32, height: 32 })
  await d.snap(info.outputPath('archive-hover.png'))
  expect(await p.getByLabel('Library', { exact: true }).boundingBox()).toMatchObject({
    width: 417,
    x: 0,
    y: 0,
  })
  await p.getByText('Filter', { exact: true }).click()
  await p.getByRole('button', { name: 'Auto-Closed' }).click()
  await expect(p.locator('.library-row')).toHaveCount(0)
  await p.getByText('Reset Filters').click()
  await p.getByText('Done', { exact: true }).click()
  await p.getByRole('button', { name: 'Downloads', exact: true }).click()
  await expect(p.locator('.download-row')).toContainText('Rome.txt')
  const download = p.locator('.download-row')
  await download.hover()
  const more = download.getByRole('button', { name: 'More' })
  await more.hover()
  expect(await more.boundingBox()).toMatchObject({ x: 364, y: 95, width: 32, height: 32 })
  if (process.platform === 'darwin') await expect(download.locator('.archive-image img')).toBeVisible()
  await d.snap(info.outputPath('downloads-more.png'))
  await p.getByText('Spaces', { exact: true }).click()
  await expect(p.locator('.manager-card')).toHaveCount(2)
  await d.snap(info.outputPath('spaces.png'))
  await p.getByText('Archived Tabs', { exact: true }).click()
  await p.getByLabel('Search Archive').fill('Hotel')
  await p.locator('.library-row').hover()
  await p.getByRole('button', { name: 'Restore Tab' }).click()
  await expect(p.locator('.library')).toHaveCount(1)
  await expect(p.getByLabel('Search Archive')).toHaveValue('Hotel')
  await p.getByRole('button', { name: 'Tab restored to Personal. Click to view.' }).click()
  await expect(p.locator('.library')).toHaveCount(0)
  await d.ready('Hotel de Russie')
  expect((await d.snapshot()).archive).toHaveLength(0)
})

test('pasting a URL over selected Note text creates one undoable link and preview keeps images offline', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.evaluate(() => window.arc.request('command', { id: 'newNote' }))
  await p.getByLabel('Note title').fill('Walking tour')
  const note = p.getByLabel('Note', { exact: true })
  const title = 'Garden [north]'
  const value = 'Visit ' + title + ' at **noon**.'
  const link = d.url + 'next#(gate)'
  const markdown = 'Visit [Garden \\[north\\]](' + d.url + 'next#\\(gate\\)) at **noon**.'
  await note.fill(value)
  async function select() {
    await note.evaluate((el: HTMLTextAreaElement, length) => {
      el.focus()
      el.setSelectionRange(6, 6 + length)
    }, title.length)
  }
  async function paste(value: string) {
    await d.app.evaluate(({ clipboard }, value) => clipboard.writeText(value), value)
    await p.keyboard.press(mod + '+v')
  }
  await select()
  await paste(link)
  await expect(note).toHaveValue(markdown)
  await p.keyboard.press(mod + '+z')
  await expect(note).toHaveValue(value)
  expect(
    await note.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
  ).toBe(title)
  await paste('the courtyard')
  await expect(note).toHaveValue('Visit the courtyard at **noon**.')
  await note.fill(markdown + '\n![map](' + d.url + 'photo.png)\n<img src="' + d.url + 'photo.png">')
  await p.getByLabel('Preview Markdown').click()
  const preview = p.locator('.note-preview')
  await expect(preview.locator('img,iframe,script,video')).toHaveCount(0)
  await expect(preview.getByRole('button')).toHaveCount(1)
  await expect(preview.locator('strong')).toHaveText('noon')
  const button = preview.getByRole('button', { name: title })
  await expect(button).toHaveAttribute('title', link)
  await d.snap(info.outputPath('note-preview-paste.png'))
  await button.click()
  await d.ready('Italian Gardens')
})

test('Notes, Easel objects and an exported offline collection persist across sessions', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  const create = p.getByRole('button', { name: 'Create', exact: true })
  await p.evaluate(() => window.arc.request('command', { id: 'newNote' }))
  await p.getByLabel('Note title').fill('Italy')
  await p.getByLabel('Note', { exact: true }).fill('## Rome\n\nVisit the **gardens**.')
  await p.getByLabel('Preview Markdown').click()
  await expect(p.locator('.note-preview strong')).toHaveText('gardens')
  await create.click()
  await p.getByRole('menuitem', { name: 'New Easel' }).click()
  await p.getByLabel('Easel title').fill('City guide')
  await p
    .getByRole('toolbar', { name: 'Easel tools' })
    .getByLabel('Image', { exact: true })
    .click({ button: 'right' })
  await p.getByLabel('Sticky Note', { exact: true }).click()
  await p.getByLabel('Easel canvas').click({ position: { x: 80, y: 92 } })
  await p.locator('.canvas-text').fill('Meet at noon')
  await p.locator('.canvas-text').press('Tab')
  await p
    .getByRole('toolbar', { name: 'Easel tools' })
    .getByLabel('Image', { exact: true })
    .click({ button: 'right' })
  await p.getByRole('button', { name: 'Link', exact: true }).click()
  await p.getByPlaceholder('Paste a URL').fill(d.url + 'next')
  await p.getByRole('button', { name: 'Add', exact: true }).click()
  await d.snap(info.outputPath('easel.png'))
  const zip = join(d.profile, 'Easels.zip')
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
  }, zip)
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Easels', exact: true }).click()
  await expect(p.locator('.document-tile')).toHaveCount(2)
  await p.getByText('Export All Easels').click()
  await expect(p.getByRole('status')).toHaveText('Easels exported')
  const files = unzipSync(await readFile(zip))
  expect(strFromU8(files['index.html'])).toContain('City guide')
  const canvas = strFromU8(files['Easel-1/index.html'])
  expect(canvas).toContain('data:image/png;base64,')
  expect(canvas).toContain(d.url + 'next')
  const objects = JSON.parse(strFromU8(files['Easel-1/easel.json'])).objects
  expect(objects[0].text).toBe('Meet at noon')
  await p.locator('.document-tile').filter({ hasText: 'Italy' }).click()
  await expect(p.locator('.page-frame.peek .note-editor textarea')).toHaveValue(/gardens/)
  await p.getByLabel('Close Peek').click()
  await d.restart()
  const docs = Object.values((await d.snapshot()).docs)
  expect(docs).toHaveLength(2)
  expect(docs.find((doc) => doc.type === 'easel')?.objects).toHaveLength(2)
  await expect(d.page.locator('.easel-title')).toHaveValue('City guide')
})

test('import preview uses the native dialog result and keeps sites offline until selection', async ({
  desktop: d,
}) => {
  const p = d.page
  const path = join(d.profile, 'Arc Data Export.md')
  await writeFile(path, '# Travel\n\n## Favorites\n- ' + d.url + '\n\n## Italy\n- ' + d.url + 'next\n')
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, path)
  await d.beginSetup()
  await p.getByRole('button', { name: /Import Spaces/ }).click()
  await p.getByRole('button', { name: /Choose File/ }).click()
  await expect(p.getByRole('dialog', { name: 'Import Preview' })).toContainText('2 tabs · 1 folder')
  expect((await d.snapshot()).spaces).toHaveLength(2)
  await p.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Travel')
  await expect(p.locator('webview')).toHaveCount(0)
  await p.locator('.side-row.folder').click()
  await p.locator('.folder-contents .side-row').click()
  await d.ready('Italian Gardens')
})

test('unpacked extension runs with its granted host, reloads, then uninstalls', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  const { mkdir } = await import('node:fs/promises')
  const path = join(d.profile, 'e2e-extension')
  await mkdir(path)
  await writeFile(
    join(path, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Travel Marker',
      version: '1.2.0',
      content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['mark.js'] }],
    }),
  )
  await writeFile(join(path, 'mark.js'), "document.body.dataset.travel='running'")
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, path)
  await d.open('arc://extensions')
  await p.getByRole('switch', { name: 'Developer mode' }).click()
  await p.getByRole('button', { name: /Load unpacked/ }).click()
  await expect(p.locator('.extension-row')).toContainText('Travel Marker')
  await d.open()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.travel')).toBe('running')
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect.poll(() => d.guest('document.body.dataset.travel')).toBe('running')
  await d.page.locator('.side-row').filter({ hasText: 'Extensions' }).first().click()
  await d.page.getByLabel('Remove Travel Marker').click()
  await d.page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(d.page.locator('.extension-row')).toHaveCount(0)
})

test('selected Arc Space imports shared Favorites, its saved colors and a focused vertical split offline', async ({
  desktop: d,
}, info) => {
  const p = d.page
  const file = join(d.profile, 'StorableSidebar.json')
  const color = { red: 0.33, green: 0.75, blue: 0.9, alpha: 1, colorSpace: 'extendedSRGB' }
  const link = (url: string) => ({ data: { tab: { savedURL: url } } })
  // A larger Little Arc container should not replace the real Spaces.
  const tabs = Array.from({ length: 16 }, (_, i) => 'little-' + i)
  const sidebar = {
    containers: [
      { littleBrowser: {} },
      {
        spaces: ['small', { title: 'Little Arc', containerIDs: ['unpinned', 'today'] }],
        items: {
          today: { childrenIds: tabs },
          ...Object.fromEntries(tabs.map((id) => [id, link(d.url + id)])),
        },
      },
      { global: {} },
      {
        spaces: [
          's',
          { title: 'Source', containerIDs: [] },
          't',
          {
            title: 'Research',
            containerIDs: ['pinned', 'p'],
            customInfo: {
              iconType: { icon: 'book' },
              windowTheme: {
                background: {
                  single: {
                    _0: {
                      style: {
                        color: {
                          _0: {
                            blendedSingleColor: {
                              _0: { color, modifiers: { overlay: 'denim', noiseFactor: 0.62 } },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
        topAppsContainerIDs: [{ default: true }, 'fav'],
        items: {
          fav: { childrenIds: ['trip'] },
          trip: link(d.url + 'elsewhere'),
          p: { childrenIds: ['pair'] },
          pair: {
            childrenIds: ['first', 'last'],
            data: {
              splitView: {
                layoutOrientation: 'vertical',
                itemWidthFactors: ['last', 0.61],
                focusItemID: 'last',
              },
            },
          },
          first: link(d.url),
          last: link(d.url + 'next'),
        },
      },
    ],
  }
  await writeFile(file, JSON.stringify({ sidebar }))
  await d.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, file)
  await d.beginSetup()
  await p.getByRole('button', { name: /Import Spaces/ }).click()
  await p.getByRole('button', { name: /Choose File/ }).click()
  const preview = p.getByRole('dialog', { name: 'Import Preview' })
  await preview.getByRole('checkbox', { name: 'Source' }).click()
  await expect(preview.getByRole('checkbox', { name: 'Research' })).toBeChecked()
  await expect(preview.getByRole('checkbox', { name: 'Little Arc' })).toHaveCount(0)
  await expect(preview.locator('[data-symbol="book"]')).toBeVisible()
  const badge = preview
    .locator('.import-space')
    .filter({ has: preview.page().locator('[data-symbol="book"]') })
  expect(
    await badge.evaluate((el) => {
      const css = getComputedStyle(el, '::before')
      return [css.backgroundImage.includes('texture-denim'), css.opacity, css.mixBlendMode]
    }),
  ).toEqual([true, '0.62', 'multiply'])
  await d.snap(info.outputPath('import-spaces.png'))
  await preview.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(p.locator('.space-name')).toHaveText('Research')
  const imported = await d.snapshot()
  expect(imported.spaces).toHaveLength(3)
  expect(imported.spaces.at(-1)?.theme.colors).toEqual(['#54bfe6'])
  await expect(p.locator('.favorite')).toHaveCount(1)
  await expect(p.locator('webview')).toHaveCount(0)
  const pair = imported.items[imported.spaces.at(-1)!.pinned[0]]
  if (pair.kind !== 'tab') throw Error('Missing split')
  expect(pair.axis).toBe('vertical')
  expect(pair.weights).toEqual([0.39, 0.61])
  expect(pair.activePage).toBe(pair.pages[1].id)
  await p.locator('.pane-chip').last().click()
  await d.ready('Italian Gardens')
  await expect(p.locator('.page-frame.visible webview')).toHaveCount(2)
})

test('Export Arc Notes handles an empty Profile and writes every Markdown file, including duplicate titles', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await applicationAction(d, 'exportNotes')
  await expect(p.getByRole('status')).toContainText('No Notes found to export.')
  for (const body of ['**First**', 'Second\n\n- One']) {
    await p.evaluate(() => window.arc.request('command', { id: 'newNote' }))
    const frame = p.locator('.page-frame.active')
    await expect(frame.getByLabel('Note title')).toHaveValue('Untitled Note')
    await frame.getByLabel('Note title').fill('Itinerary')
    await frame.getByLabel('Note', { exact: true }).fill(body)
  }
  const zip = join(d.profile, 'Notes.zip')
  await d.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, zip)
  await applicationAction(d, 'exportNotes')
  await expect(p.getByRole('status')).toHaveText('Notes exported')
  const notes = unzipSync(await readFile(zip))
  expect(Object.keys(notes)).toEqual(['Itinerary.md', 'Itinerary (2).md'])
  expect(Object.values(notes).map((b) => strFromU8(b))).toEqual([
    '# Itinerary\n\nSecond\n\n- One',
    '# Itinerary\n\n**First**',
  ])
})

test('a clipboard picture starts a formatted Note and can be copied, pasted, cut and undone without a Capture', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Library', exact: true }).click()
  await p.getByRole('button', { name: 'Easels', exact: true }).click()
  await p.getByRole('button', { name: 'New Note', exact: true }).click()
  await p.getByLabel('Note title').fill('Postcard')
  await p.locator('.note-editor textarea').focus()
  const png = new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="56">' +
      '<rect width="72" height="56" fill="#ecc4a1"/><circle cx="56" cy="17" r="7" fill="#fffbed"/>' +
      '<path d="M0 49L32 20 60 39 72 33V56H0" fill="#588e9b"/></svg>',
    { font: { loadSystemFonts: false } },
  )
    .render()
    .asPng()
  const before = (await d.snapshot()).media.length
  const write = () =>
    d.app.evaluate(async ({ clipboard, ClipboardItem }, base64) => {
      const image = new Blob([new Uint8Array(Buffer.from(base64, 'base64'))], { type: 'image/png' })
      await clipboard.write([new ClipboardItem({ 'image/png': image })])
    }, png.toString('base64'))
  const editor = p.locator('.rich-note')
  const pictures = editor.getByRole('img')
  const checkClipboard = async () => {
    await expect
      .poll(() =>
        d.app.evaluate(async ({ clipboard, nativeImage }) => {
          const clip = (await clipboard.read())[0]
          if (!clip?.types.includes('image/png')) return
          const bytes = await (await clip.getType('image/png')).arrayBuffer()
          return nativeImage.createFromBuffer(Buffer.from(bytes)).getSize()
        }),
      )
      .toEqual({ width: 72, height: 56 })
  }
  await write()
  await p.keyboard.press(mod + '+v')
  await expect(pictures).toHaveCSS('width', '72px')
  await p.keyboard.press(mod + '+z')
  await expect(pictures).toHaveCount(0)
  await p.keyboard.press(mod + '+Shift+z')
  await expect(pictures).toHaveCount(1)
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('Wish you were here')
  await expect.poll(() => editor.textContent()).toBe('\ufffc\nWish you were here')
  // Update the selection and remove the picture in one editor command,
  // before the next asynchronous selectionchange can run.
  await pictures.first().evaluate((picture) => {
    window.getSelection()!.setBaseAndExtent(picture.firstChild!, 0, picture.firstChild!, 1)
    document.execCommand('delete')
  })
  await expect(pictures).toHaveCount(0)
  expect(await editor.textContent()).toBe('\nWish you were here')
  await p.keyboard.press(mod + '+z')
  await expect(pictures).toHaveCount(1)
  expect(await editor.textContent()).toBe('\ufffc\nWish you were here')
  await expect(pictures.first()).toHaveClass(/selected/)
  await d.app.evaluate(({ clipboard }) => clipboard.writeText('replaced'))
  await pictures.first().click()
  await expect(pictures.first()).toHaveClass(/selected/)
  await d.snap(info.outputPath('note-clipboard-picture.png'))
  await p.keyboard.press(mod + '+c')
  await checkClipboard()
  await editor.evaluate((el) => window.getSelection()!.collapse(el, el.childNodes.length))
  await p.keyboard.press(mod + '+v')
  await expect(pictures).toHaveCount(2)
  expect(await editor.textContent()).toBe('\ufffc\nWish you were here\ufffc')
  await d.app.evaluate(({ clipboard }) => clipboard.writeText('replaced'))
  await pictures.first().click()
  await p.keyboard.press(mod + '+x')
  await expect(pictures).toHaveCount(1)
  await checkClipboard()
  expect(await editor.textContent()).toBe('\nWish you were here\ufffc')
  await p.keyboard.press(mod + '+z')
  await expect(pictures).toHaveCount(2)
  expect((await d.snapshot()).media).toHaveLength(before)
  await d.restart()
  await d.page.locator('.side-row.tab').filter({ hasText: 'Postcard' }).first().click()
  await expect(d.page.locator('.rich-note').getByRole('img')).toHaveCount(2)
})
