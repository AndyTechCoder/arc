import type { EaselInput, ImportedEasels } from '../../shared/easelArchive'
import { current, get, notifyError, patchWorkspace, request, showLibrary, toast } from '../store'
import { storePicture } from './easelDocument'

async function decode(input: EaselInput, profile: string) {
  const reader = new Worker('./easel-worker.js', { type: 'module' })
  let timer = 0
  try {
    return await new Promise<ImportedEasels>((resolve, reject) => {
      timer = window.setTimeout(() => reject(Error('The Easel archive took too long to read.')), 30_000)
      reader.onerror = () => reject(Error('The Easel archive could not be opened.'))
      reader.onmessage = (event: MessageEvent<{ result?: ImportedEasels; error?: string }>) => {
        if (event.data.result) resolve(event.data.result)
        else reject(Error(event.data.error || 'This file is not a readable Easel.'))
      }
      reader.postMessage({ input, profile }, [
        input.data.buffer,
        ...(input.images ?? []).map(([, data]) => data.buffer),
      ])
    })
  } finally {
    clearTimeout(timer)
    reader.terminate()
  }
}

function imageType(b: Uint8Array) {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'image/x-icon'
  const head = String.fromCharCode(...b.subarray(0, 12))
  if (/^RIFF....WEBP/s.test(head)) return 'image/webp'
  if (head.startsWith('GIF8')) return 'image/gif'
  if (head.slice(4) === 'ftypavif') return 'image/avif'
  return
}

let importing = false
export async function importEasels() {
  if (importing) return
  const s = get()
  if (s.options.mode !== 'browser') {
    toast('Import Easels in a regular browser window.')
    return
  }
  const profile = current(s).profile.id
  importing = true
  try {
    const input = await request('openEasels', undefined)
    if (!input) return
    toast('Reading Easels…')
    const { documents, images, skipped, flattened, missing } = await decode(input, profile)
    const refs = new Map<string, string>()
    let lost = missing
    for (const [index, bytes] of images.entries()) {
      const type = imageType(bytes)
      if (!type) {
        lost++
        continue
      }
      if (!get().data.profiles.some((p) => p.id === profile)) throw Error('This Profile was removed.')
      const file = new File([new Uint8Array(bytes)], 'Picture', { type })
      const image = await storePicture(file, 3200).catch(() => undefined)
      if (image) refs.set('picture:' + index, image)
      else lost++
    }
    for (const doc of documents)
      for (const item of doc.objects) {
        if (item.kind === 'image') item.href = refs.get(item.href ?? '')
        if (item.image) item.image = refs.get(item.image)
        if (item.favicon) item.favicon = refs.get(item.favicon)
      }
    patchWorkspace((data) => {
      if (!data.profiles.some((p) => p.id === profile)) throw Error('This Profile was removed.')
      for (const doc of documents) data.docs[doc.id] = doc
    })
    if (documents.some((doc) => !get().data.docs[doc.id])) throw Error('The Easels could not be saved.')
    if (current().profile.id === profile) showLibrary('documents')
    const notes = [documents.length + ' Easel' + (documents.length === 1 ? '' : 's') + ' imported']
    if (skipped) notes.push(skipped + ' skipped')
    if (lost) notes.push(lost + ' missing ' + (lost === 1 ? 'picture' : 'pictures'))
    if (flattened) notes.push(flattened + ' simplified')
    toast(notes.join(' · '))
  } catch (e) {
    notifyError(e)
  } finally {
    importing = false
  }
}
