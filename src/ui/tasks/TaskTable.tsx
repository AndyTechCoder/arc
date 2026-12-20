import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  AppWindow,
  Box,
  CircleX,
  Cpu,
  Globe2,
  List,
  Monitor,
  Puzzle,
  Search,
} from 'lucide-react'
import {
  filteredTasks,
  sortTasks,
  taskColumns,
  taskSettings,
  type Task,
  type TaskCategory,
  type TaskColumn,
  type TaskClient,
  type TaskSettings,
} from '../../shared/tasks'
import './tasks.css'

function BrowserSymbol({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      aria-hidden
    >
      <circle cx="10" cy="10" r="8.15" />
      <circle cx="10" cy="10" r="3.65" />
      <path d="M10 6.35h7.25M6.84 11.82 3.2 5.49m9.96 6.33-3.64 6.3" />
    </svg>
  )
}
const categories = [
  ['tabs', 'Tabs & extensions', AppWindow],
  ['browser', 'Browser', BrowserSymbol],
  ['all', 'All tasks', List],
] as const
const pictures = { tab: Globe2, browser: Monitor, utility: Box, gpu: Cpu, extension: Puzzle }
const widths: Record<TaskColumn, number> = {
  name: 158,
  profile: 104,
  memory: 146,
  cpu: 72,
  network: 91,
  pid: 94,
  wakeups: 122,
}
const rateInfo =
  'Estimated from completed responses with a declared size over the past two seconds. Streaming traffic and uploads are excluded.'
const memoryInfo =
  'Resident memory reported by the operating system. Shared memory can appear in multiple processes.'
