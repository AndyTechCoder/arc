import test from 'node:test'
import assert from 'node:assert/strict'
import { taskSettings, filteredTasks, sortTasks, type Task } from '../../src/shared/tasks'

function row(pid: number, kind: Task['kind'], name: string, network?: number): Task {
  return {
    pid,
    key: pid + '/1',
    name,
    kind,
    profile: kind === 'tab' ? 'Personal' : '',
    memory: pid * 10,
    cpu: pid / 10,
    network,
    canEnd: kind === 'tab',
    canFocus: kind === 'tab',
  }
}
const rows = [
  row(3, 'tab', 'Tab: Three', 100),
  row(17, 'utility', 'Utility: Audio'),
  row(6, 'extension', 'Extension: Reader'),
  row(7, 'tab', 'Tab: Seven', 0),
  row(8, 'browser', 'Browser'),
]
const order = (prefs = taskSettings(), text = '') =>
  filteredTasks(rows, prefs, text).map((task) => task.pid)
test('Task Manager starts on tabs and extensions with CPU descending and preserves input order', () => {
  const prefs = taskSettings()
  assert.deepEqual(order(), [7, 6, 3])
  assert.deepEqual(order({ ...prefs, category: 'browser' }), [17, 8])
  assert.deepEqual(order({ ...prefs, category: 'all' }, '  UtILiTY  '), [17])
  assert.deepEqual(order(prefs, '7'), [7])
  assert.deepEqual(order(prefs, 'person'), [7, 3])
  const rising = sortTasks(prefs, 'cpu')
  assert.deepEqual(order(rising), [3, 6, 7])
  const cleared = sortTasks(rising, 'cpu')
  assert.deepEqual(order(taskSettings(JSON.parse(JSON.stringify(cleared)))), [3, 6, 7])
  assert.deepEqual(order(sortTasks(cleared, 'name')), [6, 7, 3])
  assert.deepEqual(order({ ...prefs, category: 'all', sort: null }), [3, 17, 6, 7, 8])
})
test('unavailable traffic remains last, a zero measurement sorts numerically and protected rows stay in the list', () => {
  const next = sortTasks({ ...taskSettings(), category: 'all' }, 'network')
  assert.deepEqual(order(next), [3, 7, 17, 6, 8])
  assert.deepEqual(order(sortTasks(next, 'network')), [7, 3, 17, 6, 8])
  assert.deepEqual(order(sortTasks(next, 'pid')), [3, 6, 7, 8, 17])
})
test('Task Manager saves a bounded column layout without saving any task content', () => {
  const settings = taskSettings({
    category: 'all',
    columns: ['pid', 'name', 'pid', 'network'],
    sort: 'cpu',
    widths: { name: 1, profile: NaN, cpu: 123.45, network: 1e7 },
    floating: true,
  })
  assert.deepEqual(settings, {
    category: 'all',
    columns: ['name', 'network', 'pid'],
    sort: null,
    widths: { name: 120, cpu: 123, network: 600 },
    ascending: false,
    floating: true,
  })
  assert.deepEqual(taskSettings({ columns: [] }), taskSettings())
})
