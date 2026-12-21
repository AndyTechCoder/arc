import { useState, type ReactNode } from 'react'
import { BookOpen, NotebookPen } from 'lucide-react'
import { reconnectDocument } from '../../shared/documentLinks'
import { current, patchWorkspace, request, useUI } from '../store'
import { importEasels } from '../tools/importEasels'

export function Reconnect({ id, children }: { id: string; children: ReactNode }) {
  const s = useUI()
  const profile = current(s).profile
  const link = profile.pendingDocuments?.[id]
  const [value, setValue] = useState('')
  const [notice, inform] = useState('')
  const [busy, working] = useState(false)
  if (!link || s.options.mode !== 'browser') return children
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
        return
      }
      const result = await request('switchArc', { op: 'note', id, profileId: profile.id })
      if (result.stage === 'error') inform(result.message)
      if (result.stage === 'note') {
        patchWorkspace((data) => {
          const p = data.profiles.find((p) => p.id === profile.id)
          const ref = p?.pendingDocuments?.[id]
          if (!p || data.docs[id] || ref?.type !== 'note') return
          data.docs[id] = {
            type: 'note',
            title: ref.title,
            id,
            body: result.body,
            profileId: p.id,
            updated: Date.now(),
          }
          delete p.pendingDocuments![id]
        })
      }
    } catch {
      inform('Couldn’t open this file. Try another export.')
    } finally {
      working(false)
    }
  }
  return (
    <div className="internal reconnect-document">
      <article>
        {easel ? <BookOpen size={34} /> : <NotebookPen size={34} />}
        <h1>{link.title}</h1>
        <p>
          Arc saved a link to this {label} in your sidebar.{' '}
          {easel
            ? 'Choose your Easels export to reconnect matching links in this Profile.'
            : 'Choose a local Markdown or text copy to restore the Note here.'}
        </p>
        <button className="primary" disabled={busy} onClick={choose}>
          {easel ? 'Import Easels…' : 'Import Note…'}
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
