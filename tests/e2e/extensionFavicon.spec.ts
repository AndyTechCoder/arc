import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import type { Page } from 'playwright'
import { test, expect } from './browser'
import { installNotebook } from './notebook'
import { focusNativeWindow } from './nativeMenu'
import { addStudioProfile } from './studio'

const faviconWorker = `
  chrome.runtime.onMessage.addListener((url,_sender,send)=>{
    const address=new URL(chrome.runtime.getURL('/_favicon/'))
    address.searchParams.set('pageUrl',url)
    address.searchParams.set('size','16')
    const signal=AbortSignal.timeout(3000)
    fetch(address,{signal}).then(async res=>{
      if(!res.ok)return send('denied')
      const image=await createImageBitmap(await res.blob())
      const canvas=new OffscreenCanvas(image.width,image.height)
      const context=canvas.getContext('2d')
      context.drawImage(image,0,0)
      send([image.width,image.height,...context.getImageData(8,8,1,1).data])
    }).catch(()=>send(signal.aborted?'timeout':'denied'))
    return true
  })
`
function workerIcon(page: Page, url: string) {
  return page.evaluate((url) => chrome.runtime.sendMessage(url), url)
}

async function icon(page: Page, url: string, extra = '', other?: string) {
  return page.evaluate(
    async ({ url, extra, other }) => {
      const base = other || chrome.runtime.getURL('/_favicon/')
      const address = base + '?pageUrl=' + encodeURIComponent(url) + extra
      const signal = AbortSignal.timeout(3000)
      try {
        const response = await fetch(address, { signal })
        if (!response.ok) return 'denied'
        const bitmap = await createImageBitmap(await response.blob())
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const context = canvas.getContext('2d')!
        context.drawImage(bitmap, 0, 0)
        return [
          response.headers.get('content-type'),
          bitmap.width,
          bitmap.height,
          ...context.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data,
        ]
      } catch {
        return signal.aborted ? 'timeout' : 'denied'
      }
    },
    { url, extra, other },
  )
}

test('the extension favicon URL reads only a local icon, respects host fallback and leaves the site alone', async ({
  desktop: d,
}) => {
  await d.skip()
  await addStudioProfile(d)
  const [personal, studio] = (await d.snapshot()).profiles
  const profileId = personal.id
  const hits = await d.app.evaluateHandle(({ session }, profile) => {
    const requests: string[] = []
    session.fromPartition('persist:arc-' + profile).protocol.handle('https', (r) => {
      requests.push(r.url)
      const mark =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#2277dd"/></svg>'
      return new Response(
        '<!doctype html><link rel="icon" type="image/svg+xml" href="data:image/svg+xml,' +
          encodeURIComponent(mark) +
          '"><title>Letterpress</title>',
        { headers: { 'Content-Type': 'text/html' } },
      )
    })
    return () => requests
  }, profileId)
  const url = 'https://posters.example/collection?a=two&b=3'
  await d.open(url)
  await d.ready('Letterpress')
  await expect
    .poll(() =>
      d.page.evaluate(
        async (profileId) =>
          (await window.arc.request('history', { profileId, query: 'Letterpress' }))[0]?.favicon,
        profileId,
      ),
    )
    .toMatch(/^data:image\/png;base64,/)
  const elsewhere = 'https://private.example/profile'
  await d.page.evaluate(
    async ({ profileId, studio, elsewhere }) => {
      const page = (await window.arc.request('history', { profileId, query: 'Letterpress' }))[0]!
      await window.arc.request('visit', {
        profileId: studio,
        count: true,
        page: { url: elsewhere, title: 'Studio', favicon: page.favicon },
      })
    },
    { profileId, studio: studio.id, elsewhere },
  )
  const panel = await installNotebook(d, { search: ['favicon'], worker: faviconWorker })
  const read = () => hits.evaluate((list) => list())
  const before = await read()
  const pixel = ['image/png', 16, 16, 34, 119, 221, 255]
  expect(await icon(panel, url, '&size=16')).toEqual(pixel)
  expect(await workerIcon(panel, url)).toEqual(pixel.slice(1))
  const fallback = await icon(
    panel,
    'https://different.example/',
    '&size=16&fallbackToHost=1&allowGoogleServerFallback=1',
  )
  expect(fallback.slice(0, 3)).toEqual(['image/png', 16, 16])
  expect(fallback).not.toEqual(pixel)
  expect(await icon(panel, elsewhere)).toEqual(fallback)
  expect(await workerIcon(panel, elsewhere)).toEqual(fallback.slice(1))
  const other = 'https://posters.example/other'
  expect((await icon(panel, other, '&size=64')).slice(0, 3)).toEqual(['image/png', 64, 64])
  expect(await icon(panel, other, '&size=16&fallbackToHost=1')).toEqual(pixel)
  expect(await icon(panel, url, '&size=0')).toBe('denied')
  expect(await icon(panel, 'file:///not-available.txt')).toBe('denied')
  expect(
    await panel.evaluate(async (url) => {
      const src = new URL(chrome.runtime.getURL('_favicon/'))
      src.searchParams.set('pageUrl', url)
      src.searchParams.set('size', '32')
      const image = new Image()
      image.src = src.href
      document.body.append(image)
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    }, url),
  ).toEqual([32, 32])
  const base = await panel.evaluate(() => chrome.runtime.getURL('/_favicon/'))
  const second = await installNotebook(d, { name: 'Without icons', search: ['tabs'] })
  expect(await icon(second, url)).toBe('denied')
  expect(await icon(second, url, '', base)).toBe('denied')
  expect(await read()).toEqual(before)
  await hits.dispose()
})

