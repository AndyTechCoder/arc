import { fitBoardImage, type EaselInput, type ImportedEasels } from '../../shared/easelArchive'
import { current, get, notifyError, patchWorkspace, request, showLibrary, toast } from '../store'
import { attachEasels } from '../../shared/documentLinks'
import { pictureCanvas, storePictureWithSize } from './easelDocument'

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
  const { images, skipped, flattened } = selection
  const chosen = selection.documents.flatMap((d, i) =>
    targets[i] ? [{ ...structuredClone(d), profileId: targets[i] }] : [],
  )
  if (!chosen.length) throw Error('Choose an Easel to import.')
  const profiles = new Set(chosen.map((d) => d.profileId))
  const valid = () => [...profiles].every((id) => get().data.profiles.some((p) => p.id === id))
  if (!valid()) throw Error('This Profile was removed.')
  const used = new Set(chosen.flatMap((d) => d.objects.flatMap((i) => [i.image, i.href, i.favicon])))
  const refs = new Map<string, Awaited<ReturnType<typeof storePictureWithSize>>>()
  const failed = new Set<string>()
  for (const [index, bytes] of images.entries()) {
    const key = 'picture:' + index
    if (!used.has(key)) continue
    const type = imageType(bytes)
    if (!valid()) throw Error('This Profile was removed.')
    const image =
      type &&
      (await storePictureWithSize(new File([new Uint8Array(bytes)], 'Picture', { type }), 3200).catch(
        () => undefined,
      ))
    if (image) refs.set(key, image)
    else failed.add(key)
  }
  if (!valid()) throw Error('This Profile was removed.')
  const groups = new Map<string, typeof chosen>()
  let imageBoards = 0
  const documents = chosen.filter((doc) => {
    // A flat export has no remaining content if its only picture fails.
    // Never reconnect a sidebar link to an empty replacement.
    if (selection.imageBoards?.includes(doc.id)) {
      const key = doc.objects[0].href ?? ''
      const image = refs.get(key)
      if (!image) {
        failed.delete(key)
        return false
      }
      fitBoardImage(doc, image.width, image.height)
      imageBoards++
    }
    for (const item of doc.objects) {
      if (item.kind === 'image') item.href = refs.get(item.href ?? '')?.href
      if (item.image) item.image = refs.get(item.image)?.href
      if (item.favicon) item.favicon = refs.get(item.favicon)?.href
    }
    if (!groups.has(doc.profileId)) groups.set(doc.profileId, [])
    groups.get(doc.profileId)!.push(doc)
    return true
  })
  if (!documents.length) throw Error('These Easel images could not be opened. Check the original files.')
  const lost = documents.reduce((n, d) => n + (selection.missingByBoard?.[d.id] ?? 0), failed.size)
  const omitted = skipped + chosen.length - documents.length
  // Matching a saved link can replace a document ID.
  const recovered = documents.filter((doc) => selection.recovered?.includes(doc.id)).length
  let attached = 0
  patchWorkspace((data) => {
    for (const [id, batch] of groups) attached += attachEasels(data, id, batch, titles)
  })
  if (documents.some((doc) => !get().data.docs[doc.id])) throw Error('The Easels could not be saved.')
  const notes = [documents.length + ' Easel' + (documents.length === 1 ? '' : 's') + ' imported']
  if (attached) notes.push(attached + ' reconnected')
  if (recovered) notes.push(recovered + ' recovered from HTML')
  if (imageBoards) notes.push(imageBoards + ' image-only')
  if (omitted) notes.push(omitted + ' skipped')
  if (lost) notes.push(lost + ' missing ' + (lost === 1 ? 'picture' : 'pictures'))
  if (flattened) notes.push(flattened + ' simplified')
  toast(notes.join(' · '))
  return notes.join(' · ')
}
