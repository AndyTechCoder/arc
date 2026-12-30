import { useEffect, useRef, useState } from 'react'
import type { ExtensionInfo, Requests } from '../../shared/bridge'
import type { ID, Profile } from '../../shared/types'
import { timePeriod, timePeriods } from '../../shared/browsingData'
import { useBrowsingData } from './useBrowsingData'
import { CheckBox, Modal } from '../common/Controls'
import { current, dismiss, notifyError, request, toast, useUI } from '../store'
import { TaskTable } from '../tasks/TaskTable'
import type { TaskClient } from '../../shared/tasks'

export function ClearData({ id }: { id?: string }) {
  const profiles = useUI((s) => s.data.profiles)
  const [selected, setProfile] = useState(id ?? current().profile.id)
  const profile = profiles.find((p) => p.id === selected)
  if (!profile) return null
  return <ClearSheet profile={profile} profiles={profiles} setProfile={setProfile} key={profile.id} />
}

function ClearSheet({
  profile,
  profiles,
  setProfile,
}: {
  profile: Profile
  profiles: Profile[]
  setProfile: (value: string) => void
}) {
  const { range, choose, choices, items, toggle, busy, remove } = useBrowsingData(profile, dismiss)
  return (
    <Modal label="Clear Browsing Data" className="clear-data" close={busy ? () => {} : dismiss}>
      <h2>Clear Browsing Data</h2>
      {profiles.length > 1 && (
        <label className="row">
          Profile
          <i className="spacer" />
          <select
            className="field"
            disabled={busy}
            value={profile.id}
            onChange={(e) => setProfile(e.target.value)}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="row">
        Time range
        <i className="spacer" />
        <select
          className="field"
          disabled={busy}
          value={range}
          onChange={(e) => choose(timePeriod(Number(e.target.value))!.id)}
        >
          {timePeriods.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      {choices.map(([key, label, note]) => (
        <div className="clear-choice" key={key}>
          <CheckBox
            checked={items.includes(key)}
            disabled={busy}
            label={label}
            onChange={(on) => toggle(key, on)}
          />
          <small>{note}</small>
        </div>
      ))}
      <div className="actions">
        <button className="secondary" disabled={busy} onClick={dismiss}>
          Cancel
        </button>
        <button className="primary" disabled={busy || !items.length} onClick={() => void remove()}>
          {busy ? 'Clearing…' : 'Clear Data'}
        </button>
      </div>
    </Modal>
  )
}

export function useExtensions(profileId: string, enabled = true, manager = false) {
  const sequence = useRef(0)
  const mutating = useRef(false)
  const [result, show] = useState<{ profileId: string; items: ExtensionInfo[] }>()
  const items = result?.profileId === profileId ? result.items : []
  const [busy, load] = useState(true)
  const [error, setError] = useState('')
  function run(op: Requests['extensions'][0]['op'], id?: ID, permission?: string) {
    load(true)
    setError('')
    const n = ++sequence.current
    if (op !== 'list') mutating.current = true
    void request('extensions', { profileId, op, id, manager, permission })
      .then((items) => {
        if (n !== sequence.current) return
        show({ profileId, items })
        if (op === 'reload') toast('Extension reloaded')
        if (op === 'update') toast('Extension update check finished')
      })
      .catch((e) => {
        if (n !== sequence.current) return
        setError(
          op === 'reload'
            ? 'Unable to reload. Check the extension files and turn it on again.'
            : 'Unable to complete this extension action.',
        )
        if (op !== 'list') {
          void request('extensions', { profileId, op: 'list', manager })
            .then((items) => {
              if (n === sequence.current) show({ profileId, items })
            })
            .catch(notifyError)
        }
        notifyError(e)
      })
      .finally(() => {
        if (n === sequence.current) {
          load(false)
          mutating.current = false
        }
      })
  }
  useEffect(() => {
    if (!enabled) return
    run('list')
    const off = window.arc.on('extensionsChanged', (id) => {
      if (id === profileId && !mutating.current) run('list')
    })
    return () => {
      sequence.current++
      mutating.current = false
      off()
    }
  }, [profileId, enabled, manager])
  return { items, busy, run, error }
}

const taskClient: TaskClient = (action) => request('tasks', action)
export function TaskManager() {
  return (
    <div className="internal">
      <TaskTable client={taskClient} />
    </div>
  )
}