test('removing the optional favicon permission stops fresh loads in the same extension document', async ({
  desktop: d,
}) => {
  await d.skip()
  const panel = await installNotebook(d, {
    optional: ['favicon'],
    openPage: true,
    worker: faviconWorker,
  })
  const site = 'https://library.example/'
  expect(await icon(panel, site)).toBe('denied')
  expect(await workerIcon(panel, site)).toBe('denied')
  await focusNativeWindow(d, d.page)
  const grant = { permissions: ['favicon'] }
  const ask = panel.evaluate((grant) => chrome.permissions.request(grant), grant)
  const prompt = d.page.getByRole('dialog', { name: 'Allow additional access for “Notebook”?' })
  await expect(prompt).toContainText('Read saved site icons')
  await prompt.getByRole('button', { name: 'Allow', exact: true }).click()
  expect(await ask).toBe(true)
  const fallback = await icon(panel, site)
  expect(fallback.slice(0, 3)).toEqual(['image/png', 16, 16])
  expect(await workerIcon(panel, site)).toEqual(fallback.slice(1))
  expect(await panel.evaluate((grant) => chrome.permissions.remove(grant), grant)).toBe(true)
  expect(await icon(panel, site)).toBe('denied')
  expect(await workerIcon(panel, site)).toBe('denied')
})

test('an extension can load an imported bookmark icon before the first visit and loses it on Undo', async ({
  desktop: d,
}) => {
  await d.skip()
  const profileId = (await d.snapshot()).profiles[0].id
  const site = 'https://posters.example/collection'
  const source = join(d.profile, 'Bookmarks.html')
  const png = new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#763840"/></svg>',
  )
    .render()
    .asPng()
    .toString('base64')
  await writeFile(
    source,
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="' +
      site +
      '" ICON="data:image/png;base64,' +
      png +
      '">Posters</A></DL>',
  )
  await d.app.evaluate(({ dialog }, name) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [name] })
  }, source)
  const change = (kind: 'import' | 'undo') =>
    d.page.evaluate(
      async ({ profileId, kind }) => {
        const view = await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } })
        const result = await window.arc.request('bookmarks', {
          profileId,
          op: { kind, revision: view.snapshot!.revision },
        })
        return result.snapshot?.revision
      },
      { profileId, kind },
    )
  expect(await change('import')).toBeDefined()
  const panel = await installNotebook(d, { search: ['favicon'], openPage: true })
  expect(await icon(panel, site)).toEqual(['image/png', 16, 16, 118, 56, 64, 255])
  expect(await change('undo')).toBeDefined()
  expect(await icon(panel, site)).toEqual(await icon(panel, 'https://different.example/'))
})
