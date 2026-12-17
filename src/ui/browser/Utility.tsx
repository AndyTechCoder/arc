import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowUpRight,
  FolderPlus,
  History,
  Plus,
  Puzzle,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react'
import type { ClearKind, ExtensionInfo, Requests } from '../../shared/bridge'
import type { HistoryEntry, ID } from '../../shared/types'
import { displayURL } from '../../shared/urls'
import { HOUR } from '../../shared/workspace'
import { CheckBox, IconButton, Modal, Popover, Toggle } from '../common/Controls'
import { Favicon } from '../common/Icons'
import { current, dismiss, notifyError, present, request, toast, useUI } from '../store'
import { execute } from './actions'
import { runExtension } from './site'
import { openURL } from './navigation'
import { sizeText } from '../sidebar/Shelf'

export function ClearData({ id }: { id?: string }) {
  const s = useUI()
  const [profileId, setProfile] = useState(id ?? current(s).profile.id)
  const [range, setRange] = useState('0')
  const [options, setOptions] = useState<ClearKind[]>(['history', 'cache'])
  const [busy, setBusy] = useState(false)
  async function clear() {
    setBusy(true)
    try {
      await request('clear', {
        profileId,
        kinds: options,
        since: range === '0' ? 0 : Date.now() - Number(range) * HOUR,
      })
      dismiss()
      toast('Browsing data cleared')
    } catch (e) {
      notifyError(e)
      setBusy(false)
    }
  }
  return (
    <Modal label="Clear Browsing Data" className="clear-data" close={busy ? () => {} : dismiss}>
      <h2>Clear Browsing Data</h2>
      {s.data.profiles.length > 1 && (
        <label className="row">
          Profile
          <i className="spacer" />
          <select className="field" value={profileId} onChange={(e) => setProfile(e.target.value)}>
            {s.data.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="row">
        History range
        <i className="spacer" />
        <select className="field" value={range} onChange={(e) => setRange(e.target.value)}>
          <option value="1">Last hour</option>
          <option value="24">Last 24 hours</option>
          <option value="168">Last 7 days</option>
          <option value="672">Last 4 weeks</option>
          <option value="0">All time</option>
        </select>
      </label>
      {(
        [
          ['history', 'Browsing history', 'The Archive and your sidebar are kept.'],
          [
            'cookies',
            'Cookies and other site data',
            'Signs you out of most sites in this Profile, for all time.',
          ],
          ['cache', 'Cached images and files', 'Clears the full cache. Sites may take longer to load.'],
        ] as const
      ).map(([key, label, note]) => (
        <div className="clear-choice" key={key}>
          <CheckBox
            checked={options.includes(key)}
            label={label}
            onChange={(on) => setOptions(on ? [...options, key] : options.filter((k) => k !== key))}
          />
          <small>{note}</small>
        </div>
      ))}
      <div className="actions">
        <button className="secondary" disabled={busy} onClick={dismiss}>
          Cancel
        </button>
        <button className="primary" disabled={busy || !options.length} onClick={() => void clear()}>
          {busy ? 'Clearing…' : 'Clear Data'}
        </button>
      </div>
    </Modal>
  )
}

const chunk = 100
function HistoryList({ profileId }: { profileId: string }) {
  const [text, query] = useState('')
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [more, setMore] = useState(false)
  const [offset, setOffset] = useState(0)
  const [loaded, ready] = useState(false)
  const [version, refresh] = useState(0)
  useEffect(
    () =>
      window.arc.on('historyChanged', (id) => {
        if (id === profileId) {
          setOffset(0)
          refresh((v) => v + 1)
        }
      }),
    [profileId],
  )
  useEffect(() => {
    let live = true
    void request('history', { profileId, query: text, limit: chunk + 1, offset })
      .then((entries) => {
        if (!live) return
        setHistory((previous) => [
          ...(offset ? previous.slice(0, offset) : []),
          ...entries.slice(0, chunk),
        ])
        setMore(entries.length > chunk)
        ready(true)
      })
      .catch(notifyError)
    return () => {
      live = false
    }
  }, [text, offset, profileId, version])
  return (
    <div className="utility-inner">
      <header>
        <History />
        <h1>History</h1>
        <i className="spacer" />
        <button className="secondary" onClick={() => present({ kind: 'clearData', profileId })}>
          Clear Browsing Data…
        </button>
      </header>
      <div className="search-box">
        <Search size={17} />
        <input
          autoFocus
          value={text}
          placeholder="Search history"
          aria-label="Search history"
          onChange={(e) => {
            setOffset(0)
            query(e.target.value)
          }}
        />
        {text && (
          <button
            aria-label="Clear search"
            onClick={() => {
              query('')
              setOffset(0)
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {!history.length && loaded && (
        <p className="utility-empty">
          {text ? 'No matching visits' : 'Your browsing history will appear here.'}
        </p>
      )}
      <div className="visit-list">
        {history.map((item, i) => {
          const date = new Date(item.lastVisit)
          return (
            <div key={item.url}>
              {(!i || date.toDateString() !== new Date(history[i - 1].lastVisit).toDateString()) && (
                <h3>{date.toLocaleDateString(undefined, { dateStyle: 'full' })}</h3>
              )}
              <div className="visit">
                <time>{date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time>
                <button
                  className="visit-link"
                  title={item.url}
                  onClick={(e) =>
                    openURL(item.url, { title: item.title, background: e.ctrlKey || e.metaKey })
                  }
                >
                  <Favicon {...item} />
                  <span className="truncate">{item.title || item.url}</span>
                  <small className="truncate">{displayURL(item.url)}</small>
                </button>
                <IconButton
                  label="Remove from History"
                  onClick={() => void request('forget', { profileId, url: item.url })}
                >
                  <Trash2 size={15} />
                </IconButton>
              </div>
            </div>
          )
        })}
      </div>
      {more && (
        <button className="secondary" onClick={() => setOffset(history.length)}>
          Show More
        </button>
      )}
    </div>
  )
}

export function useExtensions(profileId: string, enabled = true, manager = false) {
  const sequence = useRef(0)
  const [result, show] = useState<{ profileId: string; items: ExtensionInfo[] }>()
  const items = result?.profileId === profileId ? result.items : []
  const [busy, load] = useState(true)
  const [error, setError] = useState('')
  function run(op: Requests['extensions'][0]['op'], id?: ID) {
    load(true)
    setError('')
    const n = ++sequence.current
    void request('extensions', { profileId, op, id, manager })
      .then((items) => {
        if (n === sequence.current) show({ profileId, items })
      })
      .catch((e) => {
        if (n !== sequence.current) return
        setError('Unable to load this extension.')
        notifyError(e)
      })
      .finally(() => {
        if (n === sequence.current) load(false)
      })
  }
  useEffect(() => {
    if (!enabled) return
    run('list')
    const off = window.arc.on('extensionsChanged', (id) => {
      if (id === profileId) run('list')
    })
    return () => {
      sequence.current++
      off()
    }
  }, [profileId, enabled, manager])
  return { items, busy, run, error }
}

export function ExtensionMenu() {
  const s = useUI()
  const profile = current(s).profile
  const { items, busy } = useExtensions(profile.id)
  return (
    <Popover width={255} className="extension-menu">
      {items.map((item) => (
        <button
          className="menu-line"
          key={item.id}
          onClick={(e) => runExtension(profile.id, item, e.currentTarget)}
        >
          {item.icon ? <img src={item.icon} alt="" height={18} width={18} /> : <Puzzle />}
          <span className="truncate">{item.name}</span>
        </button>
      ))}
      {!items.length && !busy && (
        <p>
          {s.options.mode === 'incognito'
            ? 'Extensions are off in Incognito.'
            : 'No extensions installed'}
        </p>
      )}
      {s.options.mode !== 'incognito' && (
        <>
          <hr />
          <button className="menu-line" onClick={() => execute('extensions')}>
            <Puzzle />
            Manage Extensions…
          </button>
          <button className="menu-line" onClick={() => execute('addExtension')}>
            <Plus />
            Add Extension…
          </button>
        </>
      )}
    </Popover>
  )
}

function ExtensionList({ profileId }: { profileId: string }) {
  const { items, run, busy, error } = useExtensions(profileId, true, true)
  const incognito = useUI((s) => s.options.mode === 'incognito')
  const [remove, setRemove] = useState<ID>()
  return (
    <div className="utility-inner">
      <header>
        <Puzzle />
        <h1>Extensions</h1>
        <i className="spacer" />
        {!incognito && (
          <button className="secondary" disabled={busy} onClick={() => run('add')}>
            <FolderPlus size={15} />
            Load unpacked…
          </button>
        )}
      </header>
      <p>
        {incognito
          ? 'Extensions are disabled in Incognito.'
          : 'Choose a trusted folder containing manifest.json. You can also add compatible Manifest V3 extensions from the Chrome Web Store. Some Chrome APIs are unavailable in Electron.'}
      </p>
      {!incognito && (
        <button
          className="primary"
          style={{ marginTop: 16 }}
          onClick={() => openURL('https://chromewebstore.google.com/')}
        >
          Chrome Web Store <ArrowUpRight size={14} />
        </button>
      )}
      {error && <p>{error}</p>}
      {items.map((item) => (
        <div key={item.id} className="extension-row">
          {item.icon ? <img src={item.icon} alt="" width={37} height={37} /> : <Puzzle size={32} />}
          <div className="spacer">
            <h3>
              {item.name} <small>{item.version}</small>
            </h3>
            <p className="truncate" title={item.path}>
              {item.path}
            </p>
          </div>
          <Toggle
            label={'Enable ' + item.name}
            checked={!item.disabled}
            onChange={(next) => run(next ? 'enable' : 'disable', item.id)}
            disabled={busy}
          />
          {!item.disabled && item.popup && (
            <button className="secondary" onClick={() => run('open', item.id)}>
              Open
            </button>
          )}
          {!item.disabled && item.options && (
            <IconButton label="Options" onClick={() => run('options', item.id)}>
              <Settings size={17} />
            </IconButton>
          )}
          {remove === item.id ? (
            <>
              <button className="secondary" onClick={() => setRemove(undefined)}>
                Cancel
              </button>
              <button
                className="danger"
                onClick={() => {
                  run('remove', item.id)
                  setRemove(undefined)
                }}
              >
                Remove
              </button>
            </>
          ) : (
            <IconButton label={'Remove ' + item.name} onClick={() => setRemove(item.id)}>
              <Trash2 size={17} />
            </IconButton>
          )}
        </div>
      ))}
      {!items.length && !incognito && (
        <p className="utility-empty">
          {busy ? 'Checking this Profile…' : 'No extensions installed in this Profile.'}
        </p>
      )}
    </div>
  )
}

function Tasks() {
  const [tasks, list] = useState<Requests['tasks'][1]>([])
  const [sort, select] = useState<'cpu' | 'memory' | 'pid'>('memory')
  useEffect(() => {
    let live = true
    function refresh() {
      void request('tasks', undefined)
        .then((result) => {
          if (live) list(result)
        })
        .catch(notifyError)
    }
    refresh()
    const timer = setInterval(refresh, 1800)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  const sorted = useMemo(() => [...tasks].sort((a, b) => b[sort] - a[sort]), [tasks, sort])
  return (
    <div className="utility-inner">
      <header>
        <Activity />
        <h1>Task Manager</h1>
      </header>
      <table className="task-grid">
        <thead>
          <tr>
            <th>Process</th>
            {(
              [
                ['memory', 'Memory'],
                ['cpu', 'CPU'],
                ['pid', 'Process ID'],
              ] as const
            ).map(([key, label]) => (
              <th key={key}>
                <button onClick={() => select(key)}>
                  {label}
                  {key === sort ? ' ↓' : ''}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((t) => (
            <tr key={t.pid}>
              <td>{t.name || t.type}</td>
              <td>{sizeText(t.memory * 1024)}</td>
              <td>{t.cpu.toFixed(1)}%</td>
              <td>{t.pid}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Utility({ url }: { url: string }) {
  const s = useUI()
  const profileId = current(s).profile.id
  return (
    <div className="utility internal">
      {url === 'arc://history' ? (
        <HistoryList profileId={profileId} />
      ) : url === 'arc://extensions' ? (
        <ExtensionList profileId={profileId} />
      ) : (
        <Tasks />
      )}
    </div>
  )
}
