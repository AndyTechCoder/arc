import { useEffect, useState } from 'react'
import { Download, RefreshCw, Trash2 } from 'lucide-react'
import { chosen, setList } from '../../shared/contentBlocking'
import { filterSources, type FilterCategory, type FilterSource } from '../../shared/filterSources'
import { CheckBox } from '../common/Controls'
import { DialogSheet } from '../common/DialogSheet'
import { patchWorkspace, request, useUI } from '../store'

const groups: [FilterCategory, string][] = [
  ['ads', 'Block Ads'],
  ['trackers', 'Block Trackers'],
  ['cookies', 'Block Cookie Banners'],
  ['regional', 'Regional Ad Blockers'],
]

export function FilterLists({ close }: { close: () => void }) {
  const prefs = useUI((s) => s.data.settings)
  const [dates, installed] = useState<Record<string, number>>({})
  const [more, expand] = useState(false)
  const [selected, select] = useState<FilterSource>()
  const [busy, load] = useState(false)
  const [message, feedback] = useState('')
  useEffect(() => {
    let stale = false
    void request('filterStorage', { op: 'list' })
      .then((data) => {
        if (!stale) installed(data)
      })
      .catch(() => feedback('Couldn’t read the saved lists.'))
    return () => {
      stale = true
    }
  }, [])
  function change(source: FilterSource, value: boolean) {
    if (busy) return
    feedback('')
    if (value && source.urls.length && !dates[source.id]) return select(source)
    patchWorkspace((d) => setList(d.settings, source, value))
  }
  async function update(source: FilterSource, op: 'install' | 'remove') {
    if (busy) return
    const id = source.id
    load(true)
    feedback('')
    try {
      const next = await request('filterStorage', { op, id })
      installed(next)
      if (op === 'install')
        patchWorkspace((d) => {
          setList(d.settings, source, true)
          d.settings.filterRevision = next[id]
        })
      select(undefined)
    } catch {
      feedback(
        op === 'remove'
          ? 'Couldn’t remove this download.'
          : dates[id]
            ? 'Couldn’t update this list. The existing rules are still available.'
            : 'Couldn’t download this list. Check your connection and try again.',
      )
    } finally {
      load(false)
    }
  }
  function leave() {
    if (selected && !busy) {
      select(undefined)
      feedback('')
    } else close()
  }
  return (
    <DialogSheet
      title="Advanced Ad Block Settings"
      variant="info"
      action={busy ? 'Working…' : selected ? 'Download' : 'Done'}
      onCancel={leave}
      disabled={busy}
      onConfirm={() => (selected ? void update(selected, 'install') : close())}
    >
      {selected ? (
        <div className="source-detail">
          <h3>{selected.title}</h3>
          <p>
            Download and enable this list from {new URL(selected.urls[0]).hostname}? The publisher will
            see your IP address. Your tabs, cookies and browsing history stay on this device.
          </p>
          <p>
            Arc Rebuilt uses network and element hiding rules. It ignores scriptlets and page rewrites.
          </p>
          <button className="preview-more" disabled={busy} onClick={leave}>
            Back to lists
          </button>
        </div>
      ) : (
        <>
          <p>
            Block common components found across the web by using additional rules and filters.{' '}
            <button className="preview-more" aria-expanded={more} onClick={() => expand(!more)}>
              {more ? 'Show less' : 'Learn more'}
            </button>
          </p>
          {more && (
            <p>
              Check a list to use it and turn on its category. The main switches pause your choices.
              Regional lists follow Block Ads. Downloaded rules stay on this device until you remove
              them. Refresh a list to get newer rules.
            </p>
          )}
          <div className="source-lists preview-options">
            {groups.map(([category, title]) => (
              <section key={category} aria-label={title}>
                <h3>{title}</h3>
                {filterSources
                  .filter((source) => source.category === category)
                  .map((source) => {
                    const date = dates[source.id]
                    const local = !!date || !source.urls.length
                    const enabled = local && chosen(prefs, source)
                    return (
                      <div key={source.id} className="filter-item">
                        <CheckBox
                          checked={enabled}
                          label={source.title}
                          onChange={(value) => change(source, value)}
                        />
                        {!local ? (
                          <button
                            aria-label={'Download ' + source.title}
                            className="source-icon"
                            onClick={() => change(source, true)}
                          >
                            <Download size={14} />
                          </button>
                        ) : date ? (
                          <>
                            <small>
                              {new Date(date).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                              })}
                            </small>
                            {enabled ? (
                              <button
                                className="source-icon"
                                aria-label={'Update ' + source.title}
                                onClick={() => select(source)}
                              >
                                <RefreshCw size={13} />
                              </button>
                            ) : (
                              <button
                                className="source-icon"
                                aria-label={'Remove download for ' + source.title}
                                onClick={() => void update(source, 'remove')}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </>
                        ) : null}
                      </div>
                    )
                  })}
              </section>
            ))}
          </div>
        </>
      )}
      {message && <p role="alert">{message}</p>}
    </DialogSheet>
  )
}
