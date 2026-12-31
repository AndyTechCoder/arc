import { forgetVisit, lastActive } from './tabTimes'
import type { ID, Position, Tab, Workspace } from './types'
import {
  createWorkspace,
  listAt,
  locate,
  MAX_FAVORITES,
  moveItems,
  repairSelections,
  selectTab,
  spaceById,
  tabById,
  uid,
} from './workspace'

// Kept in memory only, between a switch commit and first paint of the
// separate window. The regular workspace never owns these tab records.
export type BlankSidebar = { profileId: ID; tabs: Tab[]; active: ID | null }

// A Blank Window owns its sidebar but uses the regular Profile. Incognito
// copies non-secret preferences and gets its own in-memory Chromium partition.
export function separateWorkspace(
  main: Workspace,
  mode: 'incognito' | 'blank',
  profileId?: ID,
  restored?: BlankSidebar,
): Workspace {
  const data = createWorkspace(mode)
  const parent = main.profiles.find((p) => p.id === profileId) ?? main.profiles[0]
  const space = data.spaces[0]
  const profile = data.profiles[0]
  if (mode === 'blank') {
    space.name = 'This Window'
    space.icon = ''
    space.profileId = parent.id
    data.profiles = [{ ...parent, favorites: [] }]
    data.settings = main.settings
    data.docs = main.docs
    data.boosts = main.boosts
    data.media = main.media
    if (restored && restored.profileId === parent.id && profileId === parent.id) {
      for (const tab of restored.tabs) {
        data.items[tab.id] = tab
        space.today.push(tab.id)
      }
      if (restored.active && space.today.includes(restored.active)) space.activeId = restored.active
    }
  } else {
    profile.engine = parent.engine
    if (parent.engineAliases) profile.engineAliases = structuredClone(parent.engineAliases)
    if (parent.defaultSearchId !== undefined) profile.defaultSearchId = parent.defaultSearchId
    profile.defaultZoom = parent.defaultZoom
    profile.spellcheck = parent.spellcheck
    profile.caretBrowsing = parent.caretBrowsing
    profile.skipCaretPrompt = parent.skipCaretPrompt
    profile.focusHighlight = parent.focusHighlight
    profile.tabsToLinks = parent.tabsToLinks
    if (parent.defaultEncoding) profile.defaultEncoding = parent.defaultEncoding
    if (parent.disableWebGL === true) profile.disableWebGL = true
    profile.splitViewDragAndDrop = parent.splitViewDragAndDrop
    if (parent.pageFonts) profile.pageFonts = structuredClone(parent.pageFonts)
    if (parent.webLanguages?.length) profile.webLanguages = parent.webLanguages.slice(0, 1)
    if (parent.translation) {
      // Preserve exclusions but never fetch models automatically in a private window.
      const { disabled, target, never, sites } = parent.translation
      profile.translation = { disabled, target, never: never?.slice(), sites: sites?.slice() }
    }
    profile.httpsFirst = parent.httpsFirst ?? (parent.httpsPrivate ? 'strict' : undefined)
    if (parent.requestPresentation) profile.requestPresentation = { ...parent.requestPresentation }
    if (parent.blockedPermissions) profile.blockedPermissions = [...parent.blockedPermissions]
    if (parent.blockedSitePatterns)
      profile.blockedSitePatterns = structuredClone(parent.blockedSitePatterns)
    if (parent.timedSiteBlocks) profile.timedSiteBlocks = structuredClone(parent.timedSiteBlocks)
    profile.searches = structuredClone(parent.searches)
    profile.siteSearchSpace = parent.siteSearchSpace
    profile.askDownload = parent.askDownload
    profile.downloadPDFs = parent.downloadPDFs
    profile.hyperlinkAuditing = parent.hyperlinkAuditing
    profile.referrers = parent.referrers
    profile.rtcPolicy = parent.rtcPolicy
    profile.doNotTrack = parent.doNotTrack
    profile.globalPrivacyControl = parent.globalPrivacyControl
    profile.jsonDisplay = parent.jsonDisplay
    profile.suggest = false
    // Don't advertise saving Favorites in the temporary workspace.
    profile.dismissedFavorites = true
    const s = main.settings
    Object.assign(data.settings, {
      appearance: s.appearance,
      shortcuts: { ...s.shortcuts },
      priorities: { ...s.priorities },
      devLocalhost: s.devLocalhost,
      fullURL: s.fullURL,
      animations: s.animations,
      sounds: s.sounds,
      blockAds: s.blockAds,
      blockTrackers: s.blockTrackers,
      filterLists: { ...s.filterLists },
      blockCookieBanners: s.blockCookieBanners,
      askDownload: s.askDownload,
      peek: s.peek,
      shiftPeek: s.shiftPeek,
      optionLittle: s.optionLittle,
      pictureInPicture: s.pictureInPicture,
      spellcheck: s.spellcheck,
      clipboardConfirmations: s.clipboardConfirmations,
      sharedQuotes: s.sharedQuotes,
      translateTarget: s.translateTarget,
      translateNeverHosts: [...s.translateNeverHosts],
      boosts: false,
    })
  }
  return data
}

