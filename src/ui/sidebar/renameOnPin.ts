import { maxEnabled } from '../../shared/max'
import { original } from 'immer'
import type { ID, Tab } from '../../shared/types'
import { locate, tabById, titleOf, uid } from '../../shared/workspace'
import { bestPinName, type PinNames } from '../../shared/tidy'
import { get, observeEdits, organize, request, update } from '../store'

function choose(id: ID, names: PinNames) {
  const label = document.querySelector<HTMLElement>(
    '.side-row[data-item="' + CSS.escape(id) + '"] .row-title',
  )
  const row = document.querySelector('.side-row.new-tab')
  const style = label || row ? getComputedStyle((label || row)!) : null
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = style
    ? [style.fontWeight, style.fontSize, style.fontFamily].join(' ')
    : '475 14px system-ui'
  ctx.letterSpacing = style?.letterSpacing || '-0.252px'
  // Measure a resting row even when the pointer currently reveals its controls.
  const available =
    (label?.parentElement?.clientWidth || Math.min(get().layout.sidebarWidth, innerWidth / 2) - 16) - 44
  return bestPinName(names, available, (s) => ctx.measureText(s).width)
}

async function rename(tab: Tab) {
  const { id } = tab,
    pin = tab.pages[0]
  const [options] = await Promise.all([
    request('suggestPin', id).catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 1000)),
  ])
  if (!options) return
  const name = choose(id, options)
  if (!name) return
  const token = uid()
  organize('Rename Tab', (s) => {
    const target = tabById(s.data, id)
    if (
      !target ||
      !maxEnabled(s, 'tidyTitles') ||
      s.editing?.id === id ||
      target.name != null ||
      target.pull ||
      target.pages.length !== 1 ||
      target.pages[0].id !== pin.id ||
      original(target.pages[0])?.home !== pin.home ||
      target.pages[0].url !== pin.url ||
      locate(s.data, id)?.zone !== 'pinned'
    )
      return
    const was = titleOf(target)
    target.name = name
    s.pinRenames ??= {}
    s.pinRenames[id] = { was, name, token }
  })
  if (get().pinRenames?.[id]?.token !== token) return
  setTimeout(
    () =>
      update((s) => {
        if (s.pinRenames?.[id]?.token === token) delete s.pinRenames[id]
      }),
    3720,
  )
}

export function watchPins() {
  return observeEdits((before, after) => {
    if (get().maxDisabledByPolicy || !after.settings.tidyTitles || before.spaces === after.spaces) return
    for (const space of before.spaces) {
      const next = after.spaces.find((x) => x.id === space.id)
      if (!next || next.today === space.today || next.today.length >= space.today.length) continue
      for (const id of space.today) {
        const tab = tabById(after, id)
        if (
          !tab ||
          tab.pages.length !== 1 ||
          tab.pull ||
          tab.name != null ||
          !tab.pages[0].home ||
          tabById(before, id)?.pages[0]?.home ||
          locate(after, id)?.zone !== 'pinned'
        )
          continue
        void rename(tab)
      }
    }
  })
}
