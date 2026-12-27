import type { Folder, Tab, Workspace } from './types'

export function detachPull(tab: Tab) {
  delete tab.originalPull
  delete tab.savedPull
  delete tab.pull
}

function identity(tab: Tab, folder: Folder) {
  if (tab.pull?.managedBy === folder.id && folder.github) return tab.pull.url.toLowerCase()
  if (tab.originalPull?.folderId === folder.id && (folder.github || folder.pendingGitHub))
    return tab.originalPull.url
  return
}

// Closing the page of an existing pin only puts it to sleep. Removing
// the pin is the user's explicit exclusion, including while disconnected.
export function dismissPull(folder: Folder, tab: Tab) {
  const key = identity(tab, folder)
  if (!key || folder.hiddenPulls?.includes(key)) return
  folder.hiddenPulls = [...(folder.hiddenPulls ?? []).slice(-1023), key]
  const current = tab.pull
  if (!current || current.managedBy !== folder.id) return
  const { managedBy, ...pull } = current
  // Retain a summary for Show Hidden Pull Requests while offline. Insert
  // relative to the visible siblings and the already hidden results.
  const filtered = folder.filteredPulls ?? []
  if (filtered.some((row) => row.pull.url.toLowerCase() === key)) return
  let index = folder.children.indexOf(tab.id)
  for (const other of filtered) if (other.index <= index) index++
  const at = filtered.findIndex((row) => row.index > index)
  folder.filteredPulls = filtered
    .toSpliced(at === -1 ? filtered.length : at, 0, { index, pull })
    .slice(0, 100)
}

export function restorePull(data: Workspace, folder: Folder | undefined, tab: Tab) {
  if (!tab.pull && !tab.originalPull) return
  const key = folder && identity(tab, folder)
  if (!folder || !key) return detachPull(tab)
  // A user may already have restored the feed entry from the folder
  // menu. A second, manually reopened copy is an ordinary pin.
  if (
    folder.children.some((id) => {
      const row = data.items[id]
      return id !== tab.id && row?.kind === 'tab' && identity(row, folder) === key
    })
  )
    return detachPull(tab)
  if (folder.hiddenPulls?.includes(key)) {
    folder.hiddenPulls = folder.hiddenPulls.filter((url) => url !== key)
    if (!folder.hiddenPulls.length) delete folder.hiddenPulls
    if (folder.filteredPulls) {
      folder.filteredPulls = folder.filteredPulls.filter((row) => row.pull.url.toLowerCase() !== key)
      if (!folder.filteredPulls.length) delete folder.filteredPulls
    }
  }
}
