import { useState, type ReactNode } from 'react'
import { BookOpen, NotebookPen, FileText } from 'lucide-react'
import { mediaTimeLabel } from '../../shared/localFile'
import { reconnectDocument, reconnectLocalFile } from '../../shared/documentLinks'
import { current, patchWorkspace, request, useUI } from '../store'
import { importEasels } from '../tools/importEasels'

export class DocumentChoiceError extends Error {}
export async function chooseLinkedDocument(profileId: string, id: string, op: 'file' | 'note') {
  const result = await request('switchArc', { op, id, profileId })
  if (result.stage === 'error') throw new DocumentChoiceError(result.message)
  if (result.stage !== 'file' && result.stage !== 'note') return false
  let attached = false
  patchWorkspace((data) => {
    const p = data.profiles.find((p) => p.id === profileId)
    const ref = p?.pendingDocuments?.[id]
    if (!p || data.docs[id] || ref?.type !== result.stage) return
    if (result.stage === 'file') {
      attached = reconnectLocalFile(data, profileId, id, result.url)
      return
    }
    data.docs[id] = {
      type: 'note',
      title: ref.title,
      id,
      body: result.body,
      ...(result.formats && { formats: result.formats }),
      ...(result.images && { images: result.images }),
      profileId,
      updated: Date.now(),
    }
    delete p.pendingDocuments![id]
    attached = true
  })
  if (!attached)
    throw new DocumentChoiceError(
      'The link has changed. Check its location in the sidebar and try again.',
    )
  return true
}

export function Reconnect({ id, children }: { id: string; children: ReactNode }) {
  const s = useUI()
  const profile = current(s).profile
  const link = profile.pendingDocuments?.[id]
  const [value, setValue] = useState('')
  const [notice, inform] = useState('')
  const [busy, working] = useState(false)
  if (!link || s.options.mode !== 'browser') return children
  const local = link.type === 'file'
  const easel = link.type === 'easel'
  const label = easel ? 'Easel' : 'Note'
  const options = Object.values(s.data.docs).filter(
    (d) => d.profileId === profile.id && d.type === link.type,
  )
  async function choose() {
    working(true)
    inform('')
    try {
      if (easel) {
        inform((await importEasels(profile.id)) ?? '')
      } else {
        await chooseLinkedDocument(profile.id, id, local ? 'file' : 'note')
      }
    } catch (e) {
      inform(
        e instanceof DocumentChoiceError
          ? e.message
          : local
            ? 'Couldn’t open this file. Choose a supported document.'
            : 'Couldn’t open this file. Try another export.',
      )
    } finally {
      working(false)
    }
  }
  return (
    <div className="internal reconnect-document">
      <article>
        {local ? <FileText size={34} /> : easel ? <BookOpen size={34} /> : <NotebookPen size={34} />}
        <h1>{link.title}</h1>
        {local ? (
          <p>
            This tab pointed to a local file in Arc. Choose the file to open it here and keep its place
            in the sidebar.
            {link.pdfPage && <> Choose the same filename to return to page {link.pdfPage}.</>}
            {link.mediaTime && (
              <> Choose the same filename to play at {mediaTimeLabel(link.mediaTime)}.</>
            )}
          </p>
        ) : (
          <p>
            Arc saved a link to this {label} in your sidebar.{' '}
            {easel
              ? 'Choose your Easels export to reconnect matching links in this Profile.'
              : 'Choose a local HTML, Markdown or text copy to restore the Note here.'}
          </p>
        )}
        <button className="primary" disabled={busy} onClick={choose}>
          {local ? 'Choose File…' : easel ? 'Import Easels…' : 'Import Note…'}
        </button>
        {options.length > 0 && (
          <>
            <p>
              Or choose a {label} from the {profile.name} Library.
            </p>
            <div>
              <select
                aria-label={'Saved ' + label}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              >
                <option value="">Choose {easel ? 'an Easel' : 'a Note'}</option>
                {options.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} · {new Date(d.updated).toLocaleString()}
                  </option>
                ))}
              </select>
              <button
                className="secondary"
                disabled={!value || busy}
                onClick={() =>
                  patchWorkspace((data) => {
                    reconnectDocument(data, profile.id, id, value)
                  })
                }
              >
                Reconnect
              </button>
            </div>
          </>
        )}
        {notice && <p role="status">{notice}</p>}
      </article>
    </div>
  )
}
