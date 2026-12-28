import type { WebContents } from 'electron'
import { open } from 'node:fs/promises'
import { withDeadline } from './deadline'
import { pdfName } from './pageArchive'

const viewerURL = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html'
// Match PDFium's SaveBlockToBuffer contract. The first request asks the
// viewer to pick the block size and report the total length.
const blockLimit = 16_000_000
type SaveMode = 'ORIGINAL' | 'EDITED' | 'ANNOTATION' | 'SEARCHIFIED'
interface Block {
  dataToSave: ArrayBuffer
  totalFileSize: number
}

const failed = 'The PDF could not be saved. Check that it has finished loading.'

// Only a top-level PDF can redirect Save Page As to the built-in viewer.
// A page containing a PDF frame or named something.pdf is still a webpage.
// Never send a destination or any site-controlled text into the viewer.
export async function viewedPDF(guest: WebContents, url: string, current: () => boolean) {
  const root = guest.mainFrame
  const viewer = root.frames.find((f) => f.url === viewerURL)
  if (!viewer) return
  const mime = await withDeadline(
    guest.executeJavaScriptInIsolatedWorld(218, [{ code: 'document.contentType' }]),
    5000,
  )
  if (!mime || !current()) throw Error(failed)
  if (mime !== 'application/pdf') return
  const active = () =>
    current() && !viewer.isDestroyed() && viewer.parent === root && viewer.url === viewerURL
  const run = async <T>(script: string) => {
    if (!active()) throw Error(failed)
    const result = await withDeadline(
      viewer.executeJavaScript(
        '(async (pdf) => {' + script + '})(document.querySelector("pdf-viewer"))',
      ),
      30_000,
    )
    if (!active() || result == null) throw Error(failed)
    return result as T
  }

  const details = await run<{ url: string; name: string }>(`
    if (!pdf || pdf.loadProgress_ !== 100) return
    const { fileName } = await pdf.currentController.getSuggestedFileName('ORIGINAL')
    return { url: pdf.originalUrl, name: fileName }
  `)
  if (typeof details.name !== 'string' || details.url?.split('#')[0] !== url.split('#')[0])
    throw Error(failed)

  // The viewer owns the live stream, including non-cacheable responses
  // to POST. A fresh request could repeat a purchase or return a login page.
  async function write(path: string) {
    // PDFium commits the focused form field at the start of a block
    // request. Its edit notification precedes the reply. Flush a pending
    // field before deciding whether to save the edited or original file.
    const mode = await run<SaveMode>(`
      await pdf.maybeCommitActiveTextbox_?.()
      if (pdf.formFieldFocus_ && pdf.formFieldFocus_ !== 'none' && !pdf.hasEdits_)
        await pdf.currentController.getSaveDataBlock('ORIGINAL', 0, 1)
      if (pdf.pdfInk2Enabled_ && pdf.hasInk2AnnotationEdits_?.()) return 'ANNOTATION'
      if (pdf.hasEdits_ || pdf.hasUnsavedEdits_) return 'EDITED'
      if (pdf.hasSearchifyText_ && pdf.pdfSearchifySaveEnabled_) return 'SEARCHIFIED'
      return 'ORIGINAL'
    `)
    if (!['ORIGINAL', 'EDITED', 'ANNOTATION', 'SEARCHIFIED'].includes(mode)) throw Error(failed)
    const file = await open(path, 'wx', 0o600)
    let offset = 0
    let total = 0
    try {
      do {
        const size = Math.min(total - offset, blockLimit)
        const { dataToSave, totalFileSize } = await run<Block>(
          `return pdf.currentController.getSaveDataBlock('${mode}', ${offset}, ${size})`,
        )
        if (
          !(dataToSave instanceof ArrayBuffer) ||
          !Number.isSafeInteger(totalFileSize) ||
          totalFileSize <= 0 ||
          totalFileSize > 0x7fffffff ||
          (total && total !== totalFileSize) ||
          !dataToSave.byteLength ||
          dataToSave.byteLength > blockLimit ||
          (size && dataToSave.byteLength !== size) ||
          offset + dataToSave.byteLength > totalFileSize
        )
          throw Error(failed)
        const bytes = Buffer.from(dataToSave)
        if (!offset && !bytes.subarray(0, 1024).includes('%PDF-')) throw Error(failed)
        await file.writeFile(bytes)
        total = totalFileSize
        offset += bytes.length
      } while (offset < total)
    } catch (error) {
      if (mode !== 'ORIGINAL' && active())
        await run('pdf.currentController.releaseSaveInBlockBuffers(); return true').catch(() => {})
      throw error
    } finally {
      await file.close()
    }
  }
  return { name: pdfName(details.name), write, current: active }
}
