import { useEffect, useMemo, useState } from 'react'
import { useExtensions } from '../browser/Utility'
import { extensionKeys } from '../../shared/extensionActions'
import { switchWeights } from '../../shared/tabActivity'
import { pinQuery } from '../../shared/folderSearch'
import { matches, TabScores } from '../../shared/ranking'
import type { CommandMemory } from '../../shared/bridge'
import type { HistoryEntry, SiteSearch } from '../../shared/types'
import { fileHint } from '../../shared/localFile'
import { offersSuggestions } from '../../shared/search'
import { asAddress } from '../../shared/urls'
import { current, editLabels, pageMenuState, promotionSpace, request, useUI, type Panel } from '../store'

export type Bar = Extract<Panel, { kind: 'bar' }>
interface LocalMatches extends CommandMemory {
  profileId: string
  query: string
  history: HistoryEntry[]
}
export function useResults(
  bar: Bar,
  text: string,
  actions: boolean,
  complete: boolean,
  site?: SiteSearch,
) {
  const state = useUI()
  const { tab, profile, space, status } = current(state)
  const [local, cache] = useState<LocalMatches>()
  const [remote, suggest] = useState<{
    profileId: string
    query: string
    engine: string
    items: string[]
  }>()
  const query = text.trim()
  const comparisons = useMemo(() => new TabScores(), [query, profile.id])
  const weights = useMemo(
    () => switchWeights(state.tabActivity, profile.id, Date.now()),
    [state.tabActivity, profile.id],
  )
  const moving = bar.mode === 'move'
  const { items: extensions } = useExtensions(
    profile.id,
    !moving && !site && !['split', 'vertical'].includes(bar.mode) && state.options.mode !== 'incognito',
  )
  const remoteEnabled =
    state.options.mode !== 'incognito' &&
    (profile.suggest ?? state.data.settings.suggest) &&
    offersSuggestions(profile)
  useEffect(() => {
    if (site || moving || /^arc:\/\/share\//i.test(query)) return
    const profileId = profile.id
    let generation = 0
    async function read() {
      const current = ++generation
      const [memory, history] = await Promise.all([
        request('commandMemory', { profileId, query }),
        actions
          ? []
          : request('history', { profileId, query, limit: query ? 30 : 15, ranked: Boolean(query) }),
      ])
      if (generation === current) cache({ profileId, query, history, ...memory })
    }
    void read()
    const stop = window.arc.on('historyChanged', (changed) => {
      if (changed !== profileId) return
      cache(undefined)
      void read()
    })
    return () => {
      generation++
      stop()
    }
  }, [query, profile.id, site, actions, moving])
  useEffect(() => {
    if (
      !remoteEnabled ||
      site ||
      moving ||
      actions ||
      pinQuery(query) ||
      query.length < 2 ||
      query.length > 140 ||
      asAddress(query) ||
      fileHint(query) ||
      /^(?:\w+:|\/)|[@\\]/.test(query)
    )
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
  }, [query, profile.id, profile.engine, site, actions, moving, remoteEnabled])
  const results = useMemo(() => {
    const currentProfile = local?.profileId === profile.id ? local : undefined
    const keys = extensionKeys(
      extensions,
      state.data.settings.shortcuts,
      state.platform === 'darwin',
      profile.extensionShortcuts,
    )
    return matches({
      comparisons,
      data: state.data,
      maxDisabledByPolicy: state.maxDisabledByPolicy,
      space,
      input: text,
      mode: bar.mode,
      extensions: extensions.map((item) => ({ ...item, shortcut: keys.get(item.id) })),
      history: currentProfile?.query === query ? currentProfile.history : [],
      memory: currentProfile && {
        choice: currentProfile.query === query ? currentProfile.choice : undefined,
        usage: currentProfile.usage,
        activity: currentProfile.activity,
      },
      recent: state.mru,
      switchWeights: weights,
      layout: state.layout,
      windowMode: state.options.mode,
      menu: pageMenuState(state),
      edits: editLabels(),
      fullscreen: state.fullscreen,
      promotionTarget: state.peek || state.little ? promotionSpace(state).id : undefined,
      littleProfile: state.options.profileId,
      suggestions:
        remoteEnabled &&
        remote?.profileId === profile.id &&
        remote.engine === profile.engine &&
        remote.query === query
          ? remote.items
          : [],
      site,
      actionsOnly: actions,
      currentId: tab?.id,
      complete,
    })
  }, [
    comparisons,
    local,
    remote,
    extensions,
    profile.id,
    state.data,
    state.maxDisabledByPolicy,
    space,
    bar.mode,
    text,
    query,
    state.mru,
    weights,
    state.layout,
    state.fullscreen,
    state.mediaFullscreen,
    state.edge,
    state.webUIHistory,
    status?.loading,
    status?.back,
    status?.forward,
    state.options.mode,
    state.littleTarget,
    state.peek,
    state.little,
    site,
    actions,
    tab?.id,
    complete,
    remoteEnabled,
  ])
  function forget(url: string) {
    void request('forget', { profileId: profile.id, url })
    if (local)
      cache({ ...local, choice: undefined, history: local.history.filter((row) => row.url !== url) })
  }
  return { results, forget, remoteEnabled }
}