function rate(value: number) {
  if (value < 1024) return value + ' B/s'
  return value < 1048576 ? (value / 1024).toFixed(1) + ' kB/s' : (value / 1048576).toFixed(1) + ' MB/s'
}
const grouped = new Intl.NumberFormat('en-US')
function Cell({ task, column }: { task: Task; column: TaskColumn }) {
  switch (column) {
    case 'name': {
      const Icon = pictures[task.kind]
      return (
        <div className="task-name" title={task.name}>
          <i>{task.favicon ? <img src={task.favicon} alt="" /> : <Icon size={16} />}</i>
          <span dir="auto">{task.name}</span>
        </div>
      )
    }
    case 'memory':
      return <span title={memoryInfo}>{grouped.format(Math.round(task.memory))} K</span>
    case 'cpu':
      return task.cpu.toFixed(1)
    case 'network':
      return <span title={rateInfo}>{task.network === undefined ? '—' : rate(task.network)}</span>
    case 'wakeups':
      return task.wakeups === undefined ? '—' : task.wakeups.toFixed(1)
    default:
      return task[column]
  }
}
interface Props {
  client: TaskClient
  onSelect?: (callback: () => void) => () => void
}
export function TaskTable({ client, onSelect }: Props) {
  const [rows, setRows] = useState<Task[]>([])
  const [prefs, setPrefs] = useState<TaskSettings>(() => taskSettings())
  const [query, setQuery] = useState('')
  const [selected, select] = useState<string[]>([])
  const [status, note] = useState('')
  const [mac, setMac] = useState(false)
  const [busy, waiting] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const buttons = useRef<HTMLDivElement>(null)
  const anchor = useRef('')
  const latest = useRef(0)
  const refresh = useRef<() => void>(() => {})
  const visible = useMemo(() => filteredTasks(rows, prefs, query), [rows, prefs, query])
  const choices = visible.filter((task) => selected.includes(task.key))
  const allowed = choices.length > 0 && choices.every((task) => task.canEnd)
  const active = selected.at(-1)
  useEffect(() => {
    let live = true
    let running = false
    const list = async (start = false, again = false) => {
      if (running && !again) return
      running = true
      const ticket = ++latest.current
      try {
        const result = await client({ kind: start ? 'start' : 'list' })
        if (!live || ticket !== latest.current) return
        if (result.settings) setPrefs(result.settings)
        if (result.mac !== undefined) setMac(result.mac)
        if (result.rows) {
          setRows(result.rows)
          if (start || again) {
            const current = result.rows.find((row) => row.active)
            if (current) {
              anchor.current = current.key
              select([current.key])
            }
          }
        }
      } catch {
        if (live) note('Couldn’t refresh tasks.')
      } finally {
        if (ticket === latest.current) running = false
      }
    }
    refresh.current = () => void list()
    void list(true)
    const unwatch = onSelect?.(() => void list(false, true))
    const interval = setInterval(() => {
      if (!document.hidden) void list()
    }, 1000)
    return () => {
      live = false
      refresh.current = () => {}
      clearInterval(interval)
      unwatch?.()
    }
  }, [client, onSelect])
  useEffect(() => {
    select((old) =>
      old.every((key) => visible.some((row) => row.key === key))
        ? old
        : old.filter((key) => visible.some((row) => row.key === key)),
    )
  }, [visible])
  useEffect(() => {
    if (!active) return
    const row = table.current?.querySelector('tr[data-active=true]')
    if (row) row.scrollIntoView({ block: 'nearest' })
  }, [active])
  function apply(next: TaskSettings) {
    setPrefs(next)
    void client({ kind: 'settings', settings: next }).catch(() =>
      note('Couldn’t save the table layout.'),
    )
  }
  function change(category: TaskCategory) {
    if (category === prefs.category) return
    select([])
    apply({ ...prefs, category })
    table.current?.parentElement?.scrollTo(0, 0)
  }
  function choose(task: Task, shift: boolean, add: boolean) {
    const from = visible.findIndex((row) => row.key === anchor.current)
    if (shift && from !== -1) {
      const to = visible.indexOf(task)
      const range = visible.slice(Math.min(from, to), Math.max(from, to) + 1)
      if (from > to) range.reverse()
      select(range.map((row) => row.key))
    } else {
      anchor.current = task.key
      select((old) =>
        !add
          ? [task.key]
          : old.includes(task.key)
            ? old.filter((x) => x !== task.key)
            : [...old, task.key],
      )
    }
  }
  function focus(task: Task) {
    if (task.canFocus)
      void client({ kind: 'focus', key: task.key }).catch(() => note('That tab is no longer open.'))
  }
  async function end() {
    if (!allowed || busy) return
    waiting(true)
    note('')
    try {
      const result = await client({ kind: 'end', keys: choices.map((task) => task.key) })
      note(result.message ?? '')
      select([])
      setTimeout(() => refresh.current(), 100)
    } catch {
      note('Couldn’t end the selected tasks.')
    } finally {
      waiting(false)
    }
  }
  function keys(event: KeyboardEvent<HTMLTableElement>) {
    const pos = visible.findIndex((task) => task.key === active)
    const full = event.metaKey || event.ctrlKey
    let index = pos
    const amount = Math.max(
      1,
      Math.floor(((table.current?.parentElement?.clientHeight ?? 180) - 45) / 32),
    )
    if (event.key === 'ArrowUp') index = pos < 0 ? visible.length - 1 : pos - 1
    else if (event.key === 'ArrowDown') index = pos + 1
    else if (event.key === 'PageUp') index = pos - amount
    else if (event.key === 'PageDown') index = pos + amount
    else if (event.key === 'Home') index = 0
    else if (event.key === 'End') index = visible.length - 1
    else if (full && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      select(visible.map((task) => task.key))
      return
    } else if (event.key === 'Enter' && pos !== -1 && event.target === table.current) {
      event.preventDefault()
      focus(visible[pos])
      return
    } else return
    event.preventDefault()
    if (visible.length)
      choose(visible[Math.min(visible.length - 1, Math.max(0, index))], event.shiftKey, false)
  }
  function resize(event: PointerEvent<HTMLSpanElement>, key: TaskColumn) {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const grip = event.currentTarget
    const start = event.clientX
    const width = grip.parentElement!.clientWidth
    grip.setPointerCapture(event.pointerId)
    let next = prefs
    grip.onpointermove = (e) => {
      const value = Math.min(
        600,
        Math.max(key === 'name' ? 120 : 60, Math.round(width + e.clientX - start)),
      )
      next = { ...prefs, widths: { ...prefs.widths, [key]: value } }
      setPrefs(next)
    }
    grip.onlostpointercapture = () => {
      grip.onpointermove = null
      grip.onlostpointercapture = null
      apply(next)
    }
  }
  const width = (key: TaskColumn) => prefs.widths[key] ?? widths[key]
  return (
    <section
      aria-label="Task Manager"
      className={'task-manager' + (mac ? ' on-mac' : '')}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
          e.preventDefault()
          search.current?.focus()
          search.current?.select()
        } else if (e.key === 'Escape' && query) {
          e.preventDefault()
          setQuery('')
        }
      }}
    >
      <header>
        <div
          ref={buttons}
          role="tablist"
          aria-label="Task categories"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.preventDefault()
            const i = categories.findIndex((c) => c[0] === prefs.category)
            const next = (i + (e.key === 'ArrowRight' ? 1 : 2)) % 3
            change(categories[next][0])
            buttons.current?.querySelectorAll('button')[next].focus()
          }}
        >
          {categories.map(([category, label, Icon]) => (
            <button
              role="tab"
              key={category}
              aria-selected={prefs.category === category}
              tabIndex={prefs.category === category ? 0 : -1}
              onClick={() => change(category)}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </div>
        <label className="task-search">
          <Search size={20} />
          <input
            ref={search}
            placeholder="Search"
            aria-label="Search tasks"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              aria-label="Clear search"
              onClick={() => {
                setQuery('')
                search.current?.focus()
              }}
            >
              <CircleX size={17} />
            </button>
          )}
        </label>
      </header>
      <div
        className="task-scroll"
        onContextMenu={(e) => {
          e.preventDefault()
          void client({ kind: 'menu', settings: prefs })
            .then((result) => {
              if (result.settings) setPrefs(result.settings)
            })
            .catch(() => note('Couldn’t update columns.'))
        }}
      >
        <table
          role="grid"
          aria-label="Processes"
          aria-multiselectable="true"
          tabIndex={0}
          ref={table}
          onKeyDown={keys}
          aria-activedescendant={active ? 'process-' + active : undefined}
          style={{ minWidth: prefs.columns.reduce((n, col) => n + width(col), 0) }}
        >
          <colgroup>
            {prefs.columns.map((col) => (
              <col
                key={col}
                style={{ width: col === 'name' && !prefs.widths.name ? undefined : width(col) }}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              {prefs.columns.map((col, i) => {
                const Icon = prefs.ascending ? ArrowUp : ArrowDown
                return (
                  <th
                    key={col}
                    data-field={col}
                    aria-sort={
                      prefs.sort !== col ? 'none' : prefs.ascending ? 'ascending' : 'descending'
                    }
                  >
                    <button
                      title={
                        col === 'network' ? rateInfo : col === 'memory' ? memoryInfo : taskColumns[col]
                      }
                      onClick={() => apply(sortTasks(prefs, col))}
                    >
                      <span>{taskColumns[col]}</span>
                      {prefs.sort === col && <Icon size={14} />}
                    </button>
                    {i !== prefs.columns.length - 1 && (
                      <span className="task-grip" onPointerDown={(e) => resize(e, col)} />
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((task) => (
              <tr
                key={task.key}
                id={'process-' + task.key}
                data-active={task.key === active}
                aria-selected={selected.includes(task.key)}
                onClick={(e) => {
                  table.current?.focus({ preventScroll: true })
                  choose(task, e.shiftKey, e.metaKey || e.ctrlKey)
                }}
                onDoubleClick={() => focus(task)}
              >
                {prefs.columns.map((column) => (
                  <td key={column} data-field={column}>
                    <Cell task={task} column={column} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && <div className="task-none">{query ? 'No matching tasks' : 'No tasks'}</div>}
      </div>
      <footer>
        <span className="task-message" role="status">
          {status}
        </span>
        <button
          className="task-end"
          disabled={!allowed || busy}
          onClick={() => void end()}
          title={
            allowed
              ? 'End selected tab processes. Unsaved changes will be lost.'
              : 'Select a tab with its own process.'
          }
        >
          {mac ? 'End Task' : 'End task'}
        </button>
      </footer>
    </section>
  )
}
