import { useEffect, useMemo, useRef, useState } from 'react'
import { searchText } from '../../shared/searchTerms'
import { deviceCandidates, searchProvider } from '../../shared/urls'
import { webURL } from '../../shared/webURL'
import { appAddress } from '../../shared/appLinks'
import { useMeetingAction } from '../sidebar/liveCalendar'
import { useExtensions } from '../browser/Utility'
import { usePasteURLHint } from '../browser/pasteURL'
import { commandsById } from '../../shared/commands'
import { extensionKeys } from '../../shared/extensionActions'
import { recentlyNavigated, switchWeights } from '../../shared/tabActivity'
import { matches, TabScores } from '../../shared/ranking'
import type { CommandMemory, CommandPages, SearchSuggestion } from '../../shared/bridge'
import type { SiteSearch } from '../../shared/types'
import {
  chatSite,
  currentSite,
  fixedShortcut,
  devicePrefix,
  offersSuggestions,
  suggestionText,
} from '../../shared/search'
import type { SiteVisit } from '../../shared/siteHistory'
import {
  current,
  editLabels,
  pageMenuState,
  promotionSpace,
  request,
  toast,
  useUI,
  type Panel,
} from '../store'

export type Bar = Extract<Panel, { kind: 'bar' }>
interface LocalMatches extends CommandMemory, CommandPages {
  profileId: string
  query: string
}
// Fetch the scoped history once on entry. Typing and erasing a prefix
// then update the field and the selected row on exactly the same render.
function useSiteVisits(profileId: string, site?: SiteSearch) {
  const [results, update] = useState<{
    profileId: string
    id: string
    template: string
    rows: SiteVisit[]
  }>()
  const id = site?.id,
    template = site?.template
  useEffect(() => {
    update(undefined)
    if (!id || !template) return
    const key = { profileId, id, template }
    let revision = 0
    const read = () => {
      const current = ++revision
      void request('siteSearchHistory', key).then(
        (rows) => {
          if (revision === current) update({ ...key, rows })
        },
        () => {
          if (revision === current) update(undefined)
        },
      )
    }
    read()
    const changed = window.arc.on('historyChanged', (next) => {
      if (next !== profileId) return
      update(undefined)
      read()
    })
    const visit = window.arc.on('visitRecorded', (next) => {
      if (next === profileId) read()
    })
    return () => {
      revision++
      changed()
      visit()
    }
  }, [profileId, id, template])
  return results?.profileId === profileId && results.id === id && results.template === template
    ? results.rows
    : undefined
}

// Separate from the per-keystroke query. Both the text and explicit
// selection can be used while the reader scores the last 90 days.
function useMostVisited(profileId?: string) {
  const [results, update] = useState<{ profileId: string; ranks: Map<string, number> }>()
  useEffect(() => {
    update(undefined)
    if (!profileId) return
    let revision = 0
    const read = () => {
      const current = ++revision
      void request('commandSites', profileId).then(
        (urls) => {
          if (current === revision && urls.length)
            update({ profileId, ranks: new Map(urls.map((url, i) => [url, i + 1])) })
        },
        () => {
          if (current === revision) update(undefined)
        },
      )
    }
    read()
    const changed = window.arc.on('historyChanged', (next) => {
      if (next !== profileId) return
      update(undefined)
      read()
    })
    return () => {
      revision++
      changed()
    }
  }, [profileId])
  return results && results.profileId === profileId ? results.ranks : undefined
}

