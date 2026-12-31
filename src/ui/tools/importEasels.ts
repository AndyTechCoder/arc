import type { EaselInput, ImportedEasels } from '../../shared/easelArchive'
import { current, get, notifyError, patchWorkspace, request, showLibrary, toast } from '../store'
import { attachEasels } from '../../shared/documentLinks'
import { pictureCanvas, storePicture } from './easelDocument'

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
      const boards = 'boards' in input ? input.boards : [input]
      reader.postMessage(
        { input, profile },
        boards.flatMap((board) => [
          board.data.buffer,
          ...(board.images ?? []).map(([, data]) => data.buffer),
        ]),
      )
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

// Normalize user-selected image bytes in the sandbox. During a switch
// the PNGs stay in memory until the user confirms the new Profiles.
export async function boardPNG(bytes: Uint8Array) {
  const type = imageType(bytes)
  if (!type) return null
  const canvas = await pictureCanvas(
    new File([new Uint8Array(bytes)], 'Picture', { type }),
    3200,
    new OffscreenCanvas(1, 1),
  )
  try {
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return blob.size <= 20_000_000 ? new Uint8Array(await blob.arrayBuffer()) : null
  } finally {
    canvas.width = 0
  }
}

let importing = false
export async function importEasels(destination?: string) {
  if (importing) return
  const s = get()
  if (s.options.mode !== 'browser') {
    toast('Import Easels in a regular browser window.')
    return
  }
  const profile = destination ?? current(s).profile.id
  if (!s.data.profiles.some((p) => p.id === profile)) return
  importing = true
  try {
    const selection = await chooseCollection(profile)
    if (!selection) return
    const message = await saveCollection(
      selection,
      selection.documents.map(() => profile),
      !!destination,
    )
    if (!destination && current().profile.id === profile) showLibrary('documents')
    return message
  } catch (e) {
    notifyError(e)
  } finally {
    importing = false
  }
  return
}

export async function chooseCollection(profile: string) {
  const input = await request('openEasels', undefined)
  if (!input) return
  toast('Reading Easels…')
  return decode(input, profile)
}

export async function saveCollection(selection: ImportedEasels, targets: string[], titles: boolean) {
  const { images, skipped, flattened, missing } = selection
  const documents = selection.documents.flatMap((d, i) =>
    targets[i] ? [{ ...structuredClone(d), profileId: targets[i] }] : [],
  )
  if (!documents.length) throw Error('Choose an Easel to import.')
  const groups = new Map<string, typeof documents>()
  for (const doc of documents) {
    if (!groups.has(doc.profileId)) groups.set(doc.profileId, [])
    groups.get(doc.profileId)!.push(doc)
  }
  const valid = () => [...groups.keys()].every((id) => get().data.profiles.some((p) => p.id === id))
  if (!valid()) throw Error('This Profile was removed.')
  const used = new Set(documents.flatMap((d) => d.objects.flatMap((i) => [i.image, i.href, i.favicon])))
  const refs = new Map<string, string>()
  let lost = missing
  for (const [index, bytes] of images.entries()) {
    if (!used.has('picture:' + index)) continue
    const type = imageType(bytes)
    if (!type) {
      lost++
      continue
    }
    if (!valid()) throw Error('This Profile was removed.')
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
  let attached = 0
  patchWorkspace((data) => {
    for (const [id, batch] of groups) attached += attachEasels(data, id, batch, titles)
  })
  if (documents.some((doc) => !get().data.docs[doc.id])) throw Error('The Easels could not be saved.')
  const notes = [documents.length + ' Easel' + (documents.length === 1 ? '' : 's') + ' imported']
  if (attached) notes.push(attached + ' reconnected')
  const recovered = documents.filter((doc) => selection.recovered?.includes(doc.id)).length
  if (recovered) notes.push(recovered + ' recovered from HTML')
  if (skipped) notes.push(skipped + ' skipped')
  if (lost) notes.push(lost + ' missing ' + (lost === 1 ? 'picture' : 'pictures'))
  if (flattened) notes.push(flattened + ' simplified')
  toast(notes.join(' · '))
  return notes.join(' · ')
}
