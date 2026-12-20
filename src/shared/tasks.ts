// Chromium Task Manager defaults. The main process only offers columns for
// counters it can actually read from the running Electron build.
export const taskColumns = {
  name: 'Task',
  profile: 'Profile',
  memory: 'Memory Footprint',
  cpu: 'CPU',
  network: 'Network',
  pid: 'Process ID',
  wakeups: 'Idle Wake Ups',
} as const
export type TaskColumn = keyof typeof taskColumns
export type TaskCategory = 'tabs' | 'browser' | 'all'
export interface Task {
  key: string
  name: string
  pid: number
  profile: string
  kind: 'browser' | 'tab' | 'extension' | 'gpu' | 'utility'
  memory: number
  cpu: number
  network?: number
  wakeups?: number
  active?: boolean
  favicon?: string
  canEnd: boolean
  canFocus: boolean
}
export interface TaskSettings {
  category: TaskCategory
  columns: TaskColumn[]
  sort?: TaskColumn | null
  ascending: boolean
  widths: Partial<Record<TaskColumn, number>>
  floating: boolean
}

const columns = Object.keys(taskColumns) as TaskColumn[]
const defaults: TaskColumn[] = ['name', 'memory', 'cpu', 'network', 'pid']

export function taskSettings(data?: Partial<TaskSettings>): TaskSettings {
  const visible = data?.columns
  const selected = Array.isArray(visible) && columns.filter((c) => visible.includes(c))
  const widths: TaskSettings['widths'] = {}
  for (const name of columns) {
    const width = data?.widths?.[name]
    if (Number.isFinite(width))
      widths[name] = Math.min(600, Math.max(name === 'name' ? 120 : 60, Math.round(width!)))
  }
  const shown = selected && selected.length ? selected : defaults
  const sort = data && Object.hasOwn(data, 'sort') ? data.sort : 'cpu'
  return {
    category: data?.category === 'browser' || data?.category === 'all' ? data.category : 'tabs',
    columns: shown.slice(),
    sort: sort && shown.includes(sort) ? sort : null,
    ascending: data?.ascending === true,
    widths,
    floating: data?.floating === true,
  }
}

export function filteredTasks(rows: Task[], prefs: TaskSettings, term: string) {
  const text = term.trim().toLocaleLowerCase()
  const filtered = rows.filter((task) => {
    const tab = task.kind === 'tab' || task.kind === 'extension'
    return (
      (prefs.category === 'all' || (prefs.category === 'tabs') === tab) &&
      (!text ||
        task.name.toLocaleLowerCase().includes(text) ||
        task.profile.toLocaleLowerCase().includes(text) ||
        String(task.pid).includes(text))
    )
  })
  const sort = prefs.sort
  if (!sort) return filtered
  return filtered.sort((a, b) => {
    const x = a[sort],
      y = b[sort]
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined)
    const cmp =
      typeof x === 'number'
        ? x - Number(y)
        : x.localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' })
    return prefs.ascending ? cmp : -cmp
  })
}

export function sortTasks(prefs: TaskSettings, key: TaskColumn): TaskSettings {
  const initial = ['name', 'profile', 'pid'].includes(key)
  if (prefs.sort === key && prefs.ascending !== initial) return { ...prefs, sort: null }
  return { ...prefs, sort: key, ascending: prefs.sort === key ? !prefs.ascending : initial }
}

export type TaskAction =
  | { kind: 'list' }
  | { kind: 'start' }
  | { kind: 'end'; keys: string[] }
  | { kind: 'focus'; key: string }
  | { kind: 'settings'; settings: TaskSettings }
  | { kind: 'menu'; settings: TaskSettings }
export interface TaskUpdate {
  rows?: Task[]
  settings?: TaskSettings
  mac?: boolean
  message?: string
}
export type TaskClient = (action: TaskAction) => Promise<TaskUpdate>