export function transferPlan(data: Workspace, spaceId: ID, ids: ID[]) {
  const space = spaceById(data, spaceId)
  const copies: { from: ID; to: ID }[] = []
  const originals: ID[] = []
  const tabs: Tab[] = []
  const remove: ID[] = []
  for (const id of new Set(ids)) {
    const tab = tabById(data, id)
    const pos = locate(data, id, space.id)
    if (!tab || pos?.spaceId !== space.id) continue
    const copy = structuredClone(tab)
    copy.lastActive = lastActive(data, tab)
    delete copy.sleeping
    if (pos.zone === 'today') remove.push(id)
    else {
      copy.id = uid()
      for (const page of copy.pages) {
        const newId = uid()
        copies.push({ from: page.id, to: newId })
        if (copy.activePage === page.id) copy.activePage = newId
        page.id = newId
        delete page.home
      }
    }
    originals.push(id)
    tabs.push(copy)
  }
  return { profileId: space.profileId, originals, tabs, remove, copies }
}

// A window can keep changing while its peer is answering a beforeunload
// question. Confirm the same gap between the same two rows before committing.
export type DropGap = {
  position: Position
  profileId: ID
  previous?: ID
  next?: ID
}

export function dropGap(data: Workspace, position: Position): DropGap | undefined {
  const { spaceId, folderId, zone } = position
  const space = data.spaces.find((s) => s.id === spaceId)
  if (!space || !['pinned', 'today', 'favorites'].includes(zone)) return
  if (folderId && locate(data, folderId, spaceId)?.spaceId !== spaceId) return
  const list = listAt(data, position)
  if (!list) return
  const index = position.index ?? (zone === 'today' ? 0 : list.length)
  if (!Number.isInteger(index) || index < 0 || index > list.length) return
  return {
    position: { ...position, index },
    profileId: space.profileId,
    previous: list[index - 1],
    next: list[index],
  }
}

export function acceptsDrop(data: Workspace, gap: DropGap, ids: ID[]) {
  const match = dropGap(data, gap.position)
  if (
    !match ||
    match.profileId !== gap.profileId ||
    match.previous !== gap.previous ||
    match.next !== gap.next
  )
    return false
  return (
    gap.position.zone !== 'favorites' ||
    new Set([...listAt(data, match.position)!, ...ids]).size <= MAX_FAVORITES
  )
}

export function receiveTabs(
  data: Workspace,
  spaceId: ID,
  plan: ReturnType<typeof transferPlan>,
  active?: ID | null,
  gap?: DropGap,
) {
  const space = data.spaces.find((s) => s.id === spaceId)
  const { tabs } = plan
  const ids = tabs.map((t) => t.id)
  if (!space || !tabs.length || tabs.some((t) => data.items[t.id])) return false
  if (gap && (gap.position.spaceId !== spaceId || !acceptsDrop(data, gap, ids))) return false
  for (const tab of tabs) data.items[tab.id] = tab
  if (gap) {
    // Use the ordinary Sidebar edit so group membership and pin metadata
    // are identical to the result of a drop in a single window.
    space.today.push(...ids)
    if (!moveItems(data, ids, gap.position, false)) throw Error('Invalid window destination')
  } else space.today.unshift(...ids)
  const selected = active ? tabs[plan.originals.indexOf(active)] : undefined
  if (active !== null) selectTab(data, selected?.id ?? tabs[0].id, space.id)
  return true
}
export function finishTransfer(data: Workspace, spaceId: ID, ids: ID[]) {
  const space = spaceById(data, spaceId)
  space.today = space.today.filter((id) => !ids.includes(id))
  for (const id of ids) {
    forgetVisit(data, id)
    delete data.items[id]
  }
  if (space.activeId && ids.includes(space.activeId)) space.activeId = null
  repairSelections(data)
}

type Rect = { x: number; y: number; width: number; height: number }
export function tearOffBounds(source: Rect, point: { x: number; y: number }, area: Rect) {
  const width = Math.min(area.width - 40, source.width)
  const height = Math.min(area.height - 40, source.height)
  const clamp = (start: number, size: number, at: number, length: number) =>
    Math.round(Math.min(start + size - length - 20, Math.max(start + 20, at - length / 2)))
  return {
    width,
    height,
    x: clamp(area.x, area.width, point.x, width),
    y: clamp(area.y, area.height, point.y, height),
  }
}
