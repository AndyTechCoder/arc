import { noteArchive } from '../../shared/notes'
import { current, get, request, toast } from '../store'

let exporting = false
export async function exportNotes() {
  if (exporting) return
  const s = get()
  const profile = current(s).profile.id
  const notes = Object.values(s.data.docs)
    .filter((doc) => doc.type === 'note')
    .filter((note) => note.profileId === profile)
    .sort((a, b) => b.updated - a.updated)
  if (!notes.length) {
    toast('No Notes found to export. Click to report a bug.', undefined, 'contact')
    return
  }
  exporting = true
  try {
    const date = new Date()
    const stamp = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-')
    toast('Exporting Notes')
    const saved = await request('saveFile', {
      name: 'Arc-Notes-Export-' + stamp + '.zip',
      data: noteArchive(notes),
    })
    if (saved) toast('Notes exported')
  } catch {
    toast('Notes export failed. Click to report a bug.', undefined, 'contact')
  } finally {
    exporting = false
  }
}
