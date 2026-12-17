import { screen } from 'electron'
import { confirmPages } from './unload'
import { produceWithPatches } from 'immer'
import type { Requests, WindowOptions } from '../shared/bridge'
import { transferPlan, receiveTabs, finishTransfer, tearOffBounds } from '../shared/standalone'
import { moveItems, selectTab, validateWorkspace } from '../shared/workspace'
import { broadcast, send, windows, type WindowContext } from './windows'

type Open = (options: WindowOptions) => WindowContext

export async function transferTabs(
  source: WindowContext,
  options: Requests['transferTabs'][0],
  open: Open,
  main: (spaceId?: string) => WindowContext,
) {
  const { mode } = source.options
  if (mode !== 'browser' && mode !== 'blank') return false
  const from = source.store
  const space = from.data.spaces.find((s) => s.id === source.state.spaceId)
  if (!space) return false
  const ids = options.ids ?? (mode === 'blank' ? space.today : [])
  let plan = transferPlan(from.data, space.id, ids)
  if (!plan.tabs.length) return false
  if (plan.remove.length) {
    const moved = (p: typeof plan) =>
      p.tabs.filter((t) => p.remove.includes(t.id)).flatMap((t) => t.pages.map((page) => page.id))
    const leaving = moved(plan)
    if (
      !(await confirmPages(source, leaving)) ||
      source.window.isDestroyed() ||
      source.state.spaceId !== space.id
    )
      return false
    // Keep metadata that arrived while waiting for the site, but never
    // discard an additional pane that didn't take part in the decision.
    plan = transferPlan(from.data, space.id, ids)
    if (!plan.tabs.length || moved(plan).some((id) => !leaving.includes(id))) return false
  }
  let target: WindowContext | undefined
  let targetSpace = options.spaceId
  if (targetSpace) {
    if (mode !== 'blank' || !source.shared.data.spaces.some((s) => s.id === targetSpace)) return false
    target = main(targetSpace)
  } else {
    const point = options.point ?? screen.getCursorScreenPoint()
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false
    const cursor = { x: Math.round(point.x), y: Math.round(point.y) }
    // A drop over a second window reuses it. Otherwise make a new
    // standalone sidebar on the same Profile, centred on the pointer.
    target = [...windows.values()].reverse().find((other) => {
      if (
        other === source ||
        other.shared !== source.shared ||
        other.window.isDestroyed() ||
        !other.window.isVisible() ||
        other.window.isMinimized() ||
        !['browser', 'blank'].includes(other.options.mode)
      )
        return false
      const r = other.window.getBounds()
      return cursor.x >= r.x && cursor.y >= r.y && cursor.x < r.x + r.width && cursor.y < r.y + r.height
    })
    if (!target) {
      const rect = tearOffBounds(
        source.window.getBounds(),
        cursor,
        screen.getDisplayNearestPoint(cursor).workArea,
      )
      target = open({ mode: 'blank', profileId: plan.profileId })
      target.window.setBounds(rect)
    }
    targetSpace = target.state.spaceId
  }
  const to = target.store
  const targetId = targetSpace
  if (!to.data.spaces.some((v) => v.id === targetId)) return false
  let focus = options.active && ids.includes(options.active) ? options.active : ids[0]
  if (to === from) {
    const [, changes] = produceWithPatches(to.data, (d) => {
      if (space.id !== targetId) moveItems(d, ids, { spaceId: targetId, zone: 'today' })
      selectTab(d, focus, targetId)
    })
    if (changes.length) {
      if (to.commit(to.revision, changes)) return false
      broadcast(to, 'patch', { revision: to.revision, patches: changes })
    }
  } else {
    const [arrived, added] = produceWithPatches(to.data, (d) => {
      receiveTabs(d, targetId, plan, options.active)
    })
    if (!added.length) return false
    const [left, removed] = produceWithPatches(from.data, (d) =>
      finishTransfer(d, space.id, plan.remove),
    )
    validateWorkspace(arrived)
    validateWorkspace(left)
    // Both trees have been checked. No asynchronous work or input can run
    // between the two commits. The destination always receives a tab first.
    if (to.commit(to.revision, added)) return false
    for (const pair of plan.copies) source.library.copyNavigation(plan.profileId, pair.from, pair.to)
    broadcast(to, 'patch', { revision: to.revision, patches: added })
    if (removed.length && !from.commit(from.revision, removed))
      broadcast(from, 'patch', { revision: from.revision, patches: removed })
    focus = arrived.spaces.find((v) => v.id === targetId)?.activeId ?? plan.tabs[0].id
  }
  send(target, 'command', 'focus:' + focus)
  if (target.ready) {
    target.window.show()
    target.window.focus()
  }
  if (mode === 'blank' && !from.data.spaces[0].today.length) source.window.close()
  return true
}
