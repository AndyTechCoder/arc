import type { CaptureLayout } from '../../shared/capture'
import type { Easel, Page } from '../../shared/types'
import { uid } from '../../shared/workspace'
import { current, dismiss, get, notifyError, patchWorkspace, request, toast } from '../store'
import { openURL } from '../browser/navigation'
import { loadImage } from './easelDrawing'

export function captureName(page: Page) {
  return (page.title || 'Capture').replace(/[\\/:*?"<>|]/g, '-').slice(0, 115)
}
export async function exportScreenshot(image: string | Blob, page: Page) {
  const data =
    typeof image === 'string'
      ? Uint8Array.fromBase64(image.slice(image.indexOf(',') + 1))
      : new Uint8Array(await image.arrayBuffer())
  return request('saveFile', { name: captureName(page) + '.png', data })
}

export function copiedScreenshot(image: string | Blob, page: Page) {
  // Hold this specific screenshot for the lifetime of the toast. The clipboard
  // may have changed by the time Save is pressed.
  toast('Screenshot Copied to Clipboard', 'Save', () => {
    void exportScreenshot(image, page).catch(notifyError)
  })
}
export async function saveCapture(
  image: string,
  page: Page,
  flags: { copy?: boolean; store?: boolean; layout?: CaptureLayout; autoProfile?: string },
) {
  const name = captureName(page)
  const profileId = current().profile.id
  const store = !!flags.store && get().options.mode !== 'incognito'
  const id = await request('capture', {
    name,
    image,
    copy: !!flags.copy,
    store,
    autoProfile: flags.autoProfile,
  })
  if (store)
    patchWorkspace((d) => {
      d.media.unshift({ id, name, created: Date.now(), url: page.url, profileId, layout: flags.layout })
    })
  return id
}
export async function sendToEasel(
  image: string,
  page: Page,
  id?: string,
  layout?: CaptureLayout,
  keep = false,
) {
  if (get().options.mode === 'incognito') return
  const profileId = current().profile.id
  const result = await loadImage(image)
  const media = await request('capture', { name: captureName(page), image, store: true, copy: false })
  const docId = id ?? uid()
  const width = Math.min(result.naturalWidth, 580)
  const height = (width * result.naturalHeight) / result.naturalWidth
  const doc: Easel = {
    type: 'easel',
    id: docId,
    title: 'Untitled Easel',
    created: Date.now(),
    updated: Date.now(),
    profileId,
    objects: [],
  }
  patchWorkspace((data) => {
    if (!id) data.docs[docId] = doc
    const target = data.docs[docId]
    if (!target || target.type !== 'easel' || target.profileId !== profileId) return
    // A single finished Capture can belong to both the Easel and Library.
    if (keep && data.settings.saveCaptureToLibrary === true)
      data.media.unshift({
        id: media,
        name: captureName(page),
        created: Date.now(),
        url: page.url,
        profileId,
        layout,
      })
    const top = target.objects.reduce((top, obj) => Math.max(top, obj.y + obj.height + 30), 116)
    target.objects.push({
      kind: 'image',
      id: uid(),
      x: (1000 - width) / 2,
      y: top,
      width,
      height,
      color: '#fff',
      href: 'arc-media://' + media,
      source: { url: page.url, title: page.title, ...layout },
    })
    target.updated = Date.now()
  })
  dismiss()
  const title = get().data.docs[docId]?.title
  if (!id && get().options.mode === 'browser')
    openURL('arc://easel/' + docId, { title, destination: { zone: 'today', spaceId: get().spaceId } })
  else toast('Added to ' + title)
}
