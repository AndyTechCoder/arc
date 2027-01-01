import { actionBinding, isDocumentEdit } from '../../shared/commands'
import { fileHint, localFile } from '../../shared/localFile'
import { runExtension } from '../browser/site'
import { pasteAndGo } from '../browser/pasteURL'
import { resultKey, type Result } from '../../shared/ranking'
import { asAddress, isShareURL, linkDestination, navigateTo, searchURL } from '../../shared/urls'
import { currentSite } from '../../shared/search'
import { typedLink } from '../../shared/typedLink'
import type { Position, SiteSearch } from '../../shared/types'
import { current, get, liveViews, notifyError, present, request, toast, update } from '../store'
import { copyText, execute, openDesktopLink } from '../browser/actions'
import {
  focusSpace,
  guestAction,
  focusTab,
  joinTabs,
  moveTo,
  pinNotice,
  openURL,
  openDocument,
  promote,
  revealItem,
} from '../browser/navigation'
import type { Bar } from './useResults'

export function runResult(
  bar: Bar,
  result: Result | undefined,
  text: string,
  site: SiteSearch | undefined,
  actions: boolean,
  background: boolean,
  force: boolean,
  resolvedAddress?: string,
) {
  const state = get()
  const { profile, tab, page } = current(state)
  // Recheck the live Profile for both Return and Shift-Return.
  if (site && !currentSite(profile, site)) return
  const split = bar.mode === 'split' || bar.mode === 'vertical'
  const axis = bar.mode === 'vertical' ? 'vertical' : 'horizontal'
  const shouldKeep =
    background && !split && state.options.mode !== 'little' && bar.mode !== 'move' && !actions
  // Route an address committed to a fresh tab. Search requests, explicit
  // destinations and editing the current document retain their own scope.
  const typed =
    state.options.mode === 'browser' &&
    bar.mode === 'new' &&
    !bar.destination &&
    !site &&
    !actions &&
    !background
      ? (!force && resolvedAddress) || asAddress(text)
      : null
  const match =
    typed &&
    (force ||
      !result ||
      ((result.kind === 'address' || result.kind === 'history' || result.kind === 'bookmark') &&
        result.url === typed))
      ? linkDestination(state.data, typed, false, state.spaceId)
      : undefined
  if (match === null) {
    toast('Review the destination in Air Traffic Control before opening this link.')
    return
  }
  const route = match?.target
  if (typed && route === 'little') {
    present()
    void request('openWindow', {
      mode: 'little',
      url: typed,
      spaceId: state.spaceId,
      profileId: match?.profileId ?? profile.id,
    }).catch(notifyError)
    return
  }
  const routed =
    route && route !== 'current' ? state.data.spaces.find((space) => space.id === route) : undefined
  const crossProfile = routed && routed.profileId !== profile.id
  const options = {
    background: shouldKeep,
    replace: bar.mode === 'location' && !shouldKeep,
    destination: routed
      ? { spaceId: routed.id, zone: 'today' as const }
      : shouldKeep
        ? undefined
        : bar.destination,
    axis: split ? (axis as 'horizontal' | 'vertical') : undefined,
    before: bar.before,
  }
  if (!site && !actions && bar.mode !== 'move') {
    const link = typedLink(profile, state.options.mode, text)
    if (link || result?.kind === 'protocol') {
      if (!link || result?.kind !== 'protocol' || result.target !== link.target) {
        toast('The link destination changed. Check it before opening.')
        return
      }
      if (link.type === 'unsupported') {
        toast('This link can’t be opened.')
        return
      }
      if (link.type === 'web') {
        openURL(link.website, options)
        return
      }
      const panel = state.panel
      void openDesktopLink(
        text.trim(),
        () => get().panel === panel && current().profile.id === profile.id,
      )
        .then((opened) => {
          if (opened) present()
        })
        .catch(notifyError)
      return
    }
  }
  if (
    bar.mode !== 'move' &&
    ((!actions && fileHint(text)) ||
      (!force && result?.kind === 'command' && result.action.id === 'openFile'))
  ) {
    void openDocument(fileHint(text) ? text : '', options)
    return
  }
  if (force || !result) {
    if (!actions && bar.mode !== 'move') {
      const url = navigateTo(text, profile, site)
      if (url)
        openURL(url, {
          ...options,
          transition: site ? 'keyword' : asAddress(text) ? 'typed' : 'generated',
        })
    }
    return
  }
  if (result.kind === 'command' && result.pasteChange !== undefined) {
    void pasteAndGo(result.pasteChange, background)
    return
  }
  if (result.kind === 'search' && result.previousURLs && searchURL(result.title, profile) !== result.url)
    return
  const choice = resultKey(result)
  if (
    choice &&
    !crossProfile &&
    !site &&
    state.options.mode !== 'incognito' &&
    !isShareURL(choice) &&
    !localFile(choice)
  )
    void request('recordPick', { profileId: profile.id, query: text.trim(), choice })
  switch (result.kind) {
    case 'answer':
      if (state.options.mode === 'little' && !state.little) {
        // Keep the search on a failed copy. A late reply must not close
        // a page or a new search opened in the meantime.
        void copyText(result.value, 'Copied Answer').then((copied) => {
          const s = get()
          if (copied && !s.little && s.panel === state.panel) void request('window', 'close')
        })
      } else {
        present()
        void copyText(result.value, 'Copied Answer')
      }
      break
    case 'extension':
      runExtension(profile.id, result.item)
      break
    case 'command':
      if (isDocumentEdit(result.action.id)) {
        // Dispatch before dismissing. The guest can only consume the
        // editing target while this particular bar is still open.
        if (actions && page && !state.peek && state.focused) {
          // A webview shares its owner's native focus controller. Return
          // DOM focus to its element before asking Chromium to edit.
          const view = liveViews.get(page.id)
          if (view?.dataset.nativePage === undefined) view?.focus()
          void guestAction(result.action.id, page, undefined, page.url).finally(() => {
            if (get().panel === state.panel) present()
          })
        } else present()
        break
      }
      present()
      if (result.action.id === 'quit' || result.action.id === 'closeLittle')
        void request('window', result.action.id)
      else execute(actionBinding(result.action.id))
      break
    case 'space':
      focusSpace(result.id)
      break
    case 'move':
    case 'folder': {
      const spaceId = result.kind === 'folder' ? result.spaceId : result.id
      if (result.kind === 'folder' && !result.pin) {
        focusSpace(spaceId)
        update((s) => {
          revealItem(s, result.id, spaceId)
          s.layout.folders[result.id] = true
          s.sidebarReveal = { spaceId, id: result.id }
          if (s.layout.sidebarHidden) s.edge = true
        })
        requestAnimationFrame(() => {
          const row = document.querySelector<HTMLElement>('[data-item="' + CSS.escape(result.id) + '"]')
          row?.scrollIntoView({ block: 'nearest' })
          row?.focus({ preventScroll: true })
        })
      } else if (state.little || state.peek)
        void promote(spaceId, undefined, result.kind === 'folder' ? result.id : undefined)
      else if (tab) {
        const dest: Position = {
          spaceId,
          zone: result.kind === 'move' ? (result.zone ?? (page?.home ? 'pinned' : 'today')) : 'pinned',
          folderId: result.kind === 'folder' ? result.id : undefined,
        }
        const named = bar.mode !== 'move' && (result.kind === 'folder' || result.zone)
        void moveTo([tab.id], dest, true).then((moved) => {
          if (moved && named) pinNotice(tab.id, dest)
        })
      }
      break
    }
    case 'tab':
      if (shouldKeep) openURL(result.page.url, { title: result.title, background: true })
      else if (split && tab) joinTabs(tab.id, result.id, axis, bar.before, undefined, result.page.id)
      else if (bar.destination || state.options.mode === 'little')
        openURL(result.page.url, { destination: bar.destination, title: result.title })
      else focusTab(result.id, result.page.id, result.spaceId, 'command')
      break
    case 'bookmark':
      void request('bookmarks', {
        profileId: profile.id,
        op: { kind: 'used', id: result.id, url: result.url },
      }).catch(() => {})
      openURL(result.url, {
        ...options,
        title: crossProfile ? '' : result.title,
        transition: 'auto_bookmark',
      })
      break
    case 'address':
    case 'history':
    case 'search':
      openURL(result.url, {
        ...options,
        title: result.kind === 'history' && !crossProfile ? result.title : '',
        transition: result.kind === 'search' ? (site ? 'keyword' : 'generated') : 'typed',
      })
  }
}