export function useResults(
  bar: Bar,
  text: string,
  actions: boolean,
  complete: boolean,
  site?: SiteSearch,
  keyword = false,
  composing = false,
) {
  const state = useUI()
  const { tab, page, profile, space, status } = current(state)
  const [local, cache] = useState<LocalMatches>()
  const pending = useRef<
    { profileId: string; query: string; memory: Promise<CommandMemory | undefined> } | undefined
  >(undefined)
  const [remote, suggest] = useState<{
    profileId: string
    query: string
    engine: string
    items: SearchSuggestion[]
  }>()
  // A selected address is the starting value of the editor. Do not rank
  // it as a new query or send it to the suggestions provider.
  const openingPage =
    bar.mode === 'location' &&
    bar.text === undefined &&
    !actions &&
    !keyword &&
    !site &&
    tab &&
    !state.peek &&
    page?.url === text &&
    webURL(text)
      ? page.id
      : undefined
  const query = keyword || openingPage ? '' : text.trim()
  const comparisons = useMemo(() => new TabScores(), [profile.id])
  const weights = useMemo(
    () => switchWeights(state.tabActivity, profile.id, Date.now()),
    [state.tabActivity, profile.id],
  )
  const moving = bar.mode === 'move'
  const pasteChange = usePasteURLHint(
    state.data.settings.offerPasteAndGo === true &&
      state.platform === 'darwin' &&
      state.focused &&
      state.options.mode === 'browser' &&
      bar.mode === 'new' &&
      !bar.destination &&
      !site &&
      !actions &&
      !keyword &&
      !text,
  )
  const fixed = !site && !moving && !actions && !!fixedShortcut(profile.searches, query)
  const searchTemplate = searchProvider(profile)?.template
  const savedPages = state.options.mode === 'browser' || state.options.mode === 'blank'
  const unavailable = !!site && !currentSite(profile, site)
  const mostVisited = useMostVisited(
    state.options.mode === 'incognito' ||
      keyword ||
      site ||
      moving ||
      actions ||
      state.maxDisabledByPolicy
      ? undefined
      : profile.id,
  )
  const siteVisits = useSiteVisits(
    profile.id,
    state.options.mode === 'incognito' || site === chatSite || unavailable ? undefined : site,
  )
  const wantsSuggestions =
    state.options.mode !== 'incognito' &&
    (profile.suggest ?? state.data.settings.suggest) &&
    offersSuggestions(profile)
  const { items: extensions } = useExtensions(
    profile.id,
    !moving &&
      !site &&
      (wantsSuggestions || !['split', 'vertical'].includes(bar.mode)) &&
      state.options.mode !== 'incognito',
  )
  const remoteEnabled =
    wantsSuggestions && !extensions.some((e) => e.privacySettings?.searchSuggestEnabled === false)
  useEffect(() => {
    if (keyword || site || moving || appAddress(query) || /^arc:\/\/share\//i.test(query)) return
    const profileId = profile.id
    let generation = 0
    async function read() {
      const current = ++generation
      const lookup = request('commandMemory', { profileId, query }).catch(() => undefined)
      pending.current = { profileId, query, memory: lookup }
      const [memory, pages] = await Promise.all([
        lookup,
        actions
          ? { history: [] }
          : query && savedPages
            ? request('commandPages', { profileId, query })
            : request('history', {
                profileId,
                query,
                limit: query ? 30 : 15,
                ranked: Boolean(query),
              }).then((history) => ({ history })),
      ])
      if (generation === current && memory) cache({ profileId, query, ...pages, ...memory })
    }
    void read()
    function refresh(changed: string) {
      if (changed !== profileId) return
      cache(undefined)
      void read()
    }
    const stop = window.arc.on('historyChanged', refresh)
    const stopBookmarks =
      savedPages && query && !actions
        ? window.arc.on('bookmarksChanged', ({ profileId }) => refresh(profileId))
        : undefined
    return () => {
      generation++
      pending.current = undefined
      stop()
      stopBookmarks?.()
    }
  }, [query, profile.id, site, actions, moving, keyword, savedPages, searchTemplate])
  const currentResults = local?.profileId === profile.id && local.query === query
  const destination =
    currentResults && !fixed && !actions && !site && !keyword && !moving ? local.device : undefined
  // Fast Return can beat the ranked history reader. Wait only for this
  // input's indexed origin check, without running a second lookup. Edits,
  // dismissal and Profile changes invalidate the pending submission.
  function waitForDevice(submit: (url?: string) => void) {
    const active = pending.current
    if (
      (!savedPages && state.options.mode !== 'little') ||
      currentResults ||
      !active ||
      active.query !== query ||
      active.profileId !== profile.id ||
      !deviceCandidates(query).length
    )
      return false
    void active.memory.then((memory) => {
      if (pending.current !== active) return
      if (memory) submit(memory.device)
      else toast('Couldn’t check local addresses. Try again or enter a full URL.')
    })
    return true
  }
  const canSuggest =
    remoteEnabled &&
    !composing &&
    !fixed &&
    !site &&
    !moving &&
    !actions &&
    !keyword &&
    !destination &&
    suggestionText(query)
  const suggestions = useMemo(() => {
    if (!canSuggest || remote?.profileId !== profile.id || remote.engine !== profile.engine) return []
    if (remote.query === query) return remote.items
    // Extending a prefix need not empty the list during debounce. Only
    // carry over matching search text. A web destination requires a new
    // reply for exactly this input before it becomes selectable.
    const prefix = searchText(query)
    if (!prefix.startsWith(searchText(remote.query))) return []
    return remote.items.filter((item) => typeof item === 'string' && searchText(item).startsWith(prefix))
  }, [canSuggest, remote, profile.id, profile.engine, query])
  const canJoinMeeting = useMeetingAction()
  const results = useMemo(() => {
    if (keyword || unavailable) return []
    const currentProfile = local?.profileId === profile.id ? local : undefined
    const keys = extensionKeys(
      extensions,
      state.data.settings.shortcuts,
      state.platform === 'darwin',
      profile.extensionShortcuts,
    )
    const rows = matches({
      comparisons,
      data: state.data,
      maxDisabledByPolicy: state.maxDisabledByPolicy,
      space,
      input: openingPage ? '' : text,
      openingPage,
      mode: bar.mode,
      developer: bar.placement === 'developer',
      extensions: extensions.map((item) => ({ ...item, shortcut: keys.get(item.id) })),
      history: currentProfile?.query === query ? currentProfile.history : [],
      bookmarks: currentProfile?.query === query ? currentProfile.bookmarks : undefined,
      searches: currentProfile?.query === query ? currentProfile.searches : undefined,
      memory: currentProfile && {
        choice: currentProfile.query === query ? currentProfile.choice : undefined,
        device: destination,
        usage: currentProfile.usage,
        activity: currentProfile.activity,
      },
      recent: state.mru,
      switchWeights: weights,
      recentPages:
        query && !actions ? recentlyNavigated(state.awake, profile.id, Date.now()) : undefined,
      mostVisited,
      layout: state.layout,
      windowMode: state.options.mode,
      menu: pageMenuState(state),
      canJoinMeeting,
      hasLittleWindows: state.hasLittleWindows,
      edits: editLabels(),
      editor: state.commandEditor?.guestId === status?.guestId ? state.commandEditor?.scope : undefined,
      fullscreen: state.fullscreen,
      promotionTarget: state.peek || state.little ? promotionSpace(state).id : undefined,
      littleProfile: state.options.profileId,
      suggestions,
      site,
      siteVisits,
      actionsOnly: actions,
      mac: state.platform === 'darwin',
      currentId: tab?.id,
      complete,
    })
    // Keep the first result and its Return behavior stable while AppKit
    // detects a URL. Never auto-select an unseen clipboard destination.
    if (pasteChange !== null && rows.length) {
      rows.splice(1, 0, {
        kind: 'command',
        action: commandsById.get('paste')!,
        title: 'Paste and Go',
        pasteChange,
      })
      return rows.slice(0, 5)
    }
    return rows
  }, [
    canJoinMeeting,
    pasteChange,
    comparisons,
    mostVisited,
    destination,
    local,
    suggestions,
    extensions,
    keyword,
    profile.id,
    state.platform,
    state.data,
    state.maxDisabledByPolicy,
    space,
    bar.mode,
    bar.placement,
    openingPage,
    text,
    query,
    state.mru,
    state.multi,
    weights,
    state.layout,
    state.fullscreen,
    state.hasLittleWindows,
    state.mediaFullscreen,
    state.edge,
    state.webUIHistory,
    state.commandEditor,
    status?.guestId,
    status?.loading,
    status?.back,
    status?.forward,
    state.options.mode,
    state.littleTarget,
    state.peek,
    state.little,
    site,
    siteVisits,
    unavailable,
    actions,
    tab?.id,
    complete,
  ])
  // Don't race the provider against the local lookup. Until we have
  // results for exactly this Profile and input a name may be an intranet
  // address, even when it contains no dots.
  const awaitingLocal = canSuggest && !currentResults
  const device =
    canSuggest &&
    !awaitingLocal &&
    (local?.history.some((item) => devicePrefix(query, item.url)) ||
      local?.bookmarks?.some((item) => devicePrefix(query, item.url)) ||
      results.some((row) => row.kind === 'tab' && devicePrefix(query, row.page.url)))
  useEffect(() => {
    if (!canSuggest || device) {
      // Retain a completed response while the candidate panel is open.
      // Cancelling should restore it without repeating the request.
      if (!composing || !remoteEnabled) suggest(undefined)
      return
    }
    if (awaitingLocal) return
    if (remote?.profileId === profile.id && remote.engine === profile.engine && remote.query === query)
      return
    let stale = false
    const profileId = profile.id
    const timer = setTimeout(() => {
      void request('suggestion', { profileId, query, engine: profile.engine }).then((items) => {
        if (!stale) suggest({ profileId, query, items, engine: profile.engine })
      })
    }, 175)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [
    query,
    profile.id,
    profile.engine,
    canSuggest,
    awaitingLocal,
    device,
    composing,
    remoteEnabled,
    remote,
  ])
  function forget(url: string | string[]) {
    const removed = new Set(Array.isArray(url) ? url : [url])
    if (typeof url === 'string') void request('forget', { profileId: profile.id, url })
    else
      void request('forgetVisits', {
        profileId: profile.id,
        searchesOnly: true,
        rows: url.map((address) => ({
          url: address,
          firstVisit: 0,
          lastVisit: Number.MAX_SAFE_INTEGER,
        })),
      })
    if (local)
      cache({
        ...local,
        choice: undefined,
        device: undefined,
        history: local.history.filter((row) => !removed.has(row.url)),
        searches: local.searches && {
          ...local.searches,
          visits: local.searches.visits.filter((row) => !row.urls.some((item) => removed.has(item))),
        },
      })
  }
  return { results, forget, remoteEnabled, extensions, fixed, unavailable, destination, waitForDevice }
}
