import { useEffect, useState } from 'react'
import { CircleAlert, Clock3, FolderOpen, History, Plus, Trash2 } from 'lucide-react'
import type { BackupEntry, BackupPreview } from '../../shared/recovery'
import { Modal } from '../common/Controls'
import { SymbolMark } from '../common/SymbolMark'
import { dismiss, request, notifyError } from '../store'
import { chooseImport } from './Import'
import './restore.css'

const time = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
})
const label = {
  manual: 'Saved Backup',
  automatic: 'Automatic Backup',
  restore: 'Before Restore',
  sync: 'Before Sync',
}
function count(n: number, what: string) {
  return n + ' ' + what + (n === 1 ? '' : 's')
}

function Preview({ data }: { data: BackupPreview }) {
  return (
    <>
      <strong>
        {count(data.spaces.length, 'Space')} · {count(data.tabs, 'tab')}
      </strong>
      <small>
        {count(data.favorites, 'Favorite')} · {count(data.links, 'page')}
      </small>
      <ul className="recovered-spaces">
        {data.spaces.map((space, i) => (
          <li key={i}>
            <span className="backup-icon" aria-hidden>
              {space.icon ? <SymbolMark icon={space.icon} size={17} /> : space.name[0]}
            </span>
            <span>
              <bdi className="truncate">{space.name}</bdi>
              <small className="truncate">{space.profile}</small>
            </span>
            <small>
              {space.folders ? count(space.folders, 'folder') + ' · ' : ''}
              {count(space.tabs, 'tab')}
            </small>
          </li>
        ))}
      </ul>
    </>
  )
}
type Choice = 'restore' | 'remove'
export function RestoreData() {
  const [entries, setEntries] = useState<BackupEntry[]>()
  const [id, select] = useState('')
  const [preview, setPreview] = useState<{ id: string; data: BackupPreview }>()
  const summary = preview?.id === id ? preview.data : undefined
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [choice, setChoice] = useState<Choice>()
  const entry = entries?.find((e) => e.id === id)
  function reload(selected?: string) {
    return request('sidebarBackups', undefined)
      .then((list) => {
        setEntries(list)
        select(selected ?? list[0]?.id ?? '')
      })
      .catch((e) => {
        setEntries([])
        notifyError(e)
      })
  }
  useEffect(() => {
    void reload()
  }, [])
  useEffect(() => {
    if (!choice) return
    function cancel(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      if (!busy) setChoice(undefined)
    }
    window.addEventListener('keydown', cancel, true)
    return () => window.removeEventListener('keydown', cancel, true)
  }, [choice, busy])
  useEffect(() => {
    let current = true
    setError(false)
    setPreview(undefined)
    if (id)
      void request('previewSidebar', id)
        .then((value) => {
          if (current) setPreview({ id, data: value })
        })
        .catch(() => {
          if (current) setError(true)
        })
    return () => {
      current = false
    }
  }, [id])
  async function save() {
    setBusy(true)
    try {
      const key = await request('saveSidebar', undefined)
      await reload(key)
    } catch (e) {
      notifyError(e)
    } finally {
      setBusy(false)
    }
  }
  async function apply() {
    if (!entry || busy) return
    setBusy(true)
    try {
      if (choice === 'remove') {
        await request('removeBackup', entry.id)
        await reload()
      } else if (choice === 'restore') {
        await request('restoreSidebar', entry.id)
      }
    } catch (e) {
      notifyError(e)
    } finally {
      setBusy(false)
      setChoice(undefined)
    }
  }
  if (choice && entry) {
    const remove = choice === 'remove'
    const title = remove ? 'Delete Backup?' : 'Restore Sidebar?'
    return (
      <Modal
        label={title}
        className="backup-confirm"
        close={() => {
          if (!busy) setChoice(undefined)
        }}
      >
        <h2>{title}</h2>
        <p>
          {remove ? 'Delete the sidebar backup from ' : 'Use the sidebar saved on '}
          <strong>{time.format(entry.when)}</strong>?
        </p>
        <p>
          {remove
            ? 'Your current sidebar will stay the same. This backup will be permanently deleted.'
            : 'This replaces Spaces, tabs and Favorites, and removes link rules for missing Spaces. If you sync, changes can reach other computers. Save any edits first. A copy of your current sidebar will be kept.'}
        </p>
        <div className="actions">
          <button className="secondary" autoFocus disabled={busy} onClick={() => setChoice(undefined)}>
            Cancel
          </button>
          <button className={remove ? 'danger' : 'primary'} disabled={busy} onClick={() => void apply()}>
            {remove ? 'Delete Backup' : 'Restore'}
          </button>
        </div>
      </Modal>
    )
  }
  return (
    <Modal label="Restore Data" className="recovery">
      <header>
        <span>
          <History size={23} />
        </span>
        <div>
          <h2>Restore Data</h2>
          <p>Choose a saved version of your sidebar.</p>
        </div>
      </header>
      <section className="recovery-content">
        <div
          className="backup-list"
          role="group"
          aria-label="Saved sidebars"
          onKeyDown={(e) => {
            if (busy || !entries?.length || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
            const i = entries.findIndex((entry) => entry.id === id)
            const last = entries.length - 1
            const to = (
              {
                ArrowDown: Math.min(last, i + 1),
                ArrowUp: Math.max(0, i - 1),
                Home: 0,
                End: last,
              } as Record<string, number>
            )[e.key]
            if (!Number.isInteger(to)) return
            e.preventDefault()
            select(entries[to].id)
            ;(e.currentTarget.children[to] as HTMLElement)?.focus()
          }}
        >
          {entries?.map((item) => (
            <button
              key={item.id}
              aria-pressed={id === item.id}
              tabIndex={id === item.id ? 0 : -1}
              ref={(node) => {
                if (node && item.id === id) node.scrollIntoView({ block: 'nearest' })
              }}
              disabled={busy}
              onClick={() => select(item.id)}
            >
              <Clock3 size={15} />
              <span>
                {label[item.reason]}
                <small>{time.format(item.when)}</small>
              </span>
            </button>
          ))}
          {entries?.length === 0 && <small>No backups yet</small>}
        </div>
        <div className="backup-preview" aria-live="polite">
          {error ? (
            <div className="backup-empty">
              <CircleAlert />
              This backup cannot be restored. Choose a different backup.
            </div>
          ) : summary ? (
            <Preview data={summary} />
          ) : entries && !entries.length ? (
            <div className="backup-empty">
              Backups are saved here as you browse. You can also save a copy now.
            </div>
          ) : null}
        </div>
        <footer>
          <button onClick={() => void save()} disabled={busy}>
            <Plus size={14} />
            Save Backup
          </button>
          <button
            aria-label="Delete Backup"
            data-tip="Delete Backup"
            onClick={() => setChoice('remove')}
            disabled={busy || !entry}
          >
            <Trash2 size={14} />
          </button>
        </footer>
      </section>
      <p>Site permissions, Notes, Easels, and browsing history stay as they are.</p>
      <div className="actions">
        <button className="secondary" disabled={busy} onClick={() => void chooseImport()}>
          <FolderOpen size={15} />
          Import from File…
        </button>
        <button className="secondary" autoFocus onClick={dismiss}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy || !summary || !entry || error}
          onClick={() => setChoice('restore')}
        >
          Restore…
        </button>
      </div>
    </Modal>
  )
}
